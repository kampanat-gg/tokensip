# tokensip

**Sip tokens, don't gulp them.** — *จิบโทเคนทีละนิด อย่าซดทั้งไฟล์*

MCP Server & CLI สำหรับบีบอัดบริบทเชิงความหมายหลายระดับ (Multi-Level Semantic Context Compression) แบบ **Zero-Dependency** รองรับทั้ง **Markdown docs, JS/TS/JSX/TSX, Python, SQL และ JSON**

[English](./README.md) | ภาษาไทย

![Node >= 18](https://img.shields.io/badge/node-%3E%3D18-339933?logo=node.js&logoColor=white)
![Zero Dependencies](https://img.shields.io/badge/dependencies-0-blue)
![Protocol MCP STDIO](https://img.shields.io/badge/MCP-STDIO-6f42c1)
![License MIT](https://img.shields.io/badge/license-MIT-informational)

---

## ทำไมต้อง `tokensip`?

AI Coding Agents มักเผาโทเคนไป **80–99%** โดยเปล่าประโยชน์จากการเปิดอ่านเอกสาร Markdown, ไฟล์โค้ด, SQL Schema และไฟล์ JSON ทั้งไฟล์เพื่อหาคำตอบหรือฟังก์ชันเดียว แถมยังเผลออ่านเอกสารที่ `deprecated` หรือ `superseded` ปนเข้ามาด้วย

**`tokensip` แก้ปัญหานี้ด้วย 4-Level Semantic Level-of-Detail (LOD):** ให้ Agent อ่านสารบัญจิ๋ว (`L0`) ก่อน แล้วขยับไปอ่านโครงสร้าง/สรุปย่อ (`L1`) และดึงเฉพาะหัวข้อหรือฟังก์ชัน (`L2`) — เปิดไฟล์เต็มต้นฉบับ (`L3`) **เฉพาะตอนต้องแก้ไฟล์จริงเท่านั้น**

```mermaid
flowchart LR
    U["คำสั่งผู้ใช้"] --> L0["L0 · Index / Auto-Rollup\n(~15-20 tok/ไฟล์ · สรุประดับโฟลเดอร์เมื่อ >80 ไฟล์)"]
    L0 --> L1["L1 · Pack / Skeleton\n(สรุปย่อแบบไม่แตกไฟล์ หรือเฉพาะ Signature โค้ด)"]
    L1 -->|"ต้องดู Logic ละเอียด?"| L2["L2 · Section / Symbol\n(เฉพาะ #heading, ฟังก์ชัน, ตาราง, JSON path)"]
    L2 -->|"ต้องแก้ไขไฟล์?"| L3["L3 · Full Verbatim\n(ต้นฉบับครบ 100% ไม่สูญหาย)"]
```

| ระดับ | เอกสาร Markdown (`.md`) | Code / SQL / JSON | ใช้ตอนไหน |
| :--- | :--- | :--- | :--- |
| **L0** | Stub 1 บรรทัด (path, title, status, ประมาณ tok) | Stub 1 บรรทัด (path, exports/symbols, จำนวนบรรทัด) | เริ่มต้นงาน — ค้นหาไฟล์ที่เกี่ยวข้อง |
| **L1** | Semantic pack (`<!-- tokensip:pack -->` หรือ auto-pack) | Skeleton แบบไม่มี body (signatures, classes, tables, keys) | เข้าใจโครงสร้างและสัญญาระบบโดยไม่อ่านโค้ดทั้งหมด |
| **L2** | เฉพาะ `#heading` พร้อมเลขบรรทัด | เฉพาะฟังก์ชัน, คลาส, SQL object หรือ JSON dot-path | เจาะจงดูตรรกะหรือกติกาธุรกิจจุดเดียว |
| **L3** | ไฟล์เต็มต้นฉบับ | ไฟล์เต็มต้นฉบับ | ตอนแก้ไขไฟล์หรือตรวจทานความถูกต้องแบบ 100% |

---

## ผลทดสอบจริง (Verified Benchmarks)

วัดจริงจาก `npm run bench` ในเครื่อง (ไม่มีตัวเลขแต่ง — รันซ้ำตรวจสอบได้ตลอดเวลา):

### Suite A — เอกสาร Markdown (10 ไฟล์ active + ซ่อน 2 ไฟล์ superseded · เต็ม `2,692 tok`)

| วิธีอ่าน | โทเคนที่ใช้ | ประหยัดได้ |
| :--- | ---: | ---: |
| อ่านเอกสารเต็มทุกไฟล์ | 2,692 tok | — |
| `L0` Index (`sip_index`) | 288 tok | **-89%** |
| `L1` BM25 top 2 (`sip_search`) | 99 tok | **-96%** |
| `L2` เจาะเฉพาะ Section (`sip_extract`) | 45 tok | **-98%** |
| `L3` ดึงต้นฉบับเต็ม | Lossless 100% | คืนค่าได้ครบเหมือนเดิม |

### Suite B — โค้ดเบสจริง (`tokensip` เอง, 11 ไฟล์โค้ด/JSON · เต็ม `19,878 tok`)

| วิธีอ่าน | โทเคนที่ใช้ | ประหยัดได้ |
| :--- | ---: | ---: |
| อ่านโค้ดเต็มทุกไฟล์ | 19,878 tok | — |
| `L0` Repo Map (`sip_index`) | 196 tok | **-99%** |
| `L1` Skeleton (`src/engine.mjs`, เต็ม `3,518 tok`) | 407 tok | **-88%** |
| `L2` ฟังก์ชันเดียว (`bm25Search`) | 399 tok | **-98%** |

### Auto Directory Rollup สำหรับโปรเจกต์ใหญ่ (`> 80` ไฟล์)

เมื่อโปรเจกต์มีไฟล์ active เกิน **80 ไฟล์** (`DEFAULT_ROLLUP_THRESHOLD = 80`) คำสั่ง `sip_index` จะพับรายการอัตโนมัติเป็น **สรุประดับโฟลเดอร์** เพื่อไม่ให้ context บวม

- ในการทดสอบ **Monorepo 200 ไฟล์**, `sip_index` คืนค่าเพียง **69 tok** ครอบคลุม 5 โฟลเดอร์
- ซูมเข้าโฟลเดอร์ที่ต้องการด้วย `dir` (เช่น `sip_index({ dir: "src/auth" })`) หรือส่ง `flat: true` (`--flat` ใน CLI) เพื่อดูทุกไฟล์

---

## ต้นทุนตอนติดตั้งครั้งแรกกับโปรเจกต์ที่มีอยู่แล้ว (Brownfield)

- **`tokensip init` ใช้ `0` LLM tokens** — ทำงานใน Node.js บนเครื่องล้วน (~20–200ms) ไม่ยิง API ใดๆ
- **ไม่ต้องแก้ไฟล์เก่า** — ทั้งเอกสาร, โค้ด, SQL และ JSON ใช้งานได้ทันทีโดยไม่ต้องเขียนไฟล์เดิมใหม่
- **ค่า Schema ของ MCP tools** ทั้ง 5 ตัวรวมกันประมาณ **~450 tokens**

| ขนาดโปรเจกต์ | ต้นทุน LLM ตอน `init` | ปริมาณ `sip_index` เทิร์นแรกโดยประมาณ |
| :--- | ---: | :--- |
| เล็ก (~20 ไฟล์) | 0 tok | รายการ `L0` แบบแบน (~300–400 tok) |
| กลาง (~80 ไฟล์) | 0 tok | รายการ `L0` แบบแบน (~1,200–1,600 tok) |
| ใหญ่ / Monorepo (200+ ไฟล์) | 0 tok | สรุประดับโฟลเดอร์อัตโนมัติ (~70–250 tok) |

---

## เริ่มต้นใช้งาน (Quick Start)

ต้องใช้ **Node.js >= 18** ไม่มี dependency ภายนอกให้ติดตั้งเพิ่ม

### วิธีที่ A — รันทันทีจาก GitHub (`npx` ไม่ต้อง clone)

```bash
npx -y github:kampanat-gg/tokensip init --dir .
```

### วิธีที่ B — Clone และ Link ใช้งานบนเครื่อง

```bash
git clone https://github.com/kampanat-gg/tokensip.git
cd tokensip
npm link
```

### วิธีที่ C — เรียกผ่าน npm (`npx`, เมื่อ publish ขึ้น npm แล้ว)

```bash
npx -y tokensip init --dir .
```

### เริ่มใช้งานใน 3 คำสั่ง

รันในโฟลเดอร์โปรเจกต์ที่มีอยู่แล้ว:

```bash
tokensip init --dir .      # สร้าง .tokensip/index.md และผสานเข้ากับ .mcp.json (0 LLM tokens)
tokensip index             # ดูแผนที่ L0 (พับโฟลเดอร์อัตโนมัติเมื่อเกิน 80 ไฟล์)
tokensip find "auth"       # ค้นหาด้วย BM25 ทั้ง docs และ code (คืนค่า L1 packs/skeletons)
```

---

## ตั้งค่า MCP Client

รองรับ **Claude Code**, **Cursor**, **Antigravity**, **Codex** และ STDIO MCP Client ทุกตัว

### `.mcp.json` (แบบ Local Clone)

```json
{
  "mcpServers": {
    "tokensip": {
      "command": "node",
      "args": ["/absolute/path/to/tokensip/bin/tokensip.mjs", "mcp", "--dir", ".", "--scope", "all"]
    }
  }
}
```

### `.mcp.json` (แบบ npm / `npx`)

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

> หมายเหตุ: `tokensip init` จะผสานค่า `tokensip` เข้าไปใน `.mcp.json` เดิมอย่างปลอดภัยโดยไม่ลบ MCP server ตัวอื่น (ใส่ `--no-mcp` หากต้องการตั้งค่าเอง)

### ข้อความแนะนำสำหรับ `AGENTS.md` / `CLAUDE.md` / `.cursorrules`

```markdown
- Use `tokensip` MCP first: call `sip_index` (with `dir` to zoom in) or `sip_search` before opening files.
- Read `sip_pack` (`L1`) for structure and `sip_extract(level=2)` (`L2`) for exact sections/symbols.
- Only call `sip_extract(level=3)` or read the raw file when you are editing or verifying exact source lines.
```

> ใช้งานแบบไฟล์ Skill แยกได้เลย: โหลด [`SKILL.md`](./SKILL.md) ไปวางในโปรเจกต์เพื่อสอนวินัยให้ Agent เรียก `sip_*` อัตโนมัติ

---

## ภาษาและรูปแบบไฟล์ที่รองรับ

| รูปแบบไฟล์ | นามสกุล | `L0` Stub | `L1` Pack / Skeleton | `L2` Extract |
| :--- | :--- | :--- | :--- | :--- |
| **Markdown** | `.md` | path, title, status, token est., doc IDs | `<!-- tokensip:pack -->` / `<!-- bk:pack -->` หรือ auto-pack | เฉพาะ `#heading` พร้อมเลขบรรทัด |
| **JS / TS / JSX / TSX** | `.js`, `.mjs`, `.cjs`, `.jsx`, `.ts`, `.tsx` | path, ภาษา, exports/symbols, บรรทัด | Signature & class แบบไม่มี body (ข้าม string/comment ปลอดภัย) | เฉพาะฟังก์ชัน, คลาส หรือ symbol |
| **Python** | `.py` | path, top-level symbols, บรรทัด | Signature, class & decorator (ปลอดภัยจาก docstring) | เฉพาะฟังก์ชันหรือคลาส |
| **SQL** | `.sql` | path, ชื่อ object, บรรทัด | โครง `CREATE TABLE`, `INDEX`, `VIEW`, `FUNCTION` | เฉพาะนิยาม SQL object นั้น |
| **JSON** | `.json` | path, top-level keys, บรรทัด | โครง key หลัก (รองรับ fallback กรณี JSON พัง) | เฉพาะ dot-path เช่น `scripts.test` |

**โฟลเดอร์และไฟล์ที่ข้ามอัตโนมัติ:** `node_modules`, `dist`, `build`, `coverage`, `.git`, `.tokensip`, `.next`, `.nuxt`, lockfiles (`package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`, `bun.lockb`) และไฟล์ที่มีขนาดเกิน `512 KB`

---

## เอกสารอ้างอิง MCP Tools (ทั้ง 5 ตัว)

| Tool | Parameters | คำอธิบาย |
| :--- | :--- | :--- |
| `sip_index` | `dir?`, `flat?`, `scope?` (`all\|docs\|code`), `includeDeprecated?` | คืนค่า `L0` stub หรือพับเป็นสรุปโฟลเดอร์อัตโนมัติเมื่อไฟล์ active เกิน 80 ไฟล์ ใช้ `dir` เพื่อซูมเข้าโฟลเดอร์ย่อย หรือ `flat: true` เพื่อแสดงทุกไฟล์ |
| `sip_pack` | `target` *(จำเป็น)* | คืนค่า `L1` semantic pack (Markdown) หรือ bodyless skeleton (code/SQL/JSON) พร้อมช่วงบรรทัด |
| `sip_extract` | `target` *(จำเป็น)*, `section?`, `level?` (`2\|3`) | ดึง `L2` เฉพาะหัวข้อ, ฟังก์ชัน/คลาส, SQL object หรือ JSON dot-path — หรือ `L3` ไฟล์เต็มต้นฉบับแบบ lossless |
| `sip_search` | `query` *(จำเป็น)*, `scope?`, `top?` (`1..20`, ค่าเริ่มต้น `5`), `level?` (`0\|1\|2`, ค่าเริ่มต้น `1`), `includeDeprecated?` | ค้นหาด้วย BM25 (รองรับ Unicode/ภาษาไทย) และกรองเอกสาร `deprecated`/`superseded`/`archived` ออกให้อัตโนมัติ |
| `sip_stats` | *(ไม่มี)* | แสดงสถิติการประหยัดโทเคนและมูลค่า USD โดยประมาณจาก `.tokensip/stats.json` |

---

## เอกสารอ้างอิง CLI

```bash
tokensip init [--dir docs] [--no-mcp]
tokensip index [--dir .] [--scope all|docs|code] [--level 0|1] [--flat] [--include-deprecated] [--json]
tokensip pack <path> [--dir .] [--json]
tokensip extract <path[#section|symbol|json.path]> [--level 2|3] [--dir .]
tokensip find "<query>" [--dir .] [--scope all|docs|code] [--top 5] [--level 0|1|2] [--json]
tokensip stats [--json]
tokensip check [--dir docs] [--ttl 180] [--strict]
tokensip mcp [--root <dir>] [--dir .] [--scope all|docs|code]
tokensip --version | --help
```

- ทุกคำสั่งรองรับ `--root <dir>` เพื่อชี้ไปยังโปรเจกต์อื่นได้
- `init` และ `check` มีค่าเริ่มต้น `--dir docs`; คำสั่งอื่นเริ่มต้นที่ `--dir .`
- ใส่ `--json` กับ `index`, `pack`, `find`, และ `stats` เพื่อรับผลลัพธ์แบบ JSON

---

## ทางเลือกเสริม: Pack ล่องหน & วงจรชีวิตเอกสาร

เอกสาร Markdown ใช้งานได้ทันทีโดย **ไม่ต้องแก้ไขอะไร** แต่สำหรับเอกสารสำคัญ (PRD, ADR, Runbook) สามารถเพิ่มสองส่วนนี้ได้:

1. **YAML Frontmatter** เพื่อให้ระบบซ่อนเอกสารเก่าออกจาก `sip_index` และ `sip_search` อัตโนมัติ:

```markdown
---
status: active          # active | deprecated | superseded | archived
owner: platform-team
last_verified: 2026-12-26
---
```

2. **Semantic Pack ใน HTML Comment** (คนอ่านบน GitHub ไม่เห็นรกตา แต่ Agent อ่านได้ที่ระดับ `L1`):

```markdown
<!-- tokensip:pack
GOAL: สรุปเป้าหมายเอกสารสั้นๆ 1 บรรทัด
RULES: BR-AUTH-01 (JWT TTL 15m), BR-AUTH-02 (rotate refresh token)
SRC: src/auth/jwt.mjs:12-88
-->
```

> รองรับบล็อก `<!-- bk:pack ... -->` ร่วมกับ `agent-bluekit-skill` ได้ 100%

---

## ตรวจสุขภาพเอกสารใน CI (`tokensip check`)

ใช้ใน CI เพื่อจับปัญหาแพ็กล้าหลังหรือลิงก์ขาด 4 กติกา:

| รหัส | ระดับ | ความหมาย |
| :--- | :--- | :--- |
| `[PACK-BROKEN-REF]` | Error | บรรทัด `SRC:` / `FULL:` / `REF:` / `LINK:` ชี้ไปไฟล์ที่ไม่มีอยู่จริง |
| `[PACK-BLOAT]` | Warning | บล็อก pack ยาวเกิน `250` tokens |
| `[DOC-STALE]` | Warning | `last_verified` เก่าเกิน `--ttl` วัน (ค่าเริ่มต้น `180`) |
| `[PACK-STALE-REF]` | Warning | เอกสาร active ชี้ไปยังเอกสาร `deprecated`/`superseded`/`archived` |

### ตัวอย่าง GitHub Actions

```yaml
name: Docs Pack Hygiene
on: [push, pull_request]
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: node /path/to/tokensip/bin/tokensip.mjs check --dir docs --ttl 180 --strict
```

---

## ความปลอดภัยและความเป็นส่วนตัว

- **รันบนเครื่อง 100%** — ไม่มีการส่งข้อมูลออกเน็ต ไม่มี telemetry ไม่ต้องใช้ API key
- **Zero runtime dependencies** — ใช้เฉพาะ built-in ของ Node.js (`fs`, `path`)
- **เก็บสถิติเป็นตัวเลขเท่านั้น** — `.tokensip/stats.json` เก็บเฉพาะยอดรวมโทเคนและจำนวนครั้ง ไม่เก็บเนื้อหาไฟล์ คำค้น หรือข้อมูลส่วนบุคคล
- **ป้องกัน Path Traversal** — `assertInsideRoot()` กันไม่ให้ `sip_index`, `sip_pack` และ `sip_extract` ออกนอก root ของโปรเจกต์
- **รองรับ STDIO framing 2 แบบ** — ตรวจจับทั้ง NDJSON และ `Content-Length:` อัตโนมัติ

---

## โครงสร้างโปรเจกต์

```text
tokensip/
├── bin/
│   └── tokensip.mjs        # CLI entrypoint
├── src/
│   ├── index.mjs           # Public exports
│   ├── engine.mjs          # L0-L3 engine, auto-rollup, BM25 & root guard
│   ├── code-parser.mjs     # Parser JS/TS/JSX/TSX, Python, SQL & JSON (0-dep)
│   ├── mcp.mjs             # STDIO MCP server (5 tools, NDJSON + Content-Length)
│   ├── init.mjs            # Bootstrap (.tokensip/index.md + .mcp.json)
│   ├── check.mjs           # CI drift & pack hygiene guard
│   └── stats.mjs           # Local numeric-only ROI tracker
├── bench/
│   └── run-bench.mjs       # Benchmark Suite A (Docs) & Suite B (Code)
├── test/
│   └── tokensip.test.mjs   # ชุดทดสอบ (node --test)
├── .github/workflows/
│   └── ci.yml              # Matrix CI (Node 18 / 20 / 22)
├── README.md
├── README.th.md
├── SKILL.md            # Standalone Agent Skill สอนวินัย sip โทเคน
└── LICENSE                 # MIT
```

---

## การพัฒนา

```bash
npm test      # รันชุดทดสอบทั้งหมด (node --test)
npm run bench # รัน Benchmark Suite A (Docs) และ Suite B (Code)
npm start     # เปิด STDIO MCP server โดยตรง
```

## สัญญาอนุญาต

MIT © [kampanat-gg](https://github.com/kampanat-gg)
