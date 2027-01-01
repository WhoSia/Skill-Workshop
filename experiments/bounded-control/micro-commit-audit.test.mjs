import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { auditRange, parseAddedLines } from './micro-commit-audit.mjs';

const MODULE = fileURLToPath(new URL('./micro-commit-audit.mjs', import.meta.url));
const AUTHOR = 'Fixture Author <author@example.invalid>';
const ENV = {
  ...process.env, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_SYSTEM: os.devNull,
  GIT_AUTHOR_NAME: 'Fixture Author', GIT_AUTHOR_EMAIL: 'author@example.invalid',
  GIT_COMMITTER_NAME: 'Fixture Author', GIT_COMMITTER_EMAIL: 'author@example.invalid',
  GIT_AUTHOR_DATE: '2027-01-01T00:00:00+0000', GIT_COMMITTER_DATE: '2027-01-01T00:00:00+0000',
};

function git(dir, args, env = {}) {
  const r = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: { ...ENV, ...env } });
  if (r.status !== 0) throw new Error(r.stderr || `git ${args.join(' ')} failed`);
  return r.stdout;
}

function makeRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sw-mca-'));
  git(dir, ['init', '-q', '-b', 'main']);
  return dir;
}

function commit(dir, message, files, env = {}) {
  for (const [name, content] of Object.entries(files)) {
    const p = path.join(dir, name);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, content);
  }
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '-m', message], env);
  return git(dir, ['rev-parse', 'HEAD']).trim();
}

const rules = { identity: AUTHOR };
const kinds = (receipt) => receipt.commits.flatMap(c => c.violations.map(v => v.rule));

test('clean linear range passes with per-commit counts', () => {
  const dir = makeRepo();
  const base = commit(dir, 'base', { 'README.md': '# base\n' });
  commit(dir, 'add a', { 'a.txt': 'one\n' });
  commit(dir, 'add b', { 'b.txt': 'two\nthree\n' });
  const r = auditRange(dir, `${base}..HEAD`, { rules });
  assert.equal(r.status, 'PASS');
  assert.equal(r.fastForward, true);
  assert.deepEqual(r.summary, { commits: 2, passed: 2, failed: 0, violations: 0 });
  assert.equal(r.commits[0].added, 1);
  assert.equal(r.commits[1].added, 2);
  assert.equal(r.commits[0].files, 1);
});

test('more than one changed file violates max-files', () => {
  const dir = makeRepo();
  const base = commit(dir, 'base', { 'README.md': '# base\n' });
  commit(dir, 'two files', { 'b.txt': 'y\n', 'c.txt': 'z\n' });
  const r = auditRange(dir, `${base}..HEAD`, { rules });
  assert.equal(r.status, 'FAIL');
  assert.deepEqual(kinds(r), ['max-files']);
  assert.deepEqual(r.commits[0].violations[0].files, ['b.txt', 'c.txt']);
});

test('line limits: 101 added fails, and 60 added plus 45 deleted fails only max-changed', () => {
  const dir = makeRepo();
  const base = commit(dir, 'base', { 'big.txt': 'x\n'.repeat(45) });
  commit(dir, 'too big', { 'big.txt': 'y\n'.repeat(101) });
  let r = auditRange(dir, `${base}..HEAD`, { rules });
  assert.deepEqual(kinds(r), ['max-added', 'max-changed']);
  const dir2 = makeRepo();
  const base2 = commit(dir2, 'base', { 'big.txt': 'x\n'.repeat(45) });
  const edited = Array.from({ length: 45 }, (_, i) => `edited ${i}`).join('\n') + '\n' + 'n\n'.repeat(15);
  commit(dir2, 'rewrite part', { 'big.txt': edited });
  r = auditRange(dir2, `${base2}..HEAD`, { rules });
  assert.equal(r.commits[0].added, 60);
  assert.equal(r.commits[0].deleted, 45);
  assert.deepEqual(r.commits[0].violations.map(v => v.rule), ['max-changed']);
});

test('identity must match author and committer', () => {
  const dir = makeRepo();
  const base = commit(dir, 'base', { 'a.txt': 'x\n' });
  commit(dir, 'by other', { 'b.txt': 'y\n' }, { GIT_AUTHOR_NAME: 'Other Person', GIT_AUTHOR_EMAIL: 'other@example.invalid' });
  let r = auditRange(dir, `${base}..HEAD`, { rules });
  assert.deepEqual(kinds(r), ['identity']);
  r = auditRange(dir, `${base}..HEAD`, { rules: {} });
  assert.deepEqual(kinds(r), ['identity'], 'author and committer differ without an expected identity');
  commit(dir, 'ok', { 'c.txt': 'z\n' });
  r = auditRange(dir, `${base}..HEAD`, { rules: {} });
  assert.equal(r.commits[1].violations.length, 0);
});

