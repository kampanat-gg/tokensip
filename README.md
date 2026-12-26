# tokensip

Sip tokens, don't gulp them. Local-first MCP server and CLI that compresses Markdown, JS/TS/JSX/TSX, Python, Go, Rust, SQL, JSON, YAML, and TOML into 4 progressive levels (`L0`–`L3`).

English | [ภาษาไทย](./README.th.md) · [npm](https://www.npmjs.com/package/tokensip) · Node >= 18 · 0 dependencies · MIT

## Quick Start

```bash
npx -y tokensip init --dir .
```

Runs locally (`0` LLM tokens), leaves existing files untouched, creates `.tokensip/index.md`, and merges this entry into `.mcp.json`:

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

Restart your MCP client (Claude Code, Cursor, Antigravity, Codex). To steer agents to use it first, drop [`SKILL.md`](./SKILL.md) into your skills folder or add these 3 lines to `AGENTS.md` / `CLAUDE.md` / `.cursorrules`:

```markdown
- Call `sip_index` (use `dir` to zoom in) or `sip_search` before opening files.
- Read `sip_pack` (L1) for structure and `sip_extract(level=2)` (L2) for exact sections/symbols.
- Only call `sip_extract(level=3)` or read the raw file when editing or verifying exact lines.
```

## How It Works

| Level | Markdown (`.md`) | Code / SQL / JSON | When to use |
| :--- | :--- | :--- | :--- |
| `L0` | 1-line stub (path, title, status, est. tokens) | 1-line stub (path, exports/symbols, lines) | Locate relevant files first |
| `L1` | Semantic pack or auto-summary | Bodyless skeleton (signatures, classes, tables, keys) | Understand structure without reading bodies |
| `L2` | Exact `#heading` section or line range (`L10-L50`) | Exact function, class, SQL object, JSON dot-path, or line range | Read one specific rule or slice |
| `L3` | Full file (lossless) | Full file (lossless) | Edit or verify exact lines |

Above `80` active files, `sip_index` automatically switches to a folder rollup. Pass `dir` to zoom into a subfolder or `flat: true` (`--flat`) to list every file.

## Benchmarks (`npm run bench`)

| Workload | Full (`L3`) | Served | Saved |
| :--- | ---: | ---: | ---: |
| Docs (10 active + 2 superseded hidden) · `L0` index | 2,692 tok | 288 tok | -89% |
| Docs · `L1` BM25 top 2 (`sip_search`) | 2,692 tok | 99 tok | -96% |
| Docs · `L2` single section (`sip_extract`) | 2,692 tok | 45 tok | -98% |
| Code (`tokensip`, 11 files) · `L0` repo map | 39,678 tok | 195 tok | -100% |
| Code (`src/engine.mjs`) · `L1` skeleton | 8,295 tok | 733 tok | -91% |
| Code (`bm25Search`) · `L2` single function | 39,678 tok | 427 tok | -99% |
| Monorepo test (200 files) · `L0` auto-rollup | — | 69 tok (5 folders) | — |

MCP tool schemas add ~647 tokens total for all 5 tools. `tokensip init` costs `0` LLM tokens.

## Supported Formats

| Format | Extensions | `L1` / `L2` extraction |
| :--- | :--- | :--- |
| Markdown | `.md` | `<!-- tokensip:pack -->` / `<!-- bk:pack -->` or auto-pack; `#heading` slice |
| JS / TS / JSX / TSX | `.js`, `.mjs`, `.cjs`, `.jsx`, `.ts`, `.tsx` | String/comment-aware signatures & classes; symbol slice |
| Python | `.py` | Docstring-safe signatures, classes & decorators; symbol slice |
| Go | `.go` | String/comment-aware `func`, receiver methods & `type`; symbol slice |
| Rust | `.rs` | String/comment-aware `fn`, `struct`, `enum`, `trait`, `impl`, `mod`; symbol slice |
| SQL | `.sql` | `CREATE TABLE`, `INDEX`, `VIEW`, `FUNCTION`; object slice |
| JSON | `.json` | Key outline (handles malformed files); dot-path slice (e.g. `scripts.test`) |
| YAML / TOML | `.yml`, `.yaml`, `.toml` | Top-level keys & `[table]` sections with line ranges |

Respects `.gitignore` and `.tokensipignore`, and skips build/vendor/venv dirs (`node_modules`, `dist`, `target`, `venv`, `vendor`, etc.), lockfiles, `*.min.*`/`*.bundle.*`, and files over `512 KB`.

## MCP Tools

| Tool | Args | Purpose |
| :--- | :--- | :--- |
| `sip_index` | `dir?`, `flat?`, `scope?`, `includeDeprecated?` | `L0` stubs or auto folder rollup (`>80` files) |
| `sip_pack` | `target` | `L1` pack or bodyless skeleton with line ranges |
| `sip_extract` | `target`, `section?`, `level?` (`2\|3`) | `L2` section/symbol/path/`L10-L50` range or `L3` full file |
| `sip_search` | `query`, `dir?`, `scope?`, `top?`, `level?`, `includeDeprecated?` | Unicode/Thai-aware BM25 search (hides deprecated by default) |
| `sip_stats` | — | Local token and estimated USD savings from `.tokensip/stats.json` |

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

## Optional: Packs, Lifecycle & CI Check

Markdown works with zero edits. For key specs, you can add YAML frontmatter to hide replaced docs and an HTML comment pack returned verbatim at `L1`:

```markdown
---
status: active # active | deprecated | superseded | archived
owner: platform
last_verified: 2026-12-26
---
<!-- tokensip:pack
GOAL: 1-line purpose.
RULES: BR-AUTH-01 (JWT 15m TTL)
SRC: src/auth/jwt.mjs:12-88
-->
```

Validate packs in CI:

```bash
npx -y tokensip check --dir docs --ttl 180 --strict
```

Checks: `[PACK-BROKEN-REF]` (error, missing file), `[PACK-BLOAT]` (warn, `>250` tok), `[DOC-STALE]` (warn, past `--ttl` days), `[PACK-STALE-REF]` (warn, points to deprecated/superseded doc).

## Privacy, Development & License

- Runs 100% locally with zero runtime dependencies, zero network calls, and zero telemetry.
- `.tokensip/stats.json` stores numeric counters only (no file contents, queries, or PII).
- `sip_index`, `sip_pack`, `sip_extract`, and `sip_search` block path traversal and symlink escapes outside the workspace root (and enforce configured `--dir`/`--scope` containment).

```bash
npm test      # run node --test suite
npm run bench # reproduce benchmarks above
```

MIT © 2026 [Kampanat Namkorn](https://github.com/kampanat-gg)
