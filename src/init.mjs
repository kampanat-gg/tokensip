/**
 * tokensip — 1-Command Project Bootstrap (init.mjs)
 * Creates `.tokensip/index.md` (L0 Central Directory) and safely merges
 * a `tokensip` STDIO server entry into `.mcp.json` without clobbering others.
 */

import fs from 'node:fs';
import path from 'node:path';
import { estimateTokens, formatL0, loadDocs } from './engine.mjs';

export function runInit(rootDir, { dir = 'docs', noMcp = false } = {}) {
  const { activeDocs, skippedDeprecated, totalFullTok } = loadDocs(rootDir, { dir });
  const l0Lines = activeDocs.map(formatL0);
  const indexBody = [
    '# tokensip Index (L0 Central Directory)',
    '',
    `> Auto-generated (${activeDocs.length} active doc(s)${skippedDeprecated ? `, ${skippedDeprecated} deprecated/superseded hidden` : ''}).`,
    '> Sip first (`L0`/`L1`), extract deeper only when needed (`L2`/`L3`).',
    '',
    '```text',
    ...l0Lines,
    '```',
    '',
  ].join('\n');

  const indexPath = path.join(rootDir, '.tokensip', 'index.md');
  fs.mkdirSync(path.dirname(indexPath), { recursive: true });
  fs.writeFileSync(indexPath, indexBody, 'utf8');

  const l0Tok = estimateTokens(l0Lines.join('\n'));
  const savingsPct = totalFullTok > 0 ? Math.max(0, Math.round((1 - l0Tok / totalFullTok) * 100)) : 0;

  let mcpPath = path.join(rootDir, '.mcp.json');
  let mcpUpdated = false;
  let mcpWarning = null;

  if (!noMcp) {
    let config = { mcpServers: {} };
    let canWrite = true;
    if (fs.existsSync(mcpPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(mcpPath, 'utf8'));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          canWrite = false;
          mcpWarning = '.mcp.json is not a JSON object — left untouched.';
        } else {
          config = parsed;
          if (!config.mcpServers || typeof config.mcpServers !== 'object' || Array.isArray(config.mcpServers)) {
            config.mcpServers = {};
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
        args: ['-y', 'tokensip', 'mcp', '--dir', dir],
      };
      fs.writeFileSync(mcpPath, `${JSON.stringify(config, null, 2)}\n`, 'utf8');
      mcpUpdated = true;
    }
  }

  return {
    docsCount: activeDocs.length,
    skippedDeprecated,
    fullTok: totalFullTok,
    l0Tok,
    savingsPct,
    indexPath: path.relative(rootDir, indexPath).replace(/\\/g, '/'),
    mcpPath: noMcp ? null : path.relative(rootDir, mcpPath).replace(/\\/g, '/'),
    mcpUpdated,
    mcpWarning,
  };
}
