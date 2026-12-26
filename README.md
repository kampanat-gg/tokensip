# tokensip

> **Sip tokens, don't gulp them.**
> Zero-dependency multi-level semantic context compression MCP server & CLI for **docs, code, SQL, and JSON** (`JS/TS/JSX/TSX`, `Python`, `SQL`, `JSON`, `Markdown`).

AI coding agents burn most of their context window opening entire source files, specs, outdated v1 docs, and irrelevant functions. **tokensip** keeps every file intact on disk, serves crisp `L0` maps and `L1` bodyless skeletons/packs directly to agents, hides `deprecated`/`superseded` docs automatically, and extracts exact `L2` symbols or `L3` full files only when needed.

## Verified Dual Benchmark (`npm run bench`)

### Suite A — Markdown Docs (10 active + 2 superseded hidden)
| Task | Full (`L3`) | Served | Saved |
|---|---:|---:|---:|
| Full Index (`L0`) | 2,692 tok | 288 tok | **-89%** |
| BM25 Recall (`L1`, top 2) | 2,692 tok | 99 tok | **-96%** |
| Single Section (`L2`) | 2,692 tok | 45 tok | **-98%** |

### Suite B — Real Codebase (`tokensip` itself · 11 code/JSON files)
| Task | Full (`L3`) | Served | Saved |
|---|---:|---:|---:|
| Repo File Map (`L0`) | 18,668 tok | 194 tok | **-99%** |
| Single-File Skeleton (`L1` `engine.mjs`) | 3,099 tok | 339 tok | **-89%** |
| Single Function (`L2` `bm25Search`) | 18,668 tok | 399 tok | **-98%** |

## How It Works (4 Levels of Detail)

| Level | Markdown Docs (`.md`) | Code / SQL / JSON | Typical Savings |
|---|---|---|---:|
| **`L0`** | 1-line stub (`id \| status \| owner \| summary`) | Repo file map (`path \| lang \| lines \| exports/keys`) | **-89–99%** |
| **`L1`** | Invisible `<!-- tokensip:pack -->` (or auto-pack) | Bodyless skeleton (imports + signatures + `L<start>-L<end>`) | **-89–96%** |
| **`L2`** | Exact `#section` extract with line numbers | Exact function / class / SQL table / JSON dot-path | **-98%** |
| **`L3`** | Full verbatim `.md` source | Full verbatim source | **Lossless 100%** |

> **Safe Editing Rule:** Use `L0`/`L1` to navigate and understand contracts. Always pull `L2` (or `L3`) for the target symbol before editing code.
> **Large Repo Safe:** Above `80` active files, `sip_index` / `tokensip index` automatically rolls up into per-folder summaries (keeping responses under ~1,000 tokens even on 1,000+ file monorepos). Pass `dir: "src/auth"` to zoom in, or `--flat` on CLI to list every file.

---

## Quick Start (3 Steps)

### 1. Initialize in your project
```bash
npx tokensip init
```
Generates `.tokensip/index.md` (`L0` directory) and safely merges the `tokensip` STDIO server into `.mcp.json` without overwriting existing servers.

### 2. Connect your AI agent (MCP)
Works with Claude Code, Cursor, Antigravity, Codex, and any STDIO MCP host (supports both NDJSON and `Content-Length:` framing):
```json
{
  "mcpServers": {
    "tokensip": {
      "command": "npx",
      "args": ["-y", "tokensip", "mcp", "--dir", "."]
    }
  }
}
```
Exposes 5 tools: `sip_index`, `sip_pack`, `sip_extract`, `sip_search`, `sip_stats`.

### 3. CLI Usage
```bash
tokensip index [--dir .] [--scope all|docs|code] [--level 0|1]
tokensip pack src/auth.ts
tokensip extract src/auth.ts#verifyOtp
tokensip extract package.json#scripts
tokensip extract db/schema.sql#claims
tokensip find "verifyOtp" [--scope code] [--level 1]
tokensip stats
tokensip check [--dir docs] [--ttl 180] [--strict]
```

## Development

```bash
npm test      # unit + adversarial parser + dual-framing STDIO MCP tests
npm run bench # reproducible Docs + real Codebase benchmark
```

## License

MIT
