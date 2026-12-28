---
name: tokensip
description: Self-contained, zero-dependency CLI workflow for progressive L0-L3 context compression (L0 index -> L1 pack/skeleton -> L2 section/symbol/line-range -> L3 full file) across Markdown docs, JS/TS/JSX/TSX, Python, Go, Rust, SQL, JSON, YAML, and TOML. Trigger on /tokensip (e.g. /tokensip, /tokensip index, /tokensip find <query>, /tokensip pack <path>, /tokensip extract <target>, /tokensip stats, /tokensip check) or when asked to explore codebase, read large files, save tokens, use context compression, or avoid /compact.
license: Apache-2.0
---

# tokensip — Sip Tokens, Don't Gulp Them

100% self-contained (`Node >= 18`, zero dependencies). Resolve `scripts/tokensip.mjs` relative to the directory containing this `SKILL.md`:

```bash
SCRIPT=".agents/skills/tokensip/scripts/tokensip.mjs"
# Other common locations:
#   Claude Code: .claude/skills/tokensip/scripts/tokensip.mjs
#   Cursor:      .cursor/skills/tokensip/scripts/tokensip.mjs
```

Always runs in the active workspace directory with zero MCP daemon or config.

## Slash Command Shortcuts (`/tokensip`)
- `/tokensip` (or `/tokensip <task>`) → `node "$SCRIPT" index --dir .`, then follow `L0 -> L1 -> L2 -> L3`.
- `/tokensip index [dir]` → `node "$SCRIPT" index --dir <dir or .>`
- `/tokensip find <query>` → `node "$SCRIPT" find "<query>" --level 1 --top 5`
- `/tokensip pack <path>` → `node "$SCRIPT" pack <path>`
- `/tokensip extract <path#section|symbol|json.path|L10-L50>` → `node "$SCRIPT" extract "<arg>"`
- `/tokensip stats` → `node "$SCRIPT" stats`
- `/tokensip check [dir]` → `node "$SCRIPT" check --dir <dir or docs> --ttl 180 --strict`

## 1. Progressive Workflow (`L0 -> L1 -> L2 -> L3`)
1. **L0 — Locate:** `node "$SCRIPT" index --dir .` or `node "$SCRIPT" find "<query>" --level 0 --top 5`. Above `80` active files, `index` rolls up by folder — zoom in with `--dir <folder>` (or `--scope docs|code`) instead of `--flat`.
2. **L1 — Structure:** `node "$SCRIPT" pack <path>` for a Markdown pack or bodyless code/SQL/JSON/YAML/TOML skeleton with line ranges.
3. **L2 — Exact slice:** `node "$SCRIPT" extract "<path>#<heading|symbol|json.path|L10-L50>"` (e.g. `"src/engine.mjs#bm25Search"`, `"docs/spec.md#L10-L50"`).
4. **L3 — Full file:** `node "$SCRIPT" extract <path> --level 3` (or read raw file) **only** when editing, verifying exact lines, or bypassing `L1`/`L2` on short files (`<100` lines) / known edit targets.

## 2. CLI Commands
- `index [--dir <folder>] [--scope all|docs|code] [--level 0|1] [--flat] [--include-deprecated] [--json]`
- `find "<query>" [--dir <folder>] [--scope all|docs|code] [--top 5] [--level 0|1|2] [--include-deprecated] [--json]`
- `pack <path> [--dir <folder>] [--json]`
- `extract <path[#section|symbol|json.path|L10-L50]> [--level 2|3] [--dir <folder>]`
- `stats [--json]`
- `check [--dir docs] [--ttl 180] [--strict]`

## 3. Docs Packs & Lifecycle
- Keep `<!-- tokensip:pack ... -->` blocks concise (`<= 250` tokens) and updated when contracts change.
- Mark replaced docs with `status: superseded` or `status: deprecated` in YAML frontmatter so search skips them.
- Run `node "$SCRIPT" check --dir docs --ttl 180 --strict` before shipping to catch broken `SRC:` refs or stale docs.
- Never escape workspace boundaries; keep all paths relative to the repo root.
