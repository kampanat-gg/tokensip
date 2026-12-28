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

const SENSITIVE_KEY_RE = /key|secret|token|pass|pwd|auth|cred|dsn/i;
const REGEX_PREFIX_KW = new Set([
  'return', 'throw', 'case', 'yield', 'await', 'typeof', 'void',
  'delete', 'new', 'in', 'of', 'else', 'do',
]);

function isSensitiveKey(k) {
  return SENSITIVE_KEY_RE.test(String(k || ''));
}

export function isCodeFile(filePath) {
  return Boolean(CODE_EXT_MAP[path.extname(String(filePath || '')).toLowerCase()]);
}

function estTok(text) {
  return Math.max(0, Math.ceil(String(text || '').length / 4));
}

const CONTROL_KW = new Set([
  'if', 'else', 'for', 'while', 'switch', 'catch', 'with', 'return', 'throw',
  'new', 'typeof', 'delete', 'void', 'case', 'do', 'try', 'finally', 'yield',
  'await', 'super', 'import',
]);

function scanJsLine(line, st, isJsx = false) {
  let i = 0;
  let openDelta = 0;
  let closeDelta = 0;
  const braceEvents = [];
  const targetDepth = st.targetDepth || 0;
  const targetParen = st.targetParen || 0;
  let prevNonSpace = '';
  let prevIdent = '';
  let curIdent = '';
  const flushIdent = () => {
    if (curIdent) {
      prevIdent = curIdent;
      curIdent = '';
    }
  };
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
        st.tplStack.push({ depth: st.depth, parenDepth: st.parenDepth, bracketDepth: st.bracketDepth });
        st.quote = null;
        st.depth += 1;
        openDelta += 1;
        i += 2; continue;
      }
      if (ch === st.quote) st.quote = null;
      i += 1; continue;
    }
    if (ch === '/' && next === '/') break;
    if (ch === '/' && next === '*') { flushIdent(); st.inBlock = true; i += 2; continue; }
    if (ch === '\'' || ch === '"' || ch === '`') {
      if (isJsx && ch === '\'') {
        const prevCh = i > 0 ? line[i - 1] : '';
        if (/[A-Za-z]/.test(prevCh) && /[A-Za-z]/.test(next) && !REGEX_PREFIX_KW.has(curIdent || prevIdent)) {
          i += 1; continue;
        }
      }
      flushIdent();
      st.quote = ch;
      i += 1; continue;
    }
    if (ch === '/' && (!prevNonSpace || '=(,[!&|?:;{}+-~^%*/<>'.includes(prevNonSpace) || REGEX_PREFIX_KW.has(prevIdent))) {
      let j = i + 1;
      let inCls = false;
      while (j < line.length) {
        if (line[j] === '\\') { j += 2; continue; }
        if (line[j] === '[') inCls = true;
        else if (line[j] === ']') inCls = false;
        else if (line[j] === '/' && !inCls) break;
        j += 1;
      }
      if (j < line.length && line[j] === '/') {
        flushIdent();
        i = j + 1;
        prevNonSpace = 'r';
        prevIdent = '';
        continue;
      }
    }
    if (/[A-Za-z0-9_$]/.test(ch)) {
      curIdent += ch;
      prevNonSpace = ch;
      i += 1; continue;
    }
    flushIdent();
    if (ch === '(') {
      st.parenDepth += 1;
    } else if (ch === ')') {
      st.parenDepth = Math.max(0, st.parenDepth - 1);
      if (st.parenDepth === targetParen) st.seenParenClose = true;
    } else if (ch === '[') {
      st.bracketDepth += 1;
    } else if (ch === ']') {
      st.bracketDepth = Math.max(0, st.bracketDepth - 1);
    } else if (ch === '=' && next === '>') {
      if (st.parenDepth === targetParen && st.depth === targetDepth) st.seenArrow = true;
      prevNonSpace = '>';
      prevIdent = '';
      i += 2; continue;
    } else if (ch === '{') {
      braceEvents.push({
        type: 'open',
        depthBefore: st.depth,
        parenDepth: st.parenDepth,
        seenParenClose: st.seenParenClose,
        seenArrow: st.seenArrow,
      });
      st.depth += 1;
      openDelta += 1;
    } else if (ch === '}') {
      const top = st.tplStack[st.tplStack.length - 1];
      if (top && st.depth - 1 === top.depth) {
        st.tplStack.pop();
        st.depth -= 1;
        st.parenDepth = top.parenDepth;
        st.bracketDepth = top.bracketDepth;
        closeDelta += 1;
        st.quote = '`';
        i += 1; continue;
      }
      st.depth = Math.max(0, st.depth - 1);
      braceEvents.push({ type: 'close', depthAfter: st.depth, parenDepth: st.parenDepth });
      closeDelta += 1;
    }
    if (!/\s/.test(ch)) {
      prevNonSpace = ch;
      if (prevIdent && ch !== '.') prevIdent = '';
    }
    i += 1;
  }
  flushIdent();
  return { openDelta, closeDelta, braceEvents };
}

