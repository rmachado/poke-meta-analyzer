import {
  getRegulation,
  getSpecies as defaultGetSpecies,
  normalizeId,
  parsePokepaste,
  type DexFacade,
  type RegulationId,
  type Team,
} from "@poke-meta-analyzer/shared";
import { z } from "zod";
import {
  LABMAUS_REGULATIONS_TTL_SECONDS,
  LABMAUS_TEAMS_TTL_SECONDS,
  LABMAUS_USAGE_TTL_SECONDS,
  PASTE_TTL_SECONDS,
  cachedJson,
  cachedText,
  createDefaultCacheStore,
  type CacheStore,
} from "./cache.js";
import {
  DEFAULT_MAX_CONCURRENCY,
  UpstreamAuthError,
  UpstreamContractError,
  UpstreamDataUnavailableError,
  UpstreamError,
  fetchJson,
  fetchValidatedPaste,
  mapWithConcurrency,
  type FetchLike,
} from "./http.js";
import {
  clampPercent,
  getLegalSpeciesIdSet,
  isTeamLegalForSpeciesSet,
  round2,
  sortAndLimitRecord,
  stableTeamId,
  type GetUsageOptions,
  type ListTopTeamsOptions,
  type MetaProvider,
  type ProviderDeps,
  type UsageProfile,
} from "./base.js";

/**
 * LabMaus API integration.
 *
 * Contract evidence (see `docs/labmaus-contract.md` for full details):
 * - External integration notes (`Pocolip/vs-recorder`, May–Nov 2026) document:
 *   - `GET /api/top_teams?regulation=...&date_range=...&language=en`
 *   - `GET /api/all_vgc_regulations`
 *   - `Authorization: Bearer <token>` required (missing/invalid returns HTTP 403).
 *   - Exact regulation strings use `"Regulation Set <Code>"` (e.g. `"Regulation Set M-A"`,
 *     `"Regulation Set M-B"`, `"Regulation Set M-C"`). `"Regulation Set M-D"` follows the
 *     same pattern derived from the Format Registry.
 * - Live probing of `labmaus.net` was blocked by DNS resolution in the validation environment;
 *   `/api/pokemon_details` query params and schema remain unverified against live responses.
 * - No credential is ever hardcoded or committed; configure `LABMAUS_API_TOKEN` via server
 *   env vars or Cloudflare Workers secrets.
 */

export const LABMAUS_API_BASE = "https://labmaus.net/api";
export const LABMAUS_API_TOKEN_ENV_VAR = "LABMAUS_API_TOKEN";

const LABMAUS_ORIGIN_HEADERS: HeadersInit = {
  Origin: "https://labmaus.net",
  Referer: "https://labmaus.net/",
  Accept: "application/json",
};

const LabMausVariantSchema = z.object({
  team_url: z.string().nullable(),
  name: z.string().nullable().optional(),
  record: z.string().nullable().optional(),
  placement: z.number().int().nonnegative().nullable().optional(),
  score: z.number().finite().nullable().optional(),
  pokemon: z.array(z.string()).optional(),
  pokemon_base_ids: z.array(z.string()).optional(),
  pokemon_names: z.array(z.string()).optional(),
  tournament_division: z.string().nullable().optional(),
  tournament_id: z.union([z.number(), z.string()]).nullable().optional(),
  tournament_name: z.string().nullable().optional(),
});

const LabMausGroupSchema = z.object({
  score: z.number().finite().nullable().optional(),
  wins: z.number().int().nonnegative().nullable().optional(),
  losses: z.number().int().nonnegative().nullable().optional(),
  pokemon: z.array(z.string()).optional(),
  pokemon_names: z.array(z.string()).optional(),
  teams: z.array(LabMausVariantSchema),
});

const LabMausCompositionSchema = z.object({
  composition: z.union([z.literal(4), z.literal(5), z.literal(6)]),
  teams: z.array(LabMausGroupSchema),
});

const LabMausTopTeamsSchema = z.array(LabMausCompositionSchema);

