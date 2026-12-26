/**
 * tokensip — Zero-Dependency STDIO MCP Server (JSON-RPC 2.0)
 * Auto-detects both NDJSON (newline-delimited JSON) and `Content-Length:` framing.
 */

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
      properties: {},
      additionalProperties: false,
    },
  },
];

function toolText(text, isError = false) {
  return { content: [{ type: 'text', text }], ...(isError ? { isError: true } : {}) };
}

export function handleToolCall(rootDir, docsDir, name, args = {}, defaultScope = 'all') {
  const scope = ['all', 'docs', 'code'].includes(args.scope) ? args.scope : defaultScope;
  const opts = { dir: docsDir, scope, includeDeprecated: Boolean(args.includeDeprecated) };
  if (name === 'sip_index') {
    const requestedDir = typeof args.dir === 'string' && args.dir.trim() ? args.dir.trim() : docsDir;
    try {
      assertInsideRoot(rootDir, requestedDir);
    } catch {
      return toolText(`Path escapes workspace root: ${requestedDir}`, true);
    }
    const { activeDocs, skippedDeprecated, totalFullTok } = loadCorpus(rootDir, { ...opts, dir: requestedDir });
    const { text } = formatIndexOutput(activeDocs, { flat: Boolean(args.flat) });
    const body = text || `No active files found in ${requestedDir}/`;
    const note = skippedDeprecated && !opts.includeDeprecated ? `\n\n(${skippedDeprecated} deprecated/superseded doc(s) hidden)` : '';
    const out = `${body}${note}`;
    recordSavings(rootDir, { action: 'sip_index', fullTok: totalFullTok, servedTok: estimateTokens(out) });
    return toolText(out);
  }
  if (name === 'sip_pack') {
    let item;
    try {
      item = resolveTargetFast(rootDir, args.target, { docsDir, includeDeprecated: true });
    } catch {
      return toolText(`Path escapes workspace root: ${args.target}`, true);
    }
    if (!item) return toolText(`File not found: ${args.target}`, true);
    const out = formatItemL1(item);
    recordSavings(rootDir, { action: 'sip_pack', fullTok: item.estFullTok, servedTok: estimateTokens(out) });
    return toolText(out);
  }
  if (name === 'sip_extract') {
    let item;
    try {
      item = resolveTargetFast(rootDir, args.target, { docsDir, includeDeprecated: true });
    } catch {
      return toolText(`Path escapes workspace root: ${args.target}`, true);
    }
    if (!item) return toolText(`File not found: ${args.target}`, true);
    const level = args.level === 3 ? 3 : 2;
    const out = level === 3 ? item.content : formatItemL2(item, args.section || '');
    recordSavings(rootDir, { action: level === 3 ? 'sip_extract_l3' : 'sip_extract_l2', fullTok: item.estFullTok, servedTok: estimateTokens(out) });
    return toolText(out);
  }
  if (name === 'sip_search') {
    const requestedDir = typeof args.dir === 'string' && args.dir.trim() ? args.dir.trim() : docsDir;
    try {
      assertInsideRoot(rootDir, requestedDir);
    } catch {
      return toolText(`Path escapes workspace root: ${requestedDir}`, true);
    }
    const { activeDocs, skippedDeprecated, totalFullTok } = loadCorpus(rootDir, { ...opts, dir: requestedDir });
    const top = Math.max(1, Math.min(20, Number(args.top) || 5));
    const level = [0, 1, 2].includes(args.level) ? args.level : 1;
    const hits = bm25Search(activeDocs, String(args.query || ''), top);
    if (!hits.length) {
      const msg = `No active files matched "${args.query || ''}".`;
      recordSavings(rootDir, { action: 'sip_search', fullTok: totalFullTok, servedTok: estimateTokens(msg) });
      return toolText(msg);
    }
    const text = hits.map((h) => {
      if (level === 0) return `[${h.score}] ${formatItemL0(h.doc)}`;
      if (level === 2) return `[score:${h.score}]\n${formatItemL2(h.doc, '')}`;
      return `[score:${h.score}]\n${formatItemL1(h.doc)}`;
    }).join('\n\n');
    const note = skippedDeprecated && !opts.includeDeprecated ? `\n\n(${skippedDeprecated} deprecated/superseded doc(s) hidden)` : '';
    const out = `${text}${note}`;
    recordSavings(rootDir, { action: 'sip_search', fullTok: totalFullTok, servedTok: estimateTokens(out) });
    return toolText(out);
  }
  if (name === 'sip_stats') {
    return toolText(formatStatsReport(readStats(rootDir)));
  }
  return toolText(`Unknown tool: ${name}`, true);
}

export function startMcpServer({ rootDir = process.cwd(), docsDir = '.', scope = 'all' } = {}) {
  let useContentLength = false;
  let buffer = Buffer.alloc(0);

  const send = (payload) => {
    const json = JSON.stringify(payload);
    if (useContentLength) {
      const byteLen = Buffer.byteLength(json, 'utf8');
      process.stdout.write(`Content-Length: ${byteLen}\r\n\r\n${json}`);
    } else {
      process.stdout.write(`${json}\n`);
    }
  };

  const handleMessage = (msg) => {
    if (!msg || typeof msg !== 'object') return;
    const { id, method, params } = msg;
    if (id === undefined || id === null) return; // Notification
    try {
      if (method === 'initialize') {
        send({
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: (params && params.protocolVersion) || DEFAULT_PROTOCOL,
            capabilities: { tools: {} },
            serverInfo: SERVER_INFO,
          },
        });
      } else if (method === 'ping') {
        send({ jsonrpc: '2.0', id, result: {} });
      } else if (method === 'tools/list') {
        send({ jsonrpc: '2.0', id, result: { tools: MCP_TOOLS } });
      } else if (method === 'tools/call') {
        const res = handleToolCall(rootDir, docsDir, params?.name, params?.arguments || {}, scope);
        send({ jsonrpc: '2.0', id, result: res });
      } else {
        send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
      }
    } catch (err) {
      send({ jsonrpc: '2.0', id, error: { code: -32603, message: String(err?.message || err) } });
    }
  };

  const processBuffer = () => {
    while (buffer.length > 0) {
      const preview = buffer.toString('utf8', 0, Math.min(buffer.length, 32));
      if (/^Content-Length:/i.test(preview)) {
        useContentLength = true;
        const headerEnd = buffer.indexOf('\r\n\r\n');
        if (headerEnd === -1) return;
        const header = buffer.toString('utf8', 0, headerEnd);
        const lenMatch = header.match(/Content-Length:\s*(\d+)/i);
        if (!lenMatch) { buffer = Buffer.alloc(0); return; }
        const len = Number.parseInt(lenMatch[1], 10);
        const total = headerEnd + 4 + len;
        if (buffer.length < total) return;
        const body = buffer.toString('utf8', headerEnd + 4, total);
        buffer = buffer.subarray(total);
        try { handleMessage(JSON.parse(body)); } catch { /* ignore malformed frame */ }
      } else {
        const nl = buffer.indexOf('\n');
        if (nl === -1) return;
        const line = buffer.toString('utf8', 0, nl).trim();
        buffer = buffer.subarray(nl + 1);
        if (!line) continue;
        try { handleMessage(JSON.parse(line)); } catch { /* ignore malformed line */ }
      }
    }
  };

  process.stdin.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    processBuffer();
  });
  process.stdin.resume();
}
