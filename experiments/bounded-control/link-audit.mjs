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