test('AI attribution trailers are flagged', () => {
  const dir = makeRepo();
  const base = commit(dir, 'base', { 'a.txt': 'x\n' });
  commit(dir, 'feat: thing', { 'b.txt': 'y\n' });
  commit(dir, 'feat: other\n\nCo-Authored-By: Someone <someone@example.invalid>', { 'c.txt': 'z\n' });
  commit(dir, 'docs: note\nGenerated with Claude Code', { 'd.txt': 'w\n' });
  const r = auditRange(dir, `${base}..HEAD`, { rules });
  assert.deepEqual(kinds(r), ['ai-trailer', 'ai-trailer']);
  assert.equal(r.commits[0].violations.length, 0);
});

test('secret-shaped tokens and absolute local paths in added lines are leaks, URLs are not', () => {
  const dir = makeRepo();
  const base = commit(dir, 'base', { 'a.txt': 'x\n' });
  const token = 'ghp_' + 'a'.repeat(36);
  const localPath = ['', 'home', 'alice', '.ssh', 'id_rsa'].join('/');
  commit(dir, 'leak', { 'config.txt': `token = ${token}\npath = "${localPath}"\nsee https://example.com/home/page and /api/home/status\n` });
  const r = auditRange(dir, `${base}..HEAD`, { rules });
  const leaks = r.commits[0].violations.filter(v => v.rule === 'leak');
  assert.deepEqual(leaks.map(v => v.kind).sort(), ['absolute-path', 'github-token']);
  assert.equal(leaks[0].file, 'config.txt');
  assert.ok(leaks.every(v => !v.detail.includes('aaaaaaaaaaaa') && !v.detail.includes('alice')));
  assert.ok(leaks.some(v => v.detail.includes('[redacted:github-token]')));
});

test('parseAddedLines ignores headers and accepts content that starts with plus signs', () => {
  const diff = 'diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -0,0 +1,2 @@\n+alpha\n+++ b/x\n';
  assert.deepEqual(parseAddedLines(diff), [{ file: 'x', text: 'alpha' }, { file: 'x', text: '++ b/x' }]);
});

test('a non-ancestor base and a merge commit both fail the range check', () => {
  const dir = makeRepo();
  const base = commit(dir, 'base', { 'a.txt': 'x\n' });
  const main1 = commit(dir, 'main work', { 'b.txt': 'y\n' });
  git(dir, ['checkout', '-q', '-b', 'side', base]);
  commit(dir, 'side work', { 'c.txt': 'z\n' });
  let r = auditRange(dir, `${main1}..HEAD`, { rules });
  assert.equal(r.fastForward, false);
  assert.equal(r.reason, 'base-not-ancestor');
  assert.equal(r.status, 'FAIL');
  git(dir, ['checkout', '-q', 'main']);
  git(dir, ['merge', '-q', '--no-ff', '-m', 'merge side', 'side']);
  r = auditRange(dir, `${base}..HEAD`, { rules });
  assert.equal(r.fastForward, false);
  assert.equal(r.reason, 'merge-commit-in-range');
  assert.equal(r.merges.length, 1);
  assert.equal(auditRange(dir, `${base}..${base}`, { rules }).status, 'PASS');
});

test('CLI prints a JSON receipt with exit 0, 1 or 2', () => {
  const dir = makeRepo();
  const base = commit(dir, 'base', { 'a.txt': 'x\n' });
  commit(dir, 'two files', { 'b.txt': 'y\n', 'c.txt': 'z\n' });
  const run = (...args) => spawnSync(process.execPath, [MODULE, ...args], { encoding: 'utf8' });
  const ok = run('--repo', dir, '--range', `${base}..${base}`, '--author', AUTHOR);
  assert.equal(ok.status, 0);
  assert.equal(JSON.parse(ok.stdout).status, 'PASS');
  const fail = run('--repo', dir, '--range', `${base}..HEAD`, '--author', AUTHOR);
  assert.equal(fail.status, 1);
  assert.equal(JSON.parse(fail.stdout).commits[0].violations[0].rule, 'max-files');
  const bad = run('--repo', dir, '--range', 'nope..HEAD');
  assert.equal(bad.status, 2);
  assert.equal(JSON.parse(bad.stdout).status, 'ERROR');
  assert.equal(run('--repo', dir).status, 2);
});
