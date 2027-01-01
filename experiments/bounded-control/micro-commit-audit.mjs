// Read-only micro-commit policy audit for a Git revision range.
// Runs Git queries only; never writes, rewrites, pushes or checks out.
import { execFileSync, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const SCHEMA = 'skill-workshop.micro-commit-audit.v1';
export const DEFAULT_RULES = Object.freeze({ maxFiles: 1, maxAdded: 100, maxChanged: 100 });

export const AI_TRAILER_PATTERNS = Object.freeze([
  /^\s*co-authored-by\s*:/i,
  /^\s*(?:generated|created|written|made)[-\s]+(?:by|with)\b.*\b(?:claude|chatgpt|codex|copilot|gemini|openai|anthropic|ai|assistant)\b/i,
  /^\s*(?:generated-by|ai-assisted)\s*:/i,
  /^\s*(?:🤖|:robot:)/u,
]);

export const LEAK_PATTERNS = Object.freeze([
  { kind: 'private-key', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { kind: 'github-token', re: /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/ },
  { kind: 'api-key', re: /\b(?:sk-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{20,}|xox[abprs]-[A-Za-z0-9-]{10,})\b/ },
  { kind: 'absolute-path', re: /(?:^|[\s"'`(=])(?:\/(?:home|Users|workspace|root)\/[^\s"'`)]*|[A-Za-z]:\\(?:Users|Documents and Settings)\\[^\s"']*)/ },
]);

function git(repo, args) {
  return execFileSync('git', ['-C', repo, '-c', 'core.quotepath=false', '-c', 'color.ui=false', ...args], {
    encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
  });
}

export function parseAddedLines(diffText) {
  const added = [];
  let file = null, inHunk = false;
  for (const line of diffText.split('\n')) {
    if (line.startsWith('diff --git ')) { file = null; inHunk = false; }
    else if (!inHunk && line.startsWith('+++ ')) file = line.slice(4).replace(/^b\//, '');
    else if (line.startsWith('@@')) inHunk = true;
    else if (inHunk && line.startsWith('+')) added.push({ file, text: line.slice(1) });
  }
  return added;
}

export function parseNumstat(text) {
  const files = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    const [a, d, ...rest] = line.split('\t');
    files.push({
      path: rest.join('\t'),
      added: a === '-' ? null : Number(a),
      deleted: d === '-' ? null : Number(d),
      binary: a === '-',
    });
  }
  return files;
}

export function auditCommit(repo, sha, rules = DEFAULT_RULES) {
  const meta = git(repo, ['show', '-s', '--format=%H%x1f%an%x1f%ae%x1f%cn%x1f%ce%x1f%P%x1f%B', sha]);
  const [hash, an, ae, cn, ce, parents, ...body] = meta.split('\x1f');
  const message = body.join('\x1f');
  const numstat = parseNumstat(git(repo, ['show', '--numstat', '--format=', sha]));
  const addedLines = parseAddedLines(git(repo, ['show', '--format=', '--unified=0', '--no-color', '--no-ext-diff', sha]));
  const added = numstat.reduce((sum, f) => sum + (f.added ?? 0), 0);
  const deleted = numstat.reduce((sum, f) => sum + (f.deleted ?? 0), 0);
  const author = `${an} <${ae}>`, committer = `${cn} <${ce}>`;
  const violations = [];
  if (numstat.length > rules.maxFiles) {
    violations.push({ rule: 'max-files', detail: `${numstat.length} files changed, limit ${rules.maxFiles}`, files: numstat.map(f => f.path) });
  }
  if (added > rules.maxAdded) violations.push({ rule: 'max-added', detail: `${added} added lines, limit ${rules.maxAdded}` });
  if (added + deleted > rules.maxChanged) violations.push({ rule: 'max-changed', detail: `${added + deleted} changed lines, limit ${rules.maxChanged}` });
  const identityOk = rules.identity ? author === rules.identity && committer === rules.identity : author === committer;
  if (!identityOk) violations.push({ rule: 'identity', detail: `author ${author}; committer ${committer}` });
  for (const line of message.split('\n')) {
    if (AI_TRAILER_PATTERNS.some(re => re.test(line))) violations.push({ rule: 'ai-trailer', detail: line.trim() });
  }
  for (const { file, text } of addedLines) {
    for (const { kind, re } of LEAK_PATTERNS) {
      const m = re.exec(text);
      if (m) {
        const redacted = `${text.slice(0, m.index)}[redacted:${kind}]${text.slice(m.index + m[0].length)}`;
        violations.push({ rule: 'leak', kind, file, detail: redacted.trim().slice(0, 160) });
      }
    }
  }
  return {
    sha: hash, subject: message.trim().split('\n')[0], parents: parents ? parents.split(' ') : [],
    files: numstat.length, added, deleted, changed: added + deleted, author, committer, violations,
  };
}

export function auditRange(repo, range, options = {}) {
  const rules = { ...DEFAULT_RULES, ...options.rules };
  if (typeof range !== 'string' || !range.includes('..') || range.includes('...')) throw new Error('range must be BASE..HEAD');
  const [baseRef, headRef = 'HEAD'] = range.split('..');
  if (!baseRef) throw new Error('range needs a base revision');
  const base = git(repo, ['rev-parse', '--verify', `${baseRef}^{commit}`]).trim();
  const head = git(repo, ['rev-parse', '--verify', `${headRef || 'HEAD'}^{commit}`]).trim();
  const ancestor = spawnSync('git', ['-C', repo, 'merge-base', '--is-ancestor', base, head]).status === 0;
  const merges = ancestor ? git(repo, ['rev-list', '--merges', `${base}..${head}`]).trim().split('\n').filter(Boolean) : [];
  const shas = ancestor && merges.length === 0 ? git(repo, ['rev-list', '--reverse', `${base}..${head}`]).trim().split('\n').filter(Boolean) : [];
  const fastForward = ancestor && merges.length === 0;
  const commits = fastForward ? shas.map(sha => auditCommit(repo, sha, rules)) : [];
  const failed = commits.filter(c => c.violations.length).length;
  const receipt = {
    schema: SCHEMA, range, base, head, rules: { ...rules, identity: rules.identity ?? null }, fastForward, merges, commits,
    summary: { commits: commits.length, passed: commits.length - failed, failed, violations: commits.reduce((s, c) => s + c.violations.length, 0) },
    status: fastForward && failed === 0 ? 'PASS' : 'FAIL',
  };
  if (!ancestor) receipt.reason = 'base-not-ancestor';
  else if (merges.length) receipt.reason = 'merge-commit-in-range';
  return receipt;
}

export function parseArgs(argv) {
  const args = { repo: '.', range: null, author: null, maxFiles: DEFAULT_RULES.maxFiles, maxAdded: DEFAULT_RULES.maxAdded, maxChanged: DEFAULT_RULES.maxChanged };
  const need = (i, flag) => { if (i + 1 >= argv.length) throw new Error(`missing value for ${flag}`); return argv[i + 1]; };
  const num = (v, flag) => { const n = Number(v); if (!Number.isInteger(n) || n < 0) throw new Error(`invalid ${flag}: ${v}`); return n; };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--repo') args.repo = need(i++, a);
    else if (a === '--range') args.range = need(i++, a);
    else if (a === '--author') args.author = need(i++, a);
    else if (a === '--max-files') args.maxFiles = num(need(i++, a), a);
    else if (a === '--max-added') args.maxAdded = num(need(i++, a), a);
    else if (a === '--max-changed') args.maxChanged = num(need(i++, a), a);
    else throw new Error(`unknown argument: ${a}`);
  }
  if (!args.range) throw new Error('--range BASE..HEAD is required');
  return args;
}

function main(argv) {
  try {
    const args = parseArgs(argv);
    const receipt = auditRange(args.repo, args.range, { rules: { maxFiles: args.maxFiles, maxAdded: args.maxAdded, maxChanged: args.maxChanged, identity: args.author } });
    console.log(JSON.stringify(receipt, null, 2));
    return receipt.status === 'PASS' ? 0 : 1;
  } catch (error) {
    console.log(JSON.stringify({ schema: SCHEMA, status: 'ERROR', error: String(error.message || error) }, null, 2));
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2));
