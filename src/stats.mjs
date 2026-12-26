/**
 * tokensip — Local Numeric-Only Token ROI Tracker (stats.mjs)
 * Stores aggregate counts in `.tokensip/stats.json` (zero network, zero PII).
 */

import fs from 'node:fs';
import path from 'node:path';
import { atomicWriteSafe } from './engine.mjs';

const STATS_REL = '.tokensip/stats.json';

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
  return { ...stats, savingsPct, usdStandard, usdHeavy };
}

export function formatStatsReport(stats) {
  const s = computeSummary(stats);
  const lines = [
    'tokensip ROI Report',
    '───────────────────',
    `Calls:          ${s.calls}`,
    `Full corpus:    ${s.fullTok.toLocaleString()} tok`,
    `Served:         ${s.servedTok.toLocaleString()} tok`,
    `Saved:          ${s.savedTok.toLocaleString()} tok (${s.savingsPct}%)`,
    `Est. USD saved: $${s.usdStandard.toFixed(4)} (@$3/1M) · $${s.usdHeavy.toFixed(4)} (@$15/1M)`,
  ];
  const actions = Object.entries(s.byAction);
  if (actions.length > 0) {
    lines.push('', 'By Action:');
    for (const [name, b] of actions.sort((a, b2) => a[0].localeCompare(b2[0]))) {
      const pct = b.fullTok > 0 ? Math.round((b.savedTok / b.fullTok) * 100) : 0;
      lines.push(`  - ${name}: ${b.calls} calls · saved ${b.savedTok.toLocaleString()} tok (${pct}%)`);
    }
  }
  return lines.join('\n');
}