const LabMausGraphNodeSchema = z.object({
  name: z.string().nullable().optional(),
  usage: z
    .union([
      z.number().finite(),
      z.string(),
      z.array(z.object({ usage: z.union([z.number().finite(), z.string()]).optional() })),
    ])
    .nullable()
    .optional(),
});

const LabMausFreqSectionSchema = z.object({
  graph_data: z.array(LabMausGraphNodeSchema).optional(),
});

const LabMausPokemonDetailsSchema = z
  .object({
    usage: z.array(LabMausGraphNodeSchema).optional(),
    abilities: LabMausFreqSectionSchema.optional(),
    items: LabMausFreqSectionSchema.optional(),
    moves: LabMausFreqSectionSchema.optional(),
    teammates: LabMausFreqSectionSchema.optional(),
  })
  .refine(
    (val) =>
      val.usage !== undefined ||
      val.abilities !== undefined ||
      val.items !== undefined ||
      val.moves !== undefined ||
      val.teammates !== undefined,
    {
      message: "Expected at least one of usage, abilities, items, moves, or teammates.",
    },
  );

const LabMausRegulationObjectSchema = z.object({
  name: z.string().optional(),
  regulation: z.string().optional(),
  value: z.string().optional(),
  label: z.string().optional(),
});

const LabMausRegulationEntrySchema = z.union([z.string(), LabMausRegulationObjectSchema]);

const LabMausRegulationCatalogSchema = z.union([
  z.array(LabMausRegulationEntrySchema),
  z.object({ regulations: z.array(LabMausRegulationEntrySchema) }),
  z.object({ data: z.array(LabMausRegulationEntrySchema) }),
]);

export type LabMausVariant = z.infer<typeof LabMausVariantSchema>;
export type LabMausGroup = z.infer<typeof LabMausGroupSchema>;
export type LabMausComposition = z.infer<typeof LabMausCompositionSchema>;
export type LabMausGraphNode = z.infer<typeof LabMausGraphNodeSchema>;
export type LabMausPokemonDetails = z.infer<typeof LabMausPokemonDetailsSchema>;

export interface LabMausProviderDeps extends ProviderDeps {
  apiToken?: string;
}

/**
 * Derive LabMaus's exact `regulation` query string value from the Format Registry.
 * Matches LabMaus's `"Regulation Set <Code>"` format (e.g. `"Regulation Set M-D"`).
 */
export function toLabMausRegulationParam(regulationId: RegulationId): string {
  const reg = getRegulation(regulationId);
  if (reg.name.startsWith("Regulation Set ")) {
    return reg.name;
  }
  return reg.name.replace(/^Regulation\s+/, "Regulation Set ");
}

function summarizeZodError(error: z.ZodError): string {
  const first = error.issues[0];
  if (!first) return "invalid structure";
  const path = first.path.length > 0 ? first.path.join(".") : "$";
  return `${path}: ${first.message}`;
}

/**
 * Validate and normalize the `/api/top_teams` payload.
 * Rejects schema drift (wrapped objects, missing/invalid compositions, duplicates,
 * wrong field types) with `UpstreamContractError` instead of returning empty data.
 */
export function parseLabMausTopTeams(
  raw: unknown,
  url = `${LABMAUS_API_BASE}/top_teams`,
): LabMausComposition[] {
  const parsed = LabMausTopTeamsSchema.safeParse(raw);
  if (!parsed.success) {
    throw new UpstreamContractError(
      `Unexpected LabMaus top_teams response format (${summarizeZodError(parsed.error)}).`,
      { provider: "labmaus", url, status: 200 },
    );
  }

  const seenCompositions = new Set<number>();
  let totalVariants = 0;
  let usableVariants = 0;
  let comp6Variants = 0;
  let comp6UsableVariants = 0;
  for (const bucket of parsed.data) {
    if (seenCompositions.has(bucket.composition)) {
      throw new UpstreamContractError(
        `Unexpected LabMaus top_teams response format (duplicate composition bucket ${bucket.composition}).`,
        { provider: "labmaus", url, status: 200 },
      );
    }
    seenCompositions.add(bucket.composition);
    for (const group of bucket.teams) {
      for (const variant of group.teams) {
        totalVariants++;
        const hasUrl = typeof variant.team_url === "string" && variant.team_url.trim().length > 0;
        if (hasUrl) usableVariants++;
        if (bucket.composition === 6) {
          comp6Variants++;
          if (hasUrl) comp6UsableVariants++;
        }
      }
    }
  }

  if (totalVariants > 0 && usableVariants === 0) {
    throw new UpstreamContractError(
      "Unexpected LabMaus top_teams response format (no variant entries contain a usable team_url).",
      { provider: "labmaus", url, status: 200 },
    );
  }
  if (comp6Variants > 0 && comp6UsableVariants === 0) {
    throw new UpstreamContractError(
      "Unexpected LabMaus top_teams response format (no composition 6 variant contains a usable team_url).",
      { provider: "labmaus", url, status: 200 },
    );
  }

  return parsed.data;
}