function cleanSig(line) {
  return line.trim().replace(/\s*\{\s*$/, '').replace(/\s*=>\s*\{\s*$/, ' => …').replace(/;$/, '').trim();
}

const JS_DECL_RE = /^(export\s+(?:default\s+)?)?(?:(async\s+)?function\*?(?:\s+([A-Za-z_$][\w$]*))?|(abstract\s+)?class(?:\s+([A-Za-z_$][\w$]*))?|interface\s+([A-Za-z_$][\w$]*)|type\s+([A-Za-z_$][\w$]*)|const\s+enum\s+([A-Za-z_$][\w$]*)|enum\s+([A-Za-z_$][\w$]*)|(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s+)?(?:<[^>]*>\s*)?(?:\(|[A-Za-z_$][\w$]*\s*=>|function\b))/;
const JS_EXPORT_VAL_RE = /^export\s+(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=/;
const JS_OBJ_METHOD_RE = /^(?:async\s+)?(?:\*\s*)?([A-Za-z_$][\w$]*)\s*\(/;
const JS_OBJ_PROP_FN_RE = /^([A-Za-z_$][\w$]*)\s*:\s*(?:async\s+)?(?:function\b|\(|[A-Za-z_$][\w$]*\s*=>)/;
const JS_REG_CALL_RE = /^([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+)\s*\(\s*['"]([^'"]+)['"]/;

function parseJsTsWrapped(lines, isJsx) {
  const symbols = [];
  const st = { depth: 0, parenDepth: 0, bracketDepth: 0, seenParenClose: false, seenArrow: false, inBlock: false, quote: null, tplStack: [], targetDepth: 1, targetParen: 0 };
  let active = null;
  let wrapperParenDepth = 0;
  let wrapperBracketDepth = 0;
  let inWrapper = false;

  for (let idx = 0; idx < lines.length; idx++) {
    const raw = lines[idx];
    const lineNo = idx + 1;
    const trimmed = raw.trim();
    const depthBefore = st.depth;
    const parenBefore = st.parenDepth;
    const bracketBefore = st.bracketDepth;
    const inCommentOrStr = st.inBlock || Boolean(st.quote);

    if (!inCommentOrStr && inWrapper && !active && depthBefore === 1 && parenBefore === wrapperParenDepth && bracketBefore === wrapperBracketDepth) {
      let candidate = null;
      const dm = trimmed.match(JS_DECL_RE);
      if (dm) {
        const isFn = /\bfunction\b/.test(trimmed.slice(0, trimmed.indexOf('(') >= 0 ? trimmed.indexOf('(') : trimmed.length));
        const isCls = Boolean(/^(?:export\s+(?:default\s+)?)?(?:abstract\s+)?class\b/.test(trimmed));
        const name = dm[3] || dm[5] || dm[6] || dm[7] || dm[8] || dm[9] || dm[10] || null;
        if (name) {
          const kind = (dm[3] || isFn) ? 'function'
            : (dm[5] || isCls) ? 'class'
              : dm[6] ? 'interface'
                : dm[7] ? 'type'
                  : (dm[8] || dm[9]) ? 'enum'
                    : 'const';
          const needsParenOrArrow = (kind === 'function' || (kind === 'const' && trimmed.includes('=>') && !/=\s*(?:async\s+)?function\b/.test(trimmed)));
          candidate = { name, kind, exported: Boolean(dm[1]), signature: cleanSig(raw), startLine: lineNo, endLine: lineNo, waitOpen: true, needsParenOrArrow, discardIfNoBody: false };
        }
      } else {
        const pm = trimmed.match(JS_OBJ_PROP_FN_RE);
        if (pm) {
          const isFnVal = /:\s*(?:async\s+)?function\b/.test(trimmed);
          candidate = { name: pm[1], kind: 'method', exported: false, signature: cleanSig(raw), startLine: lineNo, endLine: lineNo, waitOpen: true, needsParenOrArrow: !isFnVal, discardIfNoBody: false };
        } else {
          const mm = trimmed.match(JS_OBJ_METHOD_RE);
          if (mm && !CONTROL_KW.has(mm[1])) {
            candidate = { name: mm[1], kind: 'method', exported: false, signature: cleanSig(raw), startLine: lineNo, endLine: lineNo, waitOpen: true, needsParenOrArrow: true, discardIfNoBody: true };
          }
        }
      }

      if (candidate) {
        st.seenParenClose = false;
        st.seenArrow = false;
        st.targetDepth = 1;
        st.targetParen = wrapperParenDepth;
        const { braceEvents } = scanJsLine(raw, st, isJsx);
        const isBodyOpen = (e) => (
          e.type === 'open'
          && e.depthBefore === 1
          && (e.parenDepth === wrapperParenDepth ? (!candidate.needsParenOrArrow || e.seenParenClose || e.seenArrow) : e.seenArrow)
        );
        const bodyOpen = braceEvents.find(isBodyOpen);
        const bodyOpenIdx = bodyOpen ? braceEvents.indexOf(bodyOpen) : -1;
        const closedSameLine = bodyOpen && braceEvents.some((e, i) => i > bodyOpenIdx && e.type === 'close' && e.depthAfter <= 1);

        if (candidate.discardIfNoBody && !bodyOpen && st.parenDepth === wrapperParenDepth) {
          // Plain function call inside wrapper (e.g. `helper(a, b);`) — skip
          continue;
        }
        if (bodyOpen && !closedSameLine && st.depth > 1) {
          candidate.waitOpen = false;
          active = candidate;
          symbols.push(candidate);
        } else if (bodyOpen && closedSameLine) {
          candidate.endLine = lineNo;
          symbols.push(candidate);
        } else if (!candidate.discardIfNoBody && !bodyOpen && /[,;]\s*$/.test(trimmed) && st.parenDepth === wrapperParenDepth && st.depth === 1) {
          candidate.endLine = lineNo;
          symbols.push(candidate);
        } else if (!candidate.discardIfNoBody && candidate.kind === 'const' && st.parenDepth === wrapperParenDepth && st.depth === 1 && /=>\s*[^\s({]/.test(trimmed) && !/[+\-*/%&|^?:,(]\s*$/.test(trimmed)) {
          candidate.endLine = lineNo;
          symbols.push(candidate);
        } else {
          candidate.waitOpen = true;
          active = candidate;
          symbols.push(candidate);
        }
        continue;
      }
    }

    const { braceEvents } = scanJsLine(raw, st, isJsx);
    if (!inWrapper && depthBefore === 0 && st.depth >= 1) {
      const openZeros = braceEvents.filter((e) => e.type === 'open' && e.depthBefore === 0);
      const openZero = openZeros[openZeros.length - 1];
      if (openZero) {
        inWrapper = true;
        wrapperParenDepth = openZero.parenDepth;
        wrapperBracketDepth = st.bracketDepth;
        st.targetParen = wrapperParenDepth;
      }
    } else if (inWrapper && st.depth === 0) {
      if (active) {
        if (active.discardIfNoBody && active.waitOpen) {
          const idxSym = symbols.indexOf(active);
          if (idxSym >= 0) symbols.splice(idxSym, 1);
        } else {
          active.endLine = lineNo;
        }
        active = null;
      }
      inWrapper = false;
      continue;
    }

    if (active) {
      if (active.waitOpen) {
        const bodyOpen = braceEvents.find((e) => (
          e.type === 'open'
          && e.depthBefore === 1
          && (e.parenDepth === wrapperParenDepth ? (!active.needsParenOrArrow || e.seenParenClose || e.seenArrow) : e.seenArrow)
        ));
        if (bodyOpen) {
          active.waitOpen = false;
          const bodyOpenIdx = braceEvents.indexOf(bodyOpen);
          const closedSameLine = braceEvents.some((e, i) => i > bodyOpenIdx && e.type === 'close' && e.depthAfter <= 1);
          if (closedSameLine && st.depth <= 1) {
            active.endLine = lineNo;
            active = null;
            continue;
          }
        } else if (active.discardIfNoBody && st.parenDepth === wrapperParenDepth && st.depth === 1) {
          const idxSym = symbols.indexOf(active);
          if (idxSym >= 0) symbols.splice(idxSym, 1);
          active = null;
          continue;
        }
      }
      if (!active.waitOpen && st.depth <= 1 && braceEvents.some((e) => e.type === 'close')) {
        active.endLine = lineNo;
        active = null;
      }
    }
  }
  if (active) {
    if (active.discardIfNoBody && active.waitOpen) {
      const idxSym = symbols.indexOf(active);
      if (idxSym >= 0) symbols.splice(idxSym, 1);
    } else {
      active.endLine = lines.length;
    }
  }
  for (const s of symbols) { delete s.waitOpen; delete s.needsParenOrArrow; delete s.discardIfNoBody; }
  return symbols;
}

function parseJsTsRegistrations(lines, isJsx) {
  const symbols = [];
  const st = { depth: 0, parenDepth: 0, bracketDepth: 0, seenParenClose: false, seenArrow: false, inBlock: false, quote: null, tplStack: [] };
  let active = null;
  for (let idx = 0; idx < lines.length; idx++) {
    const raw = lines[idx];
    const lineNo = idx + 1;
    const trimmed = raw.trim();
    const depthBefore = st.depth;
    const inCommentOrStr = st.inBlock || Boolean(st.quote);
    if (!inCommentOrStr && !active && depthBefore === 0 && st.parenDepth === 0 && st.bracketDepth === 0) {
      const rm = trimmed.match(JS_REG_CALL_RE);
      if (rm) {
        const sym = { name: rm[2], kind: 'const', exported: false, signature: cleanSig(raw), startLine: lineNo, endLine: lineNo };
        scanJsLine(raw, st, isJsx);
        if (st.depth > 0 || st.parenDepth > 0 || st.bracketDepth > 0) active = sym;
        symbols.push(sym);
        continue;
      }
    }
    scanJsLine(raw, st, isJsx);
    if (active && !st.inBlock && !st.quote && st.depth === 0 && st.parenDepth === 0 && st.bracketDepth === 0) {
      active.endLine = lineNo;
      active = null;
    }
  }
  if (active) active.endLine = lines.length;
  return symbols;
}

export function parseJsTs(content, { isJsx = false } = {}) {
  const lines = String(content || '').split(/\r?\n/);
  const imports = [];
  const symbols = [];
  const st = { depth: 0, parenDepth: 0, bracketDepth: 0, seenParenClose: false, seenArrow: false, inBlock: false, quote: null, tplStack: [], targetDepth: 0, targetParen: 0 };
  let active = null;
  let inImport = false;

  for (let idx = 0; idx < lines.length; idx++) {
    const raw = lines[idx];
    const lineNo = idx + 1;
    const trimmed = raw.trim();
    const depthBefore = st.depth;
    const inCommentOrStr = st.inBlock || Boolean(st.quote);

    if (inImport && !inCommentOrStr) {
      const fromM = trimmed.match(/\bfrom\s+['"]([^'"]+)['"]/);
      if (fromM) { imports.push(fromM[1]); inImport = false; }
      scanJsLine(raw, st, isJsx);
      continue;
    }

    if (!inCommentOrStr && depthBefore === 0 && st.parenDepth === 0 && st.bracketDepth === 0) {
      if (/^import\b/.test(trimmed)) {
        const impM = trimmed.match(/^import\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/);
        if (impM) imports.push(impM[1]);
        else if (!/;\s*$/.test(trimmed)) inImport = true;
        scanJsLine(raw, st, isJsx);
        continue;
      }

      const dm = trimmed.match(JS_DECL_RE);
      if (dm) {
        const exported = Boolean(dm[1]);
        const isDefault = Boolean(dm[1] && /\bdefault\b/.test(dm[1]));
        const isFn = /\bfunction\b/.test(trimmed.slice(0, trimmed.indexOf('(') >= 0 ? trimmed.indexOf('(') : trimmed.length));
        const isCls = Boolean(/^(?:export\s+(?:default\s+)?)?(?:abstract\s+)?class\b/.test(trimmed));
        const name = dm[3] || dm[5] || dm[6] || dm[7] || dm[8] || dm[9] || dm[10] || (isDefault && (isFn || isCls) ? 'default' : null);
        if (name) {
          const kind = (dm[3] || (isDefault && isFn && !dm[10])) ? 'function'
            : (dm[5] || (isDefault && isCls)) ? 'class'
              : dm[6] ? 'interface'
                : dm[7] ? 'type'
                  : (dm[8] || dm[9]) ? 'enum'
                    : 'const';
          const needsParenOrArrow = (kind === 'function' || (kind === 'const' && trimmed.includes('=>') && !/=\s*(?:async\s+)?function\b/.test(trimmed)));
          st.seenParenClose = false;
          st.seenArrow = false;
          const sym = { name, kind, exported, signature: cleanSig(raw), startLine: lineNo, endLine: lineNo, waitOpen: true, needsParenOrArrow };
          const { braceEvents } = scanJsLine(raw, st, isJsx);

          if (kind === 'type') {
            sym.endLine = lineNo;
            if (!/;\s*$/.test(trimmed) && st.depth > 0) {
              sym.waitOpen = false;
              active = sym;
            }
            symbols.push(sym);
            continue;
          }

          const isBodyOpen = (e) => (
            e.type === 'open'
            && e.depthBefore === 0
            && (e.parenDepth === 0 ? (!needsParenOrArrow || e.seenParenClose || e.seenArrow) : e.seenArrow)
          );
          const bodyOpenedEvent = braceEvents.find(isBodyOpen);
          const closedAfterBody = bodyOpenedEvent && braceEvents.some((e) => e.type === 'close' && e.depthAfter === 0 && braceEvents.indexOf(e) > braceEvents.indexOf(bodyOpenedEvent));

          if (bodyOpenedEvent && !closedAfterBody && st.depth > 0) {
            sym.waitOpen = false;
            active = sym;
          } else if (bodyOpenedEvent && closedAfterBody && st.depth === 0) {
            sym.endLine = lineNo;
          } else if (!bodyOpenedEvent && /;\s*$/.test(trimmed) && st.parenDepth === 0) {
            sym.endLine = lineNo;
          } else if (kind === 'const' && st.parenDepth === 0 && st.depth === 0 && /=>\s*[^\s({]/.test(trimmed) && !/[+\-*/%&|^?:,(]\s*$/.test(trimmed)) {
            // Single-expression ASI arrow function (e.g. `export const add = (a, b) => a + b`)
            sym.endLine = lineNo;
          } else if (!bodyOpenedEvent && (st.parenDepth > 0 || st.depth === 0)) {
            sym.waitOpen = true;
            active = sym;
          }
          symbols.push(sym);
          continue;
        }
      }

      const evm = trimmed.match(JS_EXPORT_VAL_RE);
      if (evm) {
        const sym = { name: evm[1], kind: 'const', exported: true, signature: cleanSig(raw), startLine: lineNo, endLine: lineNo, waitOpen: false, trackBalanced: true };
        scanJsLine(raw, st, isJsx);
        if (st.depth > 0 || st.parenDepth > 0 || st.bracketDepth > 0) {
          active = sym;
        } else if (!/;\s*$/.test(trimmed) && /[=([{,?:]\s*$/.test(trimmed)) {
          sym.waitOpen = true;
          active = sym;
        }
        symbols.push(sym);
        continue;
      }
    }

    const { braceEvents } = scanJsLine(raw, st, isJsx);
    if (active) {
      if (active.trackBalanced) {
        if (active.waitOpen) {
          if (st.depth > 0 || st.parenDepth > 0 || st.bracketDepth > 0) {
            active.waitOpen = false;
          } else if (trimmed && !trimmed.startsWith('//') && !trimmed.startsWith('/*') && !/[=([{,?:]\s*$/.test(trimmed)) {
            active.endLine = lineNo;
            active = null;
          }
        }
        if (active && !active.waitOpen && !st.inBlock && !st.quote && st.depth === 0 && st.parenDepth === 0 && st.bracketDepth === 0) {
          active.endLine = lineNo;
          active = null;
        }
        continue;
      }
      if (active.waitOpen) {
        const bodyOpen = braceEvents.find((e) => (
          e.type === 'open'
          && e.depthBefore === 0
          && (e.parenDepth === 0 ? (!active.needsParenOrArrow || e.seenParenClose || e.seenArrow) : e.seenArrow)
        ));
        if (bodyOpen) {
          active.waitOpen = false;
          const closedSameLine = braceEvents.some((e) => e.type === 'close' && e.depthAfter === 0 && braceEvents.indexOf(e) > braceEvents.indexOf(bodyOpen));
          if (closedSameLine && st.depth === 0) {
            active.endLine = lineNo;
            active = null;
            continue;
          }
        }
      }
      if (!active.waitOpen && st.depth === 0 && (braceEvents.some((e) => e.type === 'close') || (active.kind === 'type' && /;\s*$/.test(trimmed)))) {
        active.endLine = lineNo;
        active = null;
      }
    }
  }
  if (active) active.endLine = lines.length;
  for (const s of symbols) { delete s.waitOpen; delete s.needsParenOrArrow; delete s.trackBalanced; }
  if (symbols.length === 0) {
    const wrapped = parseJsTsWrapped(lines, isJsx);
    if (wrapped.length > 0) return { imports: [...new Set(imports)], symbols: wrapped };
    const regs = parseJsTsRegistrations(lines, isJsx);
    if (regs.length > 0) return { imports: [...new Set(imports)], symbols: regs };
  }
  return { imports: [...new Set(imports)], symbols };
}

function scanPythonTripleQuote(raw, currentTriple) {
  let i = 0;
  let quote = null;
  let triple = currentTriple;
  while (i < raw.length) {
    const ch = raw[i];
    if (triple) {
      if (raw.startsWith(triple, i)) {
        triple = null;
        i += 3;
        continue;
      }
      i += 1;
      continue;
    }
    if (quote) {
      if (ch === '\\') { i += 2; continue; }
      if (ch === quote) quote = null;
      i += 1;
      continue;
    }
    if (ch === '#') break;
    if (raw.startsWith('"""', i) || raw.startsWith("'''", i)) {
      triple = raw.slice(i, i + 3);
      i += 3;
      continue;
    }
    if (ch === '"' || ch === '\'') {
      quote = ch;
      i += 1;
      continue;
    }
    i += 1;
  }
  return triple;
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
      tripleQuote = scanPythonTripleQuote(raw, tripleQuote);
      continue;
    }

    const nextTriple = scanPythonTripleQuote(raw, null);
    if (nextTriple !== null) {
      tripleQuote = nextTriple;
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
      const fromM = trimmed.match(/^from\s+([A-Za-z0-9_.]+)\s+import\b/);
      if (fromM) {
        imports.push(fromM[1]);
      } else {
        const impM = trimmed.match(/^import\s+(.+)$/);
        if (impM) {
          const cleanList = impM[1].split('#')[0];
          for (const part of cleanList.split(',')) {
            const mod = part.trim().split(/\s+as\s+/i)[0].trim();
            if (mod) imports.push(mod);
          }
        }
      }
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

function scanSqlLine(raw, st) {
  let clean = '';
  let hasSemi = false;
  let i = 0;
  while (i < raw.length) {
    const ch = raw[i];
    const next = raw[i + 1] || '';
    if (st.inBlock) {
      if (ch === '*' && next === '/') { st.inBlock = false; i += 2; continue; }
      i += 1; continue;
    }
    if (st.dollarTag) {
      if (raw.startsWith(st.dollarTag, i)) {
        i += st.dollarTag.length;
        st.dollarTag = null;
        continue;
      }
      i += 1; continue;
    }
    if (st.inQuote) {
      if (ch === '\'') {
        if (next === '\'') { i += 2; continue; }
        st.inQuote = false;
        i += 1; continue;
      }
      i += 1; continue;
    }
    if (ch === '-' && next === '-') break;
    if (ch === '/' && next === '*') { st.inBlock = true; i += 2; continue; }
    if (ch === '\'') { st.inQuote = true; clean += ' '; i += 1; continue; }
    if (ch === '$') {
      const dm = raw.slice(i).match(/^\$([A-Za-z_]\w*)?\$/);
      if (dm) {
        st.dollarTag = dm[0];
        clean += ' ';
        i += dm[0].length;
        continue;
      }
    }
    if (ch === ';') hasSemi = true;
    clean += ch;
    i += 1;
  }
  return { clean, hasSemi };
}

export function parseSql(content) {
  const lines = String(content || '').split(/\r?\n/);
  const symbols = [];
  const st = { inBlock: false, inQuote: false, dollarTag: null };
  let active = null;
  const CREATE_RE = /^\s*CREATE\s+(?:OR\s+REPLACE\s+)?(?:TEMP(?:ORARY)?\s+)?(?:UNIQUE\s+)?(MATERIALIZED\s+VIEW|TABLE|VIEW|INDEX|FUNCTION|PROCEDURE|TRIGGER|TYPE|SCHEMA)\s+(?:IF\s+NOT\s+EXISTS\s+)?([`"[\]A-Za-z0-9_.]+)/i;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const lineNo = i + 1;
    const { clean, hasSemi } = scanSqlLine(raw, st);
    if (!active) {
      const m = clean.match(CREATE_RE);
      if (m) {
        const name = m[2].replace(/[`"[\]]/g, '');
        const kind = m[1].replace(/\s+/g, ' ').toLowerCase();
        active = { name, kind, exported: true, signature: `CREATE ${kind.toUpperCase()} ${name}`, startLine: lineNo, endLine: lineNo };
        symbols.push(active);
        if (hasSemi) active = null;
      }
    } else if (hasSemi) {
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
      const kind = Array.isArray(parsed) ? `array(${parsed.length})` : (parsed === null ? 'null' : typeof parsed);
      return { imports: [], symbols: [{ name: '$root', kind, exported: true, signature: `$root: ${kind}`, startLine: 1, endLine: 1 }], parsedJson: parsed };
    }
    const symbols = Object.entries(parsed).map(([k, v]) => {
      const kind = Array.isArray(v)
        ? `array(${v.length})`
        : (v === null ? 'null' : (typeof v === 'object' ? `object(${Object.keys(v).length})` : typeof v));
      const preview = (v === null || typeof v !== 'object')
        ? ((isSensitiveKey(k) && v !== null) ? ' = [REDACTED]' : ` = ${JSON.stringify(v).slice(0, 32)}`)
        : '';
      return { name: k, kind, exported: true, signature: `${k}: ${kind}${preview}`, startLine: 1, endLine: 1 };
    });
    return { imports: [], symbols, parsedJson: parsed };
  } catch {
    return { imports: [], symbols: [], parsedJson: undefined };
  }
}

function skipRustCharLiteral(line, startIdx) {
  // Handle single-char literal like 'a', '"', '}', or escaped '\n', '\'', '\x41', '\u{1F600}'
  const i = startIdx + 1;
  if (i >= line.length) return -1;
  if (line[i] === '\\') {
    if (line[i + 1] === 'u' && line[i + 2] === '{') {
      const closeBrace = line.indexOf('}', i + 3);
      if (closeBrace !== -1 && line[closeBrace + 1] === '\'') return closeBrace + 2;
      return -1;
    }
    if (line[i + 1] === 'x') {
      if (i + 4 < line.length && line[i + 4] === '\'') return i + 5;
      return -1;
    }
    if (i + 2 < line.length && line[i + 2] === '\'') return i + 3;
    return -1;
  }
  if (i + 1 < line.length && line[i] !== '\'' && line[i + 1] === '\'') return i + 2;
  return -1;
}

function scanSimpleBraces(line, st, opts = {}) {
  const { allowBacktickRaw = false, lang = '' } = opts;
  const isRust = lang === 'rs';
  const isGo = lang === 'go';
  let i = 0;
  let opened = false;
  let closed = false;
  while (i < line.length) {
    const ch = line[i];
    const next = line[i + 1] || '';
    if (st.blockDepth > 0) {
      if (isRust && ch === '/' && next === '*') { st.blockDepth += 1; i += 2; continue; }
      if (ch === '*' && next === '/') { st.blockDepth -= 1; i += 2; continue; }
      i += 1; continue;
    }
    if (st.rawHashes >= 0) {
      if (ch === '"') {
        let hashes = 0;
        while (hashes < st.rawHashes && line[i + 1 + hashes] === '#') hashes += 1;
        if (hashes === st.rawHashes) {
          i += 1 + st.rawHashes;
          st.rawHashes = -1;
          continue;
        }
      }
      i += 1; continue;
    }
    if (st.quote) {
      if (st.quote !== '`' && ch === '\\') { i += 2; continue; }
      if (ch === st.quote) st.quote = null;
      i += 1; continue;
    }
    if (ch === '/' && next === '/') break;
    if (ch === '/' && next === '*') { st.blockDepth = 1; i += 2; continue; }
    if (isRust && (ch === 'r' || (ch === 'b' && next === 'r'))) {
      const prev = i > 0 ? line[i - 1] : '';
      if (!/[A-Za-z0-9_]/.test(prev)) {
        const start = ch === 'b' ? i + 2 : i + 1;
        let h = 0;
        while (line[start + h] === '#') h += 1;
        if (line[start + h] === '"') {
          st.rawHashes = h;
          i = start + h + 1;
          continue;
        }
      }
    }
    if (isRust && ch === 'b' && next === '\'') {
      const prev = i > 0 ? line[i - 1] : '';
      if (!/[A-Za-z0-9_]/.test(prev)) {
        const end = skipRustCharLiteral(line, i + 1);
        if (end !== -1) { i = end; continue; }
      }
    }
    if (isRust && ch === '\'') {
      const end = skipRustCharLiteral(line, i);
      if (end !== -1) { i = end; continue; }
      i += 1; continue; // Rust lifetime
    }
    if (isGo && ch === '\'') {
      let j = i + 1;
      while (j < line.length) {
        if (line[j] === '\\') { j += 2; continue; }
        if (line[j] === '\'') { j += 1; break; }
        j += 1;
      }
      i = j;
      continue;
    }
    if (ch === '"' || (allowBacktickRaw && ch === '`')) { st.quote = ch; i += 1; continue; }
    if (ch === '(') st.parenDepth = (st.parenDepth || 0) + 1;
    else if (ch === ')') st.parenDepth = Math.max(0, (st.parenDepth || 0) - 1);
    else if (ch === '{') { st.depth += 1; opened = true; }
    else if (ch === '}') { st.depth = Math.max(0, st.depth - 1); closed = true; }
    i += 1;
  }
  return { opened, closed };
}

export function parseGo(content) {
  const lines = String(content || '').split(/\r?\n/);
  const imports = [];
  const symbols = [];
  const st = { depth: 0, parenDepth: 0, blockDepth: 0, rawHashes: -1, quote: null };
  let inImportBlock = false;
  let active = null;

  const FUNC_RE = /^func\s+(?:\([^)]+\)\s*)?([A-Za-z_]\w*)(?:\s*\[[^\]]+\])?\s*\(/;
  const TYPE_RE = /^type\s+([A-Za-z_]\w*)\s+(struct|interface|[^\s{]+)/;
  const VAR_RE = /^(var|const)\s+([A-Za-z_]\w*)\b/;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const lineNo = i + 1;
    const trimmed = raw.trim();
    const inCommentOrStr = st.blockDepth > 0 || Boolean(st.quote);
    const depthBefore = st.depth;

    if (!inCommentOrStr && depthBefore === 0 && st.parenDepth === 0) {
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
      const vm = (!fm && !tm) ? trimmed.match(VAR_RE) : null;
      if (fm || tm || vm) {
        const name = fm ? fm[1] : (tm ? tm[1] : vm[2]);
        const kind = fm ? 'function' : (tm ? (tm[2] === 'struct' || tm[2] === 'interface' ? tm[2] : 'type') : vm[1]);
        const sym = {
          name,
          kind,
          exported: /^[A-Z]/.test(name),
          signature: cleanSig(raw),
          startLine: lineNo,
          endLine: lineNo,
          waitOpen: false,
        };
        const { opened } = scanSimpleBraces(raw, st, { allowBacktickRaw: true, lang: 'go' });
        if (opened && st.depth > 0) {
          active = sym;
        } else if (!opened && fm && st.parenDepth > 0) {
          sym.waitOpen = true;
          active = sym;
        }
        symbols.push(sym);
        continue;
      }
    }

    const { opened, closed } = scanSimpleBraces(raw, st, { allowBacktickRaw: true, lang: 'go' });
    if (active) {
      if (active.waitOpen && opened && st.depth > 0) active.waitOpen = false;
      if (!active.waitOpen && closed && st.depth === 0) {
        active.endLine = lineNo;
        active = null;
      }
    }
  }
  if (active) active.endLine = lines.length;
  for (const s of symbols) delete s.waitOpen;
  return { imports: [...new Set(imports)], symbols };
}

export function parseRust(content) {
  const lines = String(content || '').split(/\r?\n/);
  const imports = [];
  const symbols = [];
  const st = { depth: 0, parenDepth: 0, blockDepth: 0, rawHashes: -1, quote: null };
  let active = null;
  let inUse = false;
  let useBuf = '';

  const ITEM_RE = /^(?:pub(?:\([^)]*\))?\s+)?(?:const\s+(?=(?:async\s+|unsafe\s+)?fn\b))?(?:async\s+)?(?:unsafe\s+)?(fn|struct|enum|trait|impl|mod|type|const|static|macro_rules!)\s*(?:<[^>]+>\s*)?([A-Za-z_]\w*)/;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const lineNo = i + 1;
    const trimmed = raw.trim();
    const inCommentOrStr = st.blockDepth > 0 || st.rawHashes >= 0 || Boolean(st.quote);
    const depthBefore = st.depth;

    if (!inCommentOrStr && depthBefore === 0) {
      if (inUse) {
        useBuf += ` ${trimmed}`;
        if (trimmed.includes(';')) {
          const cleaned = useBuf.replace(/;[\s\S]*$/, '').replace(/\s+/g, ' ').trim();
          if (cleaned) imports.push(cleaned);
          inUse = false;
          useBuf = '';
        }
        continue;
      }
      const um = trimmed.match(/^(?:pub(?:\([^)]*\))?\s+)?use\s+([\s\S]*)$/);
      if (um) {
        if (um[1].includes(';')) {
          imports.push(um[1].split(';')[0].trim());
        } else {
          inUse = true;
          useBuf = um[1].trim();
        }
        continue;
      }

      const im = trimmed.match(ITEM_RE);
      if (im) {
        const kw = im[1];
        let name = im[2];
        if (kw === 'impl') {
          const forM = trimmed.match(/\bfor\s+([A-Za-z_]\w*)/);
          if (forM) name = `${name} for ${forM[1]}`;
        }
        const kind = kw === 'fn' ? 'function' : kw === 'macro_rules!' ? 'macro' : kw;
        const sym = {
          name,
          kind,
          exported: /^pub\b/.test(trimmed),
          signature: cleanSig(raw),
          startLine: lineNo,
          endLine: lineNo,
          waitOpen: !raw.includes('{') && !trimmed.endsWith(';'),
        };
        const { opened } = scanSimpleBraces(raw, st, { allowBacktickRaw: false, lang: 'rs' });
        if (opened && st.depth > 0) {
          sym.waitOpen = false;
          active = sym;
        } else if (opened && st.depth === 0) {
          sym.waitOpen = false;
        } else if (!trimmed.endsWith(';') && sym.waitOpen) {
          active = sym;
        }
        symbols.push(sym);
        continue;
      }
    }

    const { opened, closed } = scanSimpleBraces(raw, st, { allowBacktickRaw: false, lang: 'rs' });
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
  const TOP_KEY_RE = /^([^\s:#"'][^\s:#]*|"[^"]+"|'[^']+')\s*:(?:\s+(.*)|\s*)$/;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const lineNo = i + 1;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    if (trimmed === '---' || trimmed === '...') {
      if (active) {
        active.endLine = i;
        while (active.endLine > active.startLine && !lines[active.endLine - 1].trim()) active.endLine -= 1;
        active = null;
      }
      continue;
    }
    const indent = raw.match(/^\s*/)[0].length;
    if (indent === 0) {
      const m = raw.match(TOP_KEY_RE);
      if (m) {
        if (active) {
          active.endLine = i;
          while (active.endLine > active.startLine && !lines[active.endLine - 1].trim()) active.endLine -= 1;
        }
        const name = m[1].replace(/^['"]|['"]$/g, '');
        const rest = (m[2] || '').trim();
        const preview = rest
          ? (isSensitiveKey(name) ? ': [REDACTED]' : (rest.length <= 40 ? `: ${rest}` : ':'))
          : ':';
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

function stripTomlCommentAndTrackMl(raw, mlQuote) {
  let out = '';
  let i = 0;
  let quote = null;
  let ml = mlQuote;
  while (i < raw.length) {
    const ch = raw[i];
    if (ml) {
      if (ml === '"""' && ch === '\\') { i += 2; continue; }
      if (raw.startsWith(ml, i)) {
        ml = null;
        out += raw.slice(i, i + 3);
        i += 3;
        continue;
      }
      i += 1;
      continue;
    }
    if (quote) {
      if (quote === '"' && ch === '\\') {
        out += raw.slice(i, i + 2);
        i += 2;
        continue;
      }
      out += ch;
      if (ch === quote) quote = null;
      i += 1;
      continue;
    }
    if (raw.startsWith('"""', i) || raw.startsWith("'''", i)) {
      ml = raw.slice(i, i + 3);
      out += ml;
      i += 3;
      continue;
    }
    if (ch === '#') break;
    if (ch === '"' || ch === '\'') {
      quote = ch;
      out += ch;
      i += 1;
      continue;
    }
    out += ch;
    i += 1;
  }
  return { clean: out.trim(), mlQuote: ml };
}

export function parseToml(content) {
  const lines = String(content || '').split(/\r?\n/);
  const symbols = [];
  let active = null;
  let seenSection = false;
  let mlQuote = null;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const lineNo = i + 1;
    const wasInMl = Boolean(mlQuote);
    const { clean, mlQuote: nextMl } = stripTomlCommentAndTrackMl(raw, mlQuote);
    mlQuote = nextMl;
    if (wasInMl || !clean) continue;

    const arrM = clean.match(/^\[\[(.+)\]\]$/);
    const tblM = !arrM ? clean.match(/^\[([^[\]]+)\]$/) : null;
    if (arrM || tblM) {
      const inner = (arrM ? arrM[1] : tblM[1]).trim();
      if (!inner) continue;
      seenSection = true;
      if (active) {
        active.endLine = i;
        while (active.endLine > active.startLine && !lines[active.endLine - 1].trim()) active.endLine -= 1;
      }
      const open = arrM ? '[[' : '[';
      const close = arrM ? ']]' : ']';
      active = {
        name: inner,
        kind: arrM ? 'array-table' : 'table',
        exported: true,
        signature: `${open}${inner}${close}`,
        startLine: lineNo,
        endLine: lineNo,
      };
      symbols.push(active);
      continue;
    }
    if (!seenSection) {
      const kv = clean.match(/^("[^"]+"|'[^']+'|[A-Za-z0-9_.-]+)\s*=\s*(.+)$/);
      if (kv) {
        const key = kv[1].replace(/^['"]|['"]$/g, '');
        const rawVal = kv[2].trim();
        const val = isSensitiveKey(key) ? '[REDACTED]' : rawVal.slice(0, 32);
        symbols.push({ name: key, kind: 'key', exported: true, signature: `${key} = ${val}`, startLine: lineNo, endLine: lineNo });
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
                : parseJsTs(content, { isJsx: lang === 'jsx' || lang === 'tsx' });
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
    if (item.symbols.length > 40) {
      lines.push(`  ... (+${item.symbols.length - 40} more)`);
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
