import {
  getAbility as defaultGetAbility,
  getItem as defaultGetItem,
  getMove as defaultGetMove,
  getRegulation,
  getSpecies as defaultGetSpecies,
  normalizeId,
  type DexFacade,
  type RegulationId,
  type Team,
} from "@poke-meta-analyzer/shared";
import {
  canonicalizeNature,
  clampPercent,
  clampToChampionsSps,
  sortAndLimitRecord,
  type GetUsageOptions,
  type ListTopTeamsOptions,
  type MetaProvider,
  type ProviderDeps,
  type UsageProfile,
  type UsageSpread,
} from "./base.js";
import {
  CBD_RANKINGS_TTL_SECONDS,
  CBD_SPECIES_TTL_SECONDS,
  cachedJson,
  createDefaultCacheStore,
  type CacheStore,
} from "./cache.js";
import {
  DEFAULT_MAX_CONCURRENCY,
  UpstreamContractError,
  UpstreamDataUnavailableError,
  UpstreamError,
  fetchJson,
  mapWithConcurrency,
  type FetchLike,
} from "./http.js";

export const CBD_API_BASE = "https://championsbattledata.com/api";
export const CBD_ATTRIBUTION = "Battle data provided by Pokémon Champions Battle Data";
export const CBD_ATTRIBUTION_URL = "https://championsbattledata.com";

const DEFAULT_CBD_SPECIES_LIMIT = 25;
const MAX_CBD_SPECIES_LIMIT = 35;

export interface CbdRankingEntry {
  position?: number;
  name?: string;
  battleName?: string;
  slug?: string;
  showdownId?: string;
}

export interface CbdRankingsResponse {
  generatedAt?: string;
  dataVersion?: string;
  season?: string;
  format?: string;
  seasons?: string[];
  total?: number;
  rankings?: CbdRankingEntry[];
}

export interface CbdBattleRow {
  pokemon?: string;
  column_position?: number;
  category?: string;
  rank?: number;
  name?: string;
  percentage?: string;
  percentage_value?: number | null;
  hp_points?: number | string | null;
  attack_points?: number | string | null;
  defense_points?: number | string | null;
  sp_atk_points?: number | string | null;
  sp_def_points?: number | string | null;
  speed_points?: number | string | null;
}

export interface CbdBattleResponse {
  pokemon?: string;
  showdownId?: string;
  format?: string;
  season?: string;
  date?: string | null;
  source?: string;
  rows?: CbdBattleRow[];
}

export interface CbdUsageMeta {
  formatId: string;
  season: string;
  updatedAt?: string;
  attribution: string;
  attributionUrl: string;
  totalSpecies: number;
}

export interface CbdUsageResult {
  profiles: Record<string, UsageProfile>;
  meta: CbdUsageMeta;
}

function parseRowPercent(row: CbdBattleRow): number {
  if (typeof row.percentage_value === "number" && Number.isFinite(row.percentage_value)) {
    return clampPercent(row.percentage_value);
  }
  if (typeof row.percentage === "string") {
    const cleaned = row.percentage.trim().replace(/%$/, "");
    const parsed = Number.parseFloat(cleaned);
    return clampPercent(parsed);
  }
  return 0;
}

function parsePoint(raw: number | string | null | undefined): number {
  if (typeof raw === "number" && Number.isFinite(raw)) return Math.round(raw);
  if (typeof raw === "string" && /^\d+$/.test(raw.trim())) {
    return Number.parseInt(raw.trim(), 10);
  }
  return 0;
}