/**
 * Validate and normalize the `/api/all_vgc_regulations` catalog payload.
 */
export function parseLabMausRegulationCatalog(
  raw: unknown,
  url = `${LABMAUS_API_BASE}/all_vgc_regulations`,
): string[] {
  const parsed = LabMausRegulationCatalogSchema.safeParse(raw);
  if (!parsed.success) {
    throw new UpstreamContractError(
      `Unexpected LabMaus all_vgc_regulations response format (${summarizeZodError(parsed.error)}).`,
      { provider: "labmaus", url, status: 200 },
    );
  }

  const entries = Array.isArray(parsed.data)
    ? parsed.data
    : "regulations" in parsed.data
      ? parsed.data.regulations
      : parsed.data.data;

  const out: string[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    const value =
      typeof entry === "string"
        ? entry.trim()
        : (entry.regulation ?? entry.name ?? entry.value ?? entry.label ?? "").trim();
    if (!value) {
      throw new UpstreamContractError(
        "Unexpected LabMaus all_vgc_regulations response format (empty regulation identifier).",
        { provider: "labmaus", url, status: 200 },
      );
    }
    if (!seen.has(value)) {
      seen.add(value);
      out.push(value);
    }
  }

  return out;
}

/**
 * Validate the `/api/pokemon_details` payload.
 */
export function parseLabMausPokemonDetails(
  raw: unknown,
  url = `${LABMAUS_API_BASE}/pokemon_details`,
): LabMausPokemonDetails {
  const parsed = LabMausPokemonDetailsSchema.safeParse(raw);
  if (!parsed.success) {
    throw new UpstreamContractError(
      `Unexpected LabMaus pokemon_details response format (${summarizeZodError(parsed.error)}).`,
      { provider: "labmaus", url, status: 200 },
    );
  }
  return parsed.data;
}

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number.parseFloat(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function latestUsage(series: readonly LabMausGraphNode[] | undefined): number {
  const values: number[] = [];
  for (const node of series ?? []) {
    const u = node?.usage;
    const direct = asNumber(u);
    if (direct !== null) {
      values.push(direct);
    } else if (Array.isArray(u)) {
      for (const item of u) {
        const nested = asNumber(item?.usage);
        if (nested !== null) values.push(nested);
      }
    }
  }
  if (values.length === 0) return 0;
  return round2(values.reduce((acc, v) => acc + v, 0) / values.length);
}

function parseFreqSection(
  section: { graph_data?: LabMausGraphNode[] } | undefined,
  top = 8,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const node of section?.graph_data ?? []) {
    const name = node?.name?.trim();
    if (!name || name in out) continue;
    out[name] = clampPercent(latestUsage([node]));
  }
  return sortAndLimitRecord(out, top);
}

type PasteFetchResult =
  | { status: "ok"; team: Team }
  | { status: "filtered" }
  | { status: "error"; message: string; httpStatus?: number };

export class LabMausProvider implements MetaProvider {
  readonly id = "labmaus" as const;
  readonly name = "LabMaus (live tournament stats)";
  readonly supportsTeams = true;
  readonly supportsUsage = true;

