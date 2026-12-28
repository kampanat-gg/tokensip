# tokensip (Self-Contained Agent Skill)

**Your coding agents keep re-reading the same full files — filling the context window and triggering `/compact` early.**

`tokensip` is a **100% self-contained, zero-dependency Agent Skill** with a bundled local CLI (`scripts/tokensip.mjs`) that serves **L0 maps → L1 skeletons → L2 exact symbols**, loading full L3 files only when editing. No npm package, no MCP daemon, and no API keys required.

[![Node >= 18](https://img.shields.io/badge/node-%3E%3D18-brightgreen)](https://nodejs.org)
[![0 dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)](#)
[![Self-contained Skill](https://img.shields.io/badge/Skill-self--contained-blue)](./SKILL.md)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue)](./LICENSE)

![pstack × tokensip — -93% context loaded](https://raw.githubusercontent.com/kampanat-gg/tokensip/main/docs/hero.png)

## 1-Time Setup (Per Project — Runs Automatically Every Chat)

### 1. Add the Skill straight from GitHub

Using `skills` CLI:

```bash
npx skills add kampanat-gg/tokensip
```

Or pure Git (zero npm / zero npx):

```bash
git clone --depth 1 https://github.com/kampanat-gg/tokensip.git .agents/skills/tokensip && rm -rf .agents/skills/tokensip/.git
```

| Client | Skill folder |
| :--- | :--- |
| **Antigravity / Codex** | `.agents/skills/tokensip/` |
| **Claude Code** | `.claude/skills/tokensip/` |
| **Cursor** | `.cursor/skills/tokensip/` |

### 2. Make it always-on (3-line rule — no need to type `/tokensip` every chat)

A Skill alone loads on demand (or when invoked with `/tokensip`). Add this 3-line always-on rule once per project so the agent uses `tokensip` automatically in every chat:

```bash
mkdir -p .agents/rules && cat <<'EOF' > .agents/rules/tokensip.md
- Before opening full files, run `node .agents/skills/tokensip/scripts/tokensip.mjs index --dir .` (zoom with `--dir <folder>`) or `find "<query>" --level 0`.
- Read `pack <path>` (L1) for structure and `extract "<path>#<heading|symbol|json.path|L10-L50>"` (L2) for exact slices.
- Only run `extract <path> --level 3` or read the raw file when editing, verifying exact lines, or for short files (`<100` lines) / known edit targets.
EOF
```

For Claude Code or Cursor, paste the same 3 lines into `CLAUDE.md` or `.cursorrules` (adjusting the script path to `.claude/skills/...` or `.cursor/skills/...`).

### Trigger with `/tokensip` (optional shortcuts)

You can also invoke the Skill explicitly anytime:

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
node .agents/skills/tokensip/scripts/tokensip.mjs index --dir . --scope code
```

Example output on `tokensip@0.2.7`'s own `src/` files:

```text
src/check.mjs | js | 103L | sym: runCheck, formatCheckReport…
src/code-parser.mjs | js | 973L | sym: isCodeFile, parseJsTs, parsePython, parseSql, parseJson…
src/engine.mjs | js | 902L | sym: loadIgnoreMatcher, extractLineRange, assertInsideRoot, atomicWriteSafe, estimateTokens…
src/init.mjs | js | 184L | sym: runInit…
src/mcp.mjs | js | 606L | sym: handleToolCall, resolveMcpRoot, startMcpServer…
src/stats.mjs | js | 137L | sym: readStats, recordSavings, computeSummary, formatStatsReport…
```

## Why `tokensip`?

- **100% self-contained** — bundled right inside `scripts/` (`~110 KB`), runs directly with `node` (`>= 18`), no npm registry needed.
- **0 LLM tokens & 0 embeddings to index** — deterministic parsers + local BM25, no vector DB or API keys.
- **0 runtime dependencies** — instant local startup, 100% offline/local.
- **Lossless escalation** — `L0` repo map → `L1` bodyless skeleton → `L2` exact symbol/heading/line-range → `L3` full file only when editing.
- **Docs + Code + Data** — Markdown, JS/TS/JSX/TSX, Python, Go, Rust, SQL, JSON, YAML, TOML, plus Unicode/Thai-aware BM25 search.

## Why It Works: Before vs. After

On a 4-subagent coding loop (Explorer → Designer → Builder → Verifier, `pstack` / `gstack` style) measured against `tokensip@0.2.7`'s own codebase (Suite C):

| Subagent | `tokensip` Strategy | `read_file` | With `tokensip` | Saved |
| :--- | :--- | ---: | ---: | ---: |
| **Explorer** | `L0` map + BM25 top 2 (`L1`) | 23,574 tok | **966 tok** | **-96%** |
| **Designer** | `L1` skeletons (3 files) | 20,791 tok | **1,228 tok** | **-94%** |
| **Builder** | `L2` ×2 funcs + `L3` `stats.mjs` | 25,004 tok | **2,541 tok** | **-90%** |
| **Verifier** | `L1` `stats.mjs` + `L2` ×2 funcs | 25,004 tok | **1,648 tok** | **-93%** |
| **Total (4 agents)** | **`L0 → L1 → L2`, `L3` only on edit** | **94,373 tok** | **6,383 tok** | **-93%** |

> **Honest note:** Measures codebase context loaded (not thinking/output tokens or test logs). Still loads full `L3` files when editing — it removes the 4× re-read tax and keeps sessions out of `/compact`.

Single-task benchmarks (Suite A & B):

| Workload | Full (`L3`) | Served | Saved |
| :--- | ---: | ---: | ---: |
| Docs (10 active + 2 superseded hidden) · `L0` index | 2,692 tok | 288 tok | -89% |
| Docs · `L1` BM25 top 2 (`find`) | 2,692 tok | 99 tok | -96% |
| Docs · `L2` single section (`extract`) | 2,692 tok | 45 tok | -98% |
| Code (`tokensip`, 11 files) · `L0` repo map | 40,424 tok | 207 tok | -99% |
| Code (`src/engine.mjs`) · `L1` skeleton | 8,295 tok | 733 tok | -91% |
| Code (`bm25Search`) · `L2` single function | 40,424 tok | 427 tok | -99% |
| Monorepo test (200 files) · `L0` auto-rollup | — | 69 tok (5 folders) | — |

As a Skill, only the short frontmatter description loads until activated.

## How Progressive Sipping Works

| Level | Markdown (`.md`) | Code / SQL / JSON | When to use |
| :--- | :--- | :--- | :--- |
| `L0` | 1-line stub (path, title, status, est. tok) | 1-line stub (path, exports/symbols, lines) | Locate relevant files first |
| `L1` | Semantic pack or auto-summary | Bodyless skeleton (signatures, classes, tables, keys) | Read structure without bodies |
| `L2` | Exact `#heading` section or `L10-L50` | Exact symbol, SQL object, JSON dot-path, or `L10-L50` | Inspect one rule or function |
| `L3` | Full file (lossless) | Full file (lossless) | Edit or verify exact lines |

Above `80` active files, `index` automatically switches to a folder rollup. Pass `--dir` to zoom into a subfolder or `--flat` to list every file.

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

Run via `node <skill-dir>/scripts/tokensip.mjs <command>`:

```text
index [--dir .] [--scope all|docs|code] [--level 0|1] [--flat] [--include-deprecated] [--json]
pack <path> [--dir .] [--json]
extract <path[#section|symbol|json.path|L10-L50]> [--level 2|3] [--dir .]
find "<query>" [--dir .] [--scope all|docs|code] [--top 5] [--level 0|1|2] [--include-deprecated] [--json]
stats [--json]
check [--dir docs] [--ttl 180] [--strict]
```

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
node .agents/skills/tokensip/scripts/tokensip.mjs check --dir docs --ttl 180 --strict
```

Checks: `[PACK-BROKEN-REF]` (error, missing file), `[PACK-BLOAT]` (warn, `>250` tok), `[DOC-STALE]` (warn, past `--ttl` days), `[PACK-STALE-REF]` (warn, points to deprecated/superseded doc).

## Security, Privacy & License

- **100% local:** zero runtime dependencies, zero network calls, zero telemetry.
- **Boundary guards:** blocks external and intra-root symlink escapes, dotfiles/`.env`, ignored paths, and respects `--dir`/`--scope` containment across index, pack, extract, and search.
- **Safe previews & stats:** redacts sensitive keys (`key`/`secret`/`token`/`pass`/`auth`) in JSON/YAML/TOML `L1` skeletons; `.tokensip/stats.json` stores numeric counters only.

> The previous full CLI + MCP source archive is preserved in git history at tag [`v0.2.7`](https://github.com/kampanat-gg/tokensip/tree/v0.2.7).

Apache-2.0 © 2026 [Kampanat Namkorn](https://github.com/kampanat-gg)
