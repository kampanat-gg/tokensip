---
name: tokensip
description: Progressive 4-level semantic context compression workflow (L0 index -> L1 pack/skeleton -> L2 section/symbol/line-range -> L3 verbatim) using the tokensip MCP server or CLI for Markdown docs, JS/TS/JSX/TSX, Python, Go, Rust, SQL, JSON, YAML, and TOML.
license: Apache-2.0
---

# tokensip — Sip Tokens, Don't Gulp Them

Follow this disciplined reading workflow to cut token usage by 88–99% without losing accuracy:

## 1. Sip Before Gulping (`L0 -> L1 -> L2 -> L3`)
1. **L0 — Locate first:** Before opening full files, call `sip_index()` (or `sip_search({ query })`). When multiple workspaces are open, pass `root: "<workspace>"` (or see the workspace hint in `sip_index`).
2. **L1 — Read structure:** Call `sip_pack({ target })` to inspect a Markdown semantic pack or bodyless code/SQL/JSON skeleton with line ranges.
3. **L2 — Zoom into exact logic:** Call `sip_extract({ target, section, level: 2 })` for one `#heading`, function, class, SQL object, JSON dot-path, or line range (e.g. `"L10-L50"`).
4. **L3 — Full verbatim only when needed:** Call `sip_extract({ target, level: 3 })` (or read the raw file) **only** when editing that file, verifying exact source lines, or skipping `L1`/`L2` on short files (`<100` lines) / known edit targets to avoid an extra tool round-trip.

## 2. Large Repo Zoom-In (`>80` active files)
- When `sip_index()` returns an automatic directory rollup, do **not** immediately pass `flat: true`.
- Zoom into the relevant subfolder with `sip_index({ dir: "<folder>" })` (or filter with `scope: "docs" | "code"`).

## 3. CLI Fallback (When MCP Is Not Connected)
If `sip_*` MCP tools are unavailable in this session, run the local CLI instead:
- `tokensip init [--dir .] [--scope all|docs|code] [--no-mcp]`
- `tokensip index [--dir <folder>] [--scope all|docs|code] [--level 0|1] [--flat] [--include-deprecated] [--json]`
- `tokensip find "<query>" [--dir <folder>] [--scope all|docs|code] [--top 5] [--level 0|1|2] [--include-deprecated] [--json]`
- `tokensip pack <path> [--dir <folder>] [--json]`
- `tokensip extract <path[#section|symbol|json.path|L10-L50]> [--level 2|3] [--dir <folder>]`
- `tokensip stats [--json]`
- `tokensip check [--dir docs] [--ttl 180] [--strict]`

## 4. Keep Packs & Lifecycle Clean
- When changing a major contract, rule, or architecture spec, update its `<!-- tokensip:pack ... -->` block (keep it concise, `<= 250` tokens).
- Mark replaced specs with `status: superseded` or `status: deprecated` in YAML frontmatter so they stop polluting search recall.
- Before shipping, run `tokensip check --dir docs --ttl 180 --strict` to catch broken `SRC:` refs, bloated packs, or stale docs.
- Never bypass root boundaries; all paths stay relative to the workspace root.
