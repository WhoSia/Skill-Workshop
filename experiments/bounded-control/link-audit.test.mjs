import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { auditLinks, extractLinks, stripCode } from './link-audit.mjs';

const MODULE = fileURLToPath(new URL('./link-audit.mjs', import.meta.url));

function vault(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sw-la-'));
  for (const [name, content] of Object.entries(files)) {
    const p = path.join(dir, name);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, content);
  }
  return dir;
}

test('clean vault with mutual links passes with no findings', () => {
  const root = vault({ 'a.md': '[[b]] and [c](c.md)\n', 'b.md': '[[a]]\n', 'c.md': '[[a]]\n' });
  const r = auditLinks(root);
  assert.equal(r.status, 'PASS');
  assert.deepEqual(r.summary, { errors: 0, warnings: 0 });
  assert.deepEqual(r.links, { wiki: 3, markdown: 1, resolved: 4, broken: 0, ambiguous: 0 });
  assert.equal(r.files, 3);
});

test('broken wiki links, missing files, root escapes are errors; web and anchor links are ignored', () => {
  const root = vault({ 'a.md': '[[missing]] [x](nope.md) [out](../../outside.md) [web](https://example.com/x) [top](#section)\n' });
  const r = auditLinks(root);
  assert.equal(r.status, 'FAIL');
  assert.deepEqual(r.broken.map(b => b.target).sort(), ['../../outside.md', 'missing', 'nope.md']);
  assert.equal(r.links.wiki, 1);
  assert.equal(r.links.markdown, 2);
});

test('a wiki name matching several files is ambiguous and lists candidates', () => {
  const root = vault({ 'a.md': '[[x]]\n', 'd/x.md': '[[a]]\n', 'e/x.md': '[[a]]\n' });
  const r = auditLinks(root);
  assert.equal(r.status, 'FAIL');
  assert.equal(r.ambiguous.length, 1);
  assert.deepEqual(r.ambiguous[0].candidates, ['d/x.md', 'e/x.md']);
  assert.deepEqual(r.orphans, ['d/x.md', 'e/x.md']);
});

test('orphans and one-way links are warnings that only fail under strict', () => {
  const root = vault({ 'a.md': '[[b]]\n', 'b.md': 'plain text\n', 'lonely.md': 'no links\n' });
  const r = auditLinks(root);
  assert.equal(r.status, 'PASS');
  assert.deepEqual(r.orphans, ['a.md', 'lonely.md']);
  assert.deepEqual(r.oneWay, [{ from: 'a.md', to: 'b.md' }]);
  assert.equal(r.summary.warnings, 3);
  assert.equal(auditLinks(root, { strict: true }).status, 'FAIL');
});

test('pages over the word limit are reported as oversized', () => {
  const root = vault({ 'long.md': Array(12).fill('word').join(' ') + '\n' });
  const r = auditLinks(root, { maxWords: 10 });
  assert.deepEqual(r.oversized, [{ path: 'long.md', words: 12, limit: 10 }]);
  assert.equal(r.status, 'PASS');
  assert.equal(auditLinks(root, { maxWords: 10, strict: true }).status, 'FAIL');
});

test('links inside fenced blocks and inline code are ignored', () => {
  const root = vault({ 'a.md': '```\n[[missing]]\n[x](nope.md)\n```\ninline `[[ghost]]` text [[b]]\n', 'b.md': '[[a]]\n' });
  const r = auditLinks(root);
  assert.equal(r.status, 'PASS');
  assert.deepEqual(r.links, { wiki: 2, markdown: 0, resolved: 2, broken: 0, ambiguous: 0 });
});
