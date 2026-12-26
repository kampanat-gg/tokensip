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
const VIEWER_PATH_RE = /^(?:(?:docs|tools)\/)?viewer(?:\/|$)/i;
const LINE_RANGE_RE = /^L?(\d+)(?:\s*-\s*L?(\d+))?$/i;
const MAX_CORPUS_BYTES = 512 * 1024;
const WORD_SEGMENTER = (typeof Intl !== 'undefined' && Intl.Segmenter)
  ? new Intl.Segmenter('und', { granularity: 'word' })
  : null;

function stripTrailingUnescapedSpaces(line) {
  let end = line.length;
  while (end > 0 && line[end - 1] === ' ') {
    let bs = 0;
    let j = end - 2;
    while (j >= 0 && line[j] === '\\') { bs += 1; j -= 1; }
    if (bs % 2 === 1) break;
    end -= 1;
  }
  return line.slice(0, end);
}

function parseCharClass(pat, startIdx) {
  let i = startIdx + 1;
  let negate = false;
  if (i < pat.length && (pat[i] === '!' || pat[i] === '^')) { negate = true; i += 1; }
  const items = [];
  let first = true;
  while (i < pat.length) {
    let ch = pat[i];
    if (ch === ']' && !first) {
      return { token: { t: 'cls', negate, items }, nextIdx: i };
    }
    first = false;
    if (ch === '\\' && i + 1 < pat.length) {
      ch = pat[i + 1];
      i += 1;
    }
    if (i + 2 < pat.length && pat[i + 1] === '-' && pat[i + 2] !== ']') {
      let endCh = pat[i + 2];
      let step = 2;
      if (endCh === '\\' && i + 3 < pat.length) {
        endCh = pat[i + 3];
        step = 3;
      }
      items.push({ from: ch, to: endCh });
      i += step + 1;
    } else {
      items.push({ ch });
      i += 1;
    }
  }
  return null;
}

function tokenizeGlob(pat) {
  const tokens = [];
  for (let i = 0; i < pat.length; i++) {
    const ch = pat[i];
    if (ch === '\\' && i + 1 < pat.length) {
      tokens.push({ t: 'lit', ch: pat[i + 1] });
      i += 1;
    } else if (ch === '*') {
      if (pat[i + 1] === '*') {
        let j = i + 1;
        while (pat[j + 1] === '*') j += 1;
        i = j;
        if (pat[i + 1] === '/') {
          i += 1;
          const prev = tokens[tokens.length - 1];
          if (!prev || prev.t !== 'dstar_slash') tokens.push({ t: 'dstar_slash' });
        } else {
          const prev = tokens[tokens.length - 1];
          if (!prev || prev.t !== 'dstar') tokens.push({ t: 'dstar' });
        }
      } else {
        const prev = tokens[tokens.length - 1];
        if (!prev || prev.t !== 'star') tokens.push({ t: 'star' });
      }
    } else if (ch === '?') {
      tokens.push({ t: 'quest' });
    } else if (ch === '[') {
      const parsed = parseCharClass(pat, i);
      if (parsed) {
        tokens.push(parsed.token);
        i = parsed.nextIdx;
      } else {
        tokens.push({ t: 'lit', ch: '[' });
      }
    } else {
      tokens.push({ t: 'lit', ch });
    }
  }
  return tokens;
}

function matchCharClass(tok, ch) {
  if (ch === '/') return false;
  let hit = false;
  for (const it of tok.items) {
    if (it.ch !== undefined ? ch === it.ch : (ch >= it.from && ch <= it.to)) {
      hit = true;
      break;
    }
  }
  return tok.negate ? !hit : hit;
}

function matchGlobTokens(tokens, text) {
  const n = text.length;
  let cur = new Uint8Array(n + 1);
  cur[0] = 1;
  for (const tok of tokens) {
    const next = new Uint8Array(n + 1);
    if (tok.t === 'dstar_slash') {
      let seen = false;
      for (let j = 0; j <= n; j++) {
        if (cur[j]) { next[j] = 1; seen = true; }
        if (seen && j > 0 && text[j - 1] === '/') next[j] = 1;
      }
    } else if (tok.t === 'dstar') {
      let seen = false;
      for (let j = 0; j <= n; j++) {
        if (cur[j]) seen = true;
        if (seen) next[j] = 1;
      }
    } else if (tok.t === 'star') {
      for (let j = 0; j <= n; j++) {
        if (cur[j]) next[j] = 1;
        else if (j > 0 && next[j - 1] && text[j - 1] !== '/') next[j] = 1;
      }
    } else if (tok.t === 'quest') {
      for (let j = 0; j < n; j++) {
        if (cur[j] && text[j] !== '/') next[j + 1] = 1;
      }
    } else if (tok.t === 'cls') {
      for (let j = 0; j < n; j++) {
        if (cur[j] && matchCharClass(tok, text[j])) next[j + 1] = 1;
      }
    } else if (tok.t === 'lit') {
      for (let j = 0; j < n; j++) {
        if (cur[j] && text[j] === tok.ch) next[j + 1] = 1;
      }
    }
    cur = next;
  }
  return cur[n] === 1;
}

