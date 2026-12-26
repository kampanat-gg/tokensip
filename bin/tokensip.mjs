#!/usr/bin/env node
/**
 * tokensip CLI — Sip tokens, don't gulp them.
 * Zero-dependency multi-level semantic context compression for docs, code, SQL & JSON.
 */

import path from 'node:path';
import {
  PACKAGE_VERSION,
  VALID_CLIENTS,
  bm25Search,
  computeSummary,
  estimateTokens,
  formatCheckReport,
  formatIndexOutput,
  formatItemL0,
  formatItemL1,
  formatItemL2,
  formatStatsReport,
  loadCorpus,
  readStats,
  recordSavings,
  resolveTargetFast,
  runCheck,
  runInit,
  startMcpServer,
} from '../src/index.mjs';

const VERSION = PACKAGE_VERSION;
const argv = process.argv.slice(2);
const cmd = argv[0] || '--help';
const rest = argv.slice(1);

const FLAGS_WITH_VALUE = new Set(['--root', '--dir', '--scope', '--level', '--top', '--ttl', '--client']);
const hasFlag = (f) => rest.includes(f);
const getOpt = (f, fallback = null) => {
  const i = rest.indexOf(f);
  if (i === -1) return fallback;
  const v = rest[i + 1];
  return v && !v.startsWith('--') ? v : fallback;
};

function getPositionals() {
  const out = [];
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (FLAGS_WITH_VALUE.has(a)) {
      if (rest[i + 1] && !rest[i + 1].startsWith('--')) i += 1;
      continue;
    }
    if (a.startsWith('--')) continue;
    out.push(a);
  }
  return out;
}

const ROOT = path.resolve(getOpt('--root', process.cwd()));
const HAS_DIR = rest.includes('--dir');
const DEFAULT_DIR = cmd === 'check' ? 'docs' : '.';
const DIR = getOpt('--dir', DEFAULT_DIR);
const HAS_SCOPE = rest.includes('--scope');
const SCOPE_RAW = getOpt('--scope', 'all');
if (HAS_SCOPE && !['all', 'docs', 'code'].includes(SCOPE_RAW)) {
  console.error(`Invalid --scope "${SCOPE_RAW}". Expected one of: all, docs, code.`);
  process.exit(1);
}
const SCOPE = ['all', 'docs', 'code'].includes(SCOPE_RAW) ? SCOPE_RAW : 'all';
const HAS_CLIENT = rest.includes('--client');
const CLIENT_RAW = getOpt('--client', 'auto');
if (HAS_CLIENT && !VALID_CLIENTS.has(CLIENT_RAW)) {
  console.error(`Invalid --client "${CLIENT_RAW}". Expected one of: auto, claude, cursor, antigravity, all.`);
  process.exit(1);
}
const CLIENT = VALID_CLIENTS.has(CLIENT_RAW) ? CLIENT_RAW : 'auto';
const AS_JSON = hasFlag('--json');
const INCLUDE_DEPRECATED = hasFlag('--include-deprecated');
const positionals = getPositionals();

function printHelp() {
  console.log(`tokensip v${VERSION} — Sip tokens, don't gulp them.

Usage:
  tokensip init [--dir .] [--scope all|docs|code] [--client auto|claude|cursor|antigravity|all] [--no-mcp]
  tokensip index [--dir .] [--scope all|docs|code] [--level 0|1] [--flat] [--include-deprecated] [--json]
  tokensip pack <path> [--dir .] [--json]
  tokensip extract <path[#section|symbol|json.path|L10-L50]> [--level 2|3] [--dir .]
  tokensip find "<query>" [--dir .] [--scope all|docs|code] [--top 5] [--level 0|1|2] [--json]
  tokensip stats [--json]
  tokensip check [--dir docs] [--ttl 180] [--strict]
  tokensip mcp [--root <dir>] [--dir .] [--scope all|docs|code]`);
}