  private readonly cache: CacheStore;
  private readonly fetchImpl?: FetchLike;
  private readonly timeoutMs?: number;
  private readonly dexFacade?: DexFacade;
  private readonly apiToken?: string;

  constructor(deps?: LabMausProviderDeps) {
    this.cache = deps?.cache ?? createDefaultCacheStore();
    this.fetchImpl = deps?.fetchImpl;
    this.timeoutMs = deps?.timeoutMs;
    this.dexFacade = deps?.dexFacade;
    const rawToken = deps?.apiToken ?? deps?.labmausApiToken;
    const trimmed = rawToken?.trim();
    this.apiToken = trimmed ? trimmed : undefined;
  }

  isConfigured(authTokenOverride?: string): boolean {
    return Boolean((authTokenOverride ?? this.apiToken ?? "").trim());
  }

  private resolveApiToken(override: string | undefined, url: string): string {
    const token = (override ?? this.apiToken ?? "").trim();
    if (!token) {
      throw new UpstreamAuthError(
        `LabMaus API authentication is required, but ${LABMAUS_API_TOKEN_ENV_VAR} is not configured. ` +
          `Set ${LABMAUS_API_TOKEN_ENV_VAR} in the server environment or Cloudflare Worker secrets to use the LabMaus provider.`,
        {
          provider: this.id,
          reason: "missing_credentials",
          envVar: LABMAUS_API_TOKEN_ENV_VAR,
          url,
        },
      );
    }
    return token;
  }

  private buildAuthHeaders(token: string): HeadersInit {
    return {
      ...LABMAUS_ORIGIN_HEADERS,
      Authorization: `Bearer ${token}`,
    };
  }

