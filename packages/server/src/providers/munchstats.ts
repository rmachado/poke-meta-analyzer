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
  parseEvOrSpSpread,
  sortAndLimitRecord,
  type GetUsageOptions,
  type ListTopTeamsOptions,
  type MetaProvider,
  type ProviderDeps,
  type UsageProfile,
  type UsageSpread,
} from "./base.js";
import {
  MUNCHSTATS_PACK_TTL_SECONDS,
  cachedJson,
  createDefaultCacheStore,
  type CacheStore,
} from "./cache.js";
import {
  UpstreamContractError,
  UpstreamDataUnavailableError,
  UpstreamError,
  fetchGzipJson,
  type FetchLike,
} from "./http.js";

export const MUNCHSTATS_PACKS_BASE =
  "https://raw.githubusercontent.com/PizzaTimeJoshua/munchstats/mobile-packs/stats/champions";
export const MUNCHSTATS_ATTRIBUTION = "Battle data captured in-game by MunchStats";
export const MUNCHSTATS_ATTRIBUTION_URL = "https://www.munchstats.com";

export interface MunchStatsPackPokemon {
  name?: string;
  rank?: string | number;
  usage?: string | number;
  abilities_list?: unknown[];
  items_list?: unknown[];
  moves_list?: unknown[];
  teammates_list?: unknown[];
  spreads_list?: unknown[];
  natures_list?: unknown[];
}

export interface MunchStatsPack {
  api_version?: number;
  format?: string;
  format_name?: string;
  category?: string;
  value_kind?: string;
  updated?: string;
  attribution?: string;
  species_count?: number;
  index?: unknown[];
  pokemon?: Record<string, MunchStatsPackPokemon>;
}

export interface MunchStatsUsageMeta {
  formatId: string;
  updatedAt?: string;
  attribution: string;
  attributionUrl: string;
  speciesCount: number;
}

export interface MunchStatsUsageResult {
  profiles: Record<string, UsageProfile>;
  meta: MunchStatsUsageMeta;
}

function parsePercentString(raw: unknown): number {
  if (typeof raw === "number") return clampPercent(raw);
  if (typeof raw !== "string") return 0;
  const cleaned = raw.trim().replace(/%$/, "");
  if (!cleaned) return 0;
  const parsed = Number.parseFloat(cleaned);
  return clampPercent(parsed);
}

function parseRankValue(raw: unknown): number | undefined {
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    return Math.round(raw);
  }
  if (typeof raw !== "string") return undefined;
  const cleaned = raw.trim().replace(/^#/, "");
  if (!/^\d+$/.test(cleaned)) return undefined;
  const num = Number.parseInt(cleaned, 10);
  return num > 0 ? num : undefined;
}

function parseTupleDistribution(
  rawList: unknown,
  canonicalizeName: (raw: string) => string,
): Record<string, number> {
  if (!Array.isArray(rawList)) return {};
  const out: Record<string, number> = {};
  for (const row of rawList) {
    if (!Array.isArray(row) || row.length < 2) continue;
    const rawName = typeof row[0] === "string" ? row[0].trim() : "";
    if (!rawName) continue;
    const pct = parsePercentString(row[1]);
    if (pct <= 0) continue;
    const name = canonicalizeName(rawName);
    out[name] = Math.max(out[name] ?? 0, pct);
  }
  return sortAndLimitRecord(out);
}

function parseTeammateRanks(
  rawList: unknown,
  regulationId: RegulationId,
  getSpecies: DexFacade["getSpecies"],
): string[] {
  if (!Array.isArray(rawList)) return [];
  const ranked: Array<{ rank: number; name: string }> = [];
  for (let i = 0; i < rawList.length; i++) {
    const row = rawList[i];
    if (!Array.isArray(row) || row.length < 1) continue;
    const rawName = typeof row[0] === "string" ? row[0].trim() : "";
    if (!rawName) continue;
    const resolved = getSpecies(rawName, regulationId);
    const name = resolved?.name ?? rawName;
    const rank = parseRankValue(row[1]) ?? i + 1;
    ranked.push({ rank, name });
  }
  ranked.sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
  return ranked.map((entry) => entry.name);
}