try {
  if (cmd === '--help' || cmd === '-h' || cmd === 'help') {
    printHelp();
  } else if (cmd === '--version' || cmd === '-v') {
    console.log(VERSION);
  } else if (cmd === 'init') {
    const res = runInit(ROOT, { dir: DIR, scope: SCOPE, noMcp: hasFlag('--no-mcp'), client: CLIENT });
    console.log(`Initialized tokensip (${res.filesCount} active file(s) · ~${res.fullTok.toLocaleString()} tok -> L0 ~${res.l0Tok.toLocaleString()} tok, -${res.savingsPct}%)`);
    console.log(`  Index: ${res.indexPath}`);
    for (const t of res.mcpTargets) {
      if (t.updated) console.log(`  MCP:   ${t.path} (${t.client}, merged "tokensip" server)`);
      if (t.warning) console.warn(`  Warn:  ${t.warning}`);
    }
    for (const pf of res.pluginFiles) {
      console.log(`  File:  ${pf}`);
    }
    if (!hasFlag('--no-mcp')) {
      console.log(`  Codex: codex mcp add tokensip -- npx -y tokensip mcp --dir ${DIR} --scope ${SCOPE}`);
    }
  } else if (cmd === 'index') {
    const level = Number.parseInt(getOpt('--level', '0'), 10) === 1 ? 1 : 0;
    const { activeDocs, skippedDeprecated, totalFullTok } = loadCorpus(ROOT, { dir: DIR, scope: SCOPE, includeDeprecated: INCLUDE_DEPRECATED });
    const rolled = level === 0 ? formatIndexOutput(activeDocs, { flat: hasFlag('--flat') }) : null;
    const text = level === 1
      ? activeDocs.map(formatItemL1).join('\n\n')
      : rolled.text;
    recordSavings(ROOT, { action: `index_l${level}`, fullTok: totalFullTok, servedTok: estimateTokens(text) });
    if (AS_JSON) {
      console.log(JSON.stringify({ level, scope: SCOPE, rolledUp: Boolean(rolled?.rolledUp), count: activeDocs.length, skippedDeprecated, totalFullTok, text }, null, 2));
    } else {
      console.log(text || `No active files found in ${DIR}/`);
      if (skippedDeprecated && !INCLUDE_DEPRECATED) console.log(`\n(${skippedDeprecated} deprecated/superseded doc(s) hidden)`);
    }
  } else if (cmd === 'pack') {
    const target = positionals[0];
    if (!target) { console.error('Usage: tokensip pack <path> [--dir .] [--json]'); process.exit(1); }
    const item = resolveTargetFast(ROOT, target, { docsDir: HAS_DIR ? DIR : '.', scope: SCOPE, includeDeprecated: true });
    if (!item) { console.error(`File not found: ${target}`); process.exit(1); }
    const out = formatItemL1(item);
    recordSavings(ROOT, { action: 'pack_l1', fullTok: item.estFullTok, servedTok: estimateTokens(out) });
    console.log(AS_JSON ? JSON.stringify({ path: item.path, kind: item.kind, fullTok: item.estFullTok, servedTok: estimateTokens(out), output: out }, null, 2) : out);
  } else if (cmd === 'extract') {
    const raw = positionals[0];
    if (!raw) { console.error('Usage: tokensip extract <path[#section|symbol|json.path|L10-L50]> [--level 2|3] [--dir .]'); process.exit(1); }
    const hashIdx = raw.indexOf('#');
    const target = hashIdx >= 0 ? raw.slice(0, hashIdx) : raw;
    const section = hashIdx >= 0 ? raw.slice(hashIdx + 1) : '';
    const level = Number.parseInt(getOpt('--level', '2'), 10) === 3 ? 3 : 2;
    const item = resolveTargetFast(ROOT, target, { docsDir: HAS_DIR ? DIR : '.', scope: SCOPE, includeDeprecated: true });
    if (!item) { console.error(`File not found: ${target}`); process.exit(1); }
    const out = level === 3 ? item.content : formatItemL2(item, section);
    recordSavings(ROOT, { action: `extract_l${level}`, fullTok: item.estFullTok, servedTok: estimateTokens(out) });
    if (level === 3) process.stdout.write(out);
    else console.log(out);
  } else if (cmd === 'find') {
    const query = positionals.join(' ').trim();
    if (!query) { console.error('Usage: tokensip find "<query>"'); process.exit(1); }
    const top = Math.max(1, Number.parseInt(getOpt('--top', '5'), 10) || 5);
    const levelRaw = Number.parseInt(getOpt('--level', '1'), 10);
    const level = [0, 1, 2].includes(levelRaw) ? levelRaw : 1;
    const { activeDocs, skippedDeprecated, totalFullTok } = loadCorpus(ROOT, { dir: DIR, scope: SCOPE, includeDeprecated: INCLUDE_DEPRECATED });
    const hits = bm25Search(activeDocs, query, top);
    const out = hits.map((h) => (level === 0 ? `[${h.score}] ${formatItemL0(h.doc)}` : level === 2 ? `[score:${h.score}]\n${formatItemL2(h.doc, '')}` : `[score:${h.score}]\n${formatItemL1(h.doc)}`)).join(level === 0 ? '\n' : '\n\n');
    recordSavings(ROOT, { action: `find_l${level}`, fullTok: totalFullTok, servedTok: estimateTokens(out) });
    if (AS_JSON) {
      console.log(JSON.stringify({ query, scope: SCOPE, level, skippedDeprecated, results: hits.map((h) => ({ score: h.score, kind: h.doc.kind, path: h.doc.path, title: h.doc.title, output: level === 0 ? formatItemL0(h.doc) : level === 2 ? formatItemL2(h.doc, '') : formatItemL1(h.doc) })) }, null, 2));
    } else {
      console.log(out || `No active files matched "${query}".`);
      if (skippedDeprecated && !INCLUDE_DEPRECATED) console.log(`\n(${skippedDeprecated} deprecated/superseded doc(s) hidden)`);
    }
  } else if (cmd === 'stats') {
    const stats = readStats(ROOT);
    console.log(AS_JSON ? JSON.stringify(computeSummary(stats), null, 2) : formatStatsReport(stats));
  } else if (cmd === 'check') {
    const ttlDays = Math.max(1, Number.parseInt(getOpt('--ttl', '180'), 10) || 180);
    const res = runCheck(ROOT, { dir: DIR, ttlDays, strict: hasFlag('--strict') });
    console.log(formatCheckReport(res));
    if (!res.ok) process.exit(1);
  } else if (cmd === 'mcp') {
    startMcpServer({ rootDir: ROOT, docsDir: DIR, scope: SCOPE, explicitRoot: hasFlag('--root') });
  } else {
    console.error(`Unknown command: ${cmd}\n`);
    printHelp();
    process.exit(1);
  }
} catch (err) {
  console.error(err?.message || String(err));
  process.exit(1);
}
