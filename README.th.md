# tokensip

Sip tokens, don't gulp them. MCP server และ CLI แบบ local-first ที่ย่อเอกสาร Markdown, JS/TS/JSX/TSX, Python, Go, Rust, SQL, JSON, YAML และ TOML เป็น 4 ระดับ (`L0`–`L3`)

[English](./README.md) | ภาษาไทย · [npm](https://www.npmjs.com/package/tokensip) · Node >= 18 · 0 dependencies · MIT

## เริ่มใช้งาน

```bash
npx -y tokensip init --dir .
```

รันบนเครื่องล้วน (`0` LLM tokens) ไม่แก้ไฟล์เดิม สร้าง `.tokensip/index.md` และผสานค่าเข้ากับ `.mcp.json` ให้อัตโนมัติ:

```json
{
  "mcpServers": {
    "tokensip": {
      "command": "npx",
      "args": ["-y", "tokensip", "mcp", "--dir", ".", "--scope", "all"]
    }
  }
}
```

รีสตาร์ต MCP client (Claude Code, Cursor, Antigravity, Codex) แล้วใส่ [`SKILL.md`](./SKILL.md) หรือเพิ่ม 3 บรรทัดนี้ใน `AGENTS.md` / `CLAUDE.md` / `.cursorrules`:

```markdown
- Call `sip_index` (use `dir` to zoom in) or `sip_search` before opening files.
- Read `sip_pack` (L1) for structure and `sip_extract(level=2)` (L2) for exact sections/symbols.
- Only call `sip_extract(level=3)` or read the raw file when editing or verifying exact lines.
```

## หลักการทำงาน

| ระดับ | Markdown (`.md`) | Code / SQL / JSON | ใช้เมื่อ |
| :--- | :--- | :--- | :--- |
| `L0` | Stub 1 บรรทัด (path, title, status, tok) | Stub 1 บรรทัด (path, exports/symbols, บรรทัด) | หาไฟล์ที่เกี่ยวข้องก่อน |
| `L1` | Semantic pack หรือสรุปอัตโนมัติ | โครงแบบไม่มี body (signatures, classes, tables, keys) | อ่านโครงสร้างโดยไม่อ่านโค้ดทั้งหมด |
| `L2` | เฉพาะ `#heading` หรือช่วงบรรทัด (`L10-L50`) | เฉพาะฟังก์ชัน, คลาส, SQL object, JSON dot-path หรือช่วงบรรทัด | เจาะกฎหรือโค้ดเฉพาะช่วง |
| `L3` | ไฟล์เต็มต้นฉบับ (lossless) | ไฟล์เต็มต้นฉบับ (lossless) | ตอนแก้ไขหรือยืนยันบรรทัดจริง |

เมื่อไฟล์ active เกิน `80` ไฟล์ `sip_index` จะสรุประดับโฟลเดอร์ให้อัตโนมัติ ใช้ `dir` เพื่อซูมเข้าโฟลเดอร์ย่อย หรือ `flat: true` (`--flat`) เพื่อแสดงทุกไฟล์

## ผลทดสอบจริง (`npm run bench`)

| ชุดทดสอบ | เต็ม (`L3`) | ส่งจริง | ประหยัด |
| :--- | ---: | ---: | ---: |
| Docs (10 active + ซ่อน 2 superseded) · `L0` index | 2,692 tok | 288 tok | -89% |
| Docs · `L1` BM25 top 2 (`sip_search`) | 2,692 tok | 99 tok | -96% |
| Docs · `L2` หัวข้อเดียว (`sip_extract`) | 2,692 tok | 45 tok | -98% |
| Code (`tokensip`, 11 ไฟล์) · `L0` repo map | 39,678 tok | 195 tok | -100% |
| Code (`src/engine.mjs`) · `L1` skeleton | 8,295 tok | 733 tok | -91% |
| Code (`bm25Search`) · `L2` ฟังก์ชันเดียว | 39,678 tok | 427 tok | -99% |
| Monorepo ทดสอบ (200 ไฟล์) · `L0` auto-rollup | — | 69 tok (5 โฟลเดอร์) | — |

Schema ของ MCP tools ทั้ง 5 ตัวรวม ~647 tokens และ `tokensip init` ใช้ `0` LLM tokens

## รูปแบบไฟล์ที่รองรับ

| รูปแบบ | นามสกุล | การดึง `L1` / `L2` |
| :--- | :--- | :--- |
| Markdown | `.md` | `<!-- tokensip:pack -->` / `<!-- bk:pack -->` หรือ auto-pack; ตัดตาม `#heading` |
| JS / TS / JSX / TSX | `.js`, `.mjs`, `.cjs`, `.jsx`, `.ts`, `.tsx` | Signature & class แบบข้าม string/comment; ตัดตาม symbol |
| Python | `.py` | Signature, class & decorator (ไม่หลง docstring); ตัดตาม symbol |
| Go | `.go` | `func`, receiver methods & `type` (ข้าม string/comment); ตัดตาม symbol |
| Rust | `.rs` | `fn`, `struct`, `enum`, `trait`, `impl`, `mod` (ข้าม string/comment); ตัดตาม symbol |
| SQL | `.sql` | `CREATE TABLE`, `INDEX`, `VIEW`, `FUNCTION`; ตัดตาม object |
| JSON | `.json` | โครง key (รองรับไฟล์ JSON เสีย); ตัดตาม dot-path เช่น `scripts.test` |
| YAML / TOML | `.yml`, `.yaml`, `.toml` | Key ระดับบน & `[table]` พร้อมเลขบรรทัด |

รองรับ `.gitignore` และ `.tokensipignore` พร้อมข้ามโฟลเดอร์ build/vendor/venv (`node_modules`, `dist`, `target`, `venv`, `vendor` ฯลฯ), lockfiles, `*.min.*`/`*.bundle.*` และไฟล์เกิน `512 KB` อัตโนมัติ

## MCP Tools

| Tool | Args | หน้าที่ |
| :--- | :--- | :--- |
| `sip_index` | `dir?`, `flat?`, `scope?`, `includeDeprecated?` | `L0` stub หรือสรุปโฟลเดอร์อัตโนมัติ (`>80` ไฟล์) |
| `sip_pack` | `target` | `L1` pack หรือโครงไฟล์พร้อมเลขบรรทัด |
| `sip_extract` | `target`, `section?`, `level?` (`2\|3`) | `L2` section/symbol/path/`L10-L50` หรือ `L3` ไฟล์เต็ม |
| `sip_search` | `query`, `dir?`, `scope?`, `top?`, `level?`, `includeDeprecated?` | ค้นหา BM25 (รองรับภาษาไทย, ซ่อน deprecated เป็นค่าเริ่มต้น) |
| `sip_stats` | — | สถิติประหยัดโทเคนและยอด USD โดยประมาณจาก `.tokensip/stats.json` |

## CLI

```text
tokensip init [--dir .] [--scope all|docs|code] [--no-mcp]
tokensip index [--dir .] [--scope all|docs|code] [--level 0|1] [--flat] [--include-deprecated] [--json]
tokensip pack <path> [--dir .] [--json]
tokensip extract <path[#section|symbol|json.path|L10-L50]> [--level 2|3] [--dir .]
tokensip find "<query>" [--dir .] [--scope all|docs|code] [--top 5] [--level 0|1|2] [--json]
tokensip stats [--json]
tokensip check [--dir docs] [--ttl 180] [--strict]
tokensip mcp [--root <dir>] [--dir .] [--scope all|docs|code]
```

## ทางเลือกเสริม: Pack, สถานะเอกสาร และตรวจใน CI

Markdown ใช้งานได้ทันทีโดยไม่ต้องแก้ไฟล์ สำหรับสเปกสำคัญสามารถเพิ่ม frontmatter เพื่อซ่อนเอกสารเก่า และใส่ pack ใน HTML comment เพื่ออ่านที่ `L1`:

```markdown
---
status: active # active | deprecated | superseded | archived
owner: platform
last_verified: 2026-12-26
---
<!-- tokensip:pack
GOAL: เป้าหมาย 1 บรรทัด
RULES: BR-AUTH-01 (JWT 15m TTL)
SRC: src/auth/jwt.mjs:12-88
-->
```

ตรวจเอกสารใน CI:

```bash
npx -y tokensip check --dir docs --ttl 180 --strict
```

กติกาที่ตรวจ: `[PACK-BROKEN-REF]` (error, ลิงก์ไฟล์หาย), `[PACK-BLOAT]` (warn, `>250` tok), `[DOC-STALE]` (warn, เกิน `--ttl` วัน), `[PACK-STALE-REF]` (warn, ชี้ไปเอกสารที่ deprecated/superseded)

## ความเป็นส่วนตัว การพัฒนา และสัญญาอนุญาต

- รันบนเครื่อง 100% ไม่มี runtime dependencies ไม่ต่อเน็ต และไม่มี telemetry
- `.tokensip/stats.json` เก็บเฉพาะตัวเลขสรุป (ไม่เก็บเนื้อหาไฟล์ คำค้น หรือข้อมูลส่วนบุคคล)
- `sip_index`, `sip_pack`, `sip_extract` และ `sip_search` บล็อกการออกนอก root ของโปรเจกต์รวมถึง symlink escape (และบังคับขอบเขต `--dir`/`--scope` ที่กำหนดไว้)

```bash
npm test      # รันชุดทดสอบ node --test
npm run bench # รัน benchmark ซ้ำ
```

MIT © 2026 [Kampanat Namkorn](https://github.com/kampanat-gg)
