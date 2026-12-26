import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  PACKAGE_VERSION,
  analyzeCodeFile,
  bm25Search,
  computeSummary,
  estimateTokens,
  extractLineRange,
  formatItemL0,
  formatItemL1,
  formatItemL2,
  formatL0,
  formatL1,
  formatL2,
  handleToolCall,
  loadCorpus,
  loadDocs,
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
