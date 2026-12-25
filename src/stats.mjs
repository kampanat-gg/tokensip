/**
 * tokensip — Local Numeric-Only Token ROI Tracker (stats.mjs)
 * Stores aggregate counts in `.tokensip/stats.json` (zero network, zero PII).
 */

import fs from 'node:fs';
import path from 'node:path';

const STATS_REL = path.join('.tokensip', 'stats.json');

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
  if (!fs.existsSync(file)) return emptyStats();
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!parsed || typeof parsed !== 'object') return emptyStats();
    return {
      ...emptyStats(),
      ...parsed,
      byAction: parsed.byAction && typeof parsed.byAction === 'object' ? parsed.byAction : {},
    };
  } catch {
    return emptyStats();
  }
}

export function recordSavings(rootDir, { action = 'read', fullTok = 0, servedTok = 0 } = {}) {
  const fTok = Math.max(0, Math.round(Number(fullTok) || 0));
  const sTok = Math.max(0, Math.round(Number(servedTok) || 0));
  const deltaSaved = Math.max(0, fTok - sTok);

  const stats = readStats(rootDir);
  stats.calls += 1;
  stats.fullTok += fTok;
  stats.servedTok += sTok;
  stats.savedTok += deltaSaved;
  stats.updatedAt = new Date().toISOString();

  const bucket = stats.byAction[action] || { calls: 0, fullTok: 0, servedTok: 0, savedTok: 0 };
  bucket.calls += 1;
  bucket.fullTok += fTok;
  bucket.servedTok += sTok;
  bucket.savedTok += deltaSaved;
  stats.byAction[action] = bucket;

  const file = path.join(rootDir, STATS_REL);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(stats, null, 2)}\n`, 'utf8');
  return stats;
}

export function computeSummary(stats) {
  const savingsPct = stats.fullTok > 0 ? Math.round((stats.savedTok / stats.fullTok) * 100) : 0;
  const usdStandard = Number(((stats.savedTok / 1_000_000) * 3).toFixed(4));
  const usdHeavy = Number(((stats.savedTok / 1_000_000) * 15).toFixed(4));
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
