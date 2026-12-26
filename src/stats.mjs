/**
 * tokensip — Local Numeric-Only Token ROI Tracker (stats.mjs)
 * Stores aggregate counts in `.tokensip/stats.json` (zero network, zero PII).
 */

import fs from 'node:fs';
import path from 'node:path';
import { atomicWriteSafe } from './engine.mjs';

const STATS_REL = '.tokensip/stats.json';

export const DISCOVERY_ACTIONS = new Set([
  'sip_index',
  'sip_search',
  'index_l0',
  'index_l1',
  'find_l0',
  'find_l1',
  'find_l2',
]);

function emptyStats() {
  return {
    version: 1,
    calls: 0,
    fullTok: 0,
    servedTok: 0,
    savedTok: 0,
    byAction: {},
    updatedAt: null,
  };
}

export function readStats(rootDir) {
  const file = path.join(rootDir, STATS_REL);
  try {
    const st = fs.lstatSync(file);
    if (st.isSymbolicLink() || !st.isFile()) return emptyStats();
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return emptyStats();
    return {
      ...emptyStats(),
      ...parsed,
      byAction: (parsed.byAction && typeof parsed.byAction === 'object' && !Array.isArray(parsed.byAction)) ? parsed.byAction : {},
    };
  } catch {
    return emptyStats();
  }
}

export function recordSavings(rootDir, { action = 'read', fullTok = 0, servedTok = 0 } = {}) {
  const fTok = Math.max(0, Math.round(Number(fullTok) || 0));
  const sTok = Math.max(0, Math.round(Number(servedTok) || 0));

  const stats = readStats(rootDir);
  stats.calls += 1;
  stats.fullTok += fTok;
  stats.servedTok += sTok;
  stats.savedTok = stats.fullTok - stats.servedTok;
  stats.updatedAt = new Date().toISOString();

  const bucket = stats.byAction[action] || { calls: 0, fullTok: 0, servedTok: 0, savedTok: 0 };
  bucket.calls += 1;
  bucket.fullTok += fTok;
  bucket.servedTok += sTok;
  bucket.savedTok = bucket.fullTok - bucket.servedTok;
  stats.byAction[action] = bucket;

  atomicWriteSafe(rootDir, STATS_REL, `${JSON.stringify(stats, null, 2)}\n`);
  return stats;
}

export function computeSummary(stats) {
  const savingsPct = stats.fullTok > 0 ? Math.round((stats.savedTok / stats.fullTok) * 100) : 0;
  const usdStandard = Math.max(0, Number(((stats.savedTok / 1_000_000) * 3).toFixed(4)));
  const usdHeavy = Math.max(0, Number(((stats.savedTok / 1_000_000) * 15).toFixed(4)));

  const direct = { calls: 0, fullTok: 0, servedTok: 0, savedTok: 0, savingsPct: 0, usdStandard: 0, usdHeavy: 0 };
  const discovery = { calls: 0, corpusTok: 0, servedTok: 0 };

  for (const [name, b] of Object.entries(stats.byAction || {})) {
    if (!b || typeof b !== 'object') continue;
    const calls = Math.max(0, Number(b.calls) || 0);
    const fullTok = Math.max(0, Number(b.fullTok) || 0);
    const servedTok = Math.max(0, Number(b.servedTok) || 0);
    if (DISCOVERY_ACTIONS.has(name)) {
      discovery.calls += calls;
      discovery.corpusTok += fullTok;
      discovery.servedTok += servedTok;
    } else {
      direct.calls += calls;
      direct.fullTok += fullTok;
      direct.servedTok += servedTok;
    }
  }

  direct.savedTok = direct.fullTok - direct.servedTok;
  direct.savingsPct = direct.fullTok > 0 ? Math.round((direct.savedTok / direct.fullTok) * 100) : 0;
  direct.usdStandard = Math.max(0, Number(((direct.savedTok / 1_000_000) * 3).toFixed(4)));
  direct.usdHeavy = Math.max(0, Number(((direct.savedTok / 1_000_000) * 15).toFixed(4)));

  return { ...stats, savingsPct, usdStandard, usdHeavy, direct, discovery };
}

export function formatStatsReport(stats) {
  const s = computeSummary(stats);
  const lines = [
    'tokensip ROI Report',
    '───────────────────',
    'Direct file reads (1:1 vs full file):',
    `  Calls:          ${s.direct.calls}`,
    `  Full files:     ${s.direct.fullTok.toLocaleString()} tok`,
    `  Served:         ${s.direct.servedTok.toLocaleString()} tok`,
    `  Saved:          ${s.direct.savedTok.toLocaleString()} tok (${s.direct.savingsPct}%)`,
    `  Est. USD saved: $${s.direct.usdStandard.toFixed(4)} (@$3/1M) · $${s.direct.usdHeavy.toFixed(4)} (@$15/1M)`,
    '',
    'Discovery (L0/search — excluded from USD):',
    `  Calls:          ${s.discovery.calls}`,
    `  Served:         ${s.discovery.servedTok.toLocaleString()} tok`,
    `  Corpus scanned: ${s.discovery.corpusTok.toLocaleString()} tok`,
  ];
  const actions = Object.entries(s.byAction);
  if (actions.length > 0) {
    lines.push('', 'By Action:');
    for (const [name, b] of actions.sort((a, b2) => a[0].localeCompare(b2[0]))) {
      if (DISCOVERY_ACTIONS.has(name)) {
        lines.push(`  - ${name} (discovery): ${b.calls} calls · served ${b.servedTok.toLocaleString()} tok`);
      } else {
        const pct = b.fullTok > 0 ? Math.round((b.savedTok / b.fullTok) * 100) : 0;
        lines.push(`  - ${name}: ${b.calls} calls · saved ${b.savedTok.toLocaleString()} tok (${pct}%)`);
      }
    }
  }
  lines.push('', 'Note: Measures context tokens served vs full files (excludes turn overhead & prompt caching).');
  return lines.join('\n');
}