export function parseCbdRankings(
  payload: unknown,
  sourceUrl: string,
): {
  generatedAt?: string;
  season: string;
  entries: Array<{ position: number; showdownId: string; name: string }>;
} {
  if (!payload || typeof payload !== "object") {
    throw new UpstreamContractError("CBD rankings response was not a JSON object.", {
      provider: "cbd",
      url: sourceUrl,
    });
  }
  const typed = payload as CbdRankingsResponse;
  if (!Array.isArray(typed.rankings)) {
    throw new UpstreamContractError("CBD rankings response missing 'rankings' array.", {
      provider: "cbd",
      url: sourceUrl,
    });
  }

  const entries: Array<{ position: number; showdownId: string; name: string }> = [];
  for (const row of typed.rankings) {
    if (!row || typeof row !== "object") continue;
    const rawName = (row.name ?? row.battleName ?? row.showdownId ?? "").trim();
    const rawId = (row.showdownId ?? row.slug ?? normalizeId(rawName)).trim();
    const showdownId = normalizeId(rawId);
    if (!showdownId || !rawName) continue;
    const position =
      typeof row.position === "number" && Number.isFinite(row.position) && row.position > 0
        ? Math.round(row.position)
        : entries.length + 1;
    entries.push({ position, showdownId, name: rawName });
  }

  entries.sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));

  return {
    ...(typed.generatedAt?.trim() ? { generatedAt: typed.generatedAt.trim() } : {}),
    season: typed.season?.trim() || "Current",
    entries,
  };
}

export function parseCbdBattleResponse(
  payload: unknown,
  regulationId: RegulationId,
  options?: { fallbackRank?: number; dexFacade?: DexFacade; sourceUrl?: string },
): UsageProfile | null {
  const sourceUrl = options?.sourceUrl ?? `${CBD_API_BASE}/battle/Doubles`;
  if (!payload || typeof payload !== "object") {
    throw new UpstreamContractError("CBD battle response was not a JSON object.", {
      provider: "cbd",
      url: sourceUrl,
    });
  }
  const typed = payload as CbdBattleResponse;
  if (!Array.isArray(typed.rows)) {
    throw new UpstreamContractError("CBD battle response missing 'rows' array.", {
      provider: "cbd",
      url: sourceUrl,
    });
  }

  const rawName = (typed.pokemon ?? typed.showdownId ?? "").trim();
  if (!rawName) return null;

  const getSpecies = options?.dexFacade?.getSpecies ?? defaultGetSpecies;
  const getItem = options?.dexFacade?.getItem ?? defaultGetItem;
  const getAbility = options?.dexFacade?.getAbility ?? defaultGetAbility;
  const getMove = options?.dexFacade?.getMove ?? defaultGetMove;

  const resolved = getSpecies(rawName, regulationId);
  const species = resolved?.name ?? rawName;
  const speciesId = resolved?.id ?? normalizeId(typed.showdownId ?? rawName);
  if (!speciesId) return null;

  const abilities: Record<string, number> = {};
  const items: Record<string, number> = {};
  const moves: Record<string, number> = {};
  const natures: Record<string, number> = {};
  const teammatesWithRank: Array<{ rank: number; name: string }> = [];
  const spreads: UsageSpread[] = [];
  let usageRank = options?.fallbackRank;

  for (const row of typed.rows) {
    if (!row || typeof row !== "object") continue;
    if (
      usageRank === undefined &&
      typeof row.column_position === "number" &&
      Number.isFinite(row.column_position) &&
      row.column_position > 0
    ) {
      usageRank = Math.round(row.column_position);
    }

    const cat = row.category?.trim().toLowerCase() ?? "";
    const rowName = row.name?.trim() ?? "";

    if (cat === "move" && rowName) {
      const pct = parseRowPercent(row);
      if (pct > 0) {
        const canonical = getMove(rowName)?.name ?? rowName;
        moves[canonical] = Math.max(moves[canonical] ?? 0, pct);
      }
    } else if (cat === "held_item" && rowName) {
      const pct = parseRowPercent(row);
      if (pct > 0) {
        const canonical = getItem(rowName)?.name ?? rowName;
        items[canonical] = Math.max(items[canonical] ?? 0, pct);
      }
    } else if (cat === "ability" && rowName) {
      const pct = parseRowPercent(row);
      if (pct > 0) {
        const canonical = getAbility(rowName)?.name ?? rowName;
        abilities[canonical] = Math.max(abilities[canonical] ?? 0, pct);
      }
    } else if (cat === "stat_alignment" && rowName) {
      const pct = parseRowPercent(row);
      if (pct > 0) {
        const canonical = canonicalizeNature(rowName) || rowName;
        natures[canonical] = Math.max(natures[canonical] ?? 0, pct);
      }
    } else if (cat === "teammate" && rowName) {
      const mate = getSpecies(rowName, regulationId);
      const rank =
        typeof row.rank === "number" && Number.isFinite(row.rank) && row.rank > 0
          ? Math.round(row.rank)
          : teammatesWithRank.length + 1;
      teammatesWithRank.push({ rank, name: mate?.name ?? rowName });
    } else if (cat === "stat_points") {
      const pct = parseRowPercent(row);
      if (pct <= 0) continue;
      const sps = clampToChampionsSps({
        hp: parsePoint(row.hp_points),
        atk: parsePoint(row.attack_points),
        def: parsePoint(row.defense_points),
        spa: parsePoint(row.sp_atk_points),
        spd: parsePoint(row.sp_def_points),
        spe: parsePoint(row.speed_points),
      });
      spreads.push({
        nature: "",
        sps,
        percent: pct,
        isMarginal: true,
      });
    }
  }

  teammatesWithRank.sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
  spreads.sort((a, b) => b.percent - a.percent);

  const sortedNatures = sortAndLimitRecord(natures);
  const topNatureEntry = Object.entries(sortedNatures)[0];
  if (topNatureEntry && spreads[0]) {
    const topNature = canonicalizeNature(topNatureEntry[0]);
    if (topNature) {
      spreads[0] = {
        ...spreads[0],
        nature: topNature,
        naturePercent: topNatureEntry[1],
        isMarginal: true,
      };
    }
  }

  return {
    species,
    speciesId,
    usagePercent: 0,
    ...(usageRank !== undefined ? { usageRank } : {}),
    abilities: sortAndLimitRecord(abilities),
    items: sortAndLimitRecord(items),
    moves: sortAndLimitRecord(moves),
    teammates: {},
    ...(teammatesWithRank.length > 0
      ? { teammateRanks: teammatesWithRank.map((entry) => entry.name) }
      : {}),
    spreads,
    ...(Object.keys(sortedNatures).length > 0 ? { natures: sortedNatures } : {}),
  };
}

