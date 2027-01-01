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
