/**
 * tokensip — CI Drift & Pack Hygiene Checker (check.mjs)
 * Flags broken SRC/FULL refs, bloated explicit packs, stale docs,
 * and active packs pointing to deprecated/superseded documents.
 */

import fs from 'node:fs';
import path from 'node:path';
import { DEPRECATED_STATUSES, assertInsideRoot, estimateTokens, loadDocs } from './engine.mjs';

const PACK_BLOAT_LIMIT = 250;
const REF_PATH_RE = /(?<![A-Za-z0-9_./-])([A-Za-z0-9_./-]+\.(?:md|mjs|cjs|js|ts|tsx|jsx|py|go|rs|sql|json|yml|yaml|toml|php))(?::\d+(?:-\d+)?)?(?![A-Za-z0-9_./-])/g;

function extractPackRefs(packText) {
  const refs = [];
  for (const line of String(packText || '').split(/\r?\n/)) {
    if (!/\b(?:SRC|FULL|REF|LINKS?):/i.test(line)) continue;
    for (const m of line.matchAll(REF_PATH_RE)) {
      refs.push(m[1]);
    }
  }
  return [...new Set(refs)];
}

export function runCheck(rootDir, { dir = 'docs', ttlDays = 180, strict = false } = {}) {
  const { allDocs, activeDocs } = loadDocs(rootDir, { dir });
  const errors = [];
  const warnings = [];
  const nowMs = Date.now();
  const byPath = new Map(allDocs.map((d) => [d.path, d]));

  for (const doc of activeDocs) {
    if (doc.lastVerified && /^\d{4}-\d{2}-\d{2}$/.test(doc.lastVerified)) {
      const ts = Date.parse(`${doc.lastVerified}T00:00:00Z`);
      if (!Number.isNaN(ts)) {
        const ageDays = Math.floor((nowMs - ts) / 86_400_000);
        if (ageDays > ttlDays) {
          warnings.push(`[DOC-STALE] ${doc.path}: last_verified ${doc.lastVerified} is ${ageDays}d old (TTL ${ttlDays}d).`);
        }
      }
    }

    if (!doc.pack) continue;

    const packTok = estimateTokens(doc.pack);
    if (packTok > PACK_BLOAT_LIMIT) {
      warnings.push(`[PACK-BLOAT] ${doc.path}: explicit pack is ~${packTok} tok (recommended <= ${PACK_BLOAT_LIMIT} tok).`);
    }

    for (const ref of extractPackRefs(doc.pack)) {
      const normRef = ref.replace(/^\.\//, '');
      const docDirRel = path.posix.dirname(doc.path);
      const fromDocRel = docDirRel === '.' ? normRef : path.posix.join(docDirRel, normRef);

      let absFromRoot = null;
      let absFromDoc = null;
      let anyInside = false;
      try {
        absFromRoot = assertInsideRoot(rootDir, normRef);
        anyInside = true;
      } catch { /* escapes root */ }
      try {
        absFromDoc = assertInsideRoot(rootDir, fromDocRel);
        anyInside = true;
      } catch { /* escapes root */ }

      if (!anyInside) {
        errors.push(`[PACK-BROKEN-REF] ${doc.path}: pack reference escapes workspace root "${ref}".`);
        continue;
      }

      const rootExists = Boolean(absFromRoot && fs.existsSync(absFromRoot));
      const docExists = Boolean(absFromDoc && fs.existsSync(absFromDoc));
      if (!rootExists && !docExists) {
        errors.push(`[PACK-BROKEN-REF] ${doc.path}: pack references missing file "${ref}".`);
        continue;
      }
      const resolvedRel = rootExists
        ? path.relative(rootDir, absFromRoot).replace(/\\/g, '/')
        : path.relative(rootDir, absFromDoc).replace(/\\/g, '/');
      const targetDoc = byPath.get(resolvedRel);
      if (targetDoc && DEPRECATED_STATUSES.has(targetDoc.status)) {
        warnings.push(`[PACK-STALE-REF] ${doc.path}: pack references ${targetDoc.status} doc "${resolvedRel}".`);
      }
    }
  }

  const ok = errors.length === 0 && (!strict || warnings.length === 0);
  return { ok, scanned: activeDocs.length, errors, warnings };
}

export function formatCheckReport(result) {
  const lines = [`tokensip check (${result.scanned} active doc(s) scanned)`];
  for (const e of result.errors) lines.push(`[FAIL] ${e}`);
  for (const w of result.warnings) lines.push(`[WARN] ${w}`);
  if (result.errors.length === 0 && result.warnings.length === 0) {
    lines.push('All packs clean (0 errors, 0 warnings).');
  } else {
    lines.push(`Summary: ${result.errors.length} error(s), ${result.warnings.length} warning(s).`);
  }
  return lines.join('\n');
}
