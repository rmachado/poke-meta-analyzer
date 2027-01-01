# Poke Meta Analyzer

Deterministic **Pokémon Champions VGC** meta analyzer, legality validator, and damage/speed calculator. Inspect tournament teams and usage stats, parse and export lossless Stat Point (SP) pokepastes, validate teams with `@pkmn/sim`, compute threat models and counter matrices, and evaluate teams with Markdown reports.

Built for **Pokémon Champions** (doubles, Level 50, fixed 31 IVs by default, native `0–32` SP per stat / `<= 66` SP total, Megas, no Tera). The default regulation is **Regulation M-D** (`gen9championsvgc2026regmd`), with `M-A`–`M-D` defined declaratively in the format registry.

## Architecture

TypeScript npm workspaces monorepo backed by **Hono** and official Pokémon Showdown / Smogon libraries (`@pkmn/dex`, `@pkmn/data`, `@pkmn/sets`, `@pkmn/sim`, `@smogon/calc`). No Python setup, data-bootstrap scripts, or external scrapers are required.

```
packages/
  shared/   (@poke-meta-analyzer/shared)
            Zod + TypeScript domain models, Champions format registry,
            native SP math, @pkmn/dex & @pkmn/data facade, @pkmn/sets
            parser/renderer, @smogon/calc stat/speed/damage engine,
            playstyle detector, and Markdown report renderer.
            Browser- and Cloudflare-Workers-compatible.

  server/   (@poke-meta-analyzer/server)
            Hono HTTP API (src/app.ts runtime-agnostic core,
            src/worker.ts Cloudflare Workers entrypoint,
            src/node.ts local Node dev server on :8145),
            @pkmn/sim team validator, metagame providers
            (Smogon, LabMaus, Pikalytics, Pokepaste), and
            deterministic analysis/evaluation engines.

  web/      (planned in Phase 3.1)
            Target home for the React + TypeScript + Tailwind + Vite UI
            currently living in frontend/.

docs/
  workers-compatibility.md      Cloudflare Workers bundle & import audit
  vgc_teambuilding_playbook.md  VGC teambuilding playbook preserved for Phase 4
```

> **Migration status:** The legacy Python `backend/` has been retired. The existing React + Vite app remains in `frontend/` until it moves into `packages/web` (Phase 3.1). AI team-building and refinement endpoints are deferred to Phase 4 (using `docs/vgc_teambuilding_playbook.md`).

## Getting started

### Prerequisites

- Node.js 20+ and npm (workspaces)

### Install

```bash
npm ci
```

### Run the API server (local Node dev server)

Starts the Hono server on `http://127.0.0.1:8145` with watch mode:

```bash
npm run dev:server
```

Optional environment variables (configured on Node via env vars or on Cloudflare Workers via `packages/server/wrangler.toml`):

| Variable | Default | Purpose |
|----------|---------|---------|
| `PORT` | `8145` | HTTP port for `packages/server/src/node.ts` |
| `DEFAULT_REGULATION` | `m-d` | Active default Champions regulation (`m-a`–`m-d`) |
| `CORS_ORIGINS` | `http://localhost:5173` | Comma-separated allowed CORS origins |
| `LABMAUS_API_TOKEN` | *(unset)* | Optional Bearer token for LabMaus API calls (configure as a Cloudflare Worker secret via `wrangler secret put LABMAUS_API_TOKEN`, never commit). See [docs/labmaus-contract.md](docs/labmaus-contract.md). |

### Legacy frontend (incompatible until #11)

The existing React + Vite UI in `frontend/` still targets the retired Python API and is **not compatible** with `packages/server`:

- `POST /api/build` and `POST /api/refine/chat` return `404` (AI endpoints are deferred to Phase 4).
- `POST /api/providers/fetch-paste` sends `{ raw: url }` instead of `{ url }`, returning `422` (`frontend/src/api.ts`).

It is left untouched until Issue `#11` (Phase 3.1) migrates it into `packages/web`. If you want to start it strictly for legacy UI inspection (keeping your shell at the repository root for subsequent commands):

```bash
npm --prefix frontend install
npm --prefix frontend run dev   # http://localhost:5173
```

## Checks & Tests

All Vitest tests run **offline and deterministically** (no live network calls or bootstrap scripts required):

