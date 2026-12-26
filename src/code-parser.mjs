/**
 * tokensip — Zero-Dependency Code, SQL & JSON Skeleton Parser (code-parser.mjs)
 * Extracts L0 stubs, L1 bodyless skeletons, and L2 exact symbol slices for:
 *   JS/TS (.js/.mjs/.cjs/.ts/.tsx/.jsx), Python (.py), Go (.go), Rust (.rs),
 *   SQL (.sql), JSON (.json), YAML (.yml/.yaml), TOML (.toml)
 */

import fs from 'node:fs';
import path from 'node:path';

export const CODE_EXT_MAP = {
  '.js': 'js', '.mjs': 'js', '.cjs': 'js', '.jsx': 'jsx',
  '.ts': 'ts', '.tsx': 'tsx',
  '.py': 'py', '.go': 'go', '.rs': 'rs',
  '.sql': 'sql', '.json': 'json',
  '.yml': 'yaml', '.yaml': 'yaml', '.toml': 'toml',
};

export function isCodeFile(filePath) {
  return Boolean(CODE_EXT_MAP[path.extname(String(filePath || '')).toLowerCase()]);
}

function estTok(text) {
  return Math.max(0, Math.ceil(String(text || '').length / 4));
}

function scanJsLine(line, st) {
  let i = 0;
  let openDelta = 0;
  let closeDelta = 0;
  const braceEvents = [];
  let prevNonSpace = '';
  while (i < line.length) {
    const ch = line[i];
    const next = line[i + 1] || '';
    if (st.inBlock) {
      if (ch === '*' && next === '/') { st.inBlock = false; i += 2; continue; }
      i += 1; continue;
    }
    if (st.quote) {
      if (ch === '\\') { i += 2; continue; }
      if (st.quote === '`' && ch === '$' && next === '{') {
        st.tplStack.push(st.depth);
        st.quote = null;
        st.depth += 1;
        openDelta += 1;
        i += 2; continue;
      }
      if (ch === st.quote) st.quote = null;
      i += 1; continue;
    }
    if (ch === '/' && next === '/') break;
    if (ch === '/' && next === '*') { st.inBlock = true; i += 2; continue; }
    if (ch === '\'' || ch === '"' || ch === '`') { st.quote = ch; i += 1; continue; }
    if (ch === '/' && (!prevNonSpace || '=(,[!&|?:;{}'.includes(prevNonSpace))) {
      let j = i + 1;
      let inCls = false;
      while (j < line.length) {
        if (line[j] === '\\') { j += 2; continue; }
        if (line[j] === '[') inCls = true;
        else if (line[j] === ']') inCls = false;
        else if (line[j] === '/' && !inCls) break;
        j += 1;
      }
      if (j < line.length && line[j] === '/') { i = j + 1; prevNonSpace = 'r'; continue; }
    }
    if (ch === '{') {
      braceEvents.push({ type: 'open', depthBefore: st.depth });
      st.depth += 1;
      openDelta += 1;
    } else if (ch === '}') {
      if (st.tplStack.length > 0 && st.depth - 1 === st.tplStack[st.tplStack.length - 1]) {
        st.tplStack.pop();
        st.depth -= 1;
        closeDelta += 1;
        st.quote = '`';
        i += 1; continue;
      }
      st.depth = Math.max(0, st.depth - 1);
      braceEvents.push({ type: 'close', depthAfter: st.depth });
      closeDelta += 1;
    }
    if (!/\s/.test(ch)) prevNonSpace = ch;
    i += 1;
  }
  return { openDelta, closeDelta, braceEvents };
}

