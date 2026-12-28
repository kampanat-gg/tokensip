#!/usr/bin/env node
/**
 * tokensip CLI — Sip tokens, don't gulp them.
 * Self-contained zero-dependency multi-level semantic context compression
 * for Markdown docs, code, SQL, JSON, YAML & TOML.
 */

import path from 'node:path';
import {
  PACKAGE_VERSION,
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
} from './lib/index.mjs';

const VERSION = PACKAGE_VERSION;
const argv = process.argv.slice(2);
const cmd = argv[0] || '--help';
const rest = argv.slice(1);

const FLAGS_WITH_VALUE = new Set(['--root', '--dir', '--scope', '--level', '--top', '--ttl', '--budget']);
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

function applyBudget(text, budgetTok) {
  const origTok = estimateTokens(text);
  if (!budgetTok || origTok <= budgetTok) {
    return { text, truncated: false, origTok };
  }
  const lines = String(text || '').split(/\r?\n/);
  const reserve = Math.max(1, budgetTok - 20);
  const kept = [];
  let accTok = 0;
  for (const ln of lines) {
    const lnTok = estimateTokens(`${ln}\n`);
    if (kept.length > 0 && accTok + lnTok > reserve) break;
    if (kept.length === 0 && lnTok > reserve) {
      kept.push(ln.slice(0, Math.max(1, budgetTok * 4)));
      break;
    }
    kept.push(ln);
    accTok += lnTok;
  }
  const notice = `\n\n[truncated to --budget ${budgetTok} tok (from ~${origTok} tok) — zoom with --dir, #symbol, or #L1-L50]`;
  return { text: `${kept.join('\n')}${notice}`, truncated: true, origTok };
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
const HAS_BUDGET = rest.includes('--budget');
let BUDGET = null;
if (HAS_BUDGET) {
  const rawBudget = getOpt('--budget', '');
  if (!/^\d+$/.test(rawBudget)) {
    console.error(`Invalid --budget "${rawBudget}". Expected an integer >= 10.`);
    process.exit(1);
  }
  const parsedBudget = Number.parseInt(rawBudget, 10);
  if (!Number.isSafeInteger(parsedBudget) || parsedBudget < 10) {
    console.error(`Invalid --budget "${rawBudget}". Expected an integer >= 10.`);
    process.exit(1);
  }
  BUDGET = parsedBudget;
}
const AS_JSON = hasFlag('--json');
const INCLUDE_DEPRECATED = hasFlag('--include-deprecated');
const positionals = getPositionals();

function printHelp() {
  console.log(`tokensip v${VERSION} — Sip tokens, don't gulp them.

Usage:
  tokensip index [--dir .] [--scope all|docs|code] [--level 0|1] [--flat] [--include-deprecated] [--budget <tok>] [--json]
  tokensip pack <path...> [--dir .] [--budget <tok>] [--json]
  tokensip extract <path[#section|symbol|json.path|L10-L50]...> [--level 2|3] [--dir .] [--budget <tok>]
  tokensip find "<query>" [--dir .] [--scope all|docs|code] [--top 5] [--level 0|1|2] [--include-deprecated] [--budget <tok>] [--json]
  tokensip stats [--json]
  tokensip check [--dir docs] [--ttl 180] [--strict]`);
}

try {
  if (cmd === '--help' || cmd === '-h' || cmd === 'help') {
    printHelp();
  } else if (cmd === '--version' || cmd === '-v') {
    console.log(VERSION);
  } else if (cmd === 'index') {
    const level = Number.parseInt(getOpt('--level', '0'), 10) === 1 ? 1 : 0;
    const { activeDocs, skippedDeprecated, totalFullTok } = loadCorpus(ROOT, { dir: DIR, scope: SCOPE, includeDeprecated: INCLUDE_DEPRECATED });
    const rolled = level === 0 ? formatIndexOutput(activeDocs, { flat: hasFlag('--flat') }) : null;
    const rawText = level === 1
      ? activeDocs.map(formatItemL1).join('\n\n')
      : rolled.text;
    const capped = applyBudget(rawText, BUDGET);
    recordSavings(ROOT, { action: `index_l${level}`, fullTok: totalFullTok, servedTok: estimateTokens(capped.text) });
    if (AS_JSON) {
      const payload = { level, scope: SCOPE, rolledUp: Boolean(rolled?.rolledUp), count: activeDocs.length, skippedDeprecated, totalFullTok, text: capped.text };
      if (BUDGET) payload.truncated = capped.truncated;
      console.log(JSON.stringify(payload, null, 2));
    } else {
      console.log(capped.text || `No active files found in ${DIR}/`);
      if (skippedDeprecated && !INCLUDE_DEPRECATED) console.log(`\n(${skippedDeprecated} deprecated/superseded doc(s) hidden)`);
    }
  } else if (cmd === 'pack') {
    if (positionals.length === 0) { console.error('Usage: tokensip pack <path...> [--dir .] [--budget <tok>] [--json]'); process.exit(1); }
    if (positionals.length === 1) {
      const target = positionals[0];
      const item = resolveTargetFast(ROOT, target, { docsDir: HAS_DIR ? DIR : '.', scope: SCOPE, includeDeprecated: true });
      if (!item) { console.error(`File not found: ${target}`); process.exit(1); }
      const rawOut = formatItemL1(item);
      const capped = applyBudget(rawOut, BUDGET);
      const servedTok = estimateTokens(capped.text);
      recordSavings(ROOT, { action: 'pack_l1', fullTok: item.estFullTok, servedTok });
      if (AS_JSON) {
        const payload = { path: item.path, kind: item.kind, fullTok: item.estFullTok, servedTok, output: capped.text };
        if (BUDGET) payload.truncated = capped.truncated;
        console.log(JSON.stringify(payload, null, 2));
      } else {
        console.log(capped.text);
      }
    } else {
      const items = [];
      const chunks = [];
      let totalFull = 0;
      let resolvedCount = 0;
      for (const target of positionals) {
        const item = resolveTargetFast(ROOT, target, { docsDir: HAS_DIR ? DIR : '.', scope: SCOPE, includeDeprecated: true });
        if (!item) {
          chunks.push(`[NOT FOUND: ${target}]`);
          items.push({ target, notFound: true });
          continue;
        }
        resolvedCount += 1;
        const out = formatItemL1(item);
        totalFull += item.estFullTok;
        chunks.push(out);
        items.push({ path: item.path, kind: item.kind, fullTok: item.estFullTok, servedTok: estimateTokens(out), output: out });
      }
      if (resolvedCount === 0) {
        console.error(`No target files found: ${positionals.join(', ')}`);
        process.exit(1);
      }
      const capped = applyBudget(chunks.join('\n\n'), BUDGET);
      const servedTok = estimateTokens(capped.text);
      recordSavings(ROOT, { action: 'pack_l1', fullTok: totalFull, servedTok });
      if (AS_JSON) {
        console.log(JSON.stringify({ batch: true, count: resolvedCount, fullTok: totalFull, servedTok, truncated: capped.truncated, items }, null, 2));
      } else {
        console.log(capped.text);
      }
    }
  } else if (cmd === 'extract') {
    if (positionals.length === 0) { console.error('Usage: tokensip extract <path[#section|symbol|json.path|L10-L50]...> [--level 2|3] [--dir .] [--budget <tok>]'); process.exit(1); }
    const level = Number.parseInt(getOpt('--level', '2'), 10) === 3 ? 3 : 2;
    if (positionals.length === 1) {
      const raw = positionals[0];
      const hashIdx = raw.indexOf('#');
      const target = hashIdx >= 0 ? raw.slice(0, hashIdx) : raw;
      const section = hashIdx >= 0 ? raw.slice(hashIdx + 1) : '';
      const item = resolveTargetFast(ROOT, target, { docsDir: HAS_DIR ? DIR : '.', scope: SCOPE, includeDeprecated: true });
      if (!item) { console.error(`File not found: ${target}`); process.exit(1); }
      const rawOut = level === 3 ? item.content : formatItemL2(item, section);
      const capped = applyBudget(rawOut, BUDGET);
      recordSavings(ROOT, { action: `extract_l${level}`, fullTok: item.estFullTok, servedTok: estimateTokens(capped.text) });
      if (level === 3 && !capped.truncated) process.stdout.write(capped.text);
      else console.log(capped.text);
    } else {
      const chunks = [];
      let totalFull = 0;
      let resolvedCount = 0;
      for (const raw of positionals) {
        const hashIdx = raw.indexOf('#');
        const target = hashIdx >= 0 ? raw.slice(0, hashIdx) : raw;
        const section = hashIdx >= 0 ? raw.slice(hashIdx + 1) : '';
        const item = resolveTargetFast(ROOT, target, { docsDir: HAS_DIR ? DIR : '.', scope: SCOPE, includeDeprecated: true });
        if (!item) {
          chunks.push(`[NOT FOUND: ${target}]`);
          continue;
        }
        resolvedCount += 1;
        totalFull += item.estFullTok;
        const body = level === 3 ? `=== ${item.path} (L3 full) ===\n${item.content}` : formatItemL2(item, section);
        chunks.push(body);
      }
      if (resolvedCount === 0) {
        console.error(`No target files found: ${positionals.join(', ')}`);
        process.exit(1);
      }
      const capped = applyBudget(chunks.join('\n\n'), BUDGET);
      recordSavings(ROOT, { action: `extract_l${level}`, fullTok: totalFull, servedTok: estimateTokens(capped.text) });
      console.log(capped.text);
    }
  } else if (cmd === 'find') {
    const query = positionals.join(' ').trim();
    if (!query) { console.error('Usage: tokensip find "<query>"'); process.exit(1); }
    const top = Math.max(1, Number.parseInt(getOpt('--top', '5'), 10) || 5);
    const levelRaw = Number.parseInt(getOpt('--level', '1'), 10);
    const level = [0, 1, 2].includes(levelRaw) ? levelRaw : 1;
    const { activeDocs, skippedDeprecated, totalFullTok } = loadCorpus(ROOT, { dir: DIR, scope: SCOPE, includeDeprecated: INCLUDE_DEPRECATED });
    const hits = bm25Search(activeDocs, query, top);
    const rawOut = hits.map((h) => (level === 0 ? `[${h.score}] ${formatItemL0(h.doc)}` : level === 2 ? `[score:${h.score}]\n${formatItemL2(h.doc, '')}` : `[score:${h.score}]\n${formatItemL1(h.doc)}`)).join(level === 0 ? '\n' : '\n\n');
    const capped = applyBudget(rawOut, BUDGET);
    recordSavings(ROOT, { action: `find_l${level}`, fullTok: totalFullTok, servedTok: estimateTokens(capped.text) });
    if (AS_JSON) {
      const payload = { query, scope: SCOPE, level, skippedDeprecated, results: hits.map((h) => ({ score: h.score, kind: h.doc.kind, path: h.doc.path, title: h.doc.title, output: level === 0 ? formatItemL0(h.doc) : level === 2 ? formatItemL2(h.doc, '') : formatItemL1(h.doc) })) };
      if (BUDGET) payload.truncated = capped.truncated;
      console.log(JSON.stringify(payload, null, 2));
    } else {
      console.log(capped.text || `No active files matched "${query}".`);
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
  } else {
    console.error(`Unknown command: ${cmd}\n`);
    printHelp();
    process.exit(1);
  }
} catch (err) {
  console.error(err?.message || String(err));
  process.exit(1);
}