```bash
npm run typecheck      # TypeScript checks across all workspaces
npm test               # Run Vitest unit & route tests
npm run check:worker   # Dry-run Cloudflare Workers bundle (outputs to dist-worker)
```

Run the full verification suite in one command:

```bash
npm run typecheck && npm test && npm run check:worker
```

## Cloudflare Workers deployment

`packages/server/src/app.ts` and `packages/shared` use Web Standards APIs only and require no `nodejs_compat` flag.

1. Verify the bundle locally:
   ```bash
   npm run check:worker
   ```
2. Deploy with Wrangler from `packages/server`:
   ```bash
   cd packages/server
   npx wrangler deploy
   ```

See [docs/workers-compatibility.md](docs/workers-compatibility.md) for measured bundle sizes and the Node-only import audit.

## API Reference

POST endpoints accept JSON request bodies, GET endpoints use query parameters, and all endpoints return JSON. Validation failures return `422` (`VALIDATION_ERROR`), invalid JSON returns `400` (`BAD_REQUEST`), disallowed remote paste URLs return `400` (`INVALID_PASTE_URL`), missing provider credentials return `503` (`PROVIDER_AUTH_REQUIRED`), and upstream provider errors return `404` (`DATA_UNAVAILABLE`) or `502` (`PROVIDER_AUTH_FAILED`, `UPSTREAM_CONTRACT_ERROR`, `UPSTREAM_ERROR`).

| Method & Path | Purpose |
|---------------|---------|
| `GET /api/health` | Health check returning `healthy`, `runtime`, and `defaultRegulation`. |
| `GET /api/regulations` | List Champions regulations (`m-a`–`m-d`) with rules and active flag. |
| `GET /api/providers` | List registered meta providers (`smogon`, `labmaus`, `pikalytics`, `pokepaste`), default regulation, and regulations. |
| `POST /api/providers/teams` | Fetch teams from a provider and/or combine inline `teams`, `teamUrls`, and `pastes`. |
| `GET /api/providers/usage` | Fetch usage stats (`?provider=smogon\|pikalytics&regulationId=m-d&elo=1500&species=...`). |
| `POST /api/providers/fetch-paste` | Fetch and parse a remote paste URL restricted to the host allowlist (`pokepast.es`, `pokepaste.es`, `gist.githubusercontent.com`, `pastebin.com`). |
| `POST /api/paste/parse` | Parse pokepaste text into a native Champions SP `Team` (`spreadMode`: `auto` \| `sp` \| `ev`). |
| `POST /api/paste/render` | Render a `Team` back into lossless, Showdown-compatible pokepaste text. |
| `POST /api/validate` | Authoritatively validate a `team` or `pokepaste` via `@pkmn/sim` (`allowIncomplete` optional). |
| `POST /api/calc/stats` | Compute raw and effective Level-50 Champions SP stats (`rawStats`, `effectiveStats`, `notes`). |
| `POST /api/calc/damage` | Compute damage rolls, percentages, effectiveness, KO chance, and description via `@smogon/calc`. |
| `POST /api/calc/speed` | Compare effective Speed against opponents, honoring active abilities, stat stages, Tailwind, and Trick Room. |
| `POST /api/analyze` | Build a deterministic `threatModel` and `counterMatrix` from teams, pastes, URLs, or usage stats. |
| `POST /api/evaluate` | Evaluate a `team` against a `threatModel` and return structured matchups plus rendered `markdown`. |

### Quick smoke check

With `npm run dev:server` running on `:8145`:

```bash
curl http://127.0.0.1:8145/api/health
curl http://127.0.0.1:8145/api/regulations
curl http://127.0.0.1:8145/api/providers
```

## Adding a regulation

Add a single entry to `RAW_REGULATION_REGISTRY` in `packages/shared/src/formats/registry.ts` (format IDs, optional `modId`, date window, rules, and optional roster/bans). `RegulationId`, `REGULATION_IDS`, `RegulationIdSchema`, and `CHAMPIONS_REGULATIONS` are derived automatically. Note that `@pkmn/mods@0.11.3` currently ships `champions` (Reg M-C/M-D) and `championsregmb` (Reg M-B), so regulations without a bundled mod omit `modId`.
