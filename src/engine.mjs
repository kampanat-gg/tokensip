/**
 * tokensip — 4-Level Semantic Context Engine (Zero-Dependency)
 * L0: 1-line index stub (~15-20 tok)
 * L1: Zero-extract semantic pack (`<!-- tokensip:pack -->` / `<!-- bk:pack -->` or auto-pack)
 * L2: Partial `#section` extract with exact line ranges
 * L3: Full verbatim lossless `.md` source
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  analyzeCodeFile,
  formatCodeL0,
  formatCodeL1,
  formatCodeL2,
  isCodeFile,
} from './code-parser.mjs';

export const PACKAGE_VERSION = JSON.parse(
  fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')
).version;

export const DEPRECATED_STATUSES = new Set(['deprecated', 'superseded', 'archived']);
export const DEFAULT_ROLLUP_THRESHOLD = 80;
const SKIP_DIRS = new Set([
  'node_modules', 'dist', 'build', 'coverage', '.git', '.tokensip',
  '.next', '.nuxt', 'target', 'vendor', 'venv', '.venv', '__pycache__',
  'out', 'tmp', '.turbo', '.cache', '.svelte-kit',
]);
const SKIP_FILES = new Set(['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lockb']);
const MINIFIED_FILE_RE = /\.(?:min|bundle)\.(?:js|mjs|cjs|css)$/i;
const LINE_RANGE_RE = /^L?(\d+)(?:\s*-\s*L?(\d+))?$/i;
const MAX_CORPUS_BYTES = 512 * 1024;

function compileIgnorePattern(rawLine) {
  let pat = rawLine.trim();
  if (!pat || pat.startsWith('#') || pat.startsWith('!')) return null;
  const dirOnly = pat.endsWith('/');
  if (dirOnly) pat = pat.slice(0, -1);
  const anchored = pat.startsWith('/');
  if (anchored) pat = pat.slice(1);
  if (!pat) return null;
  const hasSlash = pat.includes('/');
  let reStr = '';
  for (let i = 0; i < pat.length; i++) {
    const ch = pat[i];
    if (ch === '*') {
      if (pat[i + 1] === '*') {
        reStr += '.*';
        i += 1;
        if (pat[i + 1] === '/') { reStr += '?'; i += 1; }
      } else {
        reStr += '[^/]*';
      }
    } else if (ch === '?') {
      reStr += '[^/]';
    } else if (/[.+^${}()|[\]\\]/.test(ch)) {
      reStr += `\\${ch}`;
    } else {
      reStr += ch;
    }
  }
  const fullRe = (anchored || hasSlash) ? new RegExp(`^${reStr}(?:/.*)?$`) : new RegExp(`(?:^|/)${reStr}(?:/.*)?$`);
  return { re: fullRe, dirOnly };
}

export function loadIgnoreMatcher(rootDir) {
  const rules = [];
  for (const name of ['.gitignore', '.tokensipignore']) {
    const p = path.join(rootDir, name);
    if (!fs.existsSync(p)) continue;
    try {
      const content = fs.readFileSync(p, 'utf8');
      for (const ln of content.split(/\r?\n/)) {
        const compiled = compileIgnorePattern(ln);
        if (compiled) rules.push(compiled);
      }
    } catch { /* ignore unreadable ignore file */ }
  }
  if (!rules.length) return () => false;
  return (relPath, isDir = false) => {
    const norm = String(relPath || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    if (!norm) return false;
    return rules.some((r) => (!r.dirOnly || isDir) && r.re.test(norm));
  };
}

export function extractLineRange(item, query) {
  const m = String(query || '').trim().match(LINE_RANGE_RE);
  if (!m) return null;
  const lines = String(item.content || '').split(/\r?\n/);
  const total = Math.max(1, lines.length);
  let a = Number.parseInt(m[1], 10);
  let b = m[2] ? Number.parseInt(m[2], 10) : a;
  if (a > b) [a, b] = [b, a];
  const start = Math.max(1, Math.min(total, a));
  const end = Math.max(start, Math.min(total, b));
  return `=== ${item.path} (L${start}-L${end}) ===\n${lines.slice(start - 1, end).join('\n')}`;
}

