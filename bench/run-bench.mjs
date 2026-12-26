#!/usr/bin/env node
/**
 * tokensip v0.2.0 — Reproducible Dual Benchmark (Docs + Real Source Code)
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  bm25Search,
  estimateTokens,
  formatItemL0,
  formatItemL1,
  formatItemL2,
  loadCorpus,
  loadDocs,
} from '../src/engine.mjs';

const PKG_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DOC_FIXTURES = {
  'docs/PRD.md': '---\nstatus: active\nowner: pm\nlast_verified: 2026-12-25\n---\n# Commerce Platform PRD\n<!-- tokensip:pack\nGOAL: Mobile checkout + instant receipt + merchant order queue\nSCOPE: LIFF + Merchant Web + Admin | OUT: Payout ERP (M3)\n-->\n## Overview\n' + 'Merchants receive structured orders directly from mobile buyers with verified receipts and instant tracking reference codes. '.repeat(8),
  'docs/DESIGN.md': '---\nstatus: active\nowner: ux\nlast_verified: 2026-12-25\n---\n# Design System & Copy Lock\n<!-- tokensip:pack\nTERMS: Order Code (never Ticket ID), Photo (never Picture)\nUX: 1-fact=1-place, 1 Primary CTA, >=14px notice copy, validate-late\n-->\n## Rules\n' + 'Maintain strict terminology consistency across screens, modals, notifications, and exported PDF invoices. '.repeat(8),
  'docs/auth.md': '---\nstatus: active\nowner: be\nlast_verified: 2026-12-25\n---\n# OTP Authentication Flow\n<!-- tokensip:pack\nFLOW: phone->POST /v1/otp->6dOTP(5m,RL5/m)->POST /v1/verify->HttpOnly(__Host-sid)\nGUARDS: BR-01(no-enum), BR-02(timingSafeEqual)\n-->\n## Rate Limits\nAllow 5 OTP requests per minute per phone and IP. Return HTTP 429 with Retry-After.\n## Details\n' + 'Rotate session IDs on privilege changes and revoke all active sessions immediately on account ban. '.repeat(8),
  'docs/billing.md': '---\nstatus: active\nowner: be\nlast_verified: 2026-12-25\n---\n# Billing & VAT Calculation\n<!-- tokensip:pack\nRULES: integer minor units, snapshot unit_price & vat_rate(7%), append-only ledger\n-->\n## Rounding\nRound VAT once at invoice total using banker rounding rules.\n## Ledger\n' + 'Never mutate historical invoice line prices; always snapshot product names and tax rates at checkout commit time. '.repeat(8),
  'docs/uploads.md': '---\nstatus: active\nowner: be\nlast_verified: 2026-12-25\n---\n# Receipt Upload Pipeline\n<!-- tokensip:pack\nFLOW: compress(<=5MB)->presign->PUT R2->verify magic bytes(JPEG/PNG/WebP)\nGUARDS: ban SVG, strip GPS EXIF, 413/415 human copy\n-->\n## Error Handling\nReturn HTTP 413 if compressed file exceeds 5MB. Return HTTP 415 if magic bytes fail or file is disguised SVG.\n## Storage\n' + 'Delete orphaned object keys via daily TTL job after 24 hours if not attached to a committed order. '.repeat(8),
  'docs/webhooks.md': '---\nstatus: active\nowner: be\nlast_verified: 2026-12-25\n---\n# Payment Webhook Reconciliation\n<!-- tokensip:pack\nGUARDS: HMAC timingSafeEqual, +/-5m replay window, event_id dedupe, DLQ replay\n-->\n## Replay Protection\nReject webhooks older than 5 minutes. Deduplicate every event_id inside a unique DB constraint.\n## Recovery\n' + 'Run scheduled reconciliation every 15 minutes for orders stuck in PENDING_VERIFICATION longer than 10 minutes. '.repeat(8),
  'docs/VERIFY.md': '---\nstatus: active\nowner: qa\nlast_verified: 2026-12-25\n---\n# Runtime Verification Matrix\n<!-- tokensip:pack\nM1: 3/4 PROVEN | AT-01(OTP:PROVEN), AT-02(Upload:PROVEN), AT-03(Webhook:PROVEN), AT-04(3G:TODO)\n-->\n## Acceptance Tests\n' + '| AT-01 | Auth sets HttpOnly cookie | PROVEN |\n| AT-02 | Fake SVG returns 415 | PROVEN |\n| AT-03 | Replay rejected | PROVEN |\n| AT-04 | Offline retry | TODO |\n'.repeat(4),
  'docs/BACKLOG.md': '---\nstatus: active\nowner: pm\nlast_verified: 2026-12-25\n---\n# Active Milestone Backlog\n<!-- tokensip:pack\nTARGET: Pilot 2027-01-15 | ACTIVE: M1 (3/4 PROVEN) | NEXT: QA-04\n-->\n## Cards\n- [x] BE-01 Auth OTP\n- [x] BE-02 Upload R2\n- [x] BE-03 Webhooks\n- [ ] QA-04 3G offline retry\n' + 'Track only gap cards tied to milestone exit criteria and acceptance test IDs. '.repeat(6),
  'docs/ADR-001.md': '---\nstatus: active\nowner: tech-lead\nlast_verified: 2026-12-25\n---\n# ADR-001 HttpOnly Sessions\n<!-- tokensip:pack\nDECISION: HttpOnly SameSite=Lax cookies over localStorage JWT (XSS defense)\n-->\n## Rationale\n' + 'Tokens stored in localStorage can be exfiltrated via any XSS payload; HttpOnly cookies block script reads. '.repeat(8),
  'docs/ADR-002.md': '---\nstatus: active\nowner: tech-lead\nlast_verified: 2026-12-25\n---\n# ADR-002 5MB Upload Limit\n<!-- tokensip:pack\nDECISION: Cap uploads at 5MB JPEG/WebP (down from 10MB) for 3G reliability\n-->\n## Rationale\n' + 'Field tests on 3G showed 10MB raw uploads timed out 28% of the time; client resize to 5MB solved retries. '.repeat(8),
  'docs/legacy-auth-v0.md': '---\nstatus: superseded\nowner: legacy\nlast_verified: 2026-06-01\n---\n# Legacy Auth v0\n' + 'Store bearer JWT in localStorage. '.repeat(8),
  'docs/legacy-upload-v0.md': '---\nstatus: deprecated\nowner: legacy\nlast_verified: 2026-06-01\n---\n# Legacy Upload v0\n' + 'Allow 10MB raw SVG uploads. '.repeat(8),
};

const pct = (t, total) => Math.round((1 - t / total) * 100);

// Suite A: Markdown Docs
const tmpDocs = fs.mkdtempSync(path.join(os.tmpdir(), 'tokensip-bench-docs-'));
try {
  for (const [rel, body] of Object.entries(DOC_FIXTURES)) {
    const full = path.join(tmpDocs, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, body, 'utf8');
  }
  const { activeDocs, skippedDeprecated, totalFullTok } = loadDocs(tmpDocs, { dir: 'docs' });
  const l0Tok = estimateTokens(activeDocs.map(formatItemL0).join('\n'));
  const l1Hits = bm25Search(activeDocs, 'upload 5MB magic bytes SVG', 2);
  const l1Tok = estimateTokens(l1Hits.map((h) => formatItemL1(h.doc)).join('\n\n'));
  const upDoc = activeDocs.find((d) => d.id === 'uploads');
  const l2Tok = estimateTokens(formatItemL2(upDoc, 'Error Handling'));

  console.log(`## Suite A — Markdown Docs (${activeDocs.length} active + ${skippedDeprecated} hidden)`);
  console.log('| Task | Full (`L3`) | Served | Saved |');
  console.log('|---|---:|---:|---:|');
  console.log(`| Full Index (\`L0\`) | ${totalFullTok} tok | ${l0Tok} tok | **-${pct(l0Tok, totalFullTok)}%** |`);
  console.log(`| BM25 Recall (\`L1\`, top 2) | ${totalFullTok} tok | ${l1Tok} tok | **-${pct(l1Tok, totalFullTok)}%** |`);
  console.log(`| Single Section (\`L2\`) | ${totalFullTok} tok | ${l2Tok} tok | **-${pct(l2Tok, totalFullTok)}%** |`);
} finally {
  fs.rmSync(tmpDocs, { recursive: true, force: true });
}

// Suite B: Real Source Code (tokensip's own src/ + bin/!)
const codeCorpus = loadCorpus(PKG_ROOT, { dir: '.', scope: 'code' });
const codeL0Tok = estimateTokens(codeCorpus.activeDocs.map(formatItemL0).join('\n'));
const targetFile = codeCorpus.activeDocs.find((d) => d.path === 'src/engine.mjs');
const codeL1Tok = estimateTokens(formatItemL1(targetFile));
const codeL2Tok = estimateTokens(formatItemL2(targetFile, 'bm25Search'));

console.log(`\n## Suite B — Real Codebase (tokensip itself · ${codeCorpus.activeDocs.length} code/json files)`);
console.log('| Task | Full (`L3`) | Served | Saved |');
console.log('|---|---:|---:|---:|');
console.log(`| Repo File Map (\`L0\`) | ${codeCorpus.totalFullTok} tok | ${codeL0Tok} tok | **-${pct(codeL0Tok, codeCorpus.totalFullTok)}%** |`);
console.log(`| Single-File Skeleton (\`L1\` \`engine.mjs\`) | ${targetFile.estFullTok} tok | ${codeL1Tok} tok | **-${pct(codeL1Tok, targetFile.estFullTok)}%** |`);
console.log(`| Single Function (\`L2\` \`bm25Search\`) | ${codeCorpus.totalFullTok} tok | ${codeL2Tok} tok | **-${pct(codeL2Tok, codeCorpus.totalFullTok)}%** |`);

// Suite C: Multi-Agent Workflow (4 Subagents: pstack/gstack-style)
const getFile = (rel) => {
  const f = codeCorpus.activeDocs.find((d) => d.path === rel);
  if (!f) throw new Error(`Benchmark fixture missing: ${rel}`);
  return f;
};
const mustExtract = (file, sym) => {
  const out = formatItemL2(file, sym);
  if (out.includes('(NOT FOUND)')) throw new Error(`Symbol not found: ${file.path}#${sym}`);
  return out;
};

const fEngine = getFile('src/engine.mjs');
const fParser = getFile('src/code-parser.mjs');
const fMcp = getFile('src/mcp.mjs');
const fBin = getFile('bin/tokensip.mjs');
const fInit = getFile('src/init.mjs');
const fStats = getFile('src/stats.mjs');
const fTest = getFile('test/tokensip.test.mjs');

const explorerHits = bm25Search(codeCorpus.activeDocs, 'bm25Search assertInsideRoot', 2);
const agents = [
  {
    name: 'Explorer',
    role: 'L0 map + BM25 top 2 (L1)',
    fullTok: [fEngine, fParser, fMcp, fBin, fInit].reduce((s, f) => s + f.estFullTok, 0),
    sipTok: codeL0Tok + estimateTokens(explorerHits.map((h) => formatItemL1(h.doc)).join('\n\n')),
  },
  {
    name: 'Designer',
    role: 'L1 skeletons (engine, parser, mcp)',
    fullTok: [fEngine, fParser, fMcp].reduce((s, f) => s + f.estFullTok, 0),
    sipTok: [fEngine, fParser, fMcp].reduce((s, f) => s + estimateTokens(formatItemL1(f)), 0),
  },
  {
    name: 'Builder',
    role: 'L2 x2 funcs + L3 stats.mjs (edit)',
    fullTok: [fEngine, fMcp, fStats, fTest].reduce((s, f) => s + f.estFullTok, 0),
    sipTok:
      estimateTokens(mustExtract(fEngine, 'bm25Search')) +
      estimateTokens(mustExtract(fMcp, 'handleToolCall')) +
      fStats.estFullTok,
  },
  {
    name: 'Verifier',
    role: 'L1 stats + L2 handleToolCall & recordSavings',
    fullTok: [fEngine, fMcp, fStats, fTest].reduce((s, f) => s + f.estFullTok, 0),
    sipTok:
      estimateTokens(formatItemL1(fStats)) +
      estimateTokens(mustExtract(fMcp, 'handleToolCall')) +
      estimateTokens(mustExtract(fStats, 'recordSavings')),
  },
];

const totalFullC = agents.reduce((s, a) => s + a.fullTok, 0);
const totalSipC = agents.reduce((s, a) => s + a.sipTok, 0);
const savedC = totalFullC - totalSipC;
const usd3Per100 = ((savedC * 100) / 1_000_000) * 3;
const usd15Per100 = ((savedC * 100) / 1_000_000) * 15;

console.log('\n## Suite C — Multi-Agent Loop (4 Subagents · pstack/gstack style)');
console.log('| Subagent | `tokensip` Strategy | Full (`read_file`) | With `tokensip` | Saved |');
console.log('|---|---|---:|---:|---:|');
for (const a of agents) {
  console.log(`| ${a.name} | ${a.role} | ${a.fullTok} tok | ${a.sipTok} tok | **-${pct(a.sipTok, a.fullTok)}%** |`);
}
console.log(`| **Total (4 agents)** | **L0→L1→L2, L3 only on edit** | **${totalFullC} tok** | **${totalSipC} tok** | **-${pct(totalSipC, totalFullC)}%** |`);
console.log(`\nEst. saved per 100 runs (${(savedC * 100).toLocaleString()} tok): $${usd3Per100.toFixed(2)} (@$3/1M) · $${usd15Per100.toFixed(2)} (@$15/1M)`);
