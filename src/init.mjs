/**
 * tokensip — 1-Command Project Bootstrap (init.mjs)
 * Creates `.tokensip/index.md` (L0 Central Directory) and safely merges
 * a `tokensip` STDIO server entry into `.mcp.json` without clobbering others.
 */

import fs from 'node:fs';
import path from 'node:path';
import { atomicWriteSafe, estimateTokens, formatIndexOutput, loadCorpus } from './engine.mjs';

export function runInit(rootDir, { dir = '.', scope = 'all', noMcp = false } = {}) {
  const { activeDocs, skippedDeprecated, totalFullTok } = loadCorpus(rootDir, { dir, scope });
  const { text: indexText } = formatIndexOutput(activeDocs);
  const indexBody = [
    '# tokensip Index (L0 Central Directory)',
    '',
    `> Auto-generated (${activeDocs.length} active file(s)${skippedDeprecated ? `, ${skippedDeprecated} deprecated/superseded hidden` : ''}).`,
    '> Sip first (`L0`/`L1`), extract deeper only when needed (`L2`/`L3`).',
    '',
    '```text',
    indexText,
    '```',
    '',
  ].join('\n');

  const indexRel = '.tokensip/index.md';
  atomicWriteSafe(rootDir, indexRel, indexBody);

  const l0Tok = estimateTokens(indexText);
  const savingsPct = totalFullTok > 0 ? Math.max(0, Math.round((1 - l0Tok / totalFullTok) * 100)) : 0;

  const mcpRel = '.mcp.json';
  const mcpPath = path.join(rootDir, mcpRel);
  let mcpUpdated = false;
  let mcpWarning = null;

  if (!noMcp) {
    let config = { mcpServers: {} };
    let canWrite = true;
    try {
      const lst = fs.lstatSync(mcpPath);
      if (lst.isSymbolicLink()) {
        canWrite = false;
        mcpWarning = '.mcp.json is a symlink — left untouched.';
      }
    } catch (err) {
      if (err && err.code !== 'ENOENT') {
        canWrite = false;
        mcpWarning = '.mcp.json could not be inspected — left untouched.';
      }
    }
    if (canWrite && fs.existsSync(mcpPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(mcpPath, 'utf8'));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          canWrite = false;
          mcpWarning = '.mcp.json is not a JSON object — left untouched.';
        } else {
          config = parsed;
          if (config.mcpServers === undefined) {
            config.mcpServers = {};
          } else if (!config.mcpServers || typeof config.mcpServers !== 'object' || Array.isArray(config.mcpServers)) {
            canWrite = false;
            mcpWarning = '.mcp.json "mcpServers" is not a JSON object — left untouched.';
          }
        }
      } catch {
        canWrite = false;
        mcpWarning = '.mcp.json contains invalid JSON — left untouched.';
      }
    }
    if (canWrite) {
      config.mcpServers.tokensip = {
        command: 'npx',
        args: ['-y', 'tokensip', 'mcp', '--dir', dir, '--scope', scope],
      };
      atomicWriteSafe(rootDir, mcpRel, `${JSON.stringify(config, null, 2)}\n`);
      mcpUpdated = true;
    }
  }

  return {
    docsCount: activeDocs.length,
    filesCount: activeDocs.length,
    skippedDeprecated,
    fullTok: totalFullTok,
    l0Tok,
    savingsPct,
    indexPath: indexRel,
    mcpPath: noMcp ? null : mcpRel,
    mcpUpdated,
    mcpWarning,
  };
}
