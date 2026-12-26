# tokensip

**Sip tokens, don't gulp them.**

Zero-dependency multi-level semantic context compression MCP server & CLI for **Markdown docs, JS/TS/JSX/TSX, Python, SQL, and JSON**.

English | [ภาษาไทย](./README.th.md)

![Node >= 18](https://img.shields.io/badge/node-%3E%3D18-339933?logo=node.js&logoColor=white)
![Zero Dependencies](https://img.shields.io/badge/dependencies-0-blue)
![Protocol MCP STDIO](https://img.shields.io/badge/MCP-STDIO-6f42c1)
![License MIT](https://img.shields.io/badge/license-MIT-informational)

---

## Why `tokensip`?

AI coding agents burn **80–99%** of their context window by reading entire Markdown specs, source files, SQL schemas, and JSON configs just to find one answer or one function. Worse, they silently ingest `deprecated` or `superseded` documents alongside active ones.

**`tokensip` fixes this with 4-Level Semantic Level-of-Detail (LOD):** agents sip a tiny index first, read a compact semantic pack or bodyless code skeleton next, and extract exact sections or full verbatim files **only when needed**.

```mermaid
flowchart LR
    U["User Prompt"] --> L0["L0 · Index / Auto-Rollup\n(~15-20 tok/file · folder summary >80 files)"]
    L0 --> L1["L1 · Pack / Skeleton\n(Zero-extract summary or bodyless signatures)"]
    L1 -->|"Need exact logic?"| L2["L2 · Section / Symbol\n(Single #heading, function, table, JSON path)"]
    L2 -->|"Editing file?"| L3["L3 · Full Verbatim\n(100% lossless original file)"]
```

| Level | Markdown Docs (`.md`) | Code / SQL / JSON | When to Use |
| :--- | :--- | :--- | :--- |
| **L0** | 1-line stub (path, title, status, token est.) | 1-line stub (path, exports/symbols, lines) | Start of turn — locate relevant files |
| **L1** | Semantic pack (`<!-- tokensip:pack -->` or auto-pack) | Bodyless skeleton (signatures, classes, tables, keys) | Understand structure & contracts without reading bodies |
| **L2** | Exact `#heading` section with line range | Exact function, class, SQL object, or JSON dot-path | Inspect specific logic or business rule |
| **L3** | Full verbatim file | Full verbatim file | Editing code/docs or final verification |

---

## Verified Benchmarks

Measured locally with `npm run bench` (zero fabricated numbers; run it yourself anytime):

### Suite A — Markdown Docs (10 active + 2 superseded hidden · `2,692 tok` full)

| Strategy | Tokens Served | Savings |
| :--- | ---: | ---: |
| Read all full docs | 2,692 tok | — |
| `L0` Index (`sip_index`) | 288 tok | **-89%** |
| `L1` BM25 top 2 (`sip_search`) | 99 tok | **-96%** |
| `L2` Exact section (`sip_extract`) | 45 tok | **-98%** |
| `L3` Verbatim extract | Lossless 100% | Exact recovery |

### Suite B — Real Codebase (`tokensip` itself, 11 code/JSON files · `19,878 tok` full)

| Strategy | Tokens Served | Savings |
| :--- | ---: | ---: |
| Read all code files | 19,878 tok | — |
| `L0` Repo Map (`sip_index`) | 196 tok | **-99%** |
| `L1` Skeleton (`src/engine.mjs`, `3,518 tok`) | 407 tok | **-88%** |
| `L2` Single Function (`bm25Search`) | 399 tok | **-98%** |

### Large Repo Auto-Rollup (`> 80` active files)

When a corpus exceeds **80 active files** (`DEFAULT_ROLLUP_THRESHOLD = 80`), `sip_index` automatically switches from a flat file list to a **directory rollup**.

- In a **200-file monorepo test**, `sip_index` returned a **69 tok** overview across 5 folders.
- Zoom into any folder with `dir` (e.g. `sip_index({ dir: "src/auth" })`), or pass `flat: true` (`--flat` in CLI) to list every file.

---

## First-Time Install Cost (Existing / Brownfield Repos)

- **`tokensip init` costs `0` LLM tokens** — it runs purely in local Node.js (~20–200ms) with zero API calls.
- **No legacy rewrites required** — existing docs, code, SQL, and JSON work out of the box without editing a single source file.
- **MCP tool schema overhead** is roughly **~450 tokens total** for all 5 tools.

| Project Size | `init` LLM Cost | Typical First-Turn `sip_index` Output |
| :--- | ---: | :--- |
| Small (~20 files) | 0 tok | Flat `L0` list (~300–400 tok) |
| Medium (~80 files) | 0 tok | Flat `L0` list (~1,200–1,600 tok) |
| Large Monorepo (200+ files) | 0 tok | Auto-rolled-up folder summary (~70–250 tok) |

---

## Quick Start

Requires **Node.js >= 18**. Zero dependencies to install.

### Option A — Instant Run via GitHub (`npx`, zero clone)

```bash
npx -y github:kampanat-gg/tokensip init --dir .
```

### Option B — Clone & Link Locally

```bash
git clone https://github.com/kampanat-gg/tokensip.git
cd tokensip
npm link
```

### Option C — Run via npm (`npx`, once published)

```bash
npx -y tokensip init --dir .
```

### 3-Command First Run

Inside any existing project:

```bash
tokensip init --dir .      # Creates .tokensip/index.md & merges .mcp.json (0 LLM tokens)
tokensip index             # View L0 map (auto-rolls up above 80 active files)
tokensip find "auth"       # BM25 search across active docs & code (returns L1 packs/skeletons)
```

---

## MCP Client Setup

Works with **Claude Code**, **Cursor**, **Antigravity**, **Codex**, and any STDIO MCP client.

### `.mcp.json` (Local Clone)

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

### `.mcp.json` (npm / `npx`)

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

> Tip: `tokensip init` safely merges the `tokensip` entry into an existing `.mcp.json` without overwriting your other MCP servers. Pass `--no-mcp` if you want to manage MCP config manually.

### Recommended Agent Instruction Snippet

Add these 3 lines to your `AGENTS.md`, `CLAUDE.md`, or `.cursorrules`:

```markdown
- Use `tokensip` MCP first: call `sip_index` (with `dir` to zoom in) or `sip_search` before opening files.
- Read `sip_pack` (`L1`) for structure and `sip_extract(level=2)` (`L2`) for exact sections/symbols.
- Only call `sip_extract(level=3)` or read the raw file when you are editing or verifying exact source lines.
```

> Prefer a drop-in rule file? Load [`SKILL.md`](./SKILL.md) directly as a standalone Agent Skill.

---

## Supported Languages & Formats

| Format | Extensions | `L0` Stub | `L1` Pack / Skeleton | `L2` Extract |
| :--- | :--- | :--- | :--- | :--- |
| **Markdown** | `.md` | Path, title, status, token est., doc IDs | Explicit `<!-- tokensip:pack -->` / `<!-- bk:pack -->` or auto-pack | Exact `#heading` section + line range |
| **JS / TS / JSX / TSX** | `.js`, `.mjs`, `.cjs`, `.jsx`, `.ts`, `.tsx` | Path, language, exports/symbols, lines | String/comment-aware bodyless signatures & classes | Single function, class, or exported symbol |
| **Python** | `.py` | Path, top-level symbols, lines | Docstring-safe signatures, classes & decorators | Single function or class slice |
| **SQL** | `.sql` | Path, object names, lines | `CREATE TABLE`, `INDEX`, `VIEW`, `FUNCTION` outlines | Specific SQL object definition |
| **JSON** | `.json` | Path, top-level keys, lines | Structural key outline (graceful malformed fallback) | Exact dot-path value (e.g. `scripts.test`) |

**Auto-ignored paths:** `node_modules`, `dist`, `build`, `coverage`, `.git`, `.tokensip`, `.next`, `.nuxt`, lockfiles (`package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`, `bun.lockb`), and files larger than `512 KB`.

---

## MCP Tools Reference

| Tool | Parameters | Description |
| :--- | :--- | :--- |
| `sip_index` | `dir?`, `flat?`, `scope?` (`all\|docs\|code`), `includeDeprecated?` | Returns `L0` 1-line stubs or automatic directory rollup when active files exceed 80. Use `dir` to zoom into a subfolder or `flat: true` to force all files. |
| `sip_pack` | `target` *(required)* | Returns `L1` zero-extract semantic pack (Markdown) or bodyless code/SQL/JSON skeleton with line ranges. |
| `sip_extract` | `target` *(required)*, `section?`, `level?` (`2\|3`) | Extracts `L2` heading section, function/class, SQL object, or JSON dot-path — or `L3` full lossless verbatim file. |
| `sip_search` | `query` *(required)*, `scope?`, `top?` (`1..20`, default `5`), `level?` (`0\|1\|2`, default `1`), `includeDeprecated?` | Unicode/Thai-aware BM25 search across active docs and code. Filters out `deprecated`/`superseded`/`archived` docs by default. |
| `sip_stats` | *(none)* | Returns local token savings and estimated USD ROI from `.tokensip/stats.json`. |

---

## CLI Reference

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

- All commands accept `--root <dir>` to run against another directory.
- `init` and `check` default to `--dir docs`; other commands default to `--dir .`.
- Pass `--json` on `index`, `pack`, `find`, and `stats` for machine-readable output.

---

## Optional: Invisible Packs & Doc Lifecycle

Markdown files work automatically with **zero edits**. For high-value specs (PRDs, ADRs, runbooks), you can optionally add:

1. **YAML Frontmatter** so outdated specs are automatically hidden from `sip_index` and `sip_search`:

```markdown
---
status: active          # active | deprecated | superseded | archived
owner: platform-team
last_verified: 2026-12-26
---
```

2. **Invisible Semantic Pack** inside an HTML comment (hidden from human readers on GitHub, returned verbatim at `L1`):

```markdown
<!-- tokensip:pack
GOAL: Short 1-line purpose of this doc.
RULES: BR-AUTH-01 (JWT TTL 15m), BR-AUTH-02 (rotate refresh token)
SRC: src/auth/jwt.mjs:12-88
-->
```

> Also supports `<!-- bk:pack ... -->` blocks for full compatibility with `agent-bluekit-skill`.

---

## CI Drift Guard (`tokensip check`)

Keep semantic packs honest in CI. `tokensip check` scans active docs and reports:

| Code | Severity | Meaning |
| :--- | :--- | :--- |
| `[PACK-BROKEN-REF]` | Error | A `SRC:` / `FULL:` / `REF:` / `LINK:` line points to a missing file |
| `[PACK-BLOAT]` | Warning | An explicit pack exceeds `250` tokens |
| `[DOC-STALE]` | Warning | `last_verified` is older than `--ttl` days (default `180`) |
| `[PACK-STALE-REF]` | Warning | An active pack points to a `deprecated`/`superseded`/`archived` doc |

### GitHub Actions Example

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

## Security & Privacy

- **100% local execution** — zero network requests, zero telemetry, zero external API keys.
- **Zero runtime dependencies** — pure Node.js built-ins only (`fs`, `path`).
- **Numeric-only stats** — `.tokensip/stats.json` records only aggregate token counts and action counters; never file contents, queries, or PII.
- **Path-traversal guard** — `assertInsideRoot()` blocks `sip_index`, `sip_pack`, and `sip_extract` from escaping the workspace root.
- **Dual STDIO framing** — MCP server auto-detects both NDJSON and `Content-Length:` headers.

---

## Project Structure

```text
tokensip/
├── bin/
│   └── tokensip.mjs        # CLI entrypoint & command dispatcher
├── src/
│   ├── index.mjs           # Public library exports
│   ├── engine.mjs          # L0-L3 engine, auto-rollup, BM25 & root guard
│   ├── code-parser.mjs     # Zero-dep JS/TS/JSX/TSX, Python, SQL & JSON parser
│   ├── mcp.mjs             # STDIO MCP server (5 tools, NDJSON + Content-Length)
│   ├── init.mjs            # Zero-token bootstrap (.tokensip/index.md + .mcp.json)
│   ├── check.mjs           # CI drift & pack hygiene guard
│   └── stats.mjs           # Local numeric-only ROI tracker
├── bench/
│   └── run-bench.mjs       # Reproducible Suite A (Docs) & Suite B (Code) benchmarks
├── test/
│   └── tokensip.test.mjs   # Node built-in test suite
├── .github/workflows/
│   └── ci.yml              # Matrix CI (Node 18 / 20 / 22)
├── README.md
├── README.th.md
├── SKILL.md            # Standalone Agent Skill for token-sipping workflow
└── LICENSE                 # MIT
```

---

## Development

```bash
npm test      # Run unit & integration tests (node --test)
npm run bench # Re-run Suite A (Docs) and Suite B (Code) benchmarks
npm start     # Start STDIO MCP server directly
```

## License

MIT © [kampanat-gg](https://github.com/kampanat-gg)
