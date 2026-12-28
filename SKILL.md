---
name: tokensip
description: Progressive 4-level semantic context compression CLI workflow (L0 index -> L1 pack/skeleton -> L2 section/symbol/line-range -> L3 full file) for Markdown docs, JS/TS/JSX/TSX, Python, Go, Rust, SQL, JSON, YAML, and TOML. Triggered by /tokensip (e.g. /tokensip, /tokensip index, /tokensip find <query>, /tokensip pack <path>, /tokensip extract <target>, /tokensip stats, /tokensip check) or before reading large or unfamiliar files to save tokens and avoid early /compact.
license: Apache-2.0
---

# tokensip — Sip Tokens, Don't Gulp Them

Run `tokensip` directly if installed globally (`npm i -g tokensip`), otherwise prefix commands with `npx -y tokensip`. Because the CLI runs in the active shell directory, it always targets the current project automatically with zero MCP setup.

## Slash Command Shortcuts (`/tokensip`)
- `/tokensip` (or `/tokensip <task>`) → Run `tokensip index --dir .` first, then follow the `L0 -> L1 -> L2 -> L3` workflow for the request.
- `/tokensip index [dir]` → `tokensip index --dir <dir or .>`
- `/tokensip find <query>` → `tokensip find "<query>" --level 1 --top 5`
- `/tokensip pack <path>` → `tokensip pack <path>`
- `/tokensip extract <path#section|symbol|json.path|L10-L50>` → `tokensip extract "<arg>"`
- `/tokensip stats` → `tokensip stats`
- `/tokensip check [dir]` → `tokensip check --dir <dir or docs> --ttl 180 --strict`

## 1. Sip Before Gulping (`L0 -> L1 -> L2 -> L3`)
1. **L0 — Locate first:** Run `tokensip index --dir .` or `tokensip find "<query>" --level 0 --top 5`. Above `80` active files, `tokensip index` returns an automatic folder rollup — zoom into a subfolder with `tokensip index --dir <folder>` (or `--scope docs|code`) instead of passing `--flat`.
2. **L1 — Read structure:** Run `tokensip pack <path>` for a Markdown semantic pack or bodyless code/SQL/JSON/YAML/TOML skeleton with line ranges.
3. **L2 — Zoom into exact logic:** Run `tokensip extract "<path>#<heading|symbol|json.path|L10-L50>"` (e.g. `tokensip extract "src/engine.mjs#bm25Search"`, `tokensip extract "docs/spec.md#L10-L50"`).
4. **L3 — Full verbatim only when needed:** Run `tokensip extract <path> --level 3` (or read the raw file) **only** when editing that file, verifying exact lines, or skipping `L1`/`L2` on short files (`<100` lines) / known edit targets to avoid an extra command round-trip.

## 2. Command Reference
- `tokensip index [--dir <folder>] [--scope all|docs|code] [--level 0|1] [--flat] [--include-deprecated] [--json]`
- `tokensip find "<query>" [--dir <folder>] [--scope all|docs|code] [--top 5] [--level 0|1|2] [--include-deprecated] [--json]`
- `tokensip pack <path> [--dir <folder>] [--json]`
- `tokensip extract <path[#section|symbol|json.path|L10-L50]> [--level 2|3] [--dir <folder>]`
- `tokensip stats [--json]`
- `tokensip check [--dir docs] [--ttl 180] [--strict]`

## 3. Keep Packs & Lifecycle Clean
- When changing a major contract, rule, or architecture spec, update its `<!-- tokensip:pack ... -->` block (keep it concise, `<= 250` tokens).
- Mark replaced specs with `status: superseded` or `status: deprecated` in YAML frontmatter so they stop polluting search recall.
- Before shipping, run `tokensip check --dir docs --ttl 180 --strict` to catch broken `SRC:` refs, bloated packs, or stale docs.
- Never bypass root boundaries; all paths stay relative to the workspace root.

> If a session already has `sip_*` MCP tools connected, they map 1:1 to the CLI commands above (`sip_index`, `sip_search`, `sip_pack`, `sip_extract`, `sip_stats`).
