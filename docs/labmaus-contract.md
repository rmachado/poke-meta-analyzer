# LabMaus API Contract Verification

Last reviewed: 2026-12-31 (Issue #29)

## Verification status and limits

- **Live reachability**: `https://labmaus.net` failed DNS resolution in the validation environment (`curl: (6) Could not resolve host: labmaus.net`). No live HTTP probe could be executed here.
- **Accessible upstream consumer evidence**: Contract details below were verified against the public integration notes and production fetcher maintained in `Pocolip/vs-recorder`:
  - [`labmaus-integration-exploration.md`](https://github.com/Pocolip/vs-recorder/blob/develop/labmaus-integration-exploration.md) (probed 2026-05-19)
  - [`scripts/generate-tournament-teams.js`](https://github.com/Pocolip/vs-recorder/blob/develop/scripts/generate-tournament-teams.js) (commit history 2026-05-24 through 2026-11-07)
  - [`scripts/tournament-teams/labmaus.js`](https://github.com/Pocolip/vs-recorder/blob/develop/scripts/tournament-teams/labmaus.js) (updated 2026-11-07)
- **Caveats**:
  - **Regulation M-D**: Began 2026-12-02; `"Regulation Set M-D"` follows the verified `"Regulation Set <Code>"` pattern used for M-A, M-B, and M-C, and should be confirmed against live `/api/all_vgc_regulations` once reachable (LabMaus only lists a regulation after tournaments are tagged with it).
  - **`/api/pokemon_details`**: Confirmed as an endpoint path in the LabMaus SPA bundle endpoint list, but its exact query parameters and response schema could not be independently re-verified from public maintainer docs.

## Endpoints

### `GET https://labmaus.net/api/top_teams`

- **Query parameters**:
  - `regulation`: Exact string from `/api/all_vgc_regulations` (e.g. `Regulation Set M-A`, `Regulation Set M-B`, `Regulation Set M-C`, `Regulation Set M-D`).
  - `date_range` (optional): Inclusive ISO date window formatted as `YYYY-MM-DD to YYYY-MM-DD`.
  - `language`: `en`.
- **Authentication**: Requires `Authorization: Bearer <token>`. Missing or invalid tokens return HTTP `403`.
  - No credential is committed or hardcoded in this repository.
  - Configure `LABMAUS_API_TOKEN` via server environment variables (`packages/server/src/node.ts`) or Cloudflare Workers secrets (`wrangler secret put LABMAUS_API_TOKEN`).
  - The `Authorization` header is sent only to `labmaus.net/api/*`, never to `pokepast.es` or other paste hosts.
- **Response shape**: Non-empty JSON array of unique composition buckets (`composition` in `{4, 5, 6}`):
  - `composition`: `4 | 5 | 6`
  - `teams`: array of cluster objects (`pokemon`, `pokemon_names`, `wins`, `losses`, optional `score`, `teams`)
  - Each inner team entry: `team_url` (required string or null, `pokepast.es` links), `name`, `record`, `placement` (non-negative int or null), `score`, `pokemon`, `pokemon_base_ids`, `pokemon_names`, `tournament_division`, `tournament_id`, `tournament_name`. Responses where variants omit `team_url` or where no composition-6 variant has a usable `team_url` are rejected with `UpstreamContractError` (`502 UPSTREAM_CONTRACT_ERROR`).
- **Observed payload size / latency** (from `vs-recorder` May 2026 probe):
  - 1-month window ≈ 2.25 MB (~1.2 s warm); 1-week window ≈ 0.63 MB (~0.75 s warm).
  - Cached for 15 minutes (`LABMAUS_TEAMS_TTL_SECONDS`).

### `GET https://labmaus.net/api/all_vgc_regulations`

- **Authentication**: Requires the same `Authorization: Bearer <token>` header.
- **Usage in server**: Cached for 6 hours (`LABMAUS_REGULATIONS_TTL_SECONDS`). Checked **before** fetching or accepting data from `/api/top_teams` or `/api/pokemon_details` so unsupported or substituted regulations fail explicitly with HTTP `404` (`DATA_UNAVAILABLE`, `details.reason = "unsupported_regulation"`, `details.availableRegulations`) instead of accepting cross-regulation data or returning an unexplained empty team list.

### `GET https://labmaus.net/api/pokemon_details`

- **Authentication**: Requires `Authorization: Bearer <token>`.
- **Validation**: Validated via Zod to require at least one recognized section (`usage`, `abilities`, `items`, `moves`, `teammates`); unexpected shapes throw `UpstreamContractError` (`502 UPSTREAM_CONTRACT_ERROR`). Cached for 1 hour (`LABMAUS_USAGE_TTL_SECONDS`).
- **Caveat**: Exact query parameters (`pokemon_id`, `language`, `regulation`) and response shape should be re-verified once live `labmaus.net` access is available.

## Regulation mapping

Derived from the Format Registry via `toLabMausRegulationParam(regulationId)`:

| Registry ID | Registry Name | LabMaus `regulation` param | Evidence |
|-------------|---------------|----------------------------|----------|
| `m-a` | `Regulation M-A` | `Regulation Set M-A` | Confirmed (`vs-recorder`, 2026-05-19) |
| `m-b` | `Regulation M-B` | `Regulation Set M-B` | Confirmed (`vs-recorder`, 2026-06-29) |
| `m-c` | `Regulation M-C` | `Regulation Set M-C` | Confirmed (`vs-recorder`, 2026-09-15 / 2026-10-28) |
| `m-d` | `Regulation M-D` | `Regulation Set M-D` | Derived from registry pattern; verify live when reachable |

The provider **never** falls back to another regulation or to `"Custom format"`, and retains the legal-roster safety filter (`getLegalSpeciesIdSet` / `isTeamLegalForSpeciesSet`).

## API error mapping

| Failure | Error class | HTTP | `code` |
|---------|-------------|------|--------|
| Missing `LABMAUS_API_TOKEN` | `UpstreamAuthError` (`missing_credentials`) | `503` | `PROVIDER_AUTH_REQUIRED` |
| Upstream HTTP `401` / `403` | `UpstreamAuthError` (`rejected_credentials`) | `502` | `PROVIDER_AUTH_FAILED` |
| Changed/malformed JSON schema | `UpstreamContractError` | `502` | `UPSTREAM_CONTRACT_ERROR` |
| Unsupported regulation / 404 | `UpstreamDataUnavailableError` | `404` | `DATA_UNAVAILABLE` |
| Other upstream / all-paste fetch failure | `UpstreamError` | `502` | `UPSTREAM_ERROR` |

`GET /api/providers` surfaces `authRequired: true` and `configured: boolean` (plus `statusMessage` when unconfigured) without exposing any credential value.