/**
 * Champions Battle Data (championsbattledata.com) usage provider.
 *
 * Uses lightweight `/api/rankings` (30 KB) and per-species `/api/battle/Doubles/:id`
 * (~15 KB) endpoints — NEVER the 24.8 MB root `/api` index — so it stays well within
 * Cloudflare Workers memory and subrequest budgets.
 */
export class ChampionsBattleDataProvider implements MetaProvider {
  readonly id = "cbd" as const;
  readonly name = "Champions Battle Data";
  readonly supportsTeams = false;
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

  async listTopTeams(_opts: ListTopTeamsOptions): Promise<Team[]> {
    return [];
  }

  async getUsageWithMeta(opts: GetUsageOptions): Promise<CbdUsageResult> {
    const reg = getRegulation(opts.regulationId);
    const season = reg.cbdSeason ?? "Current";
    const rankingsUrl = `${CBD_API_BASE}/rankings?format=Doubles&season=${encodeURIComponent(season)}`;

    if (opts.species) {
      const targetId = normalizeId(opts.species);
      const battleUrl = `${CBD_API_BASE}/battle/Doubles/${encodeURIComponent(targetId)}?season=${encodeURIComponent(season)}`;
      const profile = await cachedJson<UsageProfile | null>(
        this.cache,
        `cbd:species:${season}:${targetId}`,
        CBD_SPECIES_TTL_SECONDS,
        async () => {
          const res = await fetchJson<unknown>(battleUrl, {
            fetchImpl: this.fetchImpl,
            timeoutMs: this.timeoutMs,
          });
          if (!res.ok) {
            if (res.status === 404) return null;
            throw new UpstreamError(
              `Failed to fetch CBD battle data for "${opts.species}" (HTTP ${res.status}).`,
              { url: battleUrl, status: res.status },
            );
          }
          return parseCbdBattleResponse(res.data, opts.regulationId, {
            dexFacade: this.dexFacade,
            sourceUrl: battleUrl,
          });
        },
      );
      return {
        profiles: profile ? { [profile.speciesId]: profile } : {},
        meta: {
          formatId: `Doubles:${season}`,
          season,
          attribution: CBD_ATTRIBUTION,
          attributionUrl: CBD_ATTRIBUTION_URL,
          totalSpecies: profile ? 1 : 0,
        },
      };
    }

    const rankings = await cachedJson(
      this.cache,
      `cbd:rankings:${season}:Doubles`,
      CBD_RANKINGS_TTL_SECONDS,
      async () => {
        const res = await fetchJson<unknown>(rankingsUrl, {
          fetchImpl: this.fetchImpl,
          timeoutMs: this.timeoutMs,
        });
        if (!res.ok) {
          if (res.status === 404) {
            throw new UpstreamDataUnavailableError(
              `CBD rankings unavailable for season ${season}.`,
              { url: rankingsUrl, details: { provider: this.id, season } },
            );
          }
          throw new UpstreamError(
            `Failed to fetch CBD rankings from ${rankingsUrl} (HTTP ${res.status}).`,
            { url: rankingsUrl, status: res.status },
          );
        }
        return parseCbdRankings(res.data, rankingsUrl);
      },
    );

    const speciesLimit = Math.min(
      Math.max(1, opts.limit ?? DEFAULT_CBD_SPECIES_LIMIT),
      MAX_CBD_SPECIES_LIMIT,
    );
    const slice = rankings.entries.slice(0, speciesLimit);

    const fetched = await mapWithConcurrency(slice, DEFAULT_MAX_CONCURRENCY, async (entry) => {
      const battleUrl = `${CBD_API_BASE}/battle/Doubles/${encodeURIComponent(entry.showdownId)}?season=${encodeURIComponent(season)}`;
      try {
        return await cachedJson<UsageProfile | null>(
          this.cache,
          `cbd:species:${season}:${entry.showdownId}`,
          CBD_SPECIES_TTL_SECONDS,
          async () => {
            const res = await fetchJson<unknown>(battleUrl, {
              fetchImpl: this.fetchImpl,
              timeoutMs: this.timeoutMs,
            });
            if (!res.ok) {
              if (res.status === 404) return null;
              throw new UpstreamError(
                `CBD battle request failed for ${entry.showdownId} (HTTP ${res.status}).`,
                { url: battleUrl, status: res.status },
              );
            }
            return parseCbdBattleResponse(res.data, opts.regulationId, {
              fallbackRank: entry.position,
              dexFacade: this.dexFacade,
              sourceUrl: battleUrl,
            });
          },
        );
      } catch {
        return null;
      }
    });

    const profiles: Record<string, UsageProfile> = {};
    for (const profile of fetched) {
      if (profile) {
        profiles[profile.speciesId] = profile;
      }
    }

    if (Object.keys(profiles).length === 0) {
      throw new UpstreamDataUnavailableError(
        `No CBD battle profiles could be loaded for season ${season}.`,
        { url: rankingsUrl, details: { provider: this.id, season } },
      );
    }

    return {
      profiles,
      meta: {
        formatId: `Doubles:${rankings.season}`,
        season: rankings.season,
        ...(rankings.generatedAt ? { updatedAt: rankings.generatedAt } : {}),
        attribution: CBD_ATTRIBUTION,
        attributionUrl: CBD_ATTRIBUTION_URL,
        totalSpecies: rankings.entries.length,
      },
    };
  }

  async getUsage(opts: GetUsageOptions): Promise<Record<string, UsageProfile>> {
    const { profiles } = await this.getUsageWithMeta(opts);
    return profiles;
  }
}
