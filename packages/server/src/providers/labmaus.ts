import {
  getRegulation,
  getSpecies as defaultGetSpecies,
  normalizeId,
  parsePokepaste,
  type DexFacade,
  type RegulationId,
  type Team,
} from "@poke-meta-analyzer/shared";
import {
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

export const LABMAUS_API_BASE = "https://labmaus.net/api";

const LABMAUS_HEADERS: HeadersInit = {
  Origin: "https://labmaus.net",
  Referer: "https://labmaus.net/",
  Accept: "application/json",
};

interface LabMausVariant {
  team_url?: string;
  name?: string;
  record?: string;
  placement?: number;
  score?: number;
}

interface LabMausGroup {
  score?: number;
  teams?: LabMausVariant[];
}

interface LabMausComposition {
  composition?: number;
  teams?: LabMausGroup[];
}

interface LabMausGraphNode {
  name?: string;
  usage?: number | string | Array<{ usage?: number | string }>;
}

interface LabMausPokemonDetails {
  usage?: LabMausGraphNode[];
  abilities?: { graph_data?: LabMausGraphNode[] };
  items?: { graph_data?: LabMausGraphNode[] };
  moves?: { graph_data?: LabMausGraphNode[] };
  teammates?: { graph_data?: LabMausGraphNode[] };
}

/**
 * Derive LabMaus's `regulation` query string value from the Format Registry.
 * Matches LabMaus's `"<Game> - <Regulation Name>"` format (e.g. `"Champions - Regulation M-D"`).
 */
export function toLabMausRegulationParam(regulationId: RegulationId): string {
  const reg = getRegulation(regulationId);
  return `Champions - ${reg.name}`;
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

function parseFreqSection(section: { graph_data?: LabMausGraphNode[] } | undefined, top = 8): Record<string, number> {
  const out: Record<string, number> = {};
  for (const node of section?.graph_data ?? []) {
    const name = node?.name?.trim();
    if (!name || name in out) continue;
    out[name] = clampPercent(latestUsage([node]));
  }
  return sortAndLimitRecord(out, top);
}

export class LabMausProvider implements MetaProvider {
  readonly id = "labmaus" as const;
  readonly name = "LabMaus (live tournament stats)";
  readonly supportsTeams = true;
  readonly supportsUsage = true;

  private readonly cache: CacheStore;
  private readonly fetchImpl?: FetchLike;
  private readonly timeoutMs?: number;
  private readonly dexFacade?: DexFacade;

  constructor(deps?: ProviderDeps) {
    this.cache = deps?.cache ?? createDefaultCacheStore();
    this.fetchImpl = deps?.fetchImpl;
    this.timeoutMs = deps?.timeoutMs;
    this.dexFacade = deps?.dexFacade;
  }

  private async fetchTeamFromPaste(
    url: string,
    meta: LabMausVariant,
    regulationId: RegulationId,
    legalIds: Set<string> | null,
  ): Promise<Team | null> {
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
        return null;
      }

      if (!isTeamLegalForSpeciesSet(parsed, legalIds)) {
        return null;
      }

      const placement =
        typeof meta.placement === "number" && Number.isInteger(meta.placement) && meta.placement > 0
          ? meta.placement
          : undefined;

      const compositionSeed =
        url ||
        parsed.pokemon
          .map((p) => p.speciesId)
          .sort()
          .join(",");

      return {
        ...parsed,
        id: stableTeamId(`labmaus:${regulationId}`, compositionSeed),
        name: meta.name?.trim() || parsed.name,
        sourceProvider: this.id,
        sourceUrl: url,
        ...(meta.record?.trim() ? { record: meta.record.trim() } : {}),
        ...(placement !== undefined ? { placement } : {}),
      };
    } catch {
      return null;
    }
  }

  async listTopTeams(opts: ListTopTeamsOptions): Promise<Team[]> {
    const limit = Math.max(1, Math.min(opts.limit ?? 30, 100));
    const regulationParam = toLabMausRegulationParam(opts.regulationId);
    const params = new URLSearchParams({
      language: "en",
      regulation: regulationParam,
    });
    if (opts.dateRange?.trim()) {
      params.set("date_range", opts.dateRange.trim());
    }

    const url = `${LABMAUS_API_BASE}/top_teams?${params.toString()}`;
    const rawData = await cachedJson<LabMausComposition[] | { data?: LabMausComposition[] }>(
      this.cache,
      `labmaus:top_teams:${opts.regulationId}:${opts.dateRange ?? ""}`,
      LABMAUS_TEAMS_TTL_SECONDS,
      async () => {
        const res = await fetchJson<LabMausComposition[] | { data?: LabMausComposition[] }>(url, {
          fetchImpl: this.fetchImpl,
          timeoutMs: this.timeoutMs,
          headers: LABMAUS_HEADERS,
        });
        if (!res.ok) {
          throw new UpstreamError(
            `Failed to fetch LabMaus top teams (HTTP ${res.status}).`,
            { url, status: res.status },
          );
        }
        return res.data;
      },
    );

    const compositions = Array.isArray(rawData)
      ? rawData
      : Array.isArray(rawData?.data)
        ? rawData.data
        : [];

    // Only full 6-mon compositions; pick the single best variant per group and
    // preserve aggregate group-score ordering.
    const candidates: Array<{ groupScore: number; variant: LabMausVariant }> = [];
    for (const comp of compositions) {
      if (comp.composition !== undefined && comp.composition !== 6) {
        continue;
      }
      for (const group of comp.teams ?? []) {
        const variants = (group.teams ?? []).filter(
          (item): item is LabMausVariant & { team_url: string } =>
            typeof item?.team_url === "string" && item.team_url.trim().length > 0,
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
    const toFetch = candidates.slice(0, Math.max(30, limit * 2));
    const legalIds = getLegalSpeciesIdSet(opts.regulationId, this.dexFacade);

    const results = await mapWithConcurrency(
      toFetch,
      DEFAULT_MAX_CONCURRENCY,
      async ({ variant }) =>
        this.fetchTeamFromPaste(variant.team_url!.trim(), variant, opts.regulationId, legalIds),
    );

    const teams: Team[] = [];
    const seenIds = new Set<string>();
    for (const team of results) {
      if (!team || seenIds.has(team.id)) continue;
      seenIds.add(team.id);
      teams.push(team);
      if (teams.length >= limit) break;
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

    const params = new URLSearchParams({
      pokemon_id: speciesId,
      language: "en",
      regulation: toLabMausRegulationParam(opts.regulationId),
    });
    const url = `${LABMAUS_API_BASE}/pokemon_details?${params.toString()}`;

    const data = await cachedJson<LabMausPokemonDetails | null>(
      this.cache,
      `labmaus:usage:${opts.regulationId}:${speciesId}`,
      LABMAUS_USAGE_TTL_SECONDS,
      async () => {
        const res = await fetchJson<LabMausPokemonDetails>(url, {
          fetchImpl: this.fetchImpl,
          timeoutMs: this.timeoutMs,
          headers: LABMAUS_HEADERS,
        });
        if (!res.ok) {
          if (res.status === 404) return null;
          throw new UpstreamError(
            `Failed to fetch LabMaus details for ${speciesName} (HTTP ${res.status}).`,
            { url, status: res.status },
          );
        }
        return res.data;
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