function compileIgnorePattern(rawLine, baseDir = '') {
  const withoutCR = String(rawLine || '').replace(/\r$/, '');
  if (!withoutCR || /^\s+$/.test(withoutCR)) return null;
  let pat = stripTrailingUnescapedSpaces(withoutCR);
  if (!pat) return null;
  if (pat.startsWith('#')) return null;

  let negated = false;
  if (pat.startsWith('!')) {
    negated = true;
    pat = pat.slice(1);
    if (!pat) return null;
  }
  const dirOnly = pat.endsWith('/') && !pat.endsWith('\\/');
  if (dirOnly) pat = pat.slice(0, -1);
  let anchored = false;
  if (pat.startsWith('/')) {
    anchored = true;
    pat = pat.slice(1);
  }
  if (!pat) return null;
  if (pat.includes('/')) anchored = true;

  const tokens = tokenizeGlob(pat);
  const fullTokens = anchored ? tokens : [{ t: 'dstar_slash' }, ...tokens];
  return { tokens: fullTokens, dirOnly, negated, baseDir };
}

function loadIgnoreRulesFromDir(dirAbs, baseDir = '') {
  const rules = [];
  for (const name of ['.gitignore', '.tokensipignore']) {
    const p = path.join(dirAbs, name);
    try {
      const st = fs.lstatSync(p);
      if (!st.isFile() || st.isSymbolicLink()) continue;
      const content = fs.readFileSync(p, 'utf8');
      for (const ln of content.split('\n')) {
        const compiled = compileIgnorePattern(ln, baseDir);
        if (compiled) rules.push(compiled);
      }
    } catch { /* ignore unreadable/missing ignore file */ }
  }
  return rules;
}

