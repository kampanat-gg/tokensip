---
name: tokensip
description: Self-contained, zero-dependency CLI workflow for round-trip (Input + Output) L0-L3 context compression across Markdown docs, JS/TS/JSX/TSX, Python, Go, Rust, SQL, JSON, YAML, and TOML. Supports batch pack/extract and --budget output capping. Trigger on /tokensip (e.g. /tokensip, /tokensip index, /tokensip find <query>, /tokensip pack <path...>, /tokensip extract <target...>, /tokensip stats, /tokensip check) or when asked to explore codebase, read large files, save tokens, use context compression, or avoid /compact.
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
- `/tokensip` (or `/tokensip <task>`) → `node "$SCRIPT" index --dir .`, then follow `L0 -> L1 -> L2 -> L3` + Output Sipping.
- `/tokensip index [dir]` → `node "$SCRIPT" index --dir <dir or .>`
- `/tokensip find <query>` → `node "$SCRIPT" find "<query>" --level 1 --top 5`
- `/tokensip pack <path...>` → `node "$SCRIPT" pack <path1> [path2 ...]`
- `/tokensip extract <target...>` → `node "$SCRIPT" extract "<path#sec|symbol|L10-L50>" [target2 ...]`
- `/tokensip stats` → `node "$SCRIPT" stats`
- `/tokensip check [dir]` → `node "$SCRIPT" check --dir <dir or docs> --ttl 180 --strict`

## 1. Input Sipping (`L0 -> L1 -> L2 -> L3`)
1. **L0 — Locate:** `node "$SCRIPT" index --dir .` or `node "$SCRIPT" find "<query>" --level 0 --top 5`. Above `80` active files, `index` rolls up by folder — zoom in with `--dir <folder>` (or `--scope docs|code`) instead of `--flat`.
2. **L1 — Structure (batchable):** `node "$SCRIPT" pack f1 f2 f3` for Markdown packs or bodyless code/SQL/JSON/YAML/TOML skeletons with line ranges.
3. **L2 — Exact slice (batchable):** `node "$SCRIPT" extract "f1#symbol" "f2#L10-L50"` in a single command to save round-trips.
4. **L3 — Full file:** `node "$SCRIPT" extract <path> --level 3` (or read raw file) **only** when editing, verifying exact lines, or bypassing `L1`/`L2` on short files (`<100` lines) / known edit targets.
5. **Budget safety cap:** Add `--budget 1500` (or `2000`) to `index` / `find` on large repos to prevent runaway output; avoid tight budgets when extracting code you are about to edit.

## 2. Output Sipping (Save 3–5× Pricier Output Tokens)
Output tokens cost more than input tokens AND compound back into input on every later turn:
1. **Batch reads in 1 command** instead of sequential single-file tool turns.
2. **Cite, don't echo:** Reference `path:L10-L30` instead of pasting long code blocks in replies.
3. **Targeted edits only:** Patch changed lines instead of rewriting whole files.
4. **Compact handoffs (`<= 200` tok):** Between subagents, pass `GOAL / FINDINGS / SRC: path:L1-L20 / NEXT` packs so output bloat never compounds downstream.

## 3. CLI Commands
- `index [--dir <folder>] [--scope all|docs|code] [--level 0|1] [--flat] [--include-deprecated] [--budget <tok>] [--json]`
- `find "<query>" [--dir <folder>] [--scope all|docs|code] [--top 5] [--level 0|1|2] [--include-deprecated] [--budget <tok>] [--json]`
- `pack <path...> [--dir <folder>] [--budget <tok>] [--json]`
- `extract <path[#section|symbol|json.path|L10-L50]...> [--level 2|3] [--dir <folder>] [--budget <tok>]`
- `stats [--json]`
- `check [--dir docs] [--ttl 180] [--strict]`

## 4. Docs Packs & Lifecycle
- Keep `<!-- tokensip:pack ... -->` blocks concise (`<= 250` tokens) and updated when contracts change.
- Mark replaced docs with `status: superseded` or `status: deprecated` in YAML frontmatter so search skips them.
- Run `node "$SCRIPT" check --dir docs --ttl 180 --strict` before shipping to catch broken `SRC:` refs or stale docs.
- Never escape workspace boundaries; keep all paths relative to the repo root.
