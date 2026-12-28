---
name: tokensip
description: Progressive 4-level semantic context compression CLI workflow (L0 index -> L1 pack/skeleton -> L2 section/symbol/line-range -> L3 full file) for Markdown docs, JS/TS/JSX/TSX, Python, Go, Rust, SQL, JSON, YAML, and TOML. Triggered by /tokensip (e.g. /tokensip, /tokensip index, /tokensip find <query>, /tokensip pack <path>, /tokensip extract <target>, /tokensip stats, /tokensip check) or before reading large or unfamiliar files to save tokens and avoid early /compact.
license: Apache-2.0
---

# tokensip — Sip Tokens, Don't Gulp Them

This Skill is **100% self-contained** (Node `>= 18`, zero external dependencies). Run the bundled CLI script relative to this `SKILL.md` directory — e.g.:

```bash
SCRIPT=".agents/skills/tokensip/scripts/tokensip.mjs"
# (or .claude/skills/tokensip/scripts/tokensip.mjs / .cursor/skills/tokensip/scripts/tokensip.mjs)
```

Because it runs in the active shell directory, it always targets the current workspace automatically.

## Slash Command Shortcuts (`/tokensip`)
- `/tokensip` (or `/tokensip <task>`) → Run `node "$SCRIPT" index --dir .` first, then follow the `L0 -> L1 -> L2 -> L3` workflow for the request.
- `/tokensip index [dir]` → `node "$SCRIPT" index --dir <dir or .>`
- `/tokensip find <query>` → `node "$SCRIPT" find "<query>" --level 1 --top 5`
- `/tokensip pack <path>` → `node "$SCRIPT" pack <path>`
- `/tokensip extract <path#section|symbol|json.path|L10-L50>` → `node "$SCRIPT" extract "<arg>"`
- `/tokensip stats` → `node "$SCRIPT" stats`
- `/tokensip check [dir]` → `node "$SCRIPT" check --dir <dir or docs> --ttl 180 --strict`

## 1. Sip Before Gulping (`L0 -> L1 -> L2 -> L3`)
1. **L0 — Locate first:** Run `node "$SCRIPT" index --dir .` or `node "$SCRIPT" find "<query>" --level 0 --top 5`. Above `80` active files, `index` returns an automatic folder rollup — zoom into a subfolder with `node "$SCRIPT" index --dir <folder>` (or `--scope docs|code`) instead of passing `--flat`.
2. **L1 — Read structure:** Run `node "$SCRIPT" pack <path>` for a Markdown semantic pack or bodyless code/SQL/JSON/YAML/TOML skeleton with line ranges.
3. **L2 — Zoom into exact logic:** Run `node "$SCRIPT" extract "<path>#<heading|symbol|json.path|L10-L50>"` (e.g. `node "$SCRIPT" extract "src/engine.mjs#bm25Search"`, `node "$SCRIPT" extract "docs/spec.md#L10-L50"`).
4. **L3 — Full verbatim only when needed:** Run `node "$SCRIPT" extract <path> --level 3` (or read the raw file) **only** when editing that file, verifying exact lines, or skipping `L1`/`L2` on short files (`<100` lines) / known edit targets to avoid an extra command round-trip.

## 2. Command Reference
- `node "$SCRIPT" index [--dir <folder>] [--scope all|docs|code] [--level 0|1] [--flat] [--include-deprecated] [--json]`
- `node "$SCRIPT" find "<query>" [--dir <folder>] [--scope all|docs|code] [--top 5] [--level 0|1|2] [--include-deprecated] [--json]`
- `node "$SCRIPT" pack <path> [--dir <folder>] [--json]`
- `node "$SCRIPT" extract <path[#section|symbol|json.path|L10-L50]> [--level 2|3] [--dir <folder>]`
- `node "$SCRIPT" stats [--json]`
- `node "$SCRIPT" check [--dir docs] [--ttl 180] [--strict]`

## 3. Keep Packs & Lifecycle Clean
- When changing a major contract, rule, or architecture spec, update its `<!-- tokensip:pack ... -->` block (keep it concise, `<= 250` tokens).
- Mark replaced specs with `status: superseded` or `status: deprecated` in YAML frontmatter so they stop polluting search recall.
- Before shipping, run `node "$SCRIPT" check --dir docs --ttl 180 --strict` to catch broken `SRC:` refs, bloated packs, or stale docs.
- Never bypass root boundaries; all paths stay relative to the workspace root.