function evalIgnoreRules(rules, relPath, isDir = false) {
  const norm = String(relPath || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  if (!norm || !rules.length) return false;
  const parts = norm.split('/');

  // Evaluate each ancestor directory first; if a parent dir ends up ignored, children are ignored
  for (let i = 1; i < parts.length; i++) {
    const prefix = parts.slice(0, i).join('/');
    let dirIgnored = false;
    for (const r of rules) {
      let target = prefix;
      if (r.baseDir) {
        if (!prefix.startsWith(`${r.baseDir}/`)) continue;
        target = prefix.slice(r.baseDir.length + 1);
      }
      if (matchGlobTokens(r.tokens, target)) dirIgnored = !r.negated;
    }
    if (dirIgnored) return true;
  }

  let ignored = false;
  for (const r of rules) {
    if (r.dirOnly && !isDir) continue;
    let target = norm;
    if (r.baseDir) {
      if (!norm.startsWith(`${r.baseDir}/`)) continue;
      target = norm.slice(r.baseDir.length + 1);
    }
    if (matchGlobTokens(r.tokens, target)) ignored = !r.negated;
  }
  return ignored;
}

export function loadIgnoreMatcher(rootDir) {
  const rootRules = loadIgnoreRulesFromDir(rootDir, '');
  const dirCache = new Map([['', rootRules]]);

  const getRulesForRel = (relPath) => {
    const parts = relPath.split('/').slice(0, -1);
    const out = [...rootRules];
    let curRel = '';
    for (const seg of parts) {
      curRel = curRel ? `${curRel}/${seg}` : seg;
      let cached = dirCache.get(curRel);
      if (cached === undefined) {
        cached = loadIgnoreRulesFromDir(path.join(rootDir, curRel), curRel);
        dirCache.set(curRel, cached);
      }
      if (cached.length) out.push(...cached);
    }
    return out;
  };

  return (relPath, isDir = false) => {
    const norm = String(relPath || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    if (!norm) return false;
    const rules = getRulesForRel(norm);
    return evalIgnoreRules(rules, norm, isDir);
  };
}

export function extractLineRange(item, query) {
  const m = String(query || '').trim().match(LINE_RANGE_RE);
  if (!m) return null;
  const a = Number.parseInt(m[1], 10);
  const b = m[2] ? Number.parseInt(m[2], 10) : a;
  if (a <= 0 || b <= 0 || a > b) return null;
  const lines = String(item.content || '').split(/\r?\n/);
  const total = Math.max(1, lines.length);
  const start = Math.max(1, Math.min(total, a));
  const end = Math.max(start, Math.min(total, b));
  return `=== ${item.path} (L${start}-L${end}) ===\n${lines.slice(start - 1, end).join('\n')}`;
}

function realpathSafe(absPath, depth = 0) {
  if (depth > 32) throw new Error('Too many symbolic link levels');
  const tail = [];
  let cur = path.resolve(absPath);
  while (true) {
    try {
      const st = fs.lstatSync(cur);
      if (st.isSymbolicLink()) {
        try {
          const real = fs.realpathSync(cur);
          return tail.length ? path.join(real, ...tail.reverse()) : real;
        } catch {
          const linkTarget = path.resolve(path.dirname(cur), fs.readlinkSync(cur));
          const resolvedLink = realpathSafe(linkTarget, depth + 1);
          return tail.length ? path.join(resolvedLink, ...tail.reverse()) : resolvedLink;
        }
      }
      const real = fs.realpathSync(cur);
      return tail.length ? path.join(real, ...tail.reverse()) : real;
    } catch (err) {
      if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) {
        const parent = path.dirname(cur);
        if (parent === cur) return path.resolve(absPath);
        tail.push(path.basename(cur));
        cur = parent;
        continue;
      }
      throw err;
    }
  }
}

export function assertInsideRoot(rootDir, candidatePath) {
  const rootAbs = path.resolve(rootDir);
  const targetAbs = path.resolve(rootAbs, String(candidatePath || '.'));
  if (targetAbs !== rootAbs && !targetAbs.startsWith(rootAbs + path.sep)) {
    throw new Error(`Path escapes workspace root: ${candidatePath}`);
  }
  const rootReal = realpathSafe(rootAbs);
  const targetReal = realpathSafe(targetAbs);
  if (targetReal !== rootReal && !targetReal.startsWith(rootReal + path.sep)) {
    throw new Error(`Path escapes workspace root: ${candidatePath}`);
  }
  return targetAbs;
}

export function atomicWriteSafe(rootDir, relPath, content) {
  const targetAbs = assertInsideRoot(rootDir, relPath);
  try {
    const st = fs.lstatSync(targetAbs);
    if (st.isSymbolicLink()) {
      throw new Error(`Refusing to overwrite symlink: ${relPath}`);
    }
  } catch (err) {
    if (!err || err.code !== 'ENOENT') throw err;
  }

  // Ensure no existing ancestor directory inside rootDir is a symlink
  const rootAbs = path.resolve(rootDir);
  const relParts = path.relative(rootAbs, path.dirname(targetAbs)).split(path.sep).filter(Boolean);
  let cur = rootAbs;
  for (const seg of relParts) {
    cur = path.join(cur, seg);
    try {
      const st = fs.lstatSync(cur);
      if (st.isSymbolicLink()) {
        throw new Error(`Refusing to write through symlink directory: ${relPath}`);
      }
    } catch (err) {
      if (!err || err.code !== 'ENOENT') throw err;
      break;
    }
  }

  const parentDir = path.dirname(targetAbs);
  fs.mkdirSync(parentDir, { recursive: true });
  assertInsideRoot(rootDir, path.relative(rootAbs, targetAbs));

  const tmpName = `.${path.basename(targetAbs)}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  const tmpPath = path.join(parentDir, tmpName);
  try {
    fs.writeFileSync(tmpPath, content, { encoding: 'utf8', flag: 'wx' });
    fs.renameSync(tmpPath, targetAbs);
  } catch (err) {
    try { fs.unlinkSync(tmpPath); } catch { /* ignore cleanup error */ }
    throw err;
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
  const src = String(content || '');
  let pos = 0;
  while (pos < src.length) {
    const start = src.indexOf('<!--', pos);
    if (start === -1) return '';
    if (start > 0 && src[start - 1] !== '\n' && src[start - 1] !== '\r') {
      pos = start + 4;
      continue;
    }
    const end = src.indexOf('-->', start + 4);
    if (end === -1) return '';
    const inner = src.slice(start + 4, end);
    const m = inner.match(/^\s*(?:tokensip|bk):pack\b\s*([\s\S]*)$/i);
    if (m) return m[1].trim();
    pos = end + 3;
  }
  return '';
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

function isDisallowedRelPath(rel, isDir = false) {
  const norm = String(rel || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  if (!norm) return false;
  const parts = norm.split('/');
  const dirParts = isDir ? parts : parts.slice(0, -1);
  for (const seg of parts) {
    if (seg.startsWith('.')) return true;
  }
  for (const seg of dirParts) {
    if (SKIP_DIRS.has(seg)) return true;
  }
  if (VIEWER_PATH_RE.test(norm)) return true;
  return false;
}

function isAllowedFilename(name, { scope = 'all', includeTemplates = true } = {}) {
  if (SKIP_FILES.has(name) || MINIFIED_FILE_RE.test(name)) return false;
  const isMd = /\.md$/i.test(name);
  const isCode = isCodeFile(name);
  if (isMd && (scope === 'docs' || scope === 'all')) {
    if (!includeTemplates && /^TEMPLATE-/i.test(name)) return false;
    return true;
  }
  if (isCode && (scope === 'code' || scope === 'all')) return true;
  return false;
}

function isInsideAbsDir(absPath, dirAbs) {
  return absPath === dirAbs || absPath.startsWith(dirAbs + path.sep);
}

function walkFiles(rootDir, curDir, opts, out = []) {
  const { includeTemplates = false, scope = 'docs', parentRules = [], rootReal, docsReal, isIgnored } = opts;
  if (!fs.existsSync(curDir)) return out;
  const curRel = path.relative(rootDir, curDir).replace(/\\/g, '/');
  const localRules = loadIgnoreRulesFromDir(curDir, curRel === '.' ? '' : curRel);
  const rules = localRules.length ? [...parentRules, ...localRules] : parentRules;
  const effectiveRootReal = rootReal || realpathSafe(rootDir);
  const effectiveDocsReal = docsReal || effectiveRootReal;
  const ignoreFn = isIgnored || loadIgnoreMatcher(rootDir);

  for (const entry of fs.readdirSync(curDir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(curDir, entry.name);
    const rel = path.relative(rootDir, full).replace(/\\/g, '/');
    if (VIEWER_PATH_RE.test(rel)) continue;
    try {
      assertInsideRoot(rootDir, rel);
    } catch {
      continue;
    }
    let st;
    let realAbs;
    try {
      realAbs = fs.realpathSync(full);
      st = fs.statSync(realAbs);
    } catch {
      continue;
    }
    const realRel = path.relative(effectiveRootReal, realAbs).replace(/\\/g, '/');
    if (!realRel || realRel.startsWith('..')) continue;
    const isDir = st.isDirectory();
    // Enforce all corpus filters & docsDir containment on BOTH the entry path and its resolved realpath
    if (!isInsideAbsDir(realAbs, effectiveDocsReal)) continue;
    if (isDisallowedRelPath(realRel, isDir)) continue;
    if (evalIgnoreRules(rules, rel, isDir)) continue;
    if (realRel !== rel && ignoreFn(realRel, isDir)) continue;
    if (isDir) {
      walkFiles(rootDir, full, { includeTemplates, scope, parentRules: rules, rootReal: effectiveRootReal, docsReal: effectiveDocsReal, isIgnored: ignoreFn }, out);
      continue;
    }
    if (!st.isFile() || st.size > MAX_CORPUS_BYTES) continue;
    const realName = path.basename(realAbs);
    if (!isAllowedFilename(entry.name, { scope, includeTemplates })) continue;
    if (realName !== entry.name && !isAllowedFilename(realName, { scope, includeTemplates })) continue;
    const isMd = /\.md$/i.test(entry.name);
    out.push({ full, rel, kind: isMd ? 'doc' : 'code' });
  }
  return out;
}

export function loadDocs(rootDir, { dir = 'docs', includeDeprecated = false, includeTemplates = false } = {}) {
  return loadCorpus(rootDir, { dir, scope: 'docs', includeDeprecated, includeTemplates });
}

export function loadCorpus(rootDir, { dir = '.', scope = 'all', includeDeprecated = false, includeTemplates = false } = {}) {
  const base = assertInsideRoot(rootDir, dir);
  const rootAbs = path.resolve(rootDir);
  if (fs.existsSync(base)) {
    const st = fs.statSync(base);
    if (!st.isDirectory()) {
      const err = new Error(`Not a directory: ${dir}`);
      err.code = 'ENOTDIR';
      throw err;
    }
  }
  const baseRel = path.relative(rootAbs, base).replace(/\\/g, '/');
  const rootReal = realpathSafe(rootAbs);
  const baseReal = realpathSafe(base);
  const baseRealRel = path.relative(rootReal, baseReal).replace(/\\/g, '/');
  if ((baseRel && isDisallowedRelPath(baseRel, true)) || (baseRealRel && isDisallowedRelPath(baseRealRel, true))) {
    return { allDocs: [], activeDocs: [], skippedDeprecated: 0, totalFullTok: 0 };
  }
  const isIgnored = loadIgnoreMatcher(rootAbs);
  if ((baseRel && isIgnored(baseRel, true)) || (baseRealRel && isIgnored(baseRealRel, true))) {
    return { allDocs: [], activeDocs: [], skippedDeprecated: 0, totalFullTok: 0 };
  }
  // Seed parentRules from any ancestor dirs between rootAbs and base
  const parentRules = [...loadIgnoreRulesFromDir(rootAbs, '')];
  if (baseRel) {
    const segs = baseRel.split('/').slice(0, -1);
    let acc = '';
    for (const s of segs) {
      acc = acc ? `${acc}/${s}` : s;
      parentRules.push(...loadIgnoreRulesFromDir(path.join(rootAbs, acc), acc));
    }
  }
  const files = walkFiles(rootAbs, base, { includeTemplates, scope, parentRules, rootReal, docsReal: baseReal, isIgnored }).sort((a, b) => a.rel.localeCompare(b.rel));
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
  const q = String(sectionOrSymbol || '').trim();
  if (q) {
    const qLow = q.toLowerCase();
    if (item.kind === 'doc' && (item.headings || []).some((h) => h.text.toLowerCase() === qLow)) {
      return formatL2(item, q);
    }
    if (item.kind === 'code' && item.lang === 'json' && item.parsedJson && typeof item.parsedJson === 'object' && !Array.isArray(item.parsedJson)) {
      if (Object.prototype.hasOwnProperty.call(item.parsedJson, q)) {
        return formatCodeL2(item, q);
      }
    }
    if (item.kind === 'code' && item.lang !== 'json' && (item.symbols || []).some((s) => s.name.toLowerCase() === qLow)) {
      return formatCodeL2(item, q);
    }
    const rangeSlice = extractLineRange(item, q);
    if (rangeSlice !== null) return rangeSlice;
  }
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
  const idx = doc.headings.findIndex((h) => h.text.toLowerCase() === q) !== -1
    ? doc.headings.findIndex((h) => h.text.toLowerCase() === q)
    : doc.headings.findIndex((h) => h.text.toLowerCase().includes(q));
  if (idx === -1) {
    return `=== ${doc.path} #${sectionQuery} (NOT FOUND) ===\nAvailable:\n${doc.headings.map((h) => `- L${h.line}: ${h.text}`).join('\n')}`;
  }
  const hit = doc.headings[idx];
  const next = doc.headings.slice(idx + 1).find((h) => h.level <= hit.level);
  const endLine = next ? next.line - 1 : lines.length;
  return `=== ${doc.path} #${hit.text} (L${hit.line}-L${endLine}) ===\n${lines.slice(hit.line - 1, endLine).join('\n').trimEnd()}`;
}

