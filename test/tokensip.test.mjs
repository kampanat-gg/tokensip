import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  MCP_TOOLS,
  PACKAGE_VERSION,
  analyzeCodeFile,
  assertInsideRoot,
  bm25Search,
  computeSummary,
  estimateTokens,
  extractLineRange,
  extractPackBlock,
  formatCodeL1,
  formatItemL0,
  formatItemL1,
  formatItemL2,
  formatL0,
  formatL1,
  formatL2,
  formatStatsReport,
  handleToolCall,
  loadCorpus,
  loadDocs,
  loadIgnoreMatcher,
  parseGo,
  parseJsTs,
  parseJson,
  parsePython,
  parseRust,
  parseSql,
  parseToml,
  parseYaml,
  readStats,
  recordSavings,
  resolveTargetFast,
  runCheck,
  runInit,
} from '../src/index.mjs';

const BIN_PATH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'tokensip.mjs');

function makeFullProject() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tokensip-test-'));
  fs.mkdirSync(path.join(dir, 'docs'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'db'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'node_modules/fake-pkg'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'node_modules/fake-pkg/index.js'), 'export function ignored() {}\n');
  fs.writeFileSync(path.join(dir, 'package-lock.json'), '{"lockfileVersion":3}\n');
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'demo', scripts: { test: 'node --test' }, mcpServers: { tokensip: { command: 'npx', args: ['tokensip'] } } }, null, 2));
  fs.writeFileSync(path.join(dir, 'src/auth.ts'), [
    "import { createHmac } from 'node:crypto';",
    '',
    'export interface SessionUser {',
    '  id: string;',
    '  role: "admin" | "member";',
    '}',
    '',
    'export async function verifyOtp(code: string): Promise<boolean> {',
    '  const bracesInStr = "} { function fake() {}";',
    '  const tpl = `hello ${String({ nested: true })} world`;',
    '  // comment with } brace',
    '  /* block comment { } function fakeBlock() {} */',
    '  const re = /\\{[a-z]+\\}/;',
    '  if (re.test(bracesInStr) && tpl) {',
    '    return createHmac("sha256", "k").update(code).digest("hex").length > 0;',
    '  }',
    '  return false;',
    '}',
    '',
    'export const formatBadge = (user: SessionUser) => {',
    '  return `${user.role}:${user.id}`;',
    '};',
    '',
  ].join('\n'));
  fs.writeFileSync(path.join(dir, 'src/worker.py'), [
    'import os',
    'from pathlib import Path',
    '',
    '@decorator',
    'async def process_claim(claim_id: str) -> dict:',
    '    """Docstring with fake code:',
    '    def fake_in_docstring():',
    '        return 999',
    '    """',
    '    return {"id": claim_id, "ok": True}',
    '',
    'class ClaimService:',
    '    def run(self):',
    '        return Path("x")',
    '',
  ].join('\n'));
  fs.writeFileSync(path.join(dir, 'db/schema.sql'), [
    '-- schema migration',
    '/* CREATE TABLE fake_commented (id int); */',
    'CREATE TABLE IF NOT EXISTS claims (',
    '  id TEXT PRIMARY KEY,',
    '  display_code TEXT NOT NULL',
    ');',
    '',
    'CREATE UNIQUE INDEX idx_claims_code ON claims (display_code);',
    'CREATE VIEW v_active_claims AS SELECT id, display_code FROM claims;',
    '',
  ].join('\n'));
  fs.writeFileSync(path.join(dir, 'docs/auth.md'), [
    '---',
    'status: active',
    'owner: be',
    'last_verified: 2026-12-25',
    '---',
    '# Auth OTP Flow',
    '<!-- tokensip:pack',
    'FLOW: phone->POST /v1/otp->6dOTP->HttpOnly',
    'SRC: src/auth.ts:8-18',
    '-->',
    '## Edge Cases',
    '- Expired OTP returns 401 with resend option.',
    '## Notes',
    '- Rotate session IDs on role change.',
    '',
  ].join('\n'));
  fs.writeFileSync(path.join(dir, 'docs/thai.md'), [
    '---',
    'status: active',
    'owner: fe',
    'last_verified: 2026-12-25',
    '---',
    '# การอัปโหลดภาพถ่ายเคลม',
    '<!-- bk:pack',
    'FLOW: compress<=5MB->presign->R2',
    '-->',
    'รองรับเฉพาะไฟล์ JPEG, PNG, WebP และล็อกคำว่า ภาพ แทน รูปภาพ',
    '',
  ].join('\n'));
  fs.writeFileSync(path.join(dir, 'docs/old-auth.md'), '---\nstatus: superseded\nowner: legacy\n---\n# Old Auth OTP\nLegacy OTP flow.\n');
  return dir;
}