function cleanSig(line) {
  return line.trim().replace(/\s*\{\s*$/, '').replace(/\s*=>\s*\{\s*$/, ' => …').replace(/;$/, '').trim();
}

export function parseJsTs(content) {
  const lines = String(content || '').split(/\r?\n/);
  const imports = [];
  const symbols = [];
  const st = { depth: 0, inBlock: false, quote: null, tplStack: [] };
  let active = null;

  const DECL_RE = /^(export\s+(?:default\s+)?)?(?:(async\s+)?function\*?\s+([A-Za-z_$][\w$]*)|(abstract\s+)?class\s+([A-Za-z_$][\w$]*)|interface\s+([A-Za-z_$][\w$]*)|type\s+([A-Za-z_$][\w$]*)|const\s+enum\s+([A-Za-z_$][\w$]*)|enum\s+([A-Za-z_$][\w$]*)|(?:const|let)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s+)?(?:\(|[A-Za-z_$][\w$]*\s*=>|function\b))/;

  for (let idx = 0; idx < lines.length; idx++) {
    const raw = lines[idx];
    const lineNo = idx + 1;
    const trimmed = raw.trim();
    const depthBefore = st.depth;
    const inCommentOrStr = st.inBlock || Boolean(st.quote);

    if (!inCommentOrStr && depthBefore === 0) {
      const impM = trimmed.match(/^(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/);
      if (impM && /^import\b/.test(trimmed)) imports.push(impM[1]);

      const dm = trimmed.match(DECL_RE);
      if (dm) {
        const exported = Boolean(dm[1]);
        const name = dm[3] || dm[5] || dm[6] || dm[7] || dm[8] || dm[9] || dm[10];
        const kind = dm[3] ? 'function' : dm[5] ? 'class' : dm[6] ? 'interface' : dm[7] ? 'type' : (dm[8] || dm[9]) ? 'enum' : 'const';
        const sym = { name, kind, exported, signature: cleanSig(raw), startLine: lineNo, endLine: lineNo, waitOpen: true };
        const { braceEvents } = scanJsLine(raw, st);
        if (kind === 'type') {
          sym.endLine = lineNo;
          if (!/;\s*$/.test(trimmed) && st.depth > 0) active = sym;
          symbols.push(sym);
          continue;
        }
        const closedBack = braceEvents.some((e) => e.type === 'close' && e.depthAfter === 0);
        const opened = braceEvents.some((e) => e.type === 'open');
        if (opened && !closedBack && st.depth > 0) {
          sym.waitOpen = false;
          active = sym;
        } else if (!opened && /;\s*$/.test(trimmed)) {
          sym.endLine = lineNo;
        } else if (!opened && st.depth === 0) {
          // Multi-line signature before opening brace
          sym.waitOpen = true;
          active = sym;
        }
        symbols.push(sym);
        continue;
      }
    }

    const { braceEvents } = scanJsLine(raw, st);
    if (active) {
      if (active.waitOpen && braceEvents.some((e) => e.type === 'open')) active.waitOpen = false;
      if (!active.waitOpen && st.depth === 0 && (braceEvents.some((e) => e.type === 'close') || (active.kind === 'type' && /;\s*$/.test(trimmed)))) {
        active.endLine = lineNo;
        active = null;
      }
    }
  }
  if (active) active.endLine = lines.length;
  for (const s of symbols) delete s.waitOpen;
  return { imports: [...new Set(imports)], symbols };
}

export function parsePython(content) {
  const lines = String(content || '').split(/\r?\n/);
  const imports = [];
  const symbols = [];
  let tripleQuote = null;
  let pendingDecStart = null;
  let active = null;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const lineNo = i + 1;
    const trimmed = raw.trim();

    if (tripleQuote) {
      if (raw.includes(tripleQuote)) tripleQuote = null;
      continue;
    }
    const tqMatch = raw.match(/('''|""")/);
    if (tqMatch) {
      const first = tqMatch[1];
      const count = raw.split(first).length - 1;
      if (count % 2 === 1 && !trimmed.startsWith('#')) {
        tripleQuote = first;
      }
      if (!/^(?:def|async\s+def|class|@)/.test(trimmed)) continue;
    }
    if (!trimmed || trimmed.startsWith('#')) continue;

    const indent = raw.match(/^\s*/)[0].length;
    if (active && indent === 0 && !trimmed.startsWith(')')) {
      active.endLine = i;
      while (active.endLine > active.startLine && !lines[active.endLine - 1].trim()) active.endLine -= 1;
      active = null;
    }
    if (indent === 0) {
      const impM = trimmed.match(/^(?:from\s+([A-Za-z0-9_.]+)\s+import|import\s+([A-Za-z0-9_.]+))/);
      if (impM) imports.push(impM[1] || impM[2]);
      if (trimmed.startsWith('@')) {
        if (pendingDecStart === null) pendingDecStart = lineNo;
        continue;
      }
      const dm = trimmed.match(/^(async\s+)?(def|class)\s+([A-Za-z_]\w*)/);
      if (dm) {
        active = {
          name: dm[3],
          kind: dm[2] === 'class' ? 'class' : 'function',
          exported: !dm[3].startsWith('_'),
          signature: trimmed.replace(/:$/, ''),
          startLine: pendingDecStart || lineNo,
          endLine: lineNo,
        };
        pendingDecStart = null;
        symbols.push(active);
        continue;
      }
      pendingDecStart = null;
    }
  }
  if (active) {
    active.endLine = lines.length;
    while (active.endLine > active.startLine && !lines[active.endLine - 1].trim()) active.endLine -= 1;
  }
  return { imports: [...new Set(imports)], symbols };
}

export function parseSql(content) {
  const lines = String(content || '').split(/\r?\n/);
  const symbols = [];
  let inBlock = false;
  let active = null;
  const CREATE_RE = /^\s*CREATE\s+(?:OR\s+REPLACE\s+)?(?:TEMP(?:ORARY)?\s+)?(?:UNIQUE\s+)?(TABLE|VIEW|INDEX|FUNCTION|TRIGGER)\s+(?:IF\s+NOT\s+EXISTS\s+)?([`"[\]A-Za-z0-9_.]+)/i;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const lineNo = i + 1;
    let clean = raw;
    if (inBlock) {
      const end = clean.indexOf('*/');
      if (end === -1) continue;
      clean = clean.slice(end + 2);
      inBlock = false;
    }
    clean = clean.replace(/\/\*[\s\S]*?\*\//g, '').replace(/--.*$/, '');
    if (clean.includes('/*')) { inBlock = true; clean = clean.slice(0, clean.indexOf('/*')); }
    if (!active) {
      const m = clean.match(CREATE_RE);
      if (m) {
        const name = m[2].replace(/[`"[\]]/g, '');
        const kind = m[1].toLowerCase();
        active = { name, kind, exported: true, signature: `CREATE ${kind.toUpperCase()} ${name}`, startLine: lineNo, endLine: lineNo };
        symbols.push(active);
        if (clean.includes(';')) active = null;
      }
    } else if (clean.includes(';')) {
      active.endLine = lineNo;
      active = null;
    }
  }
  if (active) active.endLine = lines.length;
  return { imports: [], symbols };
}

export function parseJson(content) {
  try {
    const parsed = JSON.parse(String(content || ''));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      const kind = Array.isArray(parsed) ? `array(${parsed.length})` : typeof parsed;
      return { imports: [], symbols: [{ name: '$root', kind, exported: true, signature: `$root: ${kind}`, startLine: 1, endLine: 1 }], parsedJson: parsed };
    }
    const symbols = Object.entries(parsed).map(([k, v]) => {
      const kind = Array.isArray(v) ? `array(${v.length})` : (v && typeof v === 'object' ? `object(${Object.keys(v).length})` : typeof v);
      const preview = (v === null || typeof v !== 'object') ? ` = ${JSON.stringify(v).slice(0, 32)}` : '';
      return { name: k, kind, exported: true, signature: `${k}: ${kind}${preview}`, startLine: 1, endLine: 1 };
    });
    return { imports: [], symbols, parsedJson: parsed };
  } catch {
    return { imports: [], symbols: [], parsedJson: undefined };
  }
}

function scanSimpleBraces(line, st, allowBacktickRaw = false) {
  let i = 0;
  let opened = false;
  let closed = false;
  while (i < line.length) {
    const ch = line[i];
    const next = line[i + 1] || '';
    if (st.inBlock) {
      if (ch === '*' && next === '/') { st.inBlock = false; i += 2; continue; }
      i += 1; continue;
    }
    if (st.quote) {
      if (st.quote !== '`' && ch === '\\') { i += 2; continue; }
      if (ch === st.quote) st.quote = null;
      i += 1; continue;
    }
    if (ch === '/' && next === '/') break;
    if (ch === '/' && next === '*') { st.inBlock = true; i += 2; continue; }
    if (ch === '"' || (allowBacktickRaw && ch === '`')) { st.quote = ch; i += 1; continue; }
    if (ch === '{') { st.depth += 1; opened = true; }
    else if (ch === '}') { st.depth = Math.max(0, st.depth - 1); closed = true; }
    i += 1;
  }
  return { opened, closed };
}

export function parseGo(content) {
  const lines = String(content || '').split(/\r?\n/);
  const imports = [];
  const symbols = [];
  const st = { depth: 0, inBlock: false, quote: null };
  let inImportBlock = false;
  let active = null;

  const FUNC_RE = /^func\s+(?:\([^)]+\)\s*)?([A-Za-z_]\w*)\s*\(/;
  const TYPE_RE = /^type\s+([A-Za-z_]\w*)\s+(struct|interface|[^\s{]+)/;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const lineNo = i + 1;
    const trimmed = raw.trim();
    const inCommentOrStr = st.inBlock || Boolean(st.quote);
    const depthBefore = st.depth;

    if (!inCommentOrStr && depthBefore === 0) {
      if (inImportBlock) {
        if (trimmed === ')') { inImportBlock = false; continue; }
        const m = trimmed.match(/"([^"]+)"/);
        if (m) imports.push(m[1]);
        continue;
      }
      if (/^import\s*\($/.test(trimmed)) { inImportBlock = true; continue; }
      const impSingle = trimmed.match(/^import\s+(?:[A-Za-z_.]+\s+)?"([^"]+)"/);
      if (impSingle) { imports.push(impSingle[1]); continue; }

      const fm = trimmed.match(FUNC_RE);
      const tm = !fm ? trimmed.match(TYPE_RE) : null;
      if (fm || tm) {
        const name = fm ? fm[1] : tm[1];
        const kind = fm ? 'function' : (tm[2] === 'struct' || tm[2] === 'interface' ? tm[2] : 'type');
        const sym = {
          name,
          kind,
          exported: /^[A-Z]/.test(name),
          signature: cleanSig(raw),
          startLine: lineNo,
          endLine: lineNo,
        };
        const { opened } = scanSimpleBraces(raw, st, true);
        if (opened && st.depth > 0) active = sym;
        symbols.push(sym);
        continue;
      }
    }

    const { closed } = scanSimpleBraces(raw, st, true);
    if (active && closed && st.depth === 0) {
      active.endLine = lineNo;
      active = null;
    }
  }
  if (active) active.endLine = lines.length;
  return { imports: [...new Set(imports)], symbols };
}

export function parseRust(content) {
  const lines = String(content || '').split(/\r?\n/);
  const imports = [];
  const symbols = [];
  const st = { depth: 0, inBlock: false, quote: null };
  let active = null;

  const ITEM_RE = /^(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?(?:unsafe\s+)?(fn|struct|enum|trait|impl|mod)\s+(?:<[^>]+>\s*)?([A-Za-z_]\w*)/;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const lineNo = i + 1;
    const trimmed = raw.trim();
    const inCommentOrStr = st.inBlock || Boolean(st.quote);
    const depthBefore = st.depth;

    if (!inCommentOrStr && depthBefore === 0) {
      const um = trimmed.match(/^(?:pub(?:\([^)]*\))?\s+)?use\s+([^;]+);/);
      if (um) { imports.push(um[1].trim()); continue; }

      const im = trimmed.match(ITEM_RE);
      if (im) {
        const kw = im[1];
        let name = im[2];
        if (kw === 'impl') {
          const forM = trimmed.match(/\bfor\s+([A-Za-z_]\w*)/);
          if (forM) name = `${name} for ${forM[1]}`;
        }
        const kind = kw === 'fn' ? 'function' : kw;
        const sym = {
          name,
          kind,
          exported: /^pub\b/.test(trimmed),
          signature: cleanSig(raw),
          startLine: lineNo,
          endLine: lineNo,
          waitOpen: !raw.includes('{') && !trimmed.endsWith(';'),
        };
        const { opened } = scanSimpleBraces(raw, st, false);
        if (opened && st.depth > 0) {
          sym.waitOpen = false;
          active = sym;
        } else if (!trimmed.endsWith(';') && sym.waitOpen) {
          active = sym;
        }
        symbols.push(sym);
        continue;
      }
    }

    const { opened, closed } = scanSimpleBraces(raw, st, false);
    if (active) {
      if (active.waitOpen && opened) active.waitOpen = false;
      if (!active.waitOpen && st.depth === 0 && (closed || trimmed.endsWith(';'))) {
        active.endLine = lineNo;
        active = null;
      }
    }
  }
  if (active) active.endLine = lines.length;
  for (const s of symbols) delete s.waitOpen;
  return { imports: [...new Set(imports)], symbols };
}

export function parseYaml(content) {
  const lines = String(content || '').split(/\r?\n/);
  const symbols = [];
  let active = null;
  const TOP_KEY_RE = /^([A-Za-z0-9_.-]+|"[^"]+"|'[^']+')\s*:(.*)$/;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const lineNo = i + 1;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed === '---' || trimmed === '...') continue;
    const indent = raw.match(/^\s*/)[0].length;
    if (indent === 0) {
      const m = raw.match(TOP_KEY_RE);
      if (m) {
        if (active) {
          active.endLine = i;
          while (active.endLine > active.startLine && !lines[active.endLine - 1].trim()) active.endLine -= 1;
        }
        const name = m[1].replace(/^['"]|['"]$/g, '');
        const rest = m[2].trim();
        const preview = rest && rest.length <= 40 ? `: ${rest}` : ':';
        active = { name, kind: 'key', exported: true, signature: `${name}${preview}`, startLine: lineNo, endLine: lineNo };
        symbols.push(active);
      }
    }
  }
  if (active) {
    active.endLine = lines.length;
    while (active.endLine > active.startLine && !lines[active.endLine - 1].trim()) active.endLine -= 1;
  }
  return { imports: [], symbols };
}

export function parseToml(content) {
  const lines = String(content || '').split(/\r?\n/);
  const symbols = [];
  let active = null;
  let seenSection = false;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const lineNo = i + 1;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const secM = trimmed.match(/^(\[\[?)([A-Za-z0-9_."'-]+)(\]\]?)$/);
    if (secM) {
      seenSection = true;
      if (active) {
        active.endLine = i;
        while (active.endLine > active.startLine && !lines[active.endLine - 1].trim()) active.endLine -= 1;
      }
      const name = secM[2].trim();
      active = { name, kind: secM[1] === '[[' ? 'array-table' : 'table', exported: true, signature: `${secM[1]}${name}${secM[3]}`, startLine: lineNo, endLine: lineNo };
      symbols.push(active);
      continue;
    }
    if (!seenSection) {
      const kv = trimmed.match(/^([A-Za-z0-9_.-]+)\s*=\s*(.+)$/);
      if (kv) {
        const val = kv[2].trim().slice(0, 32);
        symbols.push({ name: kv[1], kind: 'key', exported: true, signature: `${kv[1]} = ${val}`, startLine: lineNo, endLine: lineNo });
      }
    }
  }
  if (active) {
    active.endLine = lines.length;
    while (active.endLine > active.startLine && !lines[active.endLine - 1].trim()) active.endLine -= 1;
  }
  return { imports: [], symbols };
}

export function analyzeCodeFile(fullPath, relPath) {
  const content = fs.readFileSync(fullPath, 'utf8');
  const lang = CODE_EXT_MAP[path.extname(relPath).toLowerCase()] || 'code';
  const linesCount = content.split(/\r?\n/).length;
  const parsed = lang === 'py'
    ? parsePython(content)
    : lang === 'go'
      ? parseGo(content)
      : lang === 'rs'
        ? parseRust(content)
        : lang === 'sql'
          ? parseSql(content)
          : lang === 'json'
            ? parseJson(content)
            : lang === 'yaml'
              ? parseYaml(content)
              : lang === 'toml'
                ? parseToml(content)
                : parseJsTs(content);
  const norm = relPath.replace(/\\/g, '/');
  return {
    kind: 'code',
    lang,
    id: norm,
    path: norm,
    title: path.basename(norm),
    status: 'active',
    owner: '-',
    linesCount,
    imports: parsed.imports,
    symbols: parsed.symbols,
    parsedJson: parsed.parsedJson,
    estFullTok: estTok(content),
    content,
  };
}

export function formatCodeL0(item) {
  const exp = item.symbols.filter((s) => s.exported).map((s) => s.name);
  const names = (exp.length ? exp : item.symbols.map((s) => s.name)).slice(0, 5);
  const label = item.lang === 'sql' ? 'defs' : (item.lang === 'json' || item.lang === 'yaml' || item.lang === 'toml') ? 'keys' : 'sym';
  const summary = names.length ? `${label}: ${names.join(', ')}${item.symbols.length > names.length ? '…' : ''}` : 'no top-level symbols';
  return `${item.path} | ${item.lang} | ${item.linesCount}L | ${summary}`;
}

export function formatCodeL1(item) {
  const lines = [`[${item.path} | ${item.lang} | ${item.linesCount}L | ~${item.estFullTok} tok]`];
  if (item.imports.length) lines.push(`IMPORTS: ${item.imports.slice(0, 10).join(', ')}`);
  if (item.symbols.length) {
    lines.push('SKELETON:');
    for (const s of item.symbols.slice(0, 40)) {
      const range = item.lang === 'json' ? '' : ` (L${s.startLine}-L${s.endLine})`;
      lines.push(`  - ${s.signature}${range}`);
    }
  } else {
    lines.push('SKELETON: (no top-level symbols detected)');
  }
  lines.push(`FULL: ${item.path}`);
  return lines.join('\n');
}

export function formatCodeL2(item, symbolQuery = '') {
  if (item.lang === 'json') {
    if (!symbolQuery) return formatCodeL1(item);
    if (item.parsedJson === undefined) return `=== ${item.path} #${symbolQuery} (INVALID JSON) ===`;
    let cur = item.parsedJson;
    for (const part of symbolQuery.split('.').filter(Boolean)) {
      if (cur && typeof cur === 'object' && Object.prototype.hasOwnProperty.call(cur, part)) cur = cur[part];
      else return `=== ${item.path} #${symbolQuery} (KEY NOT FOUND) ===\n${formatCodeL1(item)}`;
    }
    return `=== ${item.path} #${symbolQuery} ===\n${JSON.stringify(cur, null, 2)}`;
  }
  if (!symbolQuery) {
    return [`=== ${item.path} (SYMBOLS · ${item.symbols.length}) ===`, ...item.symbols.map((s) => `- L${s.startLine}-L${s.endLine}: ${s.signature}`)].join('\n');
  }
  const q = symbolQuery.toLowerCase();
  const sym = item.symbols.find((s) => s.name.toLowerCase() === q) || item.symbols.find((s) => s.name.toLowerCase().includes(q));
  if (!sym) {
    return `=== ${item.path} #${symbolQuery} (NOT FOUND) ===\nAvailable:\n${item.symbols.map((s) => `- L${s.startLine}-L${s.endLine}: ${s.name}`).join('\n')}`;
  }
  const slice = item.content.split(/\r?\n/).slice(sym.startLine - 1, sym.endLine).join('\n');
  return `=== ${item.path} #${sym.name} (L${sym.startLine}-L${sym.endLine}) ===\n${slice}`;
}