function isAllowedDirectFile(rootDir, absPath, { docsDir = '.', scope = 'all', isIgnored = null } = {}) {
  const rootAbs = path.resolve(rootDir);
  const rel = path.relative(rootAbs, absPath).replace(/\\/g, '/');
  if (!rel || rel.startsWith('..')) return false;
  if (isDisallowedRelPath(rel, false)) return false;

  let rootReal;
  let realAbs;
  let st;
  try {
    rootReal = fs.realpathSync(rootAbs);
    realAbs = fs.realpathSync(absPath);
    st = fs.statSync(realAbs);
  } catch {
    return false;
  }
  const realRel = path.relative(rootReal, realAbs).replace(/\\/g, '/');
  if (!realRel || realRel.startsWith('..')) return false;
  if (isDisallowedRelPath(realRel, false)) return false;

  if (docsDir && docsDir !== '.') {
    let docsAbs;
    let docsReal;
    try {
      docsAbs = assertInsideRoot(rootAbs, docsDir);
      docsReal = realpathSafe(docsAbs);
    } catch {
      return false;
    }
    if (!isInsideAbsDir(absPath, docsAbs) || !isInsideAbsDir(realAbs, docsReal)) return false;
  }

  const base = path.basename(absPath);
  const realBase = path.basename(realAbs);
  if (!isAllowedFilename(base, { scope, includeTemplates: true })) return false;
  if (realBase !== base && !isAllowedFilename(realBase, { scope, includeTemplates: true })) return false;

  const ignoreFn = isIgnored || loadIgnoreMatcher(rootAbs);
  if (ignoreFn(rel, false)) return false;
  if (realRel !== rel && ignoreFn(realRel, false)) return false;

  if (!st.isFile() || st.size > MAX_CORPUS_BYTES) return false;
  return true;
}