export function assertInsideRoot(rootDir, candidatePath) {
  const rootAbs = path.resolve(rootDir);
  const targetAbs = path.resolve(rootAbs, String(candidatePath || '.'));
  if (targetAbs !== rootAbs && !targetAbs.startsWith(rootAbs + path.sep)) {
    throw new Error(`Path escapes workspace root: ${candidatePath}`);
  }
  return targetAbs;
}
const DOMAIN_ID_RE = /\b(?:BR|AC|AT|REQ|ADR|RFC|FE|BE|DB|SEC|QA|OPS|SP)-[A-Z0-9-]+\b/g;
const DIAGRAM_TYPE_RE = /^\s*(flowchart|graph|sequenceDiagram|erDiagram|stateDiagram-v2|stateDiagram|classDiagram|xychart-beta)\b/i;

export function estimateTokens(text) {
  return Math.max(0, Math.ceil(String(text || '').length / 4));
}

export function parseFrontmatter(content) {
  const meta = {};
  const match = String(content || '').match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!match) return { meta, body: String(content || '') };
  for (const ln of match[1].split(/\r?\n/)) {
    const kv = ln.match(/^([a-zA-Z0-9_-]+):\s*(.*)$/);
    if (!kv) continue;
    const key = kv[1].trim().toLowerCase();
    const val = kv[2].trim().replace(/^["']|["']$/g, '');
    if (val && !val.startsWith('[') && !val.startsWith('|')) meta[key] = val;
  }
  return { meta, body: content.slice(match[0].length) };
}

export function extractPackBlock(content) {
  const m = String(content || '').match(/(?:^|\r?\n)<!--\s*(?:tokensip|bk):pack\b\s*([\s\S]*?)-->/i);
  return m ? m[1].trim() : '';
}

function extractHeadings(content) {
  const lines = String(content || '').split(/\r?\n/);
  const headings = [];
  let inFence = false;
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (/^\s*```/.test(ln)) { inFence = !inFence; continue; }
    if (inFence) continue;
    const m = ln.match(/^(#{1,4})\s+(.+)$/);
    if (!m) continue;
    const text = m[2].replace(/[`*_~]/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim();
    headings.push({ level: m[1].length, text, line: i + 1 });
  }
  return headings;
}

function extractSummary(body, meta) {
  if (meta.summary) return meta.summary.slice(0, 140);
  const lines = String(body || '').split(/\r?\n/);
  let inFence = false;
  let inComment = false;
  for (const raw of lines) {
    const ln = raw.trim();
    if (inComment) { if (ln.includes('-->')) inComment = false; continue; }
    if (ln.startsWith('<!--')) { if (!ln.includes('-->')) inComment = true; continue; }
    if (/^```/.test(ln)) { inFence = !inFence; continue; }
    if (inFence || !ln || /^(?:#|>|---|===|\|)/.test(ln)) continue;
    const cleaned = ln
      .replace(/^[-*]\s+(?:\[[xX\s]\]\s+)?/, '')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/[`*_]/g, '')
      .trim();
    if (cleaned.length >= 6) return cleaned.slice(0, 140);
  }
  return '';
}

