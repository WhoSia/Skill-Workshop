// Deterministic Markdown knowledge-base link audit: broken links, ambiguous wiki targets,
// orphan pages, one-way backlinks and oversized pages. Read-only; no network access.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const SCHEMA = 'skill-workshop.link-audit.v1';
export const DEFAULTS = Object.freeze({ maxWords: 1200 });
const SKIP_DIRS = new Set(['node_modules']);

function walk(root, rel = '', out = { files: [], markdown: [] }) {
  for (const entry of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
    const child = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (entry.name.startsWith('.') || SKIP_DIRS.has(entry.name)) continue;
      walk(root, child, out);
    } else if (entry.isFile()) {
      out.files.push(child);
      if (entry.name.toLowerCase().endsWith('.md')) out.markdown.push(child);
    }
  }
  out.files.sort();
  out.markdown.sort();
  return out;
}

export function stripCode(text) {
  let fenced = false;
  return text.split('\n').map(line => {
    if (/^\s*(```|~~~)/.test(line)) { fenced = !fenced; return ''; }
    return fenced ? '' : line.replace(/`[^`]*`/g, '');
  }).join('\n');
}

export function extractLinks(text) {
  const clean = stripCode(text);
  const wiki = [], markdown = [];
  for (const m of clean.matchAll(/!?\[\[([^\[\]\n]+)\]\]/g)) {
    const target = m[1].split('|')[0].split('#')[0].trim();
    if (target) wiki.push({ raw: m[0], target });
  }
  for (const m of clean.matchAll(/!?\[[^\]\n]*\]\(([^)\n]+)\)/g)) {
    let target = m[1].trim();
    if (target.startsWith('<')) target = target.slice(1, target.indexOf('>') >= 0 ? target.indexOf('>') : undefined).trim();
    else target = target.split(/\s+/)[0];
    if (!target || /^(?:[a-zA-Z][a-zA-Z0-9+.-]*:|\/\/|#)/.test(target)) continue;
    try { target = decodeURIComponent(target); } catch { /* keep the raw target */ }
    target = target.split('#')[0].split('?')[0];
    if (target) markdown.push({ raw: m[0], target });
  }
  return { wiki, markdown };
}

export function auditLinks(root, options = {}) {
  const maxWords = options.maxWords ?? DEFAULTS.maxWords;
  const strict = Boolean(options.strict);
  const { files, markdown } = walk(root);
  const all = new Set(files);
  const byName = new Map();
  for (const file of files) {
    const base = file.slice(file.lastIndexOf('/') + 1);
    for (const key of new Set([base, base.replace(/\.md$/i, '')])) {
      if (!byName.has(key)) byName.set(key, []);
      byName.get(key).push(file);
    }
  }
  const resolveWiki = (name) => [...new Set(name.includes('/')
    ? files.filter(f => f === name || f === `${name}.md` || f.endsWith(`/${name}`) || f.endsWith(`/${name}.md`))
    : (byName.get(name) ?? []))];
  const resolveMarkdown = (from, target) => {
    const dir = from.includes('/') ? from.slice(0, from.lastIndexOf('/')) : '';
    const joined = path.posix.normalize((dir ? `${dir}/` : '') + target);
    if (joined === '..' || joined.startsWith('../')) return null;
    if (all.has(joined)) return joined;
    const prefix = joined.endsWith('/') ? joined : `${joined}/`;
    return files.some(f => f.startsWith(prefix)) ? joined : null;
  };

  const linksFrom = new Map(markdown.map(f => [f, new Set()]));
  const texts = new Map();
  const broken = [], ambiguous = [];
  let wikiCount = 0, markdownCount = 0, resolvedCount = 0;
  for (const file of markdown) {
    const text = fs.readFileSync(path.join(root, file), 'utf8');
    texts.set(file, text);
    const { wiki, markdown: md } = extractLinks(text);
    wikiCount += wiki.length;
    markdownCount += md.length;
    for (const link of wiki) {
      const hits = resolveWiki(link.target);
      if (hits.length === 1) { linksFrom.get(file).add(hits[0]); resolvedCount++; }
      else if (hits.length === 0) broken.push({ from: file, raw: link.raw, target: link.target });
      else ambiguous.push({ from: file, raw: link.raw, target: link.target, candidates: hits });
    }
    for (const link of md) {
      const hit = resolveMarkdown(file, link.target);
      if (hit) { linksFrom.get(file).add(hit); resolvedCount++; }
      else broken.push({ from: file, raw: link.raw, target: link.target });
    }
  }

  const inbound = new Map(markdown.map(f => [f, new Set()]));
  for (const [from, targets] of linksFrom) for (const to of targets) if (to !== from && inbound.has(to)) inbound.get(to).add(from);
  const orphans = markdown.filter(f => inbound.get(f).size === 0);

  const oneWay = [];
  for (const [from, targets] of linksFrom) for (const to of targets) {
    if (to === from || !linksFrom.has(to)) continue;
    if (!linksFrom.get(to).has(from)) oneWay.push({ from, to });
  }
  oneWay.sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to));

  const oversized = [];
  for (const file of markdown) {
    const words = texts.get(file).split(/\s+/).filter(Boolean).length;
    if (words > maxWords) oversized.push({ path: file, words, limit: maxWords });
  }

  const errors = broken.length + ambiguous.length;
  const warnings = orphans.length + oneWay.length + oversized.length;
  return {
    schema: SCHEMA, root, maxWords, strict, files: markdown.length,
    links: { wiki: wikiCount, markdown: markdownCount, resolved: resolvedCount, broken: broken.length, ambiguous: ambiguous.length },
    broken, ambiguous, orphans, oneWay, oversized, summary: { errors, warnings },
    status: errors === 0 && !(strict && warnings > 0) ? 'PASS' : 'FAIL',
  };
}

export function parseArgs(argv) {
  const args = { root: '.', maxWords: DEFAULTS.maxWords, strict: false };
  const need = (i, flag) => { if (i + 1 >= argv.length) throw new Error(`missing value for ${flag}`); return argv[i + 1]; };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--root') args.root = need(i++, a);
    else if (a === '--max-words') { const n = Number(need(i++, a)); if (!Number.isInteger(n) || n < 1) throw new Error(`invalid --max-words: ${argv[i]}`); args.maxWords = n; }
    else if (a === '--strict') args.strict = true;
    else throw new Error(`unknown argument: ${a}`);
  }
  return args;
}

function main(argv) {
  try {
    const args = parseArgs(argv);
    const report = auditLinks(args.root, { maxWords: args.maxWords, strict: args.strict });
    console.log(JSON.stringify(report, null, 2));
    return report.status === 'PASS' ? 0 : 1;
  } catch (error) {
    console.log(JSON.stringify({ schema: SCHEMA, status: 'ERROR', error: String(error.message || error) }, null, 2));
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2));