export function resolveDoc(rootDir, allDocs, target, { docsDir = '.', scope = 'all' } = {}) {
  if (typeof target !== 'string' || !target.trim()) return null;
  const norm = target.trim().replace(/\\/g, '/').replace(/^\.\//, '');
  let abs;
  try {
    abs = assertInsideRoot(rootDir, norm);
  } catch {
    return null;
  }
  const found = allDocs.find((d) => d.path === norm || path.resolve(rootDir, d.path) === abs || d.id === norm);
  if (found) return found;
  if (fs.existsSync(abs) && isAllowedDirectFile(rootDir, abs, { docsDir, scope })) {
    const rel = path.relative(rootDir, abs).replace(/\\/g, '/');
    return isCodeFile(abs) ? analyzeCodeFile(abs, rel) : analyzeDoc(abs, rel);
  }
  return null;
}

export const resolveItem = resolveDoc;

export function resolveTargetFast(rootDir, target, { docsDir = '.', scope = 'all', includeDeprecated = true } = {}) {
  if (typeof target !== 'string' || !target.trim()) return null;
  const rootAbs = path.resolve(rootDir);
  const norm = target.trim().replace(/\\/g, '/').replace(/^\.\//, '');
  const docsAbs = assertInsideRoot(rootAbs, docsDir);
  const normAbs = assertInsideRoot(rootAbs, norm);
  const docsRel = path.relative(rootAbs, docsAbs).replace(/\\/g, '/');

  const candidates = [];
  if (docsRel) {
    const subCandidate = path.posix.join(docsRel, norm);
    const subAbs = assertInsideRoot(rootAbs, subCandidate);
    candidates.push(subAbs);
  }
  candidates.push(normAbs);

  const isIgnored = loadIgnoreMatcher(rootAbs);
  for (const cand of candidates) {
    if (fs.existsSync(cand) && isAllowedDirectFile(rootAbs, cand, { docsDir, scope, isIgnored })) {
      const rel = path.relative(rootAbs, cand).replace(/\\/g, '/');
      return isCodeFile(cand) ? analyzeCodeFile(cand, rel) : analyzeDoc(cand, rel);
    }
  }

  const { allDocs } = loadCorpus(rootAbs, { dir: docsDir, scope, includeDeprecated });
  const direct = allDocs.find((d) => (
    d.path === norm
    || (docsRel && d.path === path.posix.join(docsRel, norm))
    || path.resolve(rootAbs, d.path) === normAbs
    || d.id === norm
  ));
  return direct || null;
}

function tokenize(text) {
  const lower = String(text || '').toLowerCase();
  const tokens = [];
  if (WORD_SEGMENTER) {
    for (const part of WORD_SEGMENTER.segment(lower)) {
      if (part.isWordLike && part.segment.trim().length > 0) tokens.push(part.segment);
    }
  } else {
    for (const m of lower.matchAll(/[\p{L}\p{N}_-]+/gu)) tokens.push(m[0]);
  }
  for (const idm of lower.matchAll(/\b(?:br|ac|at|req|adr|rfc|fe|be|db|sec|qa|ops|sp)-[a-z0-9-]+\b/g)) tokens.push(idm[0]);
  return tokens;
}

export function bm25Search(docs, query, topN = 5) {
  const limit = Number.isFinite(Number(topN)) && Number(topN) > 0 ? Math.floor(Number(topN)) : 0;
  if (!limit) return [];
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
  return scored.slice(0, limit);
}