export function analyzeDoc(fullPath, relPath) {
  const content = fs.readFileSync(fullPath, 'utf8');
  const { meta, body } = parseFrontmatter(content);
  const headings = extractHeadings(content);
  const h1 = headings.find((h) => h.level === 1);
  const title = h1 ? h1.text : path.basename(relPath, '.md');
  const h2s = headings.filter((h) => h.level === 2).map((h) => h.text).slice(0, 8);
  const status = (meta.status || 'active').toLowerCase();
  const owner = meta.owner || '-';
  const lastVerified = meta.last_verified || '-';
  const pack = extractPackBlock(content);
  const summary = extractSummary(body, meta);

  let inFence = false;
  let inMermaid = false;
  let mermaidCount = 0;
  const mermaidTypes = new Set();
  let done = 0;
  let total = 0;
  for (const ln of content.split(/\r?\n/)) {
    if (/^\s*```mermaid\b/i.test(ln)) {
      if (!inFence) { mermaidCount += 1; inMermaid = true; }
      inFence = true;
      continue;
    }
    if (/^\s*```/.test(ln)) { inFence = !inFence; inMermaid = false; continue; }
    if (inMermaid) {
      const dm = ln.match(DIAGRAM_TYPE_RE);
      if (dm) mermaidTypes.add(dm[1]);
      continue;
    }
    if (inFence) continue;
    if (/^\s*[-*]\s+\[[xX]\]\s+/.test(ln)) { done += 1; total += 1; }
    else if (/^\s*[-*]\s+\[\s\]\s+/.test(ln)) { total += 1; }
  }

  return {
    kind: 'doc',
    id: path.basename(relPath, '.md'),
    path: relPath.replace(/\\/g, '/'),
    title,
    status,
    owner,
    lastVerified,
    summary,
    pack,
    headings,
    h2s,
    ids: [...new Set(body.match(DOMAIN_ID_RE) || [])].slice(0, 12),
    mermaidCount,
    mermaidTypes: [...mermaidTypes],
    checks: { done, total },
    estFullTok: estimateTokens(content),
    content,
  };
}