function parseMarginalSpreads(rawList: unknown): UsageSpread[] {
  if (!Array.isArray(rawList)) return [];
  const out: UsageSpread[] = [];
  for (const row of rawList) {
    if (!Array.isArray(row) || row.length < 2) continue;
    const rawSpread = typeof row[0] === "string" ? row[0].trim() : "";
    if (!rawSpread) continue;
    const parsed = parseEvOrSpSpread(rawSpread);
    if (!parsed) continue;
    const percent = parsePercentString(row[1]);
    if (percent <= 0) continue;
    out.push({
      nature: "",
      sps: parsed.sps,
      percent,
      isMarginal: true,
    });
  }
  out.sort((a, b) => b.percent - a.percent);
  return out;
}

/**
 * Parse a MunchStats in-game Champions JSON pack into normalized `UsageProfile` records.
 *
 * In-game Champions data reports:
 * - Official ladder rank (`usageRank`, 1-based) rather than overall usage `%`.
 * - Marginal `natures` and marginal Champions SP `spreads` independently (`isMarginal: true`).
 * - Ranked `teammateRanks` rather than co-occurrence `%`.
 */
export function parseMunchStatsPack(
  pack: unknown,
  regulationId: RegulationId,
  options?: { dexFacade?: DexFacade; sourceUrl?: string },
): MunchStatsUsageResult {
  const sourceUrl = options?.sourceUrl ?? `${MUNCHSTATS_PACKS_BASE}/championsdoubles.json.gz`;
  if (!pack || typeof pack !== "object") {
    throw new UpstreamContractError("MunchStats pack response was not a JSON object.", {
      provider: "munchstats",
      url: sourceUrl,
    });
  }

  const typed = pack as MunchStatsPack;
  if (!typed.pokemon || typeof typed.pokemon !== "object" || Array.isArray(typed.pokemon)) {
    throw new UpstreamContractError("MunchStats pack missing required 'pokemon' object map.", {
      provider: "munchstats",
      url: sourceUrl,
    });
  }

  const getSpecies = options?.dexFacade?.getSpecies ?? defaultGetSpecies;
  const getItem = options?.dexFacade?.getItem ?? defaultGetItem;
  const getAbility = options?.dexFacade?.getAbility ?? defaultGetAbility;
  const getMove = options?.dexFacade?.getMove ?? defaultGetMove;

  const profiles: Record<string, UsageProfile> = {};

  for (const [keyName, rawEntry] of Object.entries(typed.pokemon)) {
    if (!rawEntry || typeof rawEntry !== "object") continue;
    const rawName = (typeof rawEntry.name === "string" && rawEntry.name.trim()) || keyName.trim();
    if (!rawName) continue;

    const resolved = getSpecies(rawName, regulationId);
    const species = resolved?.name ?? rawName;
    const speciesId = resolved?.id ?? normalizeId(rawName);
    if (!speciesId) continue;

    const usageRank = parseRankValue(rawEntry.rank);
    const usagePercent = parsePercentString(rawEntry.usage);

    const abilities = parseTupleDistribution(
      rawEntry.abilities_list,
      (name) => getAbility(name)?.name ?? name,
    );
    const items = parseTupleDistribution(
      rawEntry.items_list,
      (name) => getItem(name)?.name ?? name,
    );
    const moves = parseTupleDistribution(
      rawEntry.moves_list,
      (name) => getMove(name)?.name ?? name,
    );
    const natures = parseTupleDistribution(
      rawEntry.natures_list,
      (name) => canonicalizeNature(name) || name,
    );
    const teammateRanks = parseTeammateRanks(rawEntry.teammates_list, regulationId, getSpecies);
    const spreads = parseMarginalSpreads(rawEntry.spreads_list);
    // Attach the top marginal nature onto the representative spread so calcs, speed
    // ladder, and threat cards use real nature modifiers instead of Neutral ("").
    // Full nature breakdown stays in `natures`; lower SP rows remain nature-agnostic.
    const topNatureEntry = Object.entries(natures)[0];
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

    profiles[speciesId] = {
      species,
      speciesId,
      usagePercent,
      ...(usageRank !== undefined ? { usageRank } : {}),
      abilities,
      items,
      moves,
      teammates: {},
      ...(teammateRanks.length > 0 ? { teammateRanks } : {}),
      spreads,
      ...(Object.keys(natures).length > 0 ? { natures } : {}),
    };
  }

  return {
    profiles,
    meta: {
      formatId: typed.format?.trim() || "championsdoubles",
      ...(typed.updated?.trim() ? { updatedAt: typed.updated.trim() } : {}),
      attribution: typed.attribution?.trim() || MUNCHSTATS_ATTRIBUTION,
      attributionUrl: MUNCHSTATS_ATTRIBUTION_URL,
      speciesCount: Object.keys(profiles).length,
    },
  };
}

