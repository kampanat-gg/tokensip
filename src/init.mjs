/**
 * tokensip — 1-Command Project Bootstrap (init.mjs)
 * Creates `.tokensip/index.md` (L0 Central Directory) and safely configures
 * `tokensip` MCP across Claude Code (`.mcp.json`), Cursor (`.cursor/mcp.json`),
 * and Antigravity (`.agents/plugins/tokensip/`).
 */

import fs from 'node:fs';
import path from 'node:path';
import { atomicWriteSafe, estimateTokens, formatIndexOutput, loadCorpus } from './engine.mjs';

export const VALID_CLIENTS = new Set(['auto', 'claude', 'cursor', 'antigravity', 'all']);

const ANTIGRAVITY_PLUGIN_JSON = `${JSON.stringify({
  name: 'tokensip',
  repository: 'https://github.com/kampanat-gg/tokensip',
}, null, 2)}\n`;

const ANTIGRAVITY_STEERING_RULES = `# tokensip Context Steering

- Every agent and subagent must call \`sip_index\` (use \`dir\` to zoom in; pass \`root\` if multiple workspaces are open) or \`sip_search\` before opening full files.
- Read \`sip_pack\` (L1) for structure and \`sip_extract(level=2)\` (L2) for exact sections, symbols, or \`L10-L50\` line ranges.
- Only call \`sip_extract(level=3)\` or read the raw file when editing, verifying exact lines, or for short files (\`<100\` lines) / known edit targets.
`;

function isRealDir(absPath) {
  try {
    const lst = fs.lstatSync(absPath);
    return lst.isDirectory() && !lst.isSymbolicLink();
  } catch {
    return false;
  }
}

function checkNoSymlinkSegments(rootDir, relPath) {
  const parts = relPath.split('/').filter(Boolean);
  let cur = rootDir;
  for (const part of parts) {
    cur = path.join(cur, part);
    try {
      if (fs.lstatSync(cur).isSymbolicLink()) return false;
    } catch (err) {
      if (err && err.code === 'ENOENT') return true;
      return false;
    }
  }
  return true;
}

function resolveClients(rootDir, client) {
  if (client === 'all') return ['claude', 'cursor', 'antigravity'];
  if (client === 'claude' || client === 'cursor' || client === 'antigravity') return [client];
  // 'auto': always configure Claude Code (.mcp.json), plus detected clients
  const targets = ['claude'];
  if (isRealDir(path.join(rootDir, '.cursor'))) targets.push('cursor');
  if (isRealDir(path.join(rootDir, '.agents')) || isRealDir(path.join(rootDir, '.agent'))) {
    targets.push('antigravity');
  }
  return targets;
}

function mergeMcpConfig(rootDir, relPath, serverEntry) {
  const absPath = path.join(rootDir, relPath);
  let config = { mcpServers: {} };
  let canWrite = true;
  let warning = null;

  if (!checkNoSymlinkSegments(rootDir, relPath)) {
    return { path: relPath, updated: false, warning: `${relPath} is (or traverses) a symlink — left untouched.` };
  }

  try {
    const lst = fs.lstatSync(absPath);
    if (lst.isSymbolicLink()) {
      return { path: relPath, updated: false, warning: `${relPath} is a symlink — left untouched.` };
    }
  } catch (err) {
    if (err && err.code !== 'ENOENT') {
      return { path: relPath, updated: false, warning: `${relPath} could not be inspected — left untouched.` };
    }
  }

  if (canWrite && fs.existsSync(absPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(absPath, 'utf8'));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { path: relPath, updated: false, warning: `${relPath} is not a JSON object — left untouched.` };
      }
      config = parsed;
      if (config.mcpServers === undefined) {
        config.mcpServers = {};
      } else if (!config.mcpServers || typeof config.mcpServers !== 'object' || Array.isArray(config.mcpServers)) {
        return { path: relPath, updated: false, warning: `${relPath} "mcpServers" is not a JSON object — left untouched.` };
      }
    } catch {
      return { path: relPath, updated: false, warning: `${relPath} contains invalid JSON — left untouched.` };
    }
  }

  config.mcpServers.tokensip = serverEntry;
  atomicWriteSafe(rootDir, relPath, `${JSON.stringify(config, null, 2)}\n`);
  return { path: relPath, updated: true, warning };
}

function writeFileIfAbsentSafe(rootDir, relPath, content) {
  if (!checkNoSymlinkSegments(rootDir, relPath)) {
    return { written: false, warning: `${relPath} is (or traverses) a symlink — left untouched.` };
  }
  const absPath = path.join(rootDir, relPath);
  if (fs.existsSync(absPath)) return { written: false, warning: null };
  atomicWriteSafe(rootDir, relPath, content);
  return { written: true, warning: null };
}

export function runInit(rootDir, { dir = '.', scope = 'all', noMcp = false, client = 'auto' } = {}) {
  const normalizedClient = VALID_CLIENTS.has(client) ? client : 'auto';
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

  const serverEntry = {
    command: 'npx',
    args: ['-y', 'tokensip', 'mcp', '--dir', dir, '--scope', scope],
  };

  const mcpTargets = [];
  const pluginFiles = [];

  if (!noMcp) {
    const clients = resolveClients(rootDir, normalizedClient);
    for (const c of clients) {
      if (c === 'claude') {
        const res = mergeMcpConfig(rootDir, '.mcp.json', serverEntry);
        mcpTargets.push({ client: 'claude', ...res });
      } else if (c === 'cursor') {
        const res = mergeMcpConfig(rootDir, '.cursor/mcp.json', serverEntry);
        mcpTargets.push({ client: 'cursor', ...res });
      } else if (c === 'antigravity') {
        const pJson = writeFileIfAbsentSafe(rootDir, '.agents/plugins/tokensip/plugin.json', ANTIGRAVITY_PLUGIN_JSON);
        if (pJson.written) pluginFiles.push('.agents/plugins/tokensip/plugin.json');
        const rules = writeFileIfAbsentSafe(rootDir, '.agents/plugins/tokensip/rules/AGENTS.md', ANTIGRAVITY_STEERING_RULES);
        if (rules.written) pluginFiles.push('.agents/plugins/tokensip/rules/AGENTS.md');
        const res = mergeMcpConfig(rootDir, '.agents/plugins/tokensip/mcp_config.json', serverEntry);
        const warning = res.warning || pJson.warning || rules.warning || null;
        mcpTargets.push({ client: 'antigravity', ...res, warning });
      }
    }
  }

  const primary = mcpTargets.find((t) => t.client === 'claude') || mcpTargets[0] || null;

  return {
    docsCount: activeDocs.length,
    filesCount: activeDocs.length,
    skippedDeprecated,
    fullTok: totalFullTok,
    l0Tok,
    savingsPct,
    indexPath: indexRel,
    client: normalizedClient,
    mcpTargets,
    pluginFiles,
    mcpPath: primary ? primary.path : null,
    mcpUpdated: primary ? primary.updated : false,
    mcpWarning: primary ? primary.warning : null,
  };
}