function walkFiles(rootDir, curDir, opts, out = []) {
  const { includeTemplates = false, scope = 'docs', isIgnored = () => false } = opts;
  if (!fs.existsSync(curDir)) return out;
  for (const entry of fs.readdirSync(curDir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(curDir, entry.name);
    const rel = path.relative(rootDir, full).replace(/\\/g, '/');
    if (/(?:^|\/)viewer(?:\/|$)/i.test(rel)) continue;
    if (isIgnored(rel, entry.isDirectory())) continue;
    if (entry.isDirectory()) {
      walkFiles(rootDir, full, opts, out);
      continue;
    }
    if (!entry.isFile() || SKIP_FILES.has(entry.name) || MINIFIED_FILE_RE.test(entry.name)) continue;
    const isMd = /\.md$/i.test(entry.name);
    const isCode = isCodeFile(entry.name);
    if (isMd && (scope === 'docs' || scope === 'all')) {
      if (!includeTemplates && /^TEMPLATE-/i.test(entry.name)) continue;
      out.push({ full, rel, kind: 'doc' });
    } else if (isCode && (scope === 'code' || scope === 'all')) {
      if (fs.statSync(full).size > MAX_CORPUS_BYTES) continue;
      out.push({ full, rel, kind: 'code' });
    }
  }
  return out;
}

export function loadDocs(rootDir, { dir = 'docs', includeDeprecated = false, includeTemplates = false } = {}) {
  return loadCorpus(rootDir, { dir, scope: 'docs', includeDeprecated, includeTemplates });
}

export function loadCorpus(rootDir, { dir = '.', scope = 'all', includeDeprecated = false, includeTemplates = false } = {}) {
  const base = assertInsideRoot(rootDir, dir);
  const isIgnored = loadIgnoreMatcher(rootDir);
  const files = walkFiles(rootDir, base, { includeTemplates, scope, isIgnored }).sort((a, b) => a.rel.localeCompare(b.rel));
  const allDocs = files.map((f) => (f.kind === 'code' ? analyzeCodeFile(f.full, f.rel) : analyzeDoc(f.full, f.rel)));
  const skippedDeprecated = allDocs.filter((d) => d.kind === 'doc' && DEPRECATED_STATUSES.has(d.status)).length;
  const activeDocs = includeDeprecated ? allDocs : allDocs.filter((d) => d.kind !== 'doc' || !DEPRECATED_STATUSES.has(d.status));
  const totalFullTok = activeDocs.reduce((acc, d) => acc + d.estFullTok, 0);
  return { allDocs, activeDocs, skippedDeprecated, totalFullTok };
}

export function formatItemL0(item) {
  return item.kind === 'code' ? formatCodeL0(item) : formatL0(item);
}

export function formatItemL1(item) {
  return item.kind === 'code' ? formatCodeL1(item) : formatL1(item);
}

export function formatItemL2(item, sectionOrSymbol = '') {
  const rangeSlice = extractLineRange(item, sectionOrSymbol);
  if (rangeSlice !== null) return rangeSlice;
  return item.kind === 'code' ? formatCodeL2(item, sectionOrSymbol) : formatL2(item, sectionOrSymbol);
}

export function formatDirectoryRollup(items, { depth = 2 } = {}) {
  const buckets = new Map();
  for (const item of items) {
    const dirPart = path.dirname(item.path).replace(/\\/g, '/');
    const key = dirPart === '.' ? '(root)' : dirPart.split('/').slice(0, depth).join('/');
    let b = buckets.get(key);
    if (!b) {
      b = { dir: key, files: 0, tok: 0, langs: new Set() };
      buckets.set(key, b);
    }
    b.files += 1;
    b.tok += item.estFullTok || 0;
    b.langs.add(item.kind === 'code' ? (item.lang || 'code') : 'md');
  }
  const rows = [...buckets.values()]
    .sort((a, b) => a.dir.localeCompare(b.dir))
    .map((b) => `${b.dir} | ${b.files} file${b.files === 1 ? '' : 's'} | ~${b.tok.toLocaleString()} tok | ${[...b.langs].sort().join(', ')}`);
  rows.push('', `(Rollup for ${items.length} files — zoom in with dir="<folder>" or search with sip_search(query))`);
  return rows.join('\n');
}

export function formatIndexOutput(activeDocs, { maxFiles = DEFAULT_ROLLUP_THRESHOLD, flat = false } = {}) {
  if (!flat && activeDocs.length > maxFiles) {
    return { rolledUp: true, text: formatDirectoryRollup(activeDocs) };
  }
  return { rolledUp: false, text: activeDocs.map(formatItemL0).join('\n') };
}

function clip(text, max = 64) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

export function formatL0(doc) {
  const brief = doc.pack ? clip(doc.pack.split(/\r?\n/)[0], 64) : clip(doc.summary || doc.title, 64);
  const extras = [];
  if (doc.mermaidCount > 0) extras.push(`mmd:${doc.mermaidCount}`);
  if (doc.checks.total > 0) extras.push(`chk:${doc.checks.done}/${doc.checks.total}`);
  const tail = extras.length ? ` [${extras.join(',')}]` : '';
  return `${doc.id} | ${doc.status} | owner:${doc.owner} | ${brief}${tail} | ->${doc.path}`;
}

export function formatL1(doc) {
  const lines = [`[${doc.title} | ${doc.status} | owner:${doc.owner} | ${doc.lastVerified}]`];
  if (doc.pack) {
    lines.push(doc.pack);
  } else {
    if (doc.summary) lines.push(`SUMMARY: ${doc.summary}`);
    if (doc.h2s.length) lines.push(`SECTIONS: ${doc.h2s.join(' | ')}`);
    if (doc.ids.length) lines.push(`IDS: ${doc.ids.join(', ')}`);
    if (doc.mermaidCount > 0) {
      lines.push(`MERMAID: ${doc.mermaidCount}${doc.mermaidTypes.length ? ` (${doc.mermaidTypes.join(',')})` : ''}`);
    }
    if (doc.checks.total > 0) lines.push(`CHECKS: ${doc.checks.done}/${doc.checks.total}`);
  }
  lines.push(`FULL: ${doc.path} (~${doc.estFullTok} tok)`);
  return lines.join('\n');
}

export function formatL2(doc, sectionQuery = '') {
  const lines = doc.content.split(/\r?\n/);
  if (!sectionQuery) {
    return [`=== ${doc.path} (TOC · ${doc.headings.length} headings) ===`, ...doc.headings.map((h) => `${'  '.repeat(h.level - 1)}- L${h.line}: ${h.text}`)].join('\n');
  }
  const q = sectionQuery.toLowerCase();
  const idx = doc.headings.findIndex((h) => h.text.toLowerCase().includes(q));
  if (idx === -1) {
    return `=== ${doc.path} #${sectionQuery} (NOT FOUND) ===\nAvailable:\n${doc.headings.map((h) => `- L${h.line}: ${h.text}`).join('\n')}`;
  }
  const hit = doc.headings[idx];
  const next = doc.headings.slice(idx + 1).find((h) => h.level <= hit.level);
  const endLine = next ? next.line - 1 : lines.length;
  return `=== ${doc.path} #${hit.text} (L${hit.line}-L${endLine}) ===\n${lines.slice(hit.line - 1, endLine).join('\n').trimEnd()}`;
}

export function resolveDoc(rootDir, allDocs, target) {
  const norm = String(target || '').replace(/\\/g, '/').replace(/^\.\//, '');
  let abs;
  try {
    abs = assertInsideRoot(rootDir, norm);
  } catch {
    return null;
  }
  const found = allDocs.find((d) => d.path === norm || path.resolve(rootDir, d.path) === abs || d.id === norm);
  if (found) return found;
  if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
    const rel = path.relative(rootDir, abs).replace(/\\/g, '/');
    return isCodeFile(abs) ? analyzeCodeFile(abs, rel) : analyzeDoc(abs, rel);
  }
  return null;
}

export const resolveItem = resolveDoc;

export function resolveTargetFast(rootDir, target, { docsDir = '.', includeDeprecated = true } = {}) {
  const norm = String(target || '').replace(/\\/g, '/').replace(/^\.\//, '');
  const abs = assertInsideRoot(rootDir, norm);
  if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
    const rel = path.relative(rootDir, abs).replace(/\\/g, '/');
    return isCodeFile(abs) ? analyzeCodeFile(abs, rel) : analyzeDoc(abs, rel);
  }
  const { allDocs } = loadCorpus(rootDir, { dir: docsDir, scope: 'all', includeDeprecated });
  return resolveItem(rootDir, allDocs, target);
}

function tokenize(text) {
  const lower = String(text || '').toLowerCase();
  const tokens = [];
  if (typeof Intl !== 'undefined' && Intl.Segmenter) {
    const seg = new Intl.Segmenter('und', { granularity: 'word' });
    for (const part of seg.segment(lower)) {
      if (part.isWordLike && part.segment.trim().length > 0) tokens.push(part.segment);
    }
  } else {
    for (const m of lower.matchAll(/[\p{L}\p{N}_-]+/gu)) tokens.push(m[0]);
  }
  for (const idm of lower.matchAll(/(?:br|ac|at|req|adr|rfc|fe|be|db|sec|qa|ops|sp)-[a-z0-9-]+/g)) tokens.push(idm[0]);
  return tokens;
}

export function bm25Search(docs, query, topN = 5) {
  const qTokens = [...new Set(tokenize(query))];
  if (!qTokens.length || !docs.length) return [];
  const docStats = docs.map((doc) => {
    const bodyT = tokenize(doc.content);
    const extra = doc.kind === 'code'
      ? `${doc.path} ${(doc.symbols || []).map((s) => s.name).join(' ')} ${(doc.imports || []).join(' ')}`
      : `${doc.id} ${doc.title} ${(doc.h2s || []).join(' ')} ${doc.pack || ''} ${(doc.ids || []).join(' ')}`;
    const boostT = tokenize(extra);
    const tf = new Map();
    for (const t of bodyT) tf.set(t, (tf.get(t) || 0) + 1);
    for (const t of boostT) tf.set(t, (tf.get(t) || 0) + 2);
    return { doc, tf, dl: bodyT.length + boostT.length * 2 };
  });
  const N = docStats.length;
  const avgdl = docStats.reduce((sum, d) => sum + d.dl, 0) / Math.max(1, N);
  const k1 = 1.5;
  const b = 0.75;
  const df = new Map(qTokens.map((qt) => [qt, docStats.filter((d) => d.tf.has(qt)).length]));
  const scored = [];
  for (const ds of docStats) {
    let score = 0;
    for (const qt of qTokens) {
      const f = ds.tf.get(qt) || 0;
      if (!f) continue;
      const n = df.get(qt) || 0;
      const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
      score += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + b * (ds.dl / Math.max(1, avgdl)))));
    }
    if (score > 0) scored.push({ doc: ds.doc, score: Number(score.toFixed(3)) });
  }
  scored.sort((a, b2) => b2.score - a.score || a.doc.path.localeCompare(b2.doc.path));
  return scored.slice(0, Math.max(1, topN));
}
