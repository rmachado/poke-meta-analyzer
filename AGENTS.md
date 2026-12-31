# Engineering Rules — Poke Meta Analyzer

Read this file before coding or reviewing any PR in this repository.

## 1. Architecture & Target Stack

The project is migrating to a **TypeScript npm workspaces monorepo** backed by **Hono** and official Pokémon Showdown / Smogon libraries:

- `packages/shared` (`@poke-meta-analyzer/shared`) — Zod + TypeScript domain models, Champions format registry, native Stat Points (SP) math, `@pkmn/dex` / `@pkmn/data` facade, `@pkmn/sets` paste parser/renderer, `@smogon/calc` stat/speed/damage engine, deterministic playstyle detector, and Markdown renderer. Must stay **browser- and Cloudflare-Workers-compatible**.
- `packages/server` (`@poke-meta-analyzer/server`) — Hono HTTP API (`src/app.ts` runtime-agnostic core, `src/worker.ts` Cloudflare Workers entrypoint, `src/node.ts` local `@hono/node-server` dev server on port `8145`), `@pkmn/sim` authoritative team validator, metagame providers (Smogon Usage Stats, LabMaus, Pikalytics, Pokepaste), and deterministic analysis/evaluation engines.
- `packages/web` (`@poke-meta-analyzer/web`) — React + TypeScript + Tailwind + Vite UI (migrated from `frontend/` in Phase 3.1).

### Migration invariants
- **Do NOT delete or modify legacy `backend/`** until Issue `#10` (`[Phase 2.4]`) verifies full non-AI parity and retires it cleanly.
- **Do NOT move `frontend/` into `packages/web`** until Issue `#11` (`[Phase 3.1]`).
- **Defer AI features** (`packages/server/src/llm/`, `/api/ai/*`, AI UI tabs) until Phase 4 (`#15`–`#17`).

## 2. Cloudflare Workers Compatibility

`packages/server/src/app.ts` and everything it imports (including `packages/shared`) must run cleanly on Cloudflare Workers:
- Use Web Standards APIs only (`fetch`, `Request`, `Response`, `URL`, `crypto`, `ReadableStream`, `caches`).
- **Never** import Node-only built-ins (`fs`, `path`, `child_process`, `os`, `http`, `node:*`) inside `packages/shared` or `packages/server/src/app.ts` / routes / providers / engine. Node-only glue belongs exclusively in `packages/server/src/node.ts`.
- Keep outbound subrequests bounded (concurrency limit <= 6) and use standard TLS verification (never disable certificate validation).
- Whenever changing `packages/shared/**` or `packages/server/**`, verify `npm run check:worker` passes cleanly.

## 3. Pokémon Champions Domain Invariants

Never re-introduce legacy SV-era workarounds:
- **Native Stat Points (SP)**: Champions uses `0–32` SP per stat, `<= 66` SP total, fixed Level 50, and default 31 IVs. Never silently scale SPs with lossy `ev * 32 / 252` math on export; paste parse → render must be lossless.
- **Official Data Only**: Source species, forms, Megas, Mega Stones, abilities, items, and learnsets from `@pkmn/dex`, `@pkmn/data`, `@pkmn/sim`, and `@smogon/calc`. Never add hardcoded Mega Stone arrays, HTML scrapers, or `/ite$/` regexes (remember: `Eviolite` ends in `-ite` and is NOT a Mega Stone!).
- **Safe ID Normalization**: Use `toID` from `@pkmn/dex`. Never strip substrings like `"mega"` or trailing `"xy"` (which corrupt `Meganium`, `Yanmega`, `Snorlax`, `Steelix`, `Clefairy`, `Comfey`, `Delphox`, `Toxtricity`) or use substring matching (`mew` vs `mewtwo`).
- **Regional Form Isolation**: Appliance forms (`Rotom-Wash`) inherit base moves; regional forms (`Ninetales-Alola`, `Arcanine-Hisui`) must **never** inherit non-regional base learnsets.
- **Active Mechanics Only**: Damage and speed calcs must inspect `pokemon.ability` (never every possible ability of the species), apply single `1.5×` Choice/Crit multipliers, use exact Pokémon stat-stage ratios `(2 + s) / 2` and `2 / (2 - s)`, and invert speed comparisons under Trick Room.
- **Default Regulation**: Regulation `M-D` (`gen9championsvgc2026regmd`), with `M-A`–`M-D` driven declaratively from the format registry.

## 4. Coding, Testing & Security Standards

- Strict TypeScript (`strict: true`); validate all external HTTP inputs with `zod`.
- **Offline, deterministic tests**: All Vitest tests must run without live network calls (mock `fetch` with realistic fixtures). Never require manual data-bootstrap scripts before `npm test` passes.
- **Security**:
  - Never commit secrets, `.env` files, or API keys.
  - Validate remote URLs in `/api/providers/fetch-paste` against an explicit host allowlist (`pokepast.es`, `pokepaste.es`, `gist.githubusercontent.com`, `pastebin.com`) to prevent SSRF.
  - Never execute downloaded remote JS or shell out to ad-hoc temp files.

## 5. Reviewer Blocking Checklist

Flag as **REQUEST_CHANGES** if any of the following occur:
1. Missing or failing acceptance criteria or tests specified in the linked GitHub issue.
2. Node-only imports (`fs`, `child_process`, etc.) leaked into `packages/shared` or `packages/server/src/app.ts` / routes / providers / engine, or `npm run check:worker` fails.
3. Any Champions invariant violation: EV-scaling round-trip corruption, hardcoded Mega Stone lists, `/ite$/` checks catching `Eviolite`, regional learnset contamination, active-ability vs species-ability bugs, or broken Trick Room speed ordering.
4. Tests that depend on live internet access or mutate shared global state across test cases.
5. Security regressions (SSRF on paste fetch, disabled TLS verification, leaked secrets).
6. Premature edits/deletion of `backend/` (before `#10`) or `frontend/` (before `#11`), or unrequested scope creep across phases.