test('adversarial JS/TS parser survives strings, template literals, comments, and regex braces', () => {
  const dir = makeFullProject();
  try {
    const code = fs.readFileSync(path.join(dir, 'src/auth.ts'), 'utf8');
    const parsed = parseJsTs(code);
    assert.deepEqual(parsed.imports, ['node:crypto']);
    assert.deepEqual(parsed.symbols.map((s) => s.name), ['SessionUser', 'verifyOtp', 'formatBadge']);
    const verify = parsed.symbols.find((s) => s.name === 'verifyOtp');
    assert.equal(verify.startLine, 8);
    assert.equal(verify.endLine, 18);
    const badge = parsed.symbols.find((s) => s.name === 'formatBadge');
    assert.equal(badge.startLine, 20);
    assert.equal(badge.endLine, 22);

    const item = analyzeCodeFile(path.join(dir, 'src/auth.ts'), 'src/auth.ts');
    const l1 = formatItemL1(item);
    assert.match(l1, /verifyOtp/);
    assert.doesNotMatch(l1, /createHmac\("sha256"/, 'L1 skeleton must strip function body');
    const l2 = formatItemL2(item, 'verifyOtp');
    assert.match(l2, /=== src\/auth\.ts #verifyOtp \(L8-L18\) ===/);
    assert.match(l2, /return createHmac/);
    assert.doesNotMatch(l2, /formatBadge/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('adversarial Python parser ignores fake def inside docstrings and captures decorators', () => {
  const dir = makeFullProject();
  try {
    const py = fs.readFileSync(path.join(dir, 'src/worker.py'), 'utf8');
    const parsed = parsePython(py);
    assert.deepEqual(parsed.imports, ['os', 'pathlib']);
    assert.deepEqual(parsed.symbols.map((s) => s.name), ['process_claim', 'ClaimService']);
    assert.equal(parsed.symbols[0].startLine, 4);
    assert.equal(parsed.symbols[0].endLine, 10);
    assert.equal(parsed.symbols[1].startLine, 12);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('SQL parser skips commented DDL and JSON supports nested dot-path & invalid fallback', () => {
  const dir = makeFullProject();
  try {
    const sql = fs.readFileSync(path.join(dir, 'db/schema.sql'), 'utf8');
    const sqlParsed = parseSql(sql);
    assert.deepEqual(sqlParsed.symbols.map((s) => `${s.kind}:${s.name}`), ['table:claims', 'index:idx_claims_code', 'view:v_active_claims']);
    const sqlItem = analyzeCodeFile(path.join(dir, 'db/schema.sql'), 'db/schema.sql');
    assert.match(formatItemL2(sqlItem, 'claims'), /display_code TEXT NOT NULL/);

    const pkgItem = analyzeCodeFile(path.join(dir, 'package.json'), 'package.json');
    assert.match(formatItemL2(pkgItem, 'mcpServers.tokensip'), /"command": "npx"/);
    assert.deepEqual(parseJson('{broken').symbols, []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('universal loadCorpus skips node_modules/lockfiles and searches mixed Docs + Code + Thai', () => {
  const dir = makeFullProject();
  try {
    const all = loadCorpus(dir, { dir: '.', scope: 'all' });
    assert.ok(!all.activeDocs.some((x) => x.path.includes('node_modules')));
    assert.ok(!all.activeDocs.some((x) => x.path.includes('package-lock.json')));
    assert.equal(all.skippedDeprecated, 1);

    const codeOnly = loadCorpus(dir, { dir: '.', scope: 'code' });
    assert.ok(codeOnly.activeDocs.every((x) => x.kind === 'code'));
    assert.ok(codeOnly.activeDocs.some((x) => x.path === 'src/auth.ts'));

    const docsOnly = loadDocs(dir, { dir: 'docs' });
    assert.equal(docsOnly.activeDocs.length, 2);
    assert.match(formatL0(docsOnly.activeDocs[0]), /auth \| active/);
    assert.match(formatL1(docsOnly.activeDocs[1]), /compress<=5MB/);
    assert.match(formatL2(docsOnly.activeDocs[0], 'Edge Cases'), /Expired OTP returns 401/);

    const otpHits = bm25Search(all.activeDocs, 'verifyOtp', 3);
    assert.equal(otpHits[0].doc.path, 'src/auth.ts');
    assert.ok(!otpHits.some((h) => h.doc.path === 'docs/old-auth.md'));

    const thHits = bm25Search(all.activeDocs, 'อัปโหลดภาพถ่าย', 3);
    assert.equal(thHits[0].doc.path, 'docs/thai.md');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('stats, check CI drift guard, and init safe .mcp.json merge work accurately', () => {
  const dir = makeFullProject();
  try {
    recordSavings(dir, { action: 'sip_index', fullTok: 2000, servedTok: 200 });
    recordSavings(dir, { action: 'sip_pack', fullTok: 1000, servedTok: 100 });
    const summary = computeSummary(readStats(dir));
    assert.equal(summary.savedTok, 2700);
    assert.equal(summary.savingsPct, 90);
    assert.ok(summary.usdStandard > 0);

    const clean = runCheck(dir, { dir: 'docs', strict: true });
    assert.equal(clean.ok, true, JSON.stringify(clean));

    fs.writeFileSync(path.join(dir, 'docs/bad.md'), '---\nstatus: active\nlast_verified: 2020-01-01\n---\n# Bad\n<!-- tokensip:pack\nSRC: src/missing.ts:1-5\nNOTE: ' + 'x'.repeat(1100) + '\n-->\n');
    const bad = runCheck(dir, { dir: 'docs', ttlDays: 180, strict: true });
    assert.equal(bad.ok, false);
    assert.ok(bad.errors.some((e) => e.includes('[PACK-BROKEN-REF]')));
    assert.ok(bad.warnings.some((w) => w.includes('[DOC-STALE]')));
    assert.ok(bad.warnings.some((w) => w.includes('[PACK-BLOAT]')));

    fs.writeFileSync(path.join(dir, '.mcp.json'), JSON.stringify({ mcpServers: { existing: { command: 'node', args: ['a.js'] } } }, null, 2));
    const initRes = runInit(dir, { dir: 'docs' });
    assert.equal(initRes.mcpUpdated, true);
    const mcp = JSON.parse(fs.readFileSync(path.join(dir, '.mcp.json'), 'utf8'));
    assert.ok(mcp.mcpServers.existing && mcp.mcpServers.tokensip);

    // Invalid JSON left untouched
    fs.writeFileSync(path.join(dir, '.mcp.json'), '{not-json');
    const initBad = runInit(dir, { dir: 'docs' });
    assert.equal(initBad.mcpUpdated, false);
    assert.ok(initBad.mcpWarning);
    assert.equal(fs.readFileSync(path.join(dir, '.mcp.json'), 'utf8'), '{not-json');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('MCP STDIO server (NDJSON) serves Docs + Code + SQL across all 5 sip_* tools', async () => {
  const dir = makeFullProject();
  const child = spawn(process.execPath, [BIN_PATH, 'mcp', '--root', dir, '--dir', '.'], { stdio: ['pipe', 'pipe', 'pipe'] });
  let buf = '';
  const pending = new Map();
  child.stdout.on('data', (chunk) => {
    buf += chunk.toString('utf8');
    let nl;
    while ((nl = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      const r = pending.get(msg.id);
      if (r) { pending.delete(msg.id); r(msg); }
    }
  });
  const call = (id, method, params) => new Promise((resolve) => {
    pending.set(id, resolve);
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });

  try {
    const init = await call(1, 'initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
    assert.equal(init.result.serverInfo.version, PACKAGE_VERSION);
    const list = await call(2, 'tools/list', {});
    assert.deepEqual(list.result.tools.map((t) => t.name), ['sip_index', 'sip_pack', 'sip_extract', 'sip_search', 'sip_stats']);

    const idx = await call(3, 'tools/call', { name: 'sip_index', arguments: { scope: 'all' } });
    assert.match(idx.result.content[0].text, /src\/auth\.ts/);
    assert.match(idx.result.content[0].text, /docs\/auth\.md/);

    const skel = await call(4, 'tools/call', { name: 'sip_pack', arguments: { target: 'src/auth.ts' } });
    assert.match(skel.result.content[0].text, /verifyOtp/);
    assert.doesNotMatch(skel.result.content[0].text, /createHmac\("sha256"/);

    const ext = await call(5, 'tools/call', { name: 'sip_extract', arguments: { target: 'src/auth.ts', section: 'verifyOtp', level: 2 } });
    assert.match(ext.result.content[0].text, /return createHmac/);

    const sqlExt = await call(6, 'tools/call', { name: 'sip_extract', arguments: { target: 'db/schema.sql', section: 'claims', level: 2 } });
    assert.match(sqlExt.result.content[0].text, /display_code TEXT NOT NULL/);

    const st = await call(7, 'tools/call', { name: 'sip_stats', arguments: {} });
    assert.match(st.result.content[0].text, /tokensip ROI Report/);
    assert.ok(readStats(dir).savedTok > 0);
  } finally {
    child.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('MCP STDIO server supports strict Content-Length header framing', async () => {
  const dir = makeFullProject();
  const child = spawn(process.execPath, [BIN_PATH, 'mcp', '--root', dir, '--dir', '.'], { stdio: ['pipe', 'pipe', 'pipe'] });
  let buf = Buffer.alloc(0);
  const pending = new Map();
  child.stdout.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length > 0) {
      const end = buf.indexOf('\r\n\r\n');
      if (end === -1) break;
      const m = buf.toString('utf8', 0, end).match(/Content-Length:\s*(\d+)/i);
      const len = Number.parseInt(m[1], 10);
      if (buf.length < end + 4 + len) break;
      const msg = JSON.parse(buf.toString('utf8', end + 4, end + 4 + len));
      buf = buf.subarray(end + 4 + len);
      const r = pending.get(msg.id);
      if (r) { pending.delete(msg.id); r(msg); }
    }
  });
  const call = (id, method, params) => new Promise((resolve) => {
    pending.set(id, resolve);
    const body = JSON.stringify({ jsonrpc: '2.0', id, method, params });
    child.stdin.write(`Content-Length: ${Buffer.byteLength(body, 'utf8')}\r\n\r\n${body}`);
  });
  try {
    const init = await call(1, 'initialize', { protocolVersion: '2024-11-05', capabilities: {} });
    assert.equal(init.result.serverInfo.name, 'tokensip');
    const ping = await call(2, 'ping', {});
    assert.deepEqual(ping.result, {});
    const list = await call(3, 'tools/list', {});
    assert.equal(list.result.tools.length, 5);
  } finally {
    child.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('200-file monorepo triggers auto directory rollup and supports subfolder zoom-in', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tokensip-rollup-'));
  try {
    const folders = ['src/auth', 'src/billing', 'src/claims', 'src/notify', 'src/shared'];
    for (const f of folders) {
      fs.mkdirSync(path.join(dir, f), { recursive: true });
      for (let i = 1; i <= 40; i++) {
        fs.writeFileSync(path.join(dir, f, `mod-${i}.ts`), `export function fn${i}() { return ${i}; }\n`);
      }
    }
    const rolled = handleToolCall(dir, '.', 'sip_index', {});
    const rolledTxt = rolled.content[0].text;
    assert.ok(!rolled.isError);
    assert.match(rolledTxt, /src\/auth \| 40 files/);
    assert.match(rolledTxt, /Rollup for 200 files/);
    assert.ok(estimateTokens(rolledTxt) < 500, `rollup should be compact (<500 tok), got ${estimateTokens(rolledTxt)}`);
    assert.ok(!rolledTxt.includes('mod-40.ts'), 'must not dump all 200 file lines');

    const zoomed = handleToolCall(dir, '.', 'sip_index', { dir: 'src/auth' });
    const zoomedTxt = zoomed.content[0].text;
    assert.ok(!zoomed.isError);
    assert.match(zoomedTxt, /src\/auth\/mod-1\.ts/);
    assert.match(zoomedTxt, /src\/auth\/mod-40\.ts/);
    assert.ok(!zoomedTxt.includes('src/billing/'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('root-boundary path-traversal guard blocks escaping workspace root', () => {
  const dir = makeFullProject();
  try {
    const idx = handleToolCall(dir, '.', 'sip_index', { dir: '../../' });
    assert.equal(idx.isError, true);
    assert.match(idx.content[0].text, /escapes workspace root/i);

    const pk = handleToolCall(dir, '.', 'sip_pack', { target: '../../etc/passwd' });
    assert.equal(pk.isError, true);
    assert.match(pk.content[0].text, /escapes workspace root/i);

    const ext = handleToolCall(dir, '.', 'sip_extract', { target: '../outside.md', level: 3 });
    assert.equal(ext.isError, true);
    assert.match(ext.content[0].text, /escapes workspace root/i);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Go, Rust, YAML, and TOML parsers extract accurate symbols and line ranges', () => {
  const goSrc = [
    'package auth',
    'import (',
    '  "context"',
    '  "crypto/hmac"',
    ')',
    '// func FakeComment() {}',
    'type Repo struct {',
    '  Name string',
    '}',
    'func (r *Repo) Save(ctx context.Context) error {',
    '  s := "} func FakeInStr() {}"',
    '  _ = s',
    '  return nil',
    '}',
    'func helper() {}',
  ].join('\n');
  const goParsed = parseGo(goSrc);
  assert.deepEqual(goParsed.imports, ['context', 'crypto/hmac']);
  assert.deepEqual(goParsed.symbols.map((s) => `${s.kind}:${s.name}:${s.exported}:${s.startLine}-${s.endLine}`), [
    'struct:Repo:true:7-9',
    'function:Save:true:10-14',
    'function:helper:false:15-15',
  ]);

  const rsSrc = [
    'use std::collections::HashMap;',
    'pub struct Config {',
    '  pub host: String,',
    '}',
    'impl Config {',
    '  pub fn new() -> Self { Self { host: "x".into() } }',
    '}',
    'pub async fn start(cfg: Config) {',
    '  let _ = "} fn fake() {}";',
    '  let _ = cfg;',
    '}',
    'fn private_helper() {}',
  ].join('\n');
  const rsParsed = parseRust(rsSrc);
  assert.deepEqual(rsParsed.imports, ['std::collections::HashMap']);
  assert.deepEqual(rsParsed.symbols.map((s) => `${s.kind}:${s.name}:${s.exported}:${s.startLine}-${s.endLine}`), [
    'struct:Config:true:2-4',
    'impl:Config:false:5-7',
    'function:start:true:8-11',
    'function:private_helper:false:12-12',
  ]);

  const yamlSrc = [
    'name: CI',
    'on:',
    '  push:',
    '    branches: [main]',
    '',
    'jobs:',
    '  test:',
    '    runs-on: ubuntu-latest',
  ].join('\n');
  const yamlParsed = parseYaml(yamlSrc);
  assert.deepEqual(yamlParsed.symbols.map((s) => `${s.name}:${s.startLine}-${s.endLine}`), [
    'name:1-1',
    'on:2-4',
    'jobs:6-8',
  ]);

  const tomlSrc = [
    'title = "demo"',
    '',
    '[package]',
    'name = "app"',
    'version = "0.1.0"',
    '',
    '[[bin]]',
    'name = "cli"',
  ].join('\n');
  const tomlParsed = parseToml(tomlSrc);
  assert.deepEqual(tomlParsed.symbols.map((s) => `${s.kind}:${s.name}:${s.startLine}-${s.endLine}`), [
    'key:title:1-1',
    'table:package:3-5',
    'array-table:bin:7-8',
  ]);
});

test('line-range extract works on both docs and code via formatItemL2 and sip_extract', () => {
  const dir = makeFullProject();
  try {
    const authRes = handleToolCall(dir, '.', 'sip_extract', { target: 'src/auth.ts', section: 'L8-L10', level: 2 });
    assert.ok(!authRes.isError);
    assert.match(authRes.content[0].text, /=== src\/auth\.ts \(L8-L10\) ===/);
    assert.match(authRes.content[0].text, /export async function verifyOtp/);
    assert.doesNotMatch(authRes.content[0].text, /formatBadge/);

    const docRes = handleToolCall(dir, '.', 'sip_extract', { target: 'docs/auth.md', section: 'L6-L9', level: 2 });
    assert.ok(!docRes.isError);
    assert.match(docRes.content[0].text, /=== docs\/auth\.md \(L6-L9\) ===/);
    assert.match(docRes.content[0].text, /# Auth OTP Flow/);

    const item = resolveTargetFast(dir, 'src/auth.ts');
    assert.match(extractLineRange(item, '2-3'), /\(L2-L3\)/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('.gitignore, .tokensipignore, and expanded skip dirs/minified bundles are excluded', () => {
  const dir = makeFullProject();
  try {
    fs.mkdirSync(path.join(dir, 'target/debug'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'venv/lib'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'generated'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'target/debug/out.rs'), 'pub fn ignored() {}\n');
    fs.writeFileSync(path.join(dir, 'venv/lib/site.py'), 'def ignored(): pass\n');
    fs.writeFileSync(path.join(dir, 'src/app.min.js'), 'function minified(){}\n');
    fs.writeFileSync(path.join(dir, 'generated/schema.sql'), 'CREATE TABLE gen (id int);\n');
    fs.writeFileSync(path.join(dir, 'src/secret-notes.md'), '# Secret draft\n');
    fs.writeFileSync(path.join(dir, '.gitignore'), 'generated/\n');
    fs.writeFileSync(path.join(dir, '.tokensipignore'), 'secret-notes.md\n');

    const { activeDocs } = loadCorpus(dir, { dir: '.', scope: 'all' });
    const paths = activeDocs.map((d) => d.path);
    assert.ok(!paths.some((p) => p.startsWith('target/')));
    assert.ok(!paths.some((p) => p.startsWith('venv/')));
    assert.ok(!paths.some((p) => p.endsWith('.min.js')));
    assert.ok(!paths.some((p) => p.startsWith('generated/')));
    assert.ok(!paths.includes('src/secret-notes.md'));
    assert.ok(paths.includes('src/auth.ts'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('sip_search supports dir filter with root guard and init indexes mixed docs + code', () => {
  const dir = makeFullProject();
  try {
    const pkgVersion = JSON.parse(fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'package.json'), 'utf8')).version;
    assert.equal(PACKAGE_VERSION, pkgVersion);

    const scoped = handleToolCall(dir, '.', 'sip_search', { query: 'verifyOtp', dir: 'src', level: 0 });
    assert.ok(!scoped.isError);
    assert.match(scoped.content[0].text, /src\/auth\.ts/);
    assert.doesNotMatch(scoped.content[0].text, /docs\/auth\.md/);

    const escaped = handleToolCall(dir, '.', 'sip_search', { query: 'otp', dir: '../' });
    assert.equal(escaped.isError, true);
    assert.match(escaped.content[0].text, /escapes workspace root/i);

    const initAll = runInit(dir, { dir: '.', scope: 'all', noMcp: true });
    assert.ok(initAll.filesCount >= 5, `expected mixed docs+code >= 5, got ${initAll.filesCount}`);
    const idxContent = fs.readFileSync(path.join(dir, '.tokensip/index.md'), 'utf8');
    assert.match(idxContent, /src\/auth\.ts/);
    assert.match(idxContent, /docs\/auth\.md/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('security: symlink escape, direct filter bypass, scope containment, and symlink writes blocked', () => {
  const dir = makeFullProject();
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'tokensip-outside-'));
  try {
    fs.writeFileSync(path.join(outside, 'secret.md'), '# Secret\nOUTSIDE_CANARY_TOKEN_12345\n');
    fs.symlinkSync(path.join(outside, 'secret.md'), path.join(dir, 'docs/link.md'));
    fs.symlinkSync(outside, path.join(dir, 'docs/linkdir'));

    // Symlink escape blocked for extract, pack, index, and walkFiles
    assert.equal(handleToolCall(dir, '.', 'sip_extract', { target: 'docs/link.md', level: 3 }).isError, true);
    assert.match(handleToolCall(dir, '.', 'sip_extract', { target: 'docs/link.md', level: 3 }).content[0].text, /escapes workspace root/i);
    assert.equal(handleToolCall(dir, '.', 'sip_index', { dir: 'docs/linkdir' }).isError, true);
    const walked = loadCorpus(dir, { dir: 'docs', scope: 'docs' });
    assert.ok(!walked.activeDocs.some((d) => d.path.includes('link.md')));
    assert.throws(() => assertInsideRoot(dir, 'docs/link.md'), /escapes workspace root/i);

    // Dangling symlink escaping root rejected
    fs.symlinkSync(path.join(outside, 'nonexistent.md'), path.join(dir, 'docs/dangling.md'));
    assert.throws(() => assertInsideRoot(dir, 'docs/dangling.md'), /escapes workspace root/i);

    // Direct target bypass blocked for .env, viewer/, .gitignore, oversize (>512KB)
    fs.writeFileSync(path.join(dir, '.env'), 'OPENAI_API_KEY=sk-canary-99999\n');
    fs.mkdirSync(path.join(dir, 'viewer'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'viewer/secret.html'), '<h1>secret</h1>\n');
    fs.writeFileSync(path.join(dir, 'ignored.md'), '# Ignored\nSECRET_IGNORED\n');
    fs.writeFileSync(path.join(dir, '.gitignore'), 'ignored.md\n');
    fs.writeFileSync(path.join(dir, 'big.md'), '# Big\n' + 'x'.repeat(530 * 1024));
    fs.mkdirSync(path.join(dir, 'src/viewer'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'src/viewer/index.ts'), 'export function renderViewer() { return true; }\n');

    assert.equal(handleToolCall(dir, '.', 'sip_extract', { target: '.env', level: 3 }).isError, true);
    assert.equal(handleToolCall(dir, '.', 'sip_pack', { target: '.env' }).isError, true);
    assert.equal(handleToolCall(dir, '.', 'sip_extract', { target: 'viewer/secret.html', level: 3 }).isError, true);
    assert.equal(handleToolCall(dir, '.', 'sip_extract', { target: 'ignored.md', level: 3 }).isError, true);
    assert.equal(handleToolCall(dir, '.', 'sip_extract', { target: 'big.md', level: 3 }).isError, true);

    // Big .md excluded from corpus, while src/viewer/index.ts IS preserved
    const full = loadCorpus(dir, { dir: '.', scope: 'all' });
    assert.ok(!full.activeDocs.some((d) => d.path === 'big.md'));
    assert.ok(full.activeDocs.some((d) => d.path === 'src/viewer/index.ts'));

    // node_modules base dir returns empty instead of bypassing SKIP_DIRS
    const nm = handleToolCall(dir, '.', 'sip_index', { dir: 'node_modules' });
    assert.ok(!nm.isError);
    assert.doesNotMatch(nm.content[0].text, /fake-pkg/);

    // Server docsDir/scope containment
    const widenScope = handleToolCall(dir, 'docs', 'sip_index', { dir: '.', scope: 'all' }, 'docs');
    assert.equal(widenScope.isError, true);
    const widenDir = handleToolCall(dir, 'docs', 'sip_search', { query: 'auth', dir: 'src' }, 'docs');
    assert.equal(widenDir.isError, true);

    // Subdir-relative filenames work in resolveTargetFast when docsDir is a subdir
    const subItem = resolveTargetFast(dir, 'thai.md', { docsDir: 'docs', scope: 'docs' });
    assert.ok(subItem && subItem.path === 'docs/thai.md');
    const subPack = handleToolCall(dir, 'docs', 'sip_pack', { target: 'thai.md' }, 'docs');
    assert.ok(!subPack.isError);
    assert.match(subPack.content[0].text, /compress<=5MB/);

    // Symlink writes blocked in init.mjs and stats.mjs
    const victim = path.join(outside, 'victim.json');
    fs.writeFileSync(victim, '{"keep":true}\n');
    fs.symlinkSync(victim, path.join(dir, '.mcp.json'));
    const initSym = runInit(dir, { dir: 'docs' });
    assert.equal(initSym.mcpUpdated, false);
    assert.match(initSym.mcpWarning, /symlink/i);
    assert.equal(fs.readFileSync(victim, 'utf8'), '{"keep":true}\n');

    fs.mkdirSync(path.join(dir, '.tokensip'), { recursive: true });
    const statsFile = path.join(dir, '.tokensip/stats.json');
    if (fs.existsSync(statsFile)) fs.rmSync(statsFile);
    const statsVictim = path.join(outside, 'stats-victim.json');
    fs.writeFileSync(statsVictim, '{"keep":true}\n');
    fs.symlinkSync(statsVictim, statsFile);
    assert.throws(() => recordSavings(dir, { action: 'test', fullTok: 10, servedTok: 1 }), /symlink|escapes workspace root/i);
    assert.equal(fs.readFileSync(statsVictim, 'utf8'), '{"keep":true}\n');

    // handleToolCall(null args) does not throw
    const nullArgs = handleToolCall(dir, '.', 'sip_stats', null);
    assert.ok(!nullArgs.isError);

    // Invalid arg validation
    assert.equal(handleToolCall(dir, '.', 'sip_pack', {}).isError, true);
    assert.equal(handleToolCall(dir, '.', 'sip_search', {}).isError, true);
    assert.equal(handleToolCall(dir, '.', 'sip_extract', { target: 'src/auth.ts', section: 123 }).isError, true);
    assert.equal(handleToolCall(dir, '.', 'sip_extract', { target: 'src/auth.ts', level: 99 }).isError, true);

    // ENOTDIR returns sanitized error without leaking absolute host path
    const fileAsDir = handleToolCall(dir, '.', 'sip_index', { dir: 'src/auth.ts' });
    assert.equal(fileAsDir.isError, true);
    assert.doesNotMatch(fileAsDir.content[0].text, new RegExp(dir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));

    // Intra-root symlinks must NOT bypass corpus filters or docsDir/scope containment
    fs.writeFileSync(path.join(dir, 'secret-ignored.md'), '# Secret Ignored\nIGNORED_INTRA_CANARY\n');
    fs.appendFileSync(path.join(dir, '.gitignore'), 'secret-ignored.md\n');
    fs.writeFileSync(path.join(dir, 'node_modules/fake-pkg/leak.js'), 'export const nm = "NM_CANARY";\n');
    fs.writeFileSync(path.join(dir, 'src/secret.js'), 'export const INTERNAL_CODE_CANARY = 42;\n');
    fs.symlinkSync(path.join(dir, '.env'), path.join(dir, 'docs/env-link.md'));
    fs.symlinkSync(path.join(dir, 'secret-ignored.md'), path.join(dir, 'docs/ign-link.md'));
    fs.symlinkSync(path.join(dir, 'node_modules/fake-pkg/leak.js'), path.join(dir, 'docs/nm-link.js'));
    fs.symlinkSync(path.join(dir, 'viewer/secret.html'), path.join(dir, 'docs/v-link.md'));
    fs.symlinkSync(path.join(dir, 'src/secret.js'), path.join(dir, 'docs/code-link.md'));

    for (const target of ['docs/env-link.md', 'docs/ign-link.md', 'docs/nm-link.js', 'docs/v-link.md']) {
      assert.equal(handleToolCall(dir, '.', 'sip_extract', { target, level: 3 }).isError, true, `${target} should be blocked`);
      assert.equal(handleToolCall(dir, '.', 'sip_pack', { target }).isError, true, `${target} pack should be blocked`);
    }
    assert.equal(handleToolCall(dir, 'docs', 'sip_extract', { target: 'code-link.md', level: 3 }, 'docs').isError, true);
    const intraCorpus = loadCorpus(dir, { dir: 'docs', scope: 'docs' });
    const intraPaths = intraCorpus.activeDocs.map((d) => d.path);
    for (const p of ['docs/env-link.md', 'docs/ign-link.md', 'docs/nm-link.js', 'docs/v-link.md', 'docs/code-link.md']) {
      assert.ok(!intraPaths.includes(p), `loadCorpus must skip intra-root bypass symlink ${p}`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test('security: .gitignore linear glob matcher prevents ReDoS and handles **/, !, classes, nested files', () => {
  const dir = makeFullProject();
  try {
    fs.writeFileSync(path.join(dir, '.gitignore'), [
      '**/secret.txt',
      'a/**/b.md',
      '*.log',
      '!important.log',
      'foo[0-9].js',
      'exact\\*.txt',
      'a*a*a*a*a*a*a*a*a*a*a*a*b',
      '**a**a**a**a**a**a**a**a**a**ab',
    ].join('\n'));
    fs.mkdirSync(path.join(dir, 'sub'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'sub/.gitignore'), 'local-ignore.md\n');

    const isIgnored = loadIgnoreMatcher(dir);
    assert.equal(isIgnored('secret.txt', false), true);
    assert.equal(isIgnored('dir/secret.txt', false), true);
    assert.equal(isIgnored('xsecret.txt', false), false);
    assert.equal(isIgnored('a/b.md', false), true);
    assert.equal(isIgnored('a/x/y/b.md', false), true);
    assert.equal(isIgnored('a/xb.md', false), false);
    assert.equal(isIgnored('app.log', false), true);
    assert.equal(isIgnored('important.log', false), false);
    assert.equal(isIgnored('foo1.js', false), true);
    assert.equal(isIgnored('foo[0-9].js', false), false);
    assert.equal(isIgnored('exact*.txt', false), true);
    assert.equal(isIgnored('exact1.txt', false), false);
    assert.equal(isIgnored('sub/local-ignore.md', false), true);
    assert.equal(isIgnored('local-ignore.md', false), false);

    // Must complete almost instantaneously (no ReDoS)
    const t0 = Date.now();
    assert.equal(isIgnored('a'.repeat(40) + 'x', false), false);
    assert.ok(Date.now() - t0 < 50, 'glob matcher must be linear time');

    // extractPackBlock stays linear on adversarial repeated comments
    const t1 = Date.now();
    assert.equal(extractPackBlock('\n<!-- tokensip:pack '.repeat(2500)), '');
    assert.ok(Date.now() - t1 < 100, 'extractPackBlock must be linear time');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('security: sensitive keys redacted in JSON/YAML/TOML L1 skeletons while non-secrets stay visible', () => {
  const jsonParsed = parseJson(JSON.stringify({ name: 'demo', version: '1.0.0', nullKey: null, apiKey: 'sk-live-secret-123456', dbPassword: 'pw' }));
  const byName = Object.fromEntries(jsonParsed.symbols.map((s) => [s.name, s]));
  assert.equal(byName.nullKey.kind, 'null');
  assert.match(byName.name.signature, /"demo"/);
  assert.match(byName.apiKey.signature, /\[REDACTED\]/);
  assert.doesNotMatch(byName.apiKey.signature, /sk-live-secret/);
  assert.match(byName.dbPassword.signature, /\[REDACTED\]/);

  const yamlParsed = parseYaml('name: myapp\ndb_password: super-secret-yaml-pass\napi_token: tok-999\n');
  const yByName = Object.fromEntries(yamlParsed.symbols.map((s) => [s.name, s]));
  assert.match(yByName.name.signature, /myapp/);
  assert.match(yByName.db_password.signature, /\[REDACTED\]/);
  assert.doesNotMatch(yByName.db_password.signature, /super-secret/);
  assert.match(yByName.api_token.signature, /\[REDACTED\]/);

  const tomlParsed = parseToml('title = "demo"\nsecret_key = "toml-secret-value-1234"\n');
  const tByName = Object.fromEntries(tomlParsed.symbols.map((s) => [s.name, s]));
  assert.match(tByName.title.signature, /"demo"/);
  assert.match(tByName.secret_key.signature, /\[REDACTED\]/);
  assert.doesNotMatch(tByName.secret_key.signature, /toml-secret-value/);
});

test('parsers: JS/TS regex, JSX apostrophes, generics, multi-line params, type, arrows, imports', () => {
  const jsSrc = [
    'import {',
    '  alpha,',
    '  beta,',
    '} from "./mod";',
    '',
    'export function regexFn(s: string) {',
    "  return /'/g;",
    '}',
    'export function nextFn() {',
    '  return 1;',
    '}',
    'export function genericFn<T extends { id: string }>(x: T): T {',
    '  return x;',
    '}',
    'export function greet(opts = { name: "world" }) {',
    '  return opts.name;',
    '}',
    'export function multiLineFn(',
    '  a: { x: number },',
    '  b: string,',
    ') {',
    '  return a.x;',
    '}',
    'export type Obj = {',
    '  a: string;',
    '}',
    'export const add = (a: number, b: number) => a + b',
    'const cfg = {',
    '  x: 1,',
    '};',
    'export const id = <T,>(x: T): T => x;',
    'export const wrapObj = () => ({',
    '  ok: true,',
    '});',
  ].join('\n');
  const parsed = parseJsTs(jsSrc);
  assert.deepEqual(parsed.imports, ['./mod']);
  const byName = Object.fromEntries(parsed.symbols.map((s) => [s.name, s]));
  assert.equal(byName.regexFn.startLine, 6);
  assert.equal(byName.regexFn.endLine, 8);
  assert.equal(byName.nextFn.startLine, 9);
  assert.equal(byName.nextFn.endLine, 11);
  assert.equal(byName.genericFn.startLine, 12);
  assert.equal(byName.genericFn.endLine, 14);
  assert.equal(byName.greet.startLine, 15);
  assert.equal(byName.greet.endLine, 17);
  assert.equal(byName.multiLineFn.startLine, 18);
  assert.equal(byName.multiLineFn.endLine, 23);
  assert.equal(byName.Obj.startLine, 24);
  assert.equal(byName.Obj.endLine, 26);
  assert.equal(byName.add.startLine, 27);
  assert.equal(byName.add.endLine, 27);
  assert.ok(byName.id);
  assert.equal(byName.wrapObj.startLine, 32);
  assert.equal(byName.wrapObj.endLine, 34);

  const tsxSrc = [
    'export function Page() {',
    "  return <p>It's a test and we don't break</p>;",
    '}',
    'export function AfterPage() {',
    '  return 42;',
    '}',
  ].join('\n');
  const tsxParsed = parseJsTs(tsxSrc, { isJsx: true });
  assert.deepEqual(tsxParsed.symbols.map((s) => `${s.name}:${s.startLine}-${s.endLine}`), [
    'Page:1-3',
    'AfterPage:4-6',
  ]);
});

test('parsers: Rust char/raw-strings/nested-comments/impl<T>/const fn and Go runes/generics/multiline', () => {
  const rsSrc = [
    'use std::{',
    '  fmt,',
    '  io,',
    '};',
    '/* outer /* inner */ pub fn fake_nested() {} */',
    'pub fn is_quote(c: char) -> bool {',
    '  c == \'"\' || c == \'}\' || c == b\'"\' as char',
    '}',
    'pub fn raw_q() -> &\'static str {',
    '  r#"foo "bar"#',
    '}',
    'pub(crate) const fn const_add(a: i32, b: i32) -> i32 {',
    '  a + b',
    '}',
    'impl<T: fmt::Display> fmt::Display for Wrapper<T> {',
    '  fn fmt(&self, f: &mut fmt::Formatter<\'_>) -> fmt::Result { Ok(()) }',
    '}',
    'pub fn real_after() {}',
  ].join('\n');
  const rsParsed = parseRust(rsSrc);
  assert.deepEqual(rsParsed.imports, ['std::{ fmt, io, }']);
  const names = rsParsed.symbols.map((s) => s.name);
  assert.ok(!names.includes('fake_nested'));
  assert.ok(names.includes('is_quote'));
  assert.ok(names.includes('raw_q'));
  assert.ok(names.includes('const_add'));
  assert.ok(names.includes('real_after'));
  assert.ok(rsParsed.symbols.some((s) => s.kind === 'impl' && s.name.includes('Wrapper')));
  const isQ = rsParsed.symbols.find((s) => s.name === 'is_quote');
  assert.equal(isQ.startLine, 6);
  assert.equal(isQ.endLine, 8);
  const rawQ = rsParsed.symbols.find((s) => s.name === 'raw_q');
  assert.equal(rawQ.startLine, 9);
  assert.equal(rawQ.endLine, 11);

  const goSrc = [
    'package main',
    'func IsQuote(r rune) bool {',
    '  return r == \'"\' || r == \'}\'',
    '}',
    'func Generic[T any](x T) T {',
    '  return x',
    '}',
    'func Multi(',
    '  a int,',
    '  b string,',
    ') error {',
    '  return nil',
    '}',
    'func After() {}',
  ].join('\n');
  const goParsed = parseGo(goSrc);
  assert.deepEqual(goParsed.symbols.map((s) => `${s.name}:${s.startLine}-${s.endLine}`), [
    'IsQuote:2-4',
    'Generic:5-7',
    'Multi:8-13',
    'After:14-14',
  ]);
});

test('parsers: SQL dollar-quotes/quoted semi/--, Python triple-quotes, YAML Unicode, TOML comments/ml', () => {
  const sqlSrc = [
    'CREATE FUNCTION calc_tax(amount numeric) RETURNS numeric AS $$',
    'DECLARE',
    '  rate numeric := 0.07;',
    'BEGIN',
    '  RETURN amount * rate;',
    'END;',
    '$$ LANGUAGE plpgsql;',
    'CREATE TABLE t2 (',
    "  u TEXT DEFAULT 'http://example.com -- not a comment',",
    "  s TEXT DEFAULT ';'",
    ');',
    'CREATE MATERIALIZED VIEW mv_stats AS SELECT 1;',
    "INSERT INTO t2 VALUES ('",
    'CREATE TABLE fake_in_str (id int);',
    "', ';');",
  ].join('\n');
  const sqlParsed = parseSql(sqlSrc);
  assert.deepEqual(sqlParsed.symbols.map((s) => `${s.kind}:${s.name}:${s.startLine}-${s.endLine}`), [
    'function:calc_tax:1-7',
    'table:t2:8-11',
    'materialized view:mv_stats:12-12',
  ]);

  const pySrc = [
    'import os, sys',
    '"""doc"""  # comment with """',
    's = "hello \\"\\"\\" world"',
    'def real_fn():',
    '    return 1',
  ].join('\n');
  const pyParsed = parsePython(pySrc);
  assert.deepEqual(pyParsed.imports, ['os', 'sys']);
  assert.deepEqual(pyParsed.symbols.map((s) => s.name), ['real_fn']);

  const yamlSrc = [
    'a: 1',
    '---',
    'env:dev: true',
    'คีย์ไทย: ค่าไทย',
  ].join('\n');
  const yamlParsed = parseYaml(yamlSrc);
  assert.deepEqual(yamlParsed.symbols.map((s) => `${s.name}:${s.startLine}-${s.endLine}`), [
    'a:1-1',
    'คีย์ไทย:4-4',
  ]);

  const tomlSrc = [
    '"a.b" = 1',
    'desc = """',
    '[not_a_table]',
    '"""',
    '[dependencies] # inline comment',
    'serde = "1.0"',
    '[[bin]] # another comment',
    'name = "app"',
    '[bad]]',
    '[[also_bad]',
  ].join('\n');
  const tomlParsed = parseToml(tomlSrc);
  assert.deepEqual(tomlParsed.symbols.map((s) => `${s.kind}:${s.name}`), [
    'key:a.b',
    'key:desc',
    'table:dependencies',
    'array-table:bin',
  ]);
});

test('extractLineRange prioritizes exact headings/JSON keys and rejects line <= 0 or inverted', () => {
  const dir = makeFullProject();
  try {
    const mdPath = path.join(dir, 'docs/nums.md');
    fs.writeFileSync(mdPath, '# Guide\n## 2026\nYear section.\n## 2\nTwo section.\n## L2\nLiteral L2 section.\n');
    const mdRes = handleToolCall(dir, '.', 'sip_extract', { target: 'docs/nums.md', section: '2026', level: 2 });
    assert.match(mdRes.content[0].text, /Year section\./);
    const mdL2 = handleToolCall(dir, '.', 'sip_extract', { target: 'docs/nums.md', section: 'L2', level: 2 });
    assert.match(mdL2.content[0].text, /Literal L2 section\./);

    const jPath = path.join(dir, 'nums.json');
    fs.writeFileSync(jPath, JSON.stringify({ '2026': { year: true } }, null, 2));
    const jRes = handleToolCall(dir, '.', 'sip_extract', { target: 'nums.json', section: '2026', level: 2 });
    assert.match(jRes.content[0].text, /"year": true/);

    const item = resolveTargetFast(dir, 'src/auth.ts');
    assert.equal(extractLineRange(item, '0'), null);
    assert.equal(extractLineRange(item, 'L3-L1'), null);

    // formatCodeL1 shows truncation notice when > 40 symbols
    const many = {
      path: 'many.ts', lang: 'ts', linesCount: 50, estFullTok: 100, imports: [],
      symbols: Array.from({ length: 45 }, (_, i) => ({ name: `f${i}`, signature: `export function f${i}()`, startLine: i + 1, endLine: i + 1 })),
    };
    assert.match(formatCodeL1(many), /\.\.\. \(\+5 more\)/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('bm25Search NaN/0 guard, ID word boundary, check.mjs extensions & root guard, stats delta, init array mcpServers', () => {
  const dir = makeFullProject();
  try {
    fs.writeFileSync(path.join(dir, 'docs/a.md'), '# A\nBE-01 feature\n');
    fs.writeFileSync(path.join(dir, 'docs/b.md'), '# B\nBE-02 feature\n');
    const corpus = loadCorpus(dir, { dir: 'docs', scope: 'docs' });
    assert.deepEqual(bm25Search(corpus.activeDocs, 'BE-01', NaN), []);
    assert.deepEqual(bm25Search(corpus.activeDocs, 'BE-01', 0), []);
    assert.deepEqual(bm25Search(corpus.activeDocs, 'maybe-99', 5), []);
    // ID regex \b prevents 'maybe-88' from emitting fake ID token 'be-88'
    const idHits = bm25Search([
      { kind: 'doc', path: 'docs/fake.md', id: 'fake', title: 'Fake', content: 'prefix maybe-88', h2s: [], pack: '', ids: [] },
      { kind: 'doc', path: 'docs/real.md', id: 'real', title: 'Real', content: 'prefix BE-88', h2s: [], pack: '', ids: ['BE-88'] },
    ], 'BE-88', 2);
    assert.equal(idHits[0].doc.path, 'docs/real.md');
    assert.ok(idHits.length === 1 || idHits[0].score > idHits[1].score);

    // check.mjs catches broken .py/.go/.cjs/.yml/.yaml/.toml refs and blocks root-escape refs
    fs.writeFileSync(path.join(dir, 'docs/refs.md'), '---\nstatus: active\n---\n# Refs\n<!-- tokensip:pack\nSRC: src/missing.py src/missing.go src/missing.cjs config/missing.yml config/missing.yaml config/missing.toml ../../outside/secret.md\n-->\n');
    const chk = runCheck(dir, { dir: 'docs' });
    assert.equal(chk.ok, false);
    for (const ext of ['.py', '.go', '.cjs', '.yml', '.yaml', '.toml', 'escapes workspace root']) {
      assert.ok(chk.errors.some((e) => e.includes(ext)), `missing error for ${ext}: ${JSON.stringify(chk.errors)}`);
    }

    // stats.mjs keeps savedTok === fullTok - servedTok exact
    recordSavings(dir, { action: 'a', fullTok: 100, servedTok: 140 });
    recordSavings(dir, { action: 'b', fullTok: 1000, servedTok: 100 });
    const st = computeSummary(readStats(dir));
    assert.equal(st.savedTok, st.fullTok - st.servedTok);

    // init.mjs warns and leaves .mcp.json untouched when mcpServers is an array
    const arrMcp = JSON.stringify({ mcpServers: [], other: 1 }, null, 2);
    fs.writeFileSync(path.join(dir, '.mcp.json'), arrMcp);
    const res = runInit(dir, { dir: 'docs' });
    assert.equal(res.mcpUpdated, false);
    assert.match(res.mcpWarning, /mcpServers/i);
    assert.equal(fs.readFileSync(path.join(dir, '.mcp.json'), 'utf8'), arrMcp);

    // Verify tool schema estimate sanity
    assert.ok(estimateTokens(JSON.stringify(MCP_TOOLS)) > 500);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('MCP STDIO framing recovers from bad Content-Length, handles Content-Type, Content-Length:0, and JSON-RPC errors', async () => {
  const dir = makeFullProject();
  const child = spawn(process.execPath, [BIN_PATH, 'mcp', '--root', dir, '--dir', '.'], { stdio: ['pipe', 'pipe', 'pipe'] });
  const received = [];
  let rawOut = '';
  child.stdout.on('data', (chunk) => {
    rawOut += chunk.toString('utf8');
    let nl;
    while ((nl = rawOut.indexOf('\n')) !== -1) {
      const line = rawOut.slice(0, nl).trim();
      rawOut = rawOut.slice(nl + 1);
      if (line) received.push(JSON.parse(line));
    }
  });
  const waitCount = (n, timeoutMs = 2000) => new Promise((resolve, reject) => {
    const start = Date.now();
    const tick = () => {
      if (received.length >= n) return resolve();
      if (Date.now() - start > timeoutMs) return reject(new Error(`Timed out waiting for ${n} messages, got ${received.length}: ${JSON.stringify(received)}`));
      setTimeout(tick, 10);
    };
    tick();
  });
  try {
    // 1. Content-Length: 0 must NOT flip NDJSON session into Content-Length framing
    child.stdin.write('Content-Length: 0\r\n\r\n{"jsonrpc":"2.0","id":1,"method":"ping"}\n');
    await waitCount(1);
    assert.equal(received[0].id, 1);

    // 2. Bad Content-Length followed by valid NDJSON ping in same chunk must NOT drop trailing ping
    child.stdin.write('Content-Length: abc\r\n\r\n{"jsonrpc":"2.0","id":2,"method":"ping"}\n');
    await waitCount(3);
    assert.equal(received[1].error.code, -32700);
    assert.equal(received[2].id, 2);

    // 3. Malformed NDJSON line returns -32700
    child.stdin.write('{bad-json\n');
    await waitCount(4);
    assert.equal(received[3].error.code, -32700);

    // 4. Missing params.name in tools/call returns -32602
    child.stdin.write('{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{}}\n');
    await waitCount(5);
    assert.equal(received[4].id, 4);
    assert.equal(received[4].error.code, -32602);
  } finally {
    child.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI exits 1 cleanly without stack traces on traversal, ENOTDIR, and invalid --scope', async () => {
  const dir = makeFullProject();
  const runCli = (args) => new Promise((resolve) => {
    const child = spawn(process.execPath, [BIN_PATH, ...args], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c) => { stdout += c.toString('utf8'); });
    child.stderr.on('data', (c) => { stderr += c.toString('utf8'); });
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
  try {
    for (const args of [
      ['init', '--dir', '../../etc', '--no-mcp'],
      ['index', '--dir', '../../etc'],
      ['find', 'foo', '--dir', '../../etc'],
      ['check', '--dir', '../../etc'],
      ['index', '--dir', 'src/auth.ts'],
      ['find', 'verifyOtp', '--dir', 'src/auth.ts'],
      ['index', '--scope', 'bogus'],
    ]) {
      const r = await runCli(args);
      assert.equal(r.code, 1, `expected exit 1 for ${args.join(' ')}, got ${r.code}: ${r.stderr}`);
      assert.doesNotMatch(r.stderr, /\bat\s+\S+\s+\(/, `unexpected stack trace for ${args.join(' ')}: ${r.stderr}`);
    }
    // stats --json includes summary fields
    await runCli(['index', '--dir', 'docs']);
    const stRes = await runCli(['stats', '--json']);
    assert.equal(stRes.code, 0);
    const parsed = JSON.parse(stRes.stdout);
    assert.equal(typeof parsed.savingsPct, 'number');
    assert.equal(typeof parsed.usdStandard, 'number');
    assert.equal(typeof parsed.usdHeavy, 'number');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('runInit supports multi-client bootstrap (auto, cursor, antigravity, all) with symlink guards', () => {
  // 1. Clean repo with auto only creates .mcp.json (no .cursor or .agents clutter)
  const cleanDir = makeFullProject();
  try {
    const res = runInit(cleanDir, { dir: '.', scope: 'all', client: 'auto' });
    assert.equal(res.mcpTargets.length, 1);
    assert.equal(res.mcpTargets[0].client, 'claude');
    assert.equal(fs.existsSync(path.join(cleanDir, '.mcp.json')), true);
    assert.equal(fs.existsSync(path.join(cleanDir, '.cursor', 'mcp.json')), false);
    assert.equal(fs.existsSync(path.join(cleanDir, '.agents', 'plugins', 'tokensip')), false);

    // 2. Existing .cursor and .agents directories are auto-detected
    fs.mkdirSync(path.join(cleanDir, '.cursor'), { recursive: true });
    fs.writeFileSync(path.join(cleanDir, '.cursor', 'mcp.json'), JSON.stringify({ mcpServers: { other: { command: 'echo' } } }));
    fs.mkdirSync(path.join(cleanDir, '.agents'), { recursive: true });
    const autoRes = runInit(cleanDir, { dir: '.', scope: 'all', client: 'auto' });
    assert.deepEqual(autoRes.mcpTargets.map((t) => t.client), ['claude', 'cursor', 'antigravity']);
    const curCfg = JSON.parse(fs.readFileSync(path.join(cleanDir, '.cursor', 'mcp.json'), 'utf8'));
    assert.ok(curCfg.mcpServers.other);
    assert.ok(curCfg.mcpServers.tokensip);
    assert.equal(fs.existsSync(path.join(cleanDir, '.agents', 'plugins', 'tokensip', 'plugin.json')), true);
    assert.equal(fs.existsSync(path.join(cleanDir, '.agents', 'plugins', 'tokensip', 'mcp_config.json')), true);
    assert.equal(fs.existsSync(path.join(cleanDir, '.agents', 'plugins', 'tokensip', 'rules', 'AGENTS.md')), true);
    assert.match(fs.readFileSync(path.join(cleanDir, '.agents', 'plugins', 'tokensip', 'rules', 'AGENTS.md'), 'utf8'), /sip_index/);

    // 3. Preserves custom plugin.json & rules/AGENTS.md on re-init
    fs.writeFileSync(path.join(cleanDir, '.agents', 'plugins', 'tokensip', 'rules', 'AGENTS.md'), '# custom rule\n');
    runInit(cleanDir, { dir: '.', scope: 'all', client: 'antigravity' });
    assert.equal(fs.readFileSync(path.join(cleanDir, '.agents', 'plugins', 'tokensip', 'rules', 'AGENTS.md'), 'utf8'), '# custom rule\n');
  } finally {
    fs.rmSync(cleanDir, { recursive: true, force: true });
  }

  // 4. Explicit client='all' creates all three even on a fresh repo
  const allDir = makeFullProject();
  try {
    const res = runInit(allDir, { dir: '.', scope: 'docs', client: 'all' });
    assert.deepEqual(res.mcpTargets.map((t) => t.client), ['claude', 'cursor', 'antigravity']);
    for (const rel of ['.mcp.json', '.cursor/mcp.json', '.agents/plugins/tokensip/mcp_config.json']) {
      const cfg = JSON.parse(fs.readFileSync(path.join(allDir, rel), 'utf8'));
      assert.deepEqual(cfg.mcpServers.tokensip.args, ['-y', 'tokensip', 'mcp', '--dir', '.', '--scope', 'docs']);
    }
  } finally {
    fs.rmSync(allDir, { recursive: true, force: true });
  }

  // 5. Symlinked .agents directory is skipped safely (no escape write)
  const symDir = makeFullProject();
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'tokensip-symout-'));
  try {
    fs.symlinkSync(outside, path.join(symDir, '.agents'));
    const res = runInit(symDir, { dir: '.', scope: 'all', client: 'antigravity' });
    assert.equal(res.mcpUpdated, false);
    assert.match(res.mcpWarning, /symlink/i);
    assert.equal(fs.existsSync(path.join(outside, 'plugins', 'tokensip', 'mcp_config.json')), false);
  } finally {
    fs.rmSync(symDir, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test('CLI rejects invalid --client cleanly', async () => {
  const dir = makeFullProject();
  try {
    const res = await new Promise((resolve) => {
      const child = spawn(process.execPath, [BIN_PATH, 'init', '--client', 'bogus'], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] });
      let stderr = '';
      child.stderr.on('data', (c) => { stderr += c.toString('utf8'); });
      child.on('close', (code) => resolve({ code, stderr }));
    });
    assert.equal(res.code, 1);
    assert.match(res.stderr, /Invalid --client/i);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('MCP STDIO server tracks workspace root via roots/list unless --root is explicit', async () => {
  const emptyCwd = fs.mkdtempSync(path.join(os.tmpdir(), 'tokensip-emptycwd-'));
  const targetRepo = makeFullProject();
  const runProbe = async (extraArgs = []) => {
    const child = spawn(process.execPath, [BIN_PATH, 'mcp', '--dir', '.', '--scope', 'all', ...extraArgs], {
      cwd: emptyCwd,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let buf = '';
    const byId = new Map();
    let rootsRequested = false;
    child.stdout.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      let nl;
      while ((nl = buf.indexOf('\n')) !== -1) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        const msg = JSON.parse(line);
        if (msg.method === 'roots/list' && msg.id !== undefined) {
          rootsRequested = true;
          child.stdin.write(`${JSON.stringify({
            jsonrpc: '2.0',
            id: msg.id,
            result: { roots: [{ uri: `file://${targetRepo}`, name: 'target' }] },
          })}\n`);
        } else if (msg.id !== undefined && byId.has(msg.id)) {
          byId.get(msg.id)(msg);
          byId.delete(msg.id);
        }
      }
    });
    const call = (id, method, params = {}) => new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`timeout ${method}`)), 5000);
      byId.set(id, (m) => { clearTimeout(t); resolve(m); });
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });
    try {
      await call(1, 'initialize', { protocolVersion: '2024-11-05', capabilities: { roots: { listChanged: true } } });
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
      await new Promise((r) => setTimeout(r, 120));
      const idxRes = await call(2, 'tools/call', { name: 'sip_index', arguments: {} });
      return { rootsRequested, text: idxRes.result?.content?.[0]?.text || '' };
    } finally {
      child.kill('SIGTERM');
    }
  };
  try {
    // Without --root: switches automatically to targetRepo via roots/list
    const auto = await runProbe();
    assert.equal(auto.rootsRequested, true);
    assert.match(auto.text, /auth\.ts|billing/i);

    // With explicit --root: ignores roots/list and stays anchored to emptyCwd
    const pinned = await runProbe(['--root', emptyCwd]);
    assert.equal(pinned.rootsRequested, false);
    assert.match(pinned.text, /No active files found/i);
  } finally {
    fs.rmSync(emptyCwd, { recursive: true, force: true });
    fs.rmSync(targetRepo, { recursive: true, force: true });
  }
});

test('MCP STDIO server auto-resolves project root when launched from .agents/plugins/tokensip', async () => {
  const repo = makeFullProject();
  try {
    runInit(repo, { dir: '.', scope: 'all', client: 'antigravity' });
    const pluginCwd = path.join(repo, '.agents', 'plugins', 'tokensip');
    const child = spawn(process.execPath, [BIN_PATH, 'mcp', '--dir', '.', '--scope', 'all'], {
      cwd: pluginCwd,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let buf = '';
    const byId = new Map();
    child.stdout.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      let nl;
      while ((nl = buf.indexOf('\n')) !== -1) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        const msg = JSON.parse(line);
        if (msg.id !== undefined && byId.has(msg.id)) {
          byId.get(msg.id)(msg);
          byId.delete(msg.id);
        }
      }
    });
    const call = (id, method, params = {}) => new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`timeout ${method}`)), 5000);
      byId.set(id, (m) => { clearTimeout(t); resolve(m); });
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });
    try {
      await call(1, 'initialize', { protocolVersion: '2024-11-05', capabilities: {} });
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
      const idxRes = await call(2, 'tools/call', { name: 'sip_index', arguments: {} });
      const text = idxRes.result?.content?.[0]?.text || '';
      assert.equal(Boolean(idxRes.result?.isError), false);
      assert.match(text, /auth\.ts|billing/i);
      assert.doesNotMatch(text, /plugin\.json/i);
    } finally {
      child.kill('SIGTERM');
    }
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

test('stats separates 1:1 direct file savings from discovery calls (excluded from USD)', () => {
  const dir = makeFullProject();
  try {
    // 4 discovery calls (should NOT inflate direct file savings or USD)
    recordSavings(dir, { action: 'sip_index', fullTok: 10000, servedTok: 100 });
    recordSavings(dir, { action: 'sip_index', fullTok: 10000, servedTok: 100 });
    recordSavings(dir, { action: 'sip_index', fullTok: 10000, servedTok: 100 });
    recordSavings(dir, { action: 'sip_search', fullTok: 10000, servedTok: 120 });
    // 3 direct 1:1 file calls
    recordSavings(dir, { action: 'sip_pack', fullTok: 5000, servedTok: 200 });
    recordSavings(dir, { action: 'sip_extract_l2', fullTok: 5000, servedTok: 300 });
    recordSavings(dir, { action: 'sip_extract_l2', fullTok: 5000, servedTok: 500 });

    const stats = readStats(dir);
    const summary = computeSummary(stats);

    assert.equal(summary.direct.calls, 3);
    assert.equal(summary.direct.fullTok, 15000);
    assert.equal(summary.direct.servedTok, 1000);
    assert.equal(summary.direct.savedTok, 14000);
    assert.equal(summary.direct.savingsPct, 93);
    assert.equal(summary.direct.usdStandard, Number(((14000 / 1_000_000) * 3).toFixed(4)));
    assert.equal(summary.direct.usdHeavy, Number(((14000 / 1_000_000) * 15).toFixed(4)));

    assert.equal(summary.discovery.calls, 4);
    assert.equal(summary.discovery.corpusTok, 40000);
    assert.equal(summary.discovery.servedTok, 420);

    // Format check
    const report = formatStatsReport(stats);
    assert.match(report, /Direct file reads \(1:1 vs full file\):/);
    assert.match(report, /Discovery \(L0\/search — excluded from USD\):/);
    assert.match(report, /sip_index \(discovery\): 3 calls · served 300 tok/);
    assert.match(report, /Note: Measures context tokens served vs full files \(excludes turn overhead & prompt caching\)\./);
    assert.match(report, /\$0\.0420 \(@\$3\/1M\)/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('multi-root handleToolCall switches authorized roots, auto-matches absolute paths, and blocks unauthorized roots & symlinks', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'tokensip-multiroot-'));
  const wsA = path.join(base, 'alpha-repo');
  const wsB = path.join(base, 'beta-repo');
  const outside = path.join(base, 'outside-secret');
  const dupParent1 = path.join(base, 'dup1', 'shared-app');
  const dupParent2 = path.join(base, 'dup2', 'shared-app');

  try {
    fs.mkdirSync(path.join(wsA, 'src'), { recursive: true });
    fs.mkdirSync(path.join(wsB, 'src'), { recursive: true });
    fs.mkdirSync(path.join(wsB, 'docs'), { recursive: true });
    fs.mkdirSync(outside, { recursive: true });
    fs.mkdirSync(dupParent1, { recursive: true });
    fs.mkdirSync(dupParent2, { recursive: true });

    const betaSource = 'export function betaClaim(id) {\n  return `claim:${id}`;\n}\n';
    fs.writeFileSync(path.join(wsA, 'src', 'alpha.ts'), 'export function alphaSlip() { return 1; }\n');
    fs.writeFileSync(path.join(wsB, 'src', 'beta.ts'), betaSource);
    fs.writeFileSync(path.join(wsB, 'docs', 'guide.md'), '# Beta Guide\nDetails about betaClaim.\n');
    fs.writeFileSync(path.join(outside, 'secret.md'), '# Secret\nTOP_SECRET_VALUE\n');
    fs.symlinkSync(path.join(outside, 'secret.md'), path.join(wsB, 'docs', 'link.md'));
    fs.writeFileSync(path.join(dupParent1, 'one.ts'), 'export const one = 1;\n');
    fs.writeFileSync(path.join(dupParent2, 'two.ts'), 'export const two = 2;\n');

    const allowedRoots = [
      { path: wsA, name: 'alpha-repo' },
      { path: wsB, name: 'beta-repo' },
    ];
    const opts = { allowedRoots };

    // Default (no root): targets wsA and appends switch hint on index/search/stats
    const defIdx = handleToolCall(wsA, '.', 'sip_index', {}, 'all', opts);
    assert.equal(Boolean(defIdx.isError), false);
    assert.match(defIdx.content[0].text, /alpha\.ts/);
    assert.doesNotMatch(defIdx.content[0].text, /beta\.ts/);
    assert.match(defIdx.content[0].text, /\[workspace: alpha-repo \| other roots: beta-repo — pass root="<name>" to switch\]/);

    const defSearch = handleToolCall(wsA, '.', 'sip_search', { query: 'alphaSlip' }, 'all', opts);
    assert.match(defSearch.content[0].text, /alpha\.ts/);
    assert.match(defSearch.content[0].text, /\[workspace: alpha-repo \| other roots: beta-repo/);

    const defStats = handleToolCall(wsA, '.', 'sip_stats', {}, 'all', opts);
    assert.match(defStats.content[0].text, /\[workspace: alpha-repo \| other roots: beta-repo/);

    // Explicit root by name, absolute path, and file:// URI targets wsB across all 5 tools
    const bIdxName = handleToolCall(wsA, '.', 'sip_index', { root: 'beta-repo' }, 'all', opts);
    assert.match(bIdxName.content[0].text, /beta\.ts/);
    assert.doesNotMatch(bIdxName.content[0].text, /alpha\.ts/);
    assert.match(bIdxName.content[0].text, /\[workspace: beta-repo \| other roots: alpha-repo/);

    const bIdxPath = handleToolCall(wsA, '.', 'sip_index', { root: wsB }, 'all', opts);
    assert.match(bIdxPath.content[0].text, /beta\.ts/);

    const bPackUri = handleToolCall(wsA, '.', 'sip_pack', { root: `file://${wsB}`, target: 'src/beta.ts' }, 'all', opts);
    assert.equal(Boolean(bPackUri.isError), false);
    assert.match(bPackUri.content[0].text, /betaClaim/);
    assert.doesNotMatch(bPackUri.content[0].text, /\[workspace:/);

    const bExtL2 = handleToolCall(wsA, '.', 'sip_extract', { root: 'beta-repo', target: 'src/beta.ts', section: 'betaClaim', level: 2 }, 'all', opts);
    assert.equal(Boolean(bExtL2.isError), false);
    assert.match(bExtL2.content[0].text, /claim:/);
    assert.doesNotMatch(bExtL2.content[0].text, /\[workspace:/);

    const bExtL3 = handleToolCall(wsA, '.', 'sip_extract', { root: 'beta-repo', target: 'src/beta.ts', level: 3 }, 'all', opts);
    assert.equal(Boolean(bExtL3.isError), false);
    assert.equal(bExtL3.content[0].text, betaSource);

    const bSearch = handleToolCall(wsA, '.', 'sip_search', { root: 'beta-repo', query: 'betaClaim' }, 'all', opts);
    assert.match(bSearch.content[0].text, /beta\.ts/);
    assert.match(bSearch.content[0].text, /\[workspace: beta-repo \| other roots: alpha-repo/);

    const bStats = handleToolCall(wsA, '.', 'sip_stats', { root: 'beta-repo' }, 'all', opts);
    assert.match(bStats.content[0].text, /\[workspace: beta-repo \| other roots: alpha-repo/);

    // Auto-match when passing an absolute path inside wsB without root arg
    const autoIdx = handleToolCall(wsA, '.', 'sip_index', { dir: path.join(wsB, 'src') }, 'all', opts);
    assert.equal(Boolean(autoIdx.isError), false);
    assert.match(autoIdx.content[0].text, /beta\.ts/);
    assert.match(autoIdx.content[0].text, /\[workspace: beta-repo \| other roots: alpha-repo/);

    const autoPack = handleToolCall(wsA, '.', 'sip_pack', { target: path.join(wsB, 'src', 'beta.ts') }, 'all', opts);
    assert.equal(Boolean(autoPack.isError), false);
    assert.match(autoPack.content[0].text, /betaClaim/);

    const autoExt = handleToolCall(wsA, '.', 'sip_extract', { target: path.join(wsB, 'src', 'beta.ts'), level: 3 }, 'all', opts);
    assert.equal(Boolean(autoExt.isError), false);
    assert.equal(autoExt.content[0].text, betaSource);

    const autoSearch = handleToolCall(wsA, '.', 'sip_search', { query: 'betaClaim', dir: path.join(wsB, 'docs') }, 'all', opts);
    assert.equal(Boolean(autoSearch.isError), false);
    assert.match(autoSearch.content[0].text, /guide\.md/);

    // Unauthorized roots rejected
    for (const badRoot of [outside, 'unknown-repo', '../escape', '   ', 123]) {
      const res = handleToolCall(wsA, '.', 'sip_index', { root: badRoot }, 'all', opts);
      assert.equal(res.isError, true, `expected error for root=${String(badRoot)}`);
    }
    assert.match(handleToolCall(wsA, '.', 'sip_index', { root: outside }, 'all', opts).content[0].text, /Root not allowed/i);

    // Symlink escape inside wsB blocked via explicit root AND via absolute path
    const symNamed = handleToolCall(wsA, '.', 'sip_extract', { root: 'beta-repo', target: 'docs/link.md', level: 3 }, 'all', opts);
    assert.equal(symNamed.isError, true);
    assert.match(symNamed.content[0].text, /escapes workspace root/i);

    const symAbs = handleToolCall(wsA, '.', 'sip_extract', { target: path.join(wsB, 'docs', 'link.md'), level: 3 }, 'all', opts);
    assert.equal(symAbs.isError, true);
    assert.match(symAbs.content[0].text, /escapes workspace root/i);

    // Ambiguous basename rejected; full path succeeds
    const dupOpts = { allowedRoots: [{ path: dupParent1 }, { path: dupParent2 }] };
    const amb = handleToolCall(dupParent1, '.', 'sip_index', { root: 'shared-app' }, 'all', dupOpts);
    assert.equal(amb.isError, true);
    assert.match(amb.content[0].text, /Ambiguous root/i);

    const disamb = handleToolCall(dupParent1, '.', 'sip_index', { root: dupParent2 }, 'all', dupOpts);
    assert.equal(Boolean(disamb.isError), false);
    assert.match(disamb.content[0].text, /two\.ts/);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('MCP STDIO server supports multi-root roots/list switching and notifications/roots/list_changed', async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'tokensip-mcp-multi-'));
  const emptyCwd = path.join(base, 'empty-cwd');
  const wsA = path.join(base, 'workspace-a');
  const wsB = path.join(base, 'workspace-b');
  const outside = path.join(base, 'outside-dir');
  fs.mkdirSync(emptyCwd, { recursive: true });
  fs.mkdirSync(path.join(wsA, 'src'), { recursive: true });
  fs.mkdirSync(path.join(wsB, 'src'), { recursive: true });
  fs.mkdirSync(outside, { recursive: true });
  fs.writeFileSync(path.join(wsA, 'src', 'only-a.ts'), 'export function onlyA() { return 1; }\n');
  fs.writeFileSync(path.join(wsB, 'src', 'only-b.ts'), 'export function onlyB() { return 2; }\n');
  fs.writeFileSync(path.join(outside, 'secret.ts'), 'export function secret() { return 3; }\n');

  const child = spawn(process.execPath, [BIN_PATH, 'mcp', '--dir', '.', '--scope', 'all'], {
    cwd: emptyCwd,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let buf = '';
  let currentRoots = [
    { uri: `file://${wsA}`, name: 'workspace-a' },
    { uri: `file://${wsB}`, name: 'workspace-b' },
  ];
  let rootsReplies = 0;
  const rootsWaiters = [];
  const byId = new Map();

  child.stdout.on('data', (chunk) => {
    buf += chunk.toString('utf8');
    let nl;
    while ((nl = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      if (msg.method === 'roots/list' && msg.id !== undefined) {
        child.stdin.write(`${JSON.stringify({
          jsonrpc: '2.0',
          id: msg.id,
          result: { roots: currentRoots },
        })}\n`);
        rootsReplies += 1;
        while (rootsWaiters.length > 0) rootsWaiters.shift()();
        continue;
      }
      if (msg.id !== undefined && byId.has(msg.id)) {
        byId.get(msg.id)(msg);
        byId.delete(msg.id);
      }
    }
  });

  const waitForNextRoots = () => new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout waiting for roots/list')), 5000);
    rootsWaiters.push(() => { clearTimeout(t); resolve(); });
  });
  const call = (id, method, params = {}) => new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timeout ${method}`)), 5000);
    byId.set(id, (m) => { clearTimeout(t); resolve(m); });
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });

  try {
    await call(1, 'initialize', { protocolVersion: '2024-11-05', capabilities: { roots: { listChanged: true } } });
    const firstRoots = waitForNextRoots();
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
    await firstRoots;
    await new Promise((r) => setTimeout(r, 30));

    // Default index -> workspace-a with hint pointing to workspace-b
    const idxA = await call(2, 'tools/call', { name: 'sip_index', arguments: {} });
    assert.equal(Boolean(idxA.result?.isError), false);
    assert.match(idxA.result.content[0].text, /only-a\.ts/);
    assert.match(idxA.result.content[0].text, /workspace-b/);

    // Switch to workspace-b via root name
    const idxB = await call(3, 'tools/call', { name: 'sip_index', arguments: { root: 'workspace-b' } });
    assert.equal(Boolean(idxB.result?.isError), false);
    assert.match(idxB.result.content[0].text, /only-b\.ts/);
    assert.doesNotMatch(idxB.result.content[0].text, /only-a\.ts/);

    const packB = await call(4, 'tools/call', { name: 'sip_pack', arguments: { root: 'workspace-b', target: 'src/only-b.ts' } });
    assert.equal(Boolean(packB.result?.isError), false);
    assert.match(packB.result.content[0].text, /onlyB/);

    // Unauthorized root rejected
    const denied = await call(5, 'tools/call', { name: 'sip_index', arguments: { root: outside } });
    assert.equal(denied.result?.isError, true);
    assert.match(denied.result.content[0].text, /Root not allowed/i);

    // Update roots to workspace-b only via notifications/roots/list_changed
    currentRoots = [{ uri: `file://${wsB}`, name: 'workspace-b' }];
    const secondRoots = waitForNextRoots();
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/roots/list_changed' })}\n`);
    await secondRoots;
    await new Promise((r) => setTimeout(r, 30));

    assert.ok(rootsReplies >= 2);
    const idxAfter = await call(6, 'tools/call', { name: 'sip_index', arguments: {} });
    assert.equal(Boolean(idxAfter.result?.isError), false);
    assert.match(idxAfter.result.content[0].text, /only-b\.ts/);
    assert.doesNotMatch(idxAfter.result.content[0].text, /\[workspace:/);

    const oldDenied = await call(7, 'tools/call', { name: 'sip_index', arguments: { root: 'workspace-a' } });
    assert.equal(oldDenied.result?.isError, true);
    assert.match(oldDenied.result.content[0].text, /Root not allowed/i);
  } finally {
    child.kill('SIGTERM');
    fs.rmSync(base, { recursive: true, force: true });
  }
});