export class MunchStatsProvider implements MetaProvider {
  readonly id = "munchstats" as const;
  readonly name = "MunchStats (In-Game Champions)";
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

  async getUsageWithMeta(opts: GetUsageOptions): Promise<MunchStatsUsageResult> {
    const reg = getRegulation(opts.regulationId);
    const formatCode = reg.munchstatsInGameFormat;
    if (!formatCode) {
      throw new UpstreamDataUnavailableError(
        `MunchStats in-game pack only serves the active live regulation (unavailable for ${reg.name}).`,
        {
          url: `${MUNCHSTATS_PACKS_BASE}/_manifest.json`,
          details: { provider: this.id, regulationId: opts.regulationId },
        },
      );
    }

    const packUrl = `${MUNCHSTATS_PACKS_BASE}/${formatCode}.json.gz`;
    const result = await cachedJson<MunchStatsUsageResult>(
      this.cache,
      `munchstats:pack:${opts.regulationId}:${formatCode}`,
      MUNCHSTATS_PACK_TTL_SECONDS,
      async () => {
        const res = await fetchGzipJson<unknown>(packUrl, {
          fetchImpl: this.fetchImpl,
          timeoutMs: this.timeoutMs,
        });
        if (!res.ok) {
          if (res.status === 404) {
            throw new UpstreamDataUnavailableError(
              `MunchStats Champions pack not found for ${formatCode}.`,
              { url: packUrl, details: { provider: this.id, status: 404 } },
            );
          }
          throw new UpstreamError(
            `Failed to fetch MunchStats pack from ${packUrl} (HTTP ${res.status}).`,
            { url: packUrl, status: res.status },
          );
        }
        return parseMunchStatsPack(res.data, opts.regulationId, {
          dexFacade: this.dexFacade,
          sourceUrl: packUrl,
        });
      },
    );

    if (opts.species) {
      const targetId = normalizeId(opts.species);
      const exact = result.profiles[targetId];
      return {
        profiles: exact ? { [targetId]: exact } : {},
        meta: result.meta,
      };
    }

    if (opts.limit !== undefined && opts.limit > 0) {
      const ranked = Object.values(result.profiles)
        .sort(
          (a, b) =>
            (a.usageRank ?? Number.MAX_SAFE_INTEGER) -
              (b.usageRank ?? Number.MAX_SAFE_INTEGER) ||
            a.species.localeCompare(b.species),
        )
        .slice(0, opts.limit);
      return {
        profiles: Object.fromEntries(ranked.map((p) => [p.speciesId, p])),
        meta: result.meta,
      };
    }

    return result;
  }

  async getUsage(opts: GetUsageOptions): Promise<Record<string, UsageProfile>> {
    const { profiles } = await this.getUsageWithMeta(opts);
    return profiles;
  }
}
