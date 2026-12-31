# Cloudflare Workers Compatibility & Bundle Analysis

This document records the Phase 1.1 compatibility spike for bundling the TypeScript server and Pokémon Showdown / Smogon packages with Cloudflare Workers (`wrangler 4.177.0`, `compatibility_date = "2026-01-01"`).

## Summary

- **No `nodejs_compat` flag is required** for the baseline server or for `@pkmn/sim`, `@pkmn/dex`, `@pkmn/data`, `@pkmn/sets`, and `@smogon/calc`.
- **All combinations fit under the Cloudflare Workers Free compressed limit (3 MiB / 3,072 KiB) and well under the Paid limit (10 MiB / 10,240 KiB).**
- **Key optimization finding:** Importing both `@pkmn/sim` and `@pkmn/dex` in the same Worker bundle **duplicates the Pokédex/moves/learnsets data** (~826 KiB extra gzipped). When `@pkmn/sim` is already imported on the server, passing `@pkmn/sim`'s `Dex` to `@pkmn/data`'s `new Generations(...)` keeps the entire stack (including `Battle`, `TeamValidator`, `Sets`, and `@smogon/calc`) at **1,522.00 KiB gzip** (~49.5% of Free limit, ~14.9% of Paid limit) instead of **2,348.28 KiB gzip** (~76.4% of Free limit).

## Package Versions Tested

| Package | Version |
|---|---|
| `hono` | `5.0.7` |
| `zod` | `4.6.7` |
| `@pkmn/sim` | `0.11.3` |
| `@pkmn/dex` | `0.11.3` |
| `@pkmn/data` | `0.11.3` |
| `@pkmn/sets` | `8.0.0` |
| `@smogon/calc` | `0.12.0` |
| `wrangler` | `4.177.0` |

## Measured Bundle Sizes (`wrangler deploy --dry-run`)

| Bundle Composition | `nodejs_compat` | Raw Upload | Gzip Upload | % of Free (3 MiB) | % of Paid (10 MiB) |
|---|---|---|---|---|---|
| Baseline `src/worker.ts` (`hono`, `zod`, `@poke-meta-analyzer/shared`) | No | 833.29 KiB | 135.68 KiB | 4.4% | 1.3% |
| Baseline + `@smogon/calc` only | No | 1,711.53 KiB | 281.81 KiB | 9.2% | 2.7% |
| Baseline + `@pkmn/dex`, `@pkmn/data`, `@pkmn/sets`, `@smogon/calc` (no `@pkmn/sim`) | No | 9,817.94 KiB | 1,184.95 KiB | 38.6% | 11.6% |
| Baseline + `@pkmn/dex`, `@pkmn/data`, `@pkmn/sets`, `@smogon/calc` (no `@pkmn/sim`) | Yes | 9,860.01 KiB | 1,191.65 KiB | 38.8% | 11.6% |
| Baseline + `@pkmn/sim` (`Dex`, `Teams`, `TeamValidator`) only | No | 10,546.85 KiB | 1,306.54 KiB | 42.5% | 12.8% |
| Baseline + `@pkmn/sim` (`Dex`, `Teams`, `TeamValidator`) only | Yes | 10,598.61 KiB | 1,313.79 KiB | 42.8% | 12.8% |
| Baseline + `@pkmn/sim` (`Battle`, `Dex`, `Teams`, `TeamValidator`), `@pkmn/data`, `@pkmn/sets`, `@smogon/calc` (no `@pkmn/dex`) | No | 11,749.74 KiB | 1,522.00 KiB | 49.5% | 14.9% |
| Full stack (`@pkmn/sim` + `@pkmn/dex` + `@pkmn/data` + `@pkmn/sets` + `@smogon/calc`) | No | 19,500.33 KiB | 2,348.28 KiB | 76.4% | 22.9% |
| Full stack (`@pkmn/sim` + `@pkmn/dex` + `@pkmn/data` + `@pkmn/sets` + `@smogon/calc`) | Yes | 19,554.83 KiB | 2,357.24 KiB | 76.7% | 23.0% |

All spike builds referenced the imported APIs inside a route handler so esbuild could not tree-shake them away.

## Node-Only Import Audit

Scanning the published ESM/CJS builds of the Pokémon packages and `@pkmn/sim`'s transitive dependencies (`@pkmn/streams`, `ts-chacha20`):

- **`@pkmn/sim` main entrypoint (`.`)**: **No** Node-only imports (`fs`, `path`, `child_process`, `os`, `http`, `https`, `crypto`, `zlib`, `process`, `Buffer`, `require`, `__dirname`, `__filename`).
- **`@pkmn/sim/tools` subpath**: Imports `fs` (`sim/tools/runner.mjs`) and writes to `process.stdout` (`sim/tools/exhaustive-runner.mjs`). Do **not** import `@pkmn/sim/tools` from `packages/server/src/`.
- **`@pkmn/dex`, `@pkmn/data`, `@pkmn/sets`, `@smogon/calc`, `@pkmn/streams`**: **No** Node-only imports in runtime builds.
- **`ts-chacha20`**: Only references `require('crypto')` inside its test file (`build/test/jschacha20.test.js`), not in runtime code.

## Recommendations for Phase 1–2

1. **Keep `compatibility_flags` unset** in `packages/server/wrangler.toml` for now. Re-evaluate only if a later HTTP/AI SDK requires Node built-ins (enabling `nodejs_compat` adds ~7–9 KiB gzip).
2. **Avoid bundling both `@pkmn/dex` and `@pkmn/sim` in `packages/server`:** Prefer reusing `@pkmn/sim`'s `Dex` instance when `@pkmn/sim` is imported (saving ~826 KiB gzipped / ~7.8 MiB raw), or keep `@pkmn/dex` strictly in browser/shared contexts that do not import `@pkmn/sim`.
3. **Never import `@pkmn/sim/tools`** inside runtime-agnostic server modules.
4. **Watch the Free-tier 3 MiB ceiling:** At 1,522 KiB gzipped (deduped) or 2,348 KiB gzipped (both dex packages), leave budget for Phase 2 providers, HTML/markdown parsing, and LLM client code. Run `npm run check:worker` whenever adding heavy dependencies to `packages/shared` or `packages/server`.
5. **Runtime caveat:** This spike verified static bundling (`wrangler deploy --dry-run`) and audited published runtime source files for Node-only APIs. In Phase 1.2+, add a Miniflare/`workerd` smoke test once damage calc and legality endpoints are wired up to verify cold-start CPU time and memory behavior on Workers.

## Champions Format IDs Note

`@pkmn/sim@0.11.3` does not yet include `gen9championsvgc2026regm*` format definitions in `Dex.formats.all()` (it currently stops at Gen 9 VGC 2025 Reg I). `packages/shared` exposes the regulation metadata (`m-a`, `m-b`, `m-c`, `m-d`) with `gen9championsvgc2026regma`–`regmd` matching the existing repository convention; Phase 1.2+ legality/format logic should construct or layer Champions rulesets explicitly rather than assuming `Dex.formats.get("gen9championsvgc2026regmd")` exists.
