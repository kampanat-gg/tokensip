/**
 * tokensip — Zero-Dependency STDIO MCP Server (JSON-RPC 2.0)
 * Auto-detects both NDJSON (newline-delimited JSON) and `Content-Length:` framing.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PACKAGE_VERSION,
  assertInsideRoot,
  bm25Search,
  estimateTokens,
  formatIndexOutput,
  formatItemL0,
  formatItemL1,
  formatItemL2,
  loadCorpus,
  resolveTargetFast,
} from './engine.mjs';
import { formatStatsReport, readStats, recordSavings } from './stats.mjs';

const SERVER_INFO = { name: 'tokensip', version: PACKAGE_VERSION };
const DEFAULT_PROTOCOL = '2024-11-05';
const SUPPORTED_PROTOCOLS = new Set(['2024-11-05', '2025-03-26', '2025-06-18', '2025-11-25']);
const MAX_BUFFER_BYTES = 10 * 1024 * 1024;
const MAX_HEADER_BYTES = 8 * 1024;
const MAX_FRAME_BYTES = 4 * 1024 * 1024;

const ROOT_ARG_SCHEMA = {
  type: 'string',
  description: 'Optional workspace root name or path when multiple workspaces are open (must match an authorized MCP root).',
};

export const MCP_TOOLS = [
  {
    name: 'sip_index',
    description: 'Return L0 1-line index stubs (or automatic directory rollup above 80 files) for active docs and code files. Always call this before reading full files.',
    inputSchema: {
      type: 'object',
      properties: {
        dir: { type: 'string', description: 'Optional relative subfolder to zoom into (e.g. "src/modules/auth").' },
        flat: { type: 'boolean', description: 'Force flat file list even above 80 files.' },
        scope: { type: 'string', enum: ['all', 'docs', 'code'], description: 'Filter corpus scope (default all).' },
        includeDeprecated: { type: 'boolean', description: 'Include deprecated/superseded docs (default false).' },
        root: ROOT_ARG_SCHEMA,
      },
      additionalProperties: false,
    },
  },
  {
    name: 'sip_pack',
    description: 'Return L1 zero-extract semantic pack (Markdown) or bodyless code/SQL/JSON skeleton with line ranges.',
    inputSchema: {
      type: 'object',
      properties: {
        target: { type: 'string', description: 'Relative file path or doc ID.' },
        root: ROOT_ARG_SCHEMA,
      },
      required: ['target'],
      additionalProperties: false,
    },
  },
  {
    name: 'sip_extract',
    description: 'Extract L2 heading section / symbol / SQL object / JSON path / line range (e.g. "L10-L50"), or L3 full verbatim lossless file.',
    inputSchema: {
      type: 'object',
      properties: {
        target: { type: 'string', description: 'Relative file path or doc ID.' },
        section: { type: 'string', description: 'Heading substring (md), symbol name (code/sql), dot-path (json), or line range (e.g. "L10-L50") for L2.' },
        level: { type: 'integer', enum: [2, 3], description: '2 = section/symbol/line-range/TOC extract, 3 = full lossless file.' },
        root: ROOT_ARG_SCHEMA,
      },
      required: ['target'],
      additionalProperties: false,
    },
  },
  {
    name: 'sip_search',
    description: 'BM25 search across active docs and code (auto-filters deprecated/superseded docs). Returns L1 packs/skeletons by default.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Keywords, symbol names, domain IDs, or question terms.' },
        dir: { type: 'string', description: 'Optional relative subfolder to scope search (e.g. "src/auth").' },
        scope: { type: 'string', enum: ['all', 'docs', 'code'], description: 'Filter corpus scope (default all).' },
        top: { type: 'integer', description: 'Max results to return (default 5).' },
        level: { type: 'integer', enum: [0, 1, 2], description: 'Output detail level (default 1).' },
        includeDeprecated: { type: 'boolean', description: 'Include deprecated/superseded docs.' },
        root: ROOT_ARG_SCHEMA,
      },
      required: ['query'],
      additionalProperties: false,
    },
  },
  {
    name: 'sip_stats',
    description: 'Return local token and estimated USD ROI savings report.',
    inputSchema: {
      type: 'object',
      properties: {
        root: ROOT_ARG_SCHEMA,
      },
      additionalProperties: false,
    },
  },
];

function toolText(text, isError = false) {
  return { content: [{ type: 'text', text }], ...(isError ? { isError: true } : {}) };
}

function sanitizeError(err, fallback = 'Operation failed') {
  if (!err) return fallback;
  if (err.code === 'ENOTDIR') return 'Target path is not a directory';
  if (err.code === 'ENOENT') return 'Target path not found';
  if (err.code === 'EACCES' || err.code === 'EPERM') return 'Permission denied';
  const msg = String(err.message || fallback);
  return msg.replace(/(?:[A-Za-z]:\\|\/)[^\s'"]+/g, '<path>');
}

function resolveScopedDir(rootDir, docsDir, requestedDir) {
  const baseAbs = assertInsideRoot(rootDir, docsDir);
  const req = (typeof requestedDir === 'string' && requestedDir.trim()) ? requestedDir.trim() : docsDir;
  const reqAbs = assertInsideRoot(rootDir, req);
  if (reqAbs !== baseAbs && !reqAbs.startsWith(baseAbs + path.sep)) {
    throw new Error(`Path escapes configured directory scope: ${req}`);
  }
  return req;
}

function resolveEffectiveScope(defaultScope, requestedScope) {
  const base = ['all', 'docs', 'code'].includes(defaultScope) ? defaultScope : 'all';
  if (requestedScope === undefined) return base;
  if (!['all', 'docs', 'code'].includes(requestedScope)) return null;
  if (base !== 'all' && requestedScope !== base) return null;
  return requestedScope;
}

function realpathSafe(p) {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
}

function makeRootEntry(rawPath, rawName) {
  const resolved = path.resolve(rawPath);
  const realPath = realpathSafe(resolved);
  const name = (typeof rawName === 'string' && rawName.trim())
    ? rawName.trim()
    : (path.basename(resolved) || resolved);
  return { path: resolved, realPath, name };
}

function normalizeAllowedRoots(rootDir, rawRoots) {
  const seen = new Set();
  const out = [];
  if (Array.isArray(rawRoots) && rawRoots.length > 0) {
    for (const item of rawRoots) {
      if (!item) continue;
      const p = typeof item === 'string' ? item : item.path;
      if (typeof p !== 'string' || !p.trim()) continue;
      const entry = makeRootEntry(p, typeof item === 'object' ? item.name : undefined);
      if (seen.has(entry.realPath)) continue;
      seen.add(entry.realPath);
      out.push(entry);
    }
  }
  if (out.length === 0) {
    out.push(makeRootEntry(rootDir));
  }
  return out;
}

function isPathWithin(absTarget, realTarget, rootEntry) {
  const lexMatch = absTarget === rootEntry.path || absTarget.startsWith(rootEntry.path + path.sep);
  const realMatch = realTarget === rootEntry.realPath || realTarget.startsWith(rootEntry.realPath + path.sep);
  return realMatch && (lexMatch || realTarget.startsWith(rootEntry.realPath + path.sep) || realTarget === rootEntry.realPath);
}

function formatMultiRootHint(selected, roots) {
  if (!Array.isArray(roots) || roots.length <= 1) return '';
  const others = roots.filter((r) => r.realPath !== selected.realPath).map((r) => r.name);
  if (!others.length) return '';
  return `\n\n[workspace: ${selected.name} | other roots: ${others.join(', ')} — pass root="<name>" to switch]`;
}

function resolveRootForCall(activeRootDir, allowedRoots, name, safeArgs) {
  const roots = normalizeAllowedRoots(activeRootDir, allowedRoots);
  if (safeArgs.root !== undefined) {
    if (typeof safeArgs.root !== 'string' || !safeArgs.root.trim()) {
      return { error: 'Invalid argument: root must be a non-empty string' };
    }
    const raw = safeArgs.root.trim();
    let asPath = null;
    if (raw.startsWith('file://')) {
      try {
        asPath = path.resolve(fileURLToPath(raw));
      } catch {
        return { error: `Root not allowed: "${raw}". Allowed workspace root(s): ${roots.map((r) => r.name).join(', ')}` };
      }
    } else if (path.isAbsolute(raw)) {
      asPath = path.resolve(raw);
    }
    if (asPath !== null) {
      const asReal = realpathSafe(asPath);
      const matched = roots.find((r) => r.path === asPath || r.realPath === asReal);
      if (matched) return { selected: matched, roots };
      return { error: `Root not allowed: "${raw}". Allowed workspace root(s): ${roots.map((r) => r.name).join(', ')}` };
    }
    let matches = roots.filter((r) => r.name === raw || path.basename(r.path) === raw);
    if (matches.length === 0) {
      const lower = raw.toLowerCase();
      matches = roots.filter((r) => r.name.toLowerCase() === lower || path.basename(r.path).toLowerCase() === lower);
    }
    if (matches.length === 1) return { selected: matches[0], roots };
    if (matches.length > 1) {
      return { error: `Ambiguous root "${raw}" matches multiple workspaces; pass the full workspace path instead.` };
    }
    return { error: `Root not allowed: "${raw}". Allowed workspace root(s): ${roots.map((r) => r.name).join(', ')}` };
  }

  if (roots.length > 1) {
    const isDirTool = name === 'sip_index' || name === 'sip_search';
    const isTargetTool = name === 'sip_pack' || name === 'sip_extract';
    const candidate = isDirTool ? safeArgs.dir : (isTargetTool ? safeArgs.target : undefined);
    if (typeof candidate === 'string' && path.isAbsolute(candidate.trim())) {
      const candAbs = path.resolve(candidate.trim());
      const candReal = realpathSafe(candAbs);
      let best = null;
      for (const r of roots) {
        if (!isPathWithin(candAbs, candReal, r)) continue;
        if (!best || r.realPath.length > best.realPath.length) best = r;
      }
      if (best) {
        const lexMatch = candAbs === best.path || candAbs.startsWith(best.path + path.sep);
        const rel = lexMatch
          ? path.relative(best.path, candAbs).replace(/\\/g, '/')
          : path.relative(best.realPath, candReal).replace(/\\/g, '/');
        if (isDirTool) return { selected: best, roots, effectiveDir: rel || '.' };
        if (isTargetTool && rel) return { selected: best, roots, effectiveTarget: rel };
        return { selected: best, roots };
      }
    }
  }

  return { selected: roots[0], roots };
}

export function handleToolCall(rootDir, docsDir, name, args = {}, defaultScope = 'all', options = {}) {
  const safeArgs = (args && typeof args === 'object' && !Array.isArray(args)) ? args : {};
  const rootInfo = resolveRootForCall(rootDir, options && options.allowedRoots, name, safeArgs);
  if (rootInfo.error) {
    return toolText(rootInfo.error, true);
  }
  const activeRoot = rootInfo.selected.path;
  const multiRootHint = formatMultiRootHint(rootInfo.selected, rootInfo.roots);
  const scope = resolveEffectiveScope(defaultScope, safeArgs.scope);
  if (!scope) {
    return toolText(`Invalid or disallowed scope: ${String(safeArgs.scope)}`, true);
  }
  const opts = { dir: docsDir, scope, includeDeprecated: Boolean(safeArgs.includeDeprecated) };

  if (name === 'sip_index') {
    let requestedDir;
    try {
      const rawDir = rootInfo.effectiveDir !== undefined ? rootInfo.effectiveDir : safeArgs.dir;
      requestedDir = resolveScopedDir(activeRoot, docsDir, rawDir);
    } catch (err) {
      return toolText(String(err.message || 'Path escapes workspace root'), true);
    }
    let corpus;
    try {
      corpus = loadCorpus(activeRoot, { ...opts, dir: requestedDir });
    } catch (err) {
      return toolText(sanitizeError(err, 'Failed to index directory'), true);
    }
    const { activeDocs, skippedDeprecated, totalFullTok } = corpus;
    const { text } = formatIndexOutput(activeDocs, { flat: Boolean(safeArgs.flat) });
    const body = text || `No active files found in ${requestedDir}/`;
    const note = skippedDeprecated && !opts.includeDeprecated ? `\n\n(${skippedDeprecated} deprecated/superseded doc(s) hidden)` : '';
    const out = `${body}${note}`;
    recordSavings(activeRoot, { action: 'sip_index', fullTok: totalFullTok, servedTok: estimateTokens(out) });
    return toolText(`${out}${multiRootHint}`);
  }

  if (name === 'sip_pack') {
    const rawTarget = rootInfo.effectiveTarget !== undefined ? rootInfo.effectiveTarget : safeArgs.target;
    if (typeof rawTarget !== 'string' || !rawTarget.trim()) {
      return toolText('Missing required argument: target', true);
    }
    let item;
    try {
      item = resolveTargetFast(activeRoot, rawTarget, { docsDir, scope: defaultScope, includeDeprecated: true });
    } catch (err) {
      const msg = String(err?.message || '');
      return toolText(msg.includes('escapes') ? msg : sanitizeError(err, 'Failed to read target'), true);
    }
    if (!item) return toolText(`File not found: ${rawTarget}`, true);
    const out = formatItemL1(item);
    recordSavings(activeRoot, { action: 'sip_pack', fullTok: item.estFullTok, servedTok: estimateTokens(out) });
    return toolText(out);
  }

  if (name === 'sip_extract') {
    const rawTarget = rootInfo.effectiveTarget !== undefined ? rootInfo.effectiveTarget : safeArgs.target;
    if (typeof rawTarget !== 'string' || !rawTarget.trim()) {
      return toolText('Missing required argument: target', true);
    }
    if (safeArgs.section !== undefined && typeof safeArgs.section !== 'string') {
      return toolText('Invalid argument: section must be a string', true);
    }
    if (safeArgs.level !== undefined && safeArgs.level !== 2 && safeArgs.level !== 3) {
      return toolText('Invalid argument: level must be 2 or 3', true);
    }
    let item;
    try {
      item = resolveTargetFast(activeRoot, rawTarget, { docsDir, scope: defaultScope, includeDeprecated: true });
    } catch (err) {
      const msg = String(err?.message || '');
      return toolText(msg.includes('escapes') ? msg : sanitizeError(err, 'Failed to read target'), true);
    }
    if (!item) return toolText(`File not found: ${rawTarget}`, true);
    const level = safeArgs.level === 3 ? 3 : 2;
    const out = level === 3 ? item.content : formatItemL2(item, safeArgs.section || '');
    recordSavings(activeRoot, { action: level === 3 ? 'sip_extract_l3' : 'sip_extract_l2', fullTok: item.estFullTok, servedTok: estimateTokens(out) });
    return toolText(out);
  }

  if (name === 'sip_search') {
    if (typeof safeArgs.query !== 'string' || !safeArgs.query.trim()) {
      return toolText('Missing required argument: query', true);
    }
    let requestedDir;
    try {
      const rawDir = rootInfo.effectiveDir !== undefined ? rootInfo.effectiveDir : safeArgs.dir;
      requestedDir = resolveScopedDir(activeRoot, docsDir, rawDir);
    } catch (err) {
      return toolText(String(err.message || 'Path escapes workspace root'), true);
    }
    let corpus;
    try {
      corpus = loadCorpus(activeRoot, { ...opts, dir: requestedDir });
    } catch (err) {
      return toolText(sanitizeError(err, 'Failed to search directory'), true);
    }
    const { activeDocs, skippedDeprecated, totalFullTok } = corpus;
    const topRaw = safeArgs.top === undefined ? 5 : Number(safeArgs.top);
    const top = Number.isFinite(topRaw) ? Math.max(1, Math.min(20, Math.floor(topRaw))) : 5;
    const level = [0, 1, 2].includes(safeArgs.level) ? safeArgs.level : 1;
    const hits = bm25Search(activeDocs, safeArgs.query, top);
    if (!hits.length) {
      const msg = `No active files matched "${safeArgs.query}".`;
      recordSavings(activeRoot, { action: 'sip_search', fullTok: totalFullTok, servedTok: estimateTokens(msg) });
      return toolText(`${msg}${multiRootHint}`);
    }
    const text = hits.map((h) => {
      if (level === 0) return `[${h.score}] ${formatItemL0(h.doc)}`;
      if (level === 2) return `[score:${h.score}]\n${formatItemL2(h.doc, '')}`;
      return `[score:${h.score}]\n${formatItemL1(h.doc)}`;
    }).join('\n\n');
    const note = skippedDeprecated && !opts.includeDeprecated ? `\n\n(${skippedDeprecated} deprecated/superseded doc(s) hidden)` : '';
    const out = `${text}${note}`;
    recordSavings(activeRoot, { action: 'sip_search', fullTok: totalFullTok, servedTok: estimateTokens(out) });
    return toolText(`${out}${multiRootHint}`);
  }

  if (name === 'sip_stats') {
    return toolText(`${formatStatsReport(readStats(activeRoot))}${multiRootHint}`);
  }

  return toolText(`Unknown tool: ${name}`, true);
}

function parseContentLengthHeader(header) {
  const lines = header.split('\r\n');
  let foundLen = null;
  for (const ln of lines) {
    const colon = ln.indexOf(':');
    if (colon === -1) return { ok: false };
    const key = ln.slice(0, colon).trim().toLowerCase();
    const val = ln.slice(colon + 1).trim();
    if (key === 'content-length') {
      if (!/^\d+$/.test(val)) return { ok: false };
      const parsed = Number.parseInt(val, 10);
      if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > MAX_FRAME_BYTES) return { ok: false };
      if (foundLen !== null && foundLen !== parsed) return { ok: false };
      foundLen = parsed;
    }
  }
  if (foundLen === null) return { ok: false };
  return { ok: true, length: foundLen };
}

export function resolveMcpRoot(rawRoot = process.cwd(), explicitRoot = false) {
  const resolved = path.resolve(rawRoot);
  if (explicitRoot) return resolved;
  const pluginDir = path.dirname(resolved);
  const agentsDir = path.dirname(pluginDir);
  if (
    path.basename(resolved) === 'tokensip'
    && path.basename(pluginDir) === 'plugins'
    && (path.basename(agentsDir) === '.agents' || path.basename(agentsDir) === '.agent')
  ) {
    try {
      const lst = fs.lstatSync(path.join(resolved, 'plugin.json'));
      if (lst.isFile() && !lst.isSymbolicLink()) {
        return path.resolve(resolved, '../../..');
      }
    } catch {
      // Fall back to resolved cwd
    }
  }
  return resolved;
}

export function startMcpServer({ rootDir = process.cwd(), docsDir = '.', scope = 'all', explicitRoot = false } = {}) {
  let useContentLength = false;
  let buffer = Buffer.alloc(0);
  let activeRootDir = resolveMcpRoot(rootDir, explicitRoot);
  let allowedRoots = normalizeAllowedRoots(activeRootDir);
  let clientSupportsRoots = false;
  let nextServerReqId = 1;
  const pendingRootsReqIds = new Set();

  const send = (payload) => {
    const json = JSON.stringify(payload);
    if (useContentLength) {
      const byteLen = Buffer.byteLength(json, 'utf8');
      process.stdout.write(`Content-Length: ${byteLen}\r\n\r\n${json}`);
    } else {
      process.stdout.write(`${json}\n`);
    }
  };

  const sendError = (id, code, message) => {
    send({ jsonrpc: '2.0', id: id === undefined ? null : id, error: { code, message } });
  };

  const requestRoots = () => {
    if (explicitRoot || !clientSupportsRoots) return;
    const reqId = `tokensip-roots-${nextServerReqId++}`;
    pendingRootsReqIds.add(reqId);
    send({ jsonrpc: '2.0', id: reqId, method: 'roots/list' });
  };

  const applyRootsResult = (result) => {
    if (explicitRoot || !result || !Array.isArray(result.roots)) return;
    const collected = [];
    const seen = new Set();
    for (const root of result.roots) {
      const uri = root && typeof root.uri === 'string' ? root.uri : '';
      if (!uri.startsWith('file://')) continue;
      try {
        const resolved = path.resolve(fileURLToPath(uri));
        if (!fs.statSync(resolved).isDirectory()) continue;
        const entry = makeRootEntry(resolved, root.name);
        if (seen.has(entry.realPath)) continue;
        seen.add(entry.realPath);
        collected.push(entry);
      } catch {
        // Ignore invalid or inaccessible root URIs
      }
    }
    if (collected.length > 0) {
      allowedRoots = collected;
      activeRootDir = collected[0].path;
    }
  };

  const handleMessage = (msg) => {
    if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
      sendError(null, -32600, 'Invalid Request');
      return;
    }
    const { id, jsonrpc, method, params, result } = msg;
    // Handle responses to server-initiated requests (e.g. roots/list)
    if (method === undefined && id !== undefined && pendingRootsReqIds.has(id)) {
      pendingRootsReqIds.delete(id);
      if (result && typeof result === 'object') applyRootsResult(result);
      return;
    }
    if (id === undefined) {
      if (method === 'notifications/initialized' || method === 'notifications/roots/list_changed') {
        requestRoots();
      }
      return;
    }
    if (jsonrpc !== '2.0' || typeof method !== 'string') {
      sendError(id, -32600, 'Invalid Request');
      return;
    }
    try {
      if (method === 'initialize') {
        const reqVer = params && typeof params === 'object' ? params.protocolVersion : undefined;
        const protocolVersion = (typeof reqVer === 'string' && SUPPORTED_PROTOCOLS.has(reqVer))
          ? reqVer
          : DEFAULT_PROTOCOL;
        clientSupportsRoots = Boolean(params && typeof params === 'object' && params.capabilities && params.capabilities.roots);
        send({
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion,
            capabilities: { tools: {} },
            serverInfo: SERVER_INFO,
          },
        });
      } else if (method === 'ping') {
        send({ jsonrpc: '2.0', id, result: {} });
      } else if (method === 'tools/list') {
        send({ jsonrpc: '2.0', id, result: { tools: MCP_TOOLS } });
      } else if (method === 'tools/call') {
        if (!params || typeof params !== 'object' || Array.isArray(params) || typeof params.name !== 'string' || !params.name.trim()) {
          sendError(id, -32602, 'Invalid params: tool name required');
          return;
        }
        if (params.arguments !== undefined && (!params.arguments || typeof params.arguments !== 'object' || Array.isArray(params.arguments))) {
          sendError(id, -32602, 'Invalid params: arguments must be an object');
          return;
        }
        const res = handleToolCall(activeRootDir, docsDir, params.name, params.arguments || {}, scope, { allowedRoots });
        send({ jsonrpc: '2.0', id, result: res });
      } else {
        sendError(id, -32601, `Method not found: ${method}`);
      }
    } catch (err) {
      sendError(id, -32603, sanitizeError(err, 'Internal error'));
    }
  };

  const processBuffer = () => {
    while (buffer.length > 0) {
      const preview = buffer.toString('utf8', 0, Math.min(buffer.length, 32));
      if (/^(?:Content-Length|Content-Type):/i.test(preview)) {
        const headerEnd = buffer.indexOf('\r\n\r\n');
        if (headerEnd === -1) {
          if (buffer.length > MAX_HEADER_BYTES) {
            buffer = Buffer.alloc(0);
            sendError(null, -32700, 'Parse error: header too large');
          }
          return;
        }
        const header = buffer.toString('utf8', 0, headerEnd);
        const parsedHeader = parseContentLengthHeader(header);
        if (!parsedHeader.ok) {
          // Advance past bad header while preserving any subsequent valid frames in buffer
          buffer = buffer.subarray(headerEnd + 4);
          sendError(null, -32700, 'Parse error: invalid Content-Length header');
          continue;
        }
        const len = parsedHeader.length;
        const total = headerEnd + 4 + len;
        if (buffer.length < total) return;
        const body = buffer.toString('utf8', headerEnd + 4, total);
        buffer = buffer.subarray(total);
        if (len === 0) continue; // Do not permanently flip useContentLength on Content-Length: 0
        useContentLength = true;
        let msg;
        try {
          msg = JSON.parse(body);
        } catch {
          sendError(null, -32700, 'Parse error');
          continue;
        }
        handleMessage(msg);
      } else {
        const nl = buffer.indexOf('\n');
        if (nl === -1) {
          if (buffer.length > MAX_FRAME_BYTES) {
            buffer = Buffer.alloc(0);
            sendError(null, -32700, 'Parse error: line too large');
          }
          return;
        }
        const line = buffer.toString('utf8', 0, nl).trim();
        buffer = buffer.subarray(nl + 1);
        if (!line) continue;
        let msg;
        try {
          msg = JSON.parse(line);
        } catch {
          sendError(null, -32700, 'Parse error');
          continue;
        }
        handleMessage(msg);
      }
    }
  };

  process.stdin.on('error', () => {});
  process.stdout.on('error', () => {});
  process.stdin.on('data', (chunk) => {
    if (buffer.length + chunk.length > MAX_BUFFER_BYTES) {
      buffer = Buffer.alloc(0);
      sendError(null, -32700, 'Parse error: buffer limit exceeded');
      return;
    }
    buffer = Buffer.concat([buffer, chunk]);
    processBuffer();
  });
  process.stdin.resume();
}