  private async fetchLabMausJson(
    url: string,
    token: string,
    contextLabel: string,
  ): Promise<{ notFound: true } | { notFound: false; data: unknown }> {
    const res = await fetchJson<unknown>(url, {
      fetchImpl: this.fetchImpl,
      timeoutMs: this.timeoutMs,
      headers: this.buildAuthHeaders(token),
    });

    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        throw new UpstreamAuthError(
          `LabMaus rejected the configured ${LABMAUS_API_TOKEN_ENV_VAR} (HTTP ${res.status}). ` +
            `Verify or rotate the credential and retry.`,
          {
            provider: this.id,
            reason: "rejected_credentials",
            envVar: LABMAUS_API_TOKEN_ENV_VAR,
            url,
            status: res.status,
          },
        );
      }
      if (res.status === 404) {
        return { notFound: true };
      }
      throw new UpstreamError(
        `Failed to fetch LabMaus ${contextLabel} (HTTP ${res.status}).`,
        { url, status: res.status },
      );
    }

    return { notFound: false, data: res.data };
  }

  async listSupportedRegulations(authTokenOverride?: string): Promise<string[]> {
    const url = `${LABMAUS_API_BASE}/all_vgc_regulations`;
    const token = this.resolveApiToken(authTokenOverride, url);

    return cachedJson<string[]>(
      this.cache,
      "labmaus:regulations",
      LABMAUS_REGULATIONS_TTL_SECONDS,
      async () => {
        const res = await this.fetchLabMausJson(url, token, "regulation catalog");
        if (res.notFound) {
          throw new UpstreamDataUnavailableError(
            "LabMaus regulation catalog (/api/all_vgc_regulations) returned HTTP 404.",
            {
              url,
              details: { provider: this.id, reason: "catalog_unavailable" },
            },
          );
        }
        return parseLabMausRegulationCatalog(res.data, url);
      },
    );
  }

  private async verifyRegulationSupported(
    regulationParam: string,
    token: string,
    requestUrl: string,
  ): Promise<void> {
    const availableRegulations = await this.listSupportedRegulations(token);
    if (!availableRegulations.includes(regulationParam)) {
      throw new UpstreamDataUnavailableError(
        `LabMaus does not list "${regulationParam}" in /api/all_vgc_regulations. ` +
          `Refusing to accept or fall back to another regulation.`,
        {
          url: requestUrl,
          details: {
            provider: this.id,
            reason: "unsupported_regulation",
            requestedRegulation: regulationParam,
            availableRegulations,
          },
        },
      );
    }
  }

  private async fetchTeamFromPaste(
    url: string,
    meta: LabMausVariant,
    regulationId: RegulationId,
    legalIds: Set<string> | null,
  ): Promise<PasteFetchResult> {
    try {
      const pasteText = await cachedText(
        this.cache,
        `paste:${url}`,
        PASTE_TTL_SECONDS,
        async () => {
          const fetched = await fetchValidatedPaste(url, {
            fetchImpl: this.fetchImpl,
            timeoutMs: this.timeoutMs,
          });
          return fetched.text;
        },
      );

      const parsed = parsePokepaste(pasteText, {
        regulationId,
        sourceProvider: this.id,
        sourceUrl: url,
        teamId: stableTeamId(`labmaus:${regulationId}`, url),
        dexFacade: this.dexFacade,
      });

      if (parsed.pokemon.length < 4) {
        return { status: "filtered" };
      }

      if (!isTeamLegalForSpeciesSet(parsed, legalIds)) {
        return { status: "filtered" };
      }

      const placement =
        typeof meta.placement === "number" &&
        Number.isInteger(meta.placement) &&
        meta.placement > 0
          ? meta.placement
          : undefined;

      const compositionSeed =
        url ||
        parsed.pokemon
          .map((p) => p.speciesId)
          .sort()
          .join(",");

      const record = meta.record?.trim();
      const name = meta.name?.trim();

      return {
        status: "ok",
        team: {
          ...parsed,
          id: stableTeamId(`labmaus:${regulationId}`, compositionSeed),
          name: name || parsed.name,
          sourceProvider: this.id,
          sourceUrl: url,
          ...(record ? { record } : {}),
          ...(placement !== undefined ? { placement } : {}),
        },
      };
    } catch (err) {
      return {
        status: "error",
        message: err instanceof Error ? err.message : String(err),
        ...(err instanceof UpstreamError && err.status !== undefined
          ? { httpStatus: err.status }
          : {}),
      };
    }
  }

  private extractCandidates(
    compositions: readonly LabMausComposition[],
  ): Array<{ groupScore: number; variant: LabMausVariant & { team_url: string } }> {
    const candidates: Array<{
      groupScore: number;
      variant: LabMausVariant & { team_url: string };
    }> = [];

    // Only full 6-mon compositions; pick the single best variant per group and
    // preserve aggregate group-score ordering.
    for (const comp of compositions) {
      if (comp.composition !== 6) {
        continue;
      }
      for (const group of comp.teams) {
        const variants = group.teams.filter(
          (item): item is LabMausVariant & { team_url: string } =>
            typeof item.team_url === "string" && item.team_url.trim().length > 0,
        );
        if (variants.length === 0) continue;
        variants.sort((a, b) => {
          const scoreDiff = (b.score ?? 0) - (a.score ?? 0);
          if (scoreDiff !== 0) return scoreDiff;
          return (b.record ?? "").localeCompare(a.record ?? "");
        });
        candidates.push({
          groupScore: group.score ?? 0,
          variant: variants[0]!,
        });
      }
    }

    candidates.sort((a, b) => b.groupScore - a.groupScore);
    return candidates;
  }

  async listTopTeams(opts: ListTopTeamsOptions): Promise<Team[]> {
    const limit = Math.max(1, Math.min(opts.limit ?? 30, 100));
    const regulationParam = toLabMausRegulationParam(opts.regulationId);
    const params = new URLSearchParams({
      language: "en",
      regulation: regulationParam,
    });
    const trimmedDateRange = opts.dateRange?.trim();
    if (trimmedDateRange) {
      params.set("date_range", trimmedDateRange);
    }

    const url = `${LABMAUS_API_BASE}/top_teams?${params.toString()}`;
    const token = this.resolveApiToken(opts.authToken, url);

    // Always verify membership in the cached upstream regulation catalog before
    // fetching or accepting candidates so an unverified/unsupported regulation
    // can never be silently satisfied with substituted cross-regulation data.
    await this.verifyRegulationSupported(regulationParam, token, url);

    const compositions = await cachedJson<LabMausComposition[]>(
      this.cache,
      `labmaus:top_teams:${opts.regulationId}:${trimmedDateRange ?? ""}`,
      LABMAUS_TEAMS_TTL_SECONDS,
      async () => {
        const res = await this.fetchLabMausJson(url, token, "top teams");
        if (res.notFound) {
          throw new UpstreamDataUnavailableError(
            `LabMaus top teams data is unavailable for "${regulationParam}" (HTTP 404).`,
            {
              url,
              details: {
                provider: this.id,
                reason: "regulation_unavailable",
                requestedRegulation: regulationParam,
              },
            },
          );
        }

        return parseLabMausTopTeams(res.data, url);
      },
    );

    const candidates = this.extractCandidates(compositions);
    const toFetch = candidates.slice(0, Math.max(30, limit * 2));
    if (toFetch.length === 0) {
      return [];
    }

    const legalIds = getLegalSpeciesIdSet(opts.regulationId, this.dexFacade);

    const results = await mapWithConcurrency(
      toFetch,
      DEFAULT_MAX_CONCURRENCY,
      async ({ variant }) =>
        this.fetchTeamFromPaste(variant.team_url.trim(), variant, opts.regulationId, legalIds),
    );

    const teams: Team[] = [];
    const seenIds = new Set<string>();
    let failedFetches = 0;
    let lastErrorMessage = "";
    let lastErrorStatus: number | undefined;

    for (const outcome of results) {
      if (outcome.status === "error") {
        failedFetches++;
        lastErrorMessage = outcome.message;
        lastErrorStatus = outcome.httpStatus;
        continue;
      }
      if (outcome.status !== "ok") continue;
      if (seenIds.has(outcome.team.id)) continue;
      seenIds.add(outcome.team.id);
      teams.push(outcome.team);
      if (teams.length >= limit) break;
    }

    if (teams.length === 0 && failedFetches > 0) {
      throw new UpstreamError(
        `Failed to load any LabMaus team pastes for "${regulationParam}" ` +
          `(${failedFetches} fetch error${failedFetches === 1 ? "" : "s"}): ${lastErrorMessage}`,
        { url, ...(lastErrorStatus !== undefined ? { status: lastErrorStatus } : {}) },
      );
    }

    return teams;
  }

  async getUsage(opts: GetUsageOptions): Promise<Record<string, UsageProfile>> {
    if (!opts.species?.trim()) {
      return {};
    }

    const getSpecies = this.dexFacade ? this.dexFacade.getSpecies : defaultGetSpecies;
    const resolved = getSpecies(opts.species, opts.regulationId);
    const speciesId = resolved ? resolved.id : normalizeId(opts.species);
    const speciesName = resolved ? resolved.name : opts.species.trim();
    if (!speciesId) return {};

    const regulationParam = toLabMausRegulationParam(opts.regulationId);
    const params = new URLSearchParams({
      pokemon_id: speciesId,
      language: "en",
      regulation: regulationParam,
    });
    const url = `${LABMAUS_API_BASE}/pokemon_details?${params.toString()}`;
    const token = this.resolveApiToken(opts.authToken, url);

    await this.verifyRegulationSupported(regulationParam, token, url);

    const data = await cachedJson<LabMausPokemonDetails | null>(
      this.cache,
      `labmaus:usage:${opts.regulationId}:${speciesId}`,
      LABMAUS_USAGE_TTL_SECONDS,
      async () => {
        const res = await this.fetchLabMausJson(url, token, `details for ${speciesName}`);
        if (res.notFound) return null;
        return parseLabMausPokemonDetails(res.data, url);
      },
    );

    if (!data) return {};

    const profile: UsageProfile = {
      species: speciesName,
      speciesId,
      usagePercent: clampPercent(latestUsage(data.usage)),
      abilities: parseFreqSection(data.abilities),
      items: parseFreqSection(data.items),
      moves: parseFreqSection(data.moves),
      teammates: parseFreqSection(data.teammates),
      spreads: [],
    };

    return { [speciesId]: profile };
  }
}
