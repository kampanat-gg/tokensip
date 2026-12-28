# tokensip

**Your coding agents keep re-reading the same full files — filling the context window and triggering `/compact` early.**

`tokensip` is a zero-dependency local CLI & Agent Skill (with optional MCP server) that serves **L0 maps → L1 skeletons → L2 exact symbols**, loading full L3 files only when editing.

[![npm version](https://img.shields.io/npm/v/tokensip)](https://www.npmjs.com/package/tokensip)
[![CI](https://github.com/kampanat-gg/tokensip/actions/workflows/ci.yml/badge.svg)](https://github.com/kampanat-gg/tokensip/actions/workflows/ci.yml)
[![Node >= 18](https://img.shields.io/node/v/tokensip)](https://www.npmjs.com/package/tokensip)
[![0 dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)](https://www.npmjs.com/package/tokensip)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue)](./LICENSE)

![pstack × tokensip — -93% context loaded](https://raw.githubusercontent.com/kampanat-gg/tokensip/main/docs/hero.png)

## Use as an Agent Skill (Recommended — Zero MCP Setup)

No daemon, no `roots/list`, no per-client MCP config, and zero tool-schema token overhead. Every shell call runs inside your active workspace directory automatically.

### 1. Install CLI once (optional, makes calls ~25ms)

```bash
npm i -g tokensip
```

Prefer zero install? Just prefix commands with `npx -y tokensip`.

### 2. Add [`SKILL.md`](./SKILL.md) to a project

```bash
npx skills add kampanat-gg/tokensip
```

Or copy [`SKILL.md`](./SKILL.md) manually:

| Client | Project Skill path |
| :--- | :--- |
| **Antigravity / Codex** | `.agents/skills/tokensip/SKILL.md` |
| **Claude Code** | `.claude/skills/tokensip/SKILL.md` |
| **Cursor** | `.cursor/skills/tokensip/SKILL.md` |

### Trigger with `/tokensip`

Once the Skill is added, invoke it directly with `/tokensip`:

```text
/tokensip                                      # L0 map + progressive L0→L3 workflow
/tokensip index [dir]                          # zoom into a folder
/tokensip find <query>                         # BM25 search (L1 packs/skeletons)
/tokensip pack <path>                          # L1 skeleton or Markdown pack
/tokensip extract <path#symbol|L10-L50>        # L2 exact slice
/tokensip stats                                # local token savings report
/tokensip check [dir]                          # CI pack/doc drift check
```

### Preview your repo first

See the `L0` repo map right away without changing any config:

```bash
npx -y tokensip index --dir . --scope code
```

Example output on `tokensip`'s own `src/` files:

```text
src/check.mjs | js | 103L | sym: runCheck, formatCheckReport…
src/code-parser.mjs | js | 973L | sym: isCodeFile, parseJsTs, parsePython, parseSql, parseJson…
src/engine.mjs | js | 902L | sym: loadIgnoreMatcher, extractLineRange, assertInsideRoot, atomicWriteSafe, estimateTokens…
src/init.mjs | js | 184L | sym: runInit…
src/mcp.mjs | js | 466L | sym: handleToolCall, resolveMcpRoot, startMcpServer…
src/stats.mjs | js | 137L | sym: readStats, recordSavings, computeSummary, formatStatsReport…
```

## Why `tokensip`?

- **0 LLM tokens & 0 embeddings to index** — deterministic parsers + local BM25, no vector DB or API keys.
- **0 runtime dependencies** — fast `npm i -g` / `npx` startup on Node >= 18, 100% offline/local.
- **Lossless escalation** — `L0` repo map → `L1` bodyless skeleton → `L2` exact symbol/heading/line-range → `L3` full file only when editing.
- **Docs + Code + Data** — Markdown, JS/TS/JSX/TSX, Python, Go, Rust, SQL, JSON, YAML, TOML, plus Unicode/Thai-aware BM25 search.

## Why It Works: Before vs. After

On a 4-subagent coding loop (Explorer → Designer → Builder → Verifier, `pstack` / `gstack` style) measured against `tokensip`'s own codebase (`npm run bench`, Suite C):

| Subagent | `tokensip` Strategy | `read_file` | With `tokensip` | Saved |
| :--- | :--- | ---: | ---: | ---: |
| **Explorer** | `L0` map + BM25 top 2 (`L1`) | 23,574 tok | **966 tok** | **-96%** |
| **Designer** | `L1` skeletons (3 files) | 20,791 tok | **1,228 tok** | **-94%** |
| **Builder** | `L2` ×2 funcs + `L3` `stats.mjs` | 25,004 tok | **2,541 tok** | **-90%** |
| **Verifier** | `L1` `stats.mjs` + `L2` ×2 funcs | 25,004 tok | **1,648 tok** | **-93%** |
| **Total (4 agents)** | **`L0 → L1 → L2`, `L3` only on edit** | **94,373 tok** | **6,383 tok** | **-93%** |

> **Honest note:** Measures codebase context loaded (not thinking/output tokens or test logs). Still loads full `L3` files when editing — it removes the 4× re-read tax and keeps sessions out of `/compact`.

Single-task benchmarks (`npm run bench`, Suite A & B):

| Workload | Full (`L3`) | Served | Saved |
| :--- | ---: | ---: | ---: |
| Docs (10 active + 2 superseded hidden) · `L0` index | 2,692 tok | 288 tok | -89% |
| Docs · `L1` BM25 top 2 (`sip_search`) | 2,692 tok | 99 tok | -96% |
| Docs · `L2` single section (`sip_extract`) | 2,692 tok | 45 tok | -98% |
| Code (`tokensip`, 11 files) · `L0` repo map | 40,424 tok | 207 tok | -99% |
| Code (`src/engine.mjs`) · `L1` skeleton | 8,295 tok | 733 tok | -91% |
| Code (`bm25Search`) · `L2` single function | 40,424 tok | 427 tok | -99% |
| Monorepo test (200 files) · `L0` auto-rollup | — | 69 tok (5 folders) | — |

As a Skill, only the short frontmatter description loads until activated. (The optional MCP server adds ~647 tokens for all 5 tool schemas.)

## How Progressive Sipping Works

| Level | Markdown (`.md`) | Code / SQL / JSON | When to use |
| :--- | :--- | :--- | :--- |
| `L0` | 1-line stub (path, title, status, est. tok) | 1-line stub (path, exports/symbols, lines) | Locate relevant files first |
| `L1` | Semantic pack or auto-summary | Bodyless skeleton (signatures, classes, tables, keys) | Read structure without bodies |
| `L2` | Exact `#heading` section or `L10-L50` | Exact symbol, SQL object, JSON dot-path, or `L10-L50` | Inspect one rule or function |
| `L3` | Full file (lossless) | Full file (lossless) | Edit or verify exact lines |

Above `80` active files, `tokensip index` automatically switches to a folder rollup. Pass `--dir` to zoom into a subfolder or `--flat` to list every file.

## Steer Your AI Agents

Tools only save context when agents use them first. Paste these 3 lines into `CLAUDE.md`, `AGENTS.md`, or `.cursorrules` — or load [`SKILL.md`](./SKILL.md) directly as a standalone Agent Skill:

```markdown
- Before opening full files, run `tokensip index --dir .` (zoom with `--dir <folder>`) or `tokensip find "<query>" --level 0`.
- Read `tokensip pack <path>` (L1) for structure and `tokensip extract "<path>#<heading|symbol|json.path|L10-L50>"` (L2) for exact slices.
- Only run `tokensip extract <path> --level 3` or read the raw file when editing, verifying exact lines, or for short files (`<100` lines) / known edit targets.
```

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

Respects `.gitignore` (including nested files and `!` negation) and `.tokensipignore`. Automatically skips build/vendor/venv dirs, lockfiles, `*.min.*`/`*.bundle.*`, and files over `512 KB`.

## CLI Reference

```text
tokensip index [--dir .] [--scope all|docs|code] [--level 0|1] [--flat] [--include-deprecated] [--json]
tokensip pack <path> [--dir .] [--json]
tokensip extract <path[#section|symbol|json.path|L10-L50]> [--level 2|3] [--dir .]
tokensip find "<query>" [--dir .] [--scope all|docs|code] [--top 5] [--level 0|1|2] [--json]
tokensip stats [--json]
tokensip check [--dir docs] [--ttl 180] [--strict]
tokensip init [--dir .] [--scope all|docs|code] [--client auto|claude|cursor|antigravity|all] [--no-mcp]
tokensip mcp [--root <dir>] [--dir .] [--scope all|docs|code]
```

## Optional: MCP Server

If you prefer MCP tools over the CLI + Skill (for example, in environments without shell access):

```bash
npx -y tokensip init --dir .
```

Runs locally (`0` LLM tokens), creates `.tokensip/index.md`, configures `.mcp.json` (Claude Code), and auto-detects Cursor (`.cursor/`) and Antigravity (`.agents/` / `.agent/`).

| Client | Command / Config |
| :--- | :--- |
| **Claude Code** | `npx -y tokensip init --dir .` → merges `.mcp.json` |
| **Cursor** | `npx -y tokensip init --dir . --client cursor` → merges `.cursor/mcp.json` |
| **Antigravity** | `npx -y tokensip init --dir . --client antigravity` → creates `.agents/plugins/tokensip/` (plugin + MCP + 3-line steering rule) |
| **Codex CLI** | `codex mcp add tokensip -- npx -y tokensip mcp --dir . --scope all` |
| **All three** | `npx -y tokensip init --dir . --client all` |

All configs run the same local STDIO server (and auto-track workspace folders via MCP `roots/list`):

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

Restart or reload your MCP client after setup.

| Tool | Args | Purpose |
| :--- | :--- | :--- |
| `sip_index` | `dir?`, `flat?`, `scope?`, `includeDeprecated?`, `root?` | `L0` stubs or auto folder rollup (`>80` files) |
| `sip_pack` | `target`, `root?` | `L1` pack or bodyless skeleton with line ranges |
| `sip_extract` | `target`, `section?`, `level?` (`2\|3`), `root?` | `L2` section/symbol/path/`L10-L50` range or `L3` full file |
| `sip_search` | `query`, `dir?`, `scope?`, `top?`, `level?`, `includeDeprecated?`, `root?` | Unicode/Thai-aware BM25 search (hides deprecated by default) |
| `sip_stats` | `root?` | Local token and estimated USD savings from `.tokensip/stats.json` |

When multiple workspaces are open via MCP `roots/list`, pass `root="<name-or-path>"` (or an absolute path inside an authorized root) to switch workspaces; unauthorized roots are rejected.

## Optional: Packs, Lifecycle & CI Check

Markdown works with zero edits. For key specs, add YAML frontmatter to hide replaced docs and an HTML comment pack returned verbatim at `L1`:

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

## Security, Privacy & License

- **100% local:** zero runtime dependencies, zero network calls, zero telemetry.
- **Boundary guards:** blocks external and intra-root symlink escapes, dotfiles/`.env`, ignored paths, and respects `--dir`/`--scope` containment across index, pack, extract, and search.
- **Safe previews & stats:** redacts sensitive keys (`key`/`secret`/`token`/`pass`/`auth`) in JSON/YAML/TOML `L1` skeletons; `.tokensip/stats.json` stores numeric counters only.

```bash
npm test      # run node --test suite (30/30)
npm run bench # reproduce Suite A, B, and C benchmarks
```

Apache-2.0 © 2026 [Kampanat Namkorn](https://github.com/kampanat-gg)
