import {
  CHAMPIONS_LEVEL,
  deriveIsMega,
  getAbility as defaultGetAbility,
  getItem as defaultGetItem,
  getMove as defaultGetMove,
  getSpecies as defaultGetSpecies,
  getRegulation,
  normalizeId,
  type DexFacade,
  type PokemonSet,
  type RegulationId,
  type Team,
} from "@poke-meta-analyzer/shared";
import {
  SMOGON_CHAOS_TTL_SECONDS,
  SMOGON_STATS_INDEX_TTL_SECONDS,
  cachedText,
  createDefaultCacheStore,
  type CacheStore,
} from "./cache.js";
import {
  UpstreamDataUnavailableError,
  UpstreamError,
  fetchJson,
  fetchText,
  type FetchLike,
} from "./http.js";
import {
  canonicalizeNature,
  clampPercent,
  emptyStatLine,
  parseEvOrSpSpread,
  round2,
  sortAndLimitRecord,
  spreadKey,
  stableTeamId,
  type GetUsageOptions,
  type ListTopTeamsOptions,
  type MetaProvider,
  type ProviderDeps,
  type UsageProfile,
  type UsageSpread,
} from "./base.js";

export const SMOGON_STATS_BASE = "https://www.smogon.com/stats";
export const SMOGON_ELO_CUTOFFS = [0, 1500, 1630, 1760] as const;
export const DEFAULT_SMOGON_ELO = 1630;
const SPARSE_HIGH_ELO_MIN_BATTLES = 50;
const MAX_MONTH_LOOKBACK = 3;
const MAX_SPREADS = 10;
const MAX_TEAMMATES = 12;
const SMOGON_CHAOS_NOT_FOUND_SENTINEL = "__SMOGON_CHAOS_404__";

export interface SmogonUsageMeta {
  month: string;
  formatId: string;
  requestedEloCutoff: number;
  actualEloCutoff: number;
  battles?: number;
  notes: string[];
}

export interface SmogonUsageResult {
  profiles: Record<string, UsageProfile>;
  meta: SmogonUsageMeta;
}

interface CachedSmogonUsage {
  profiles: Record<string, UsageProfile>;
  meta: SmogonUsageMeta;
}

interface ResolvedChaosCandidate {
  chaos: SmogonChaosFile;
  month: string;
  cutoff: number;
}

function isValidCachedSmogonUsage(value: unknown): value is CachedSmogonUsage {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<CachedSmogonUsage>;
  if (!candidate.profiles || typeof candidate.profiles !== "object") return false;
  if (Object.keys(candidate.profiles).length === 0) return false;
  if (!candidate.meta || typeof candidate.meta !== "object") return false;
  return (
    typeof candidate.meta.month === "string" &&
    candidate.meta.month.length > 0 &&
    typeof candidate.meta.formatId === "string" &&
    candidate.meta.formatId.length > 0 &&
    typeof candidate.meta.requestedEloCutoff === "number" &&
    typeof candidate.meta.actualEloCutoff === "number" &&
    Array.isArray(candidate.meta.notes)
  );
}

export interface SmogonChaosEntry {
  "Raw count"?: number;
  usage?: number;
  Abilities?: Record<string, number>;
  Items?: Record<string, number>;
  Moves?: Record<string, number>;
  Spreads?: Record<string, number>;
  Teammates?: Record<string, number>;
  Leads?: number;
  "Lead usage"?: number;
}

export interface SmogonChaosFile {
  info?: {
    metagame?: string;
    cutoff?: number;
    "number of battles"?: number;
  };
  data?: Record<string, SmogonChaosEntry>;
}

/**
 * Extract all published `YYYY-MM` stats directories from Smogon's index HTML,
 * sorted newest first.
 */
export function parseSmogonMonths(indexHtml: string): string[] {
  const matches = new Set<string>();
  const re = /href="(\d{4}-\d{2})\/"/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(indexHtml)) !== null) {
    if (match[1]) {
      matches.add(match[1]);
    }
  }
  return [...matches].sort((a, b) => b.localeCompare(a));
}

/**
 * Extract the latest published `YYYY-MM` stats directory from Smogon's index HTML.
 */
export function parseLatestSmogonMonth(indexHtml: string): string | null {
  return parseSmogonMonths(indexHtml)[0] ?? null;
}

/**
 * Build the descending fallback chain of Elo cutoffs starting at `requested`.
 * e.g. 1760 -> [1760, 1630, 1500, 0], 1630 -> [1630, 1500, 0].
 */
export function buildCutoffFallbackChain(requested: number = DEFAULT_SMOGON_ELO): number[] {
  const target = Number.isFinite(requested) && requested >= 0 ? Math.floor(requested) : DEFAULT_SMOGON_ELO;
  const chain: number[] = [target];
  const lowerDefaults = [...SMOGON_ELO_CUTOFFS]
    .filter((c) => c < target)
    .sort((a, b) => b - a);
  chain.push(...lowerDefaults);
  return chain;
}

function sumValues(record: Record<string, number> | undefined): number {
  if (!record) return 0;
  let total = 0;
  for (const val of Object.values(record)) {
    if (typeof val === "number" && Number.isFinite(val) && val > 0) {
      total += val;
    }
  }
  return total;
}

function isIgnoredUsageKey(rawKey: string): boolean {
  const trimmed = rawKey.trim().toLowerCase();
  return !trimmed || trimmed === "other" || trimmed === "nothing" || trimmed === "empty";
}

function normalizeWeightedSection(
  raw: Record<string, number> | undefined,
  denominator: number,
  canonicalize: (name: string) => string,
  limit?: number,
): Record<string, number> {
  if (!raw || denominator <= 0) return {};
  const merged: Record<string, number> = {};
  for (const [rawKey, weight] of Object.entries(raw)) {
    if (isIgnoredUsageKey(rawKey)) continue;
    if (typeof weight !== "number" || !Number.isFinite(weight) || weight <= 0) continue;
    const key = canonicalize(rawKey.trim());
    if (!key) continue;
    merged[key] = (merged[key] ?? 0) + weight;
  }

  const pcts: Record<string, number> = {};
  for (const [key, weight] of Object.entries(merged)) {
    pcts[key] = clampPercent((weight / denominator) * 100);
  }
  return sortAndLimitRecord(pcts, limit);
}

/**
 * Parse a Smogon `chaos/<format>-<elo>.json` payload into normalized
 * `Record<speciesId, UsageProfile>` with canonical Champions Dex names,
 * `0..100` percentages, and native Champions SP spreads.
 */
export function parseSmogonChaos(
  chaos: SmogonChaosFile,
  regulationId: RegulationId,
  dexFacade?: DexFacade,
): Record<string, UsageProfile> {
  const getSpecies = dexFacade ? dexFacade.getSpecies : defaultGetSpecies;
  const getAbility = dexFacade ? dexFacade.getAbility : defaultGetAbility;
  const getItem = dexFacade ? dexFacade.getItem : defaultGetItem;
  const getMove = dexFacade ? dexFacade.getMove : defaultGetMove;

  const data = chaos.data ?? {};
  const totalBattles = chaos.info?.["number of battles"] ?? 0;
  const profiles: Record<string, UsageProfile> = {};

  for (const [rawSpeciesName, entry] of Object.entries(data)) {
    if (!entry || typeof entry !== "object") continue;
    const trimmedSpecies = rawSpeciesName.trim();
    if (!trimmedSpecies) continue;

    const resolvedSpecies = getSpecies(trimmedSpecies, regulationId);
    const species = resolvedSpecies ? resolvedSpecies.name : trimmedSpecies;
    const speciesId = resolvedSpecies ? resolvedSpecies.id : normalizeId(trimmedSpecies);
    if (!speciesId) continue;

    const abilitiesSum = sumValues(entry.Abilities);
    const itemsSum = sumValues(entry.Items);
    const spreadsSum = sumValues(entry.Spreads);
    const movesSum = sumValues(entry.Moves);
    const rawCount =
      typeof entry["Raw count"] === "number" && Number.isFinite(entry["Raw count"]) && entry["Raw count"] > 0
        ? entry["Raw count"]
        : 0;

    // In Smogon chaos JSON, each Pokémon has up to 4 moves, so sum(Moves) ≈ 4 × set weight.
    // Abilities/Items/Spreads/Raw count represent the per-set denominator.
    const totalWeight = abilitiesSum || itemsSum || rawCount || spreadsSum || movesSum / 4;

    const rawUsage = entry.usage;
    let usagePercent = 0;
    if (typeof rawUsage === "number" && Number.isFinite(rawUsage) && rawUsage >= 0) {
      usagePercent = clampPercent(rawUsage <= 1.0001 ? rawUsage * 100 : rawUsage);
    } else if (rawCount > 0 && totalBattles > 0) {
      usagePercent = clampPercent((rawCount / (totalBattles * 2)) * 100);
    }

    const abilities = normalizeWeightedSection(
      entry.Abilities,
      abilitiesSum || totalWeight,
      (name) => getAbility(name)?.name ?? name,
    );
    const items = normalizeWeightedSection(
      entry.Items,
      itemsSum || totalWeight,
      (name) => getItem(name)?.name ?? name,
    );
    const moves = normalizeWeightedSection(
      entry.Moves,
      totalWeight,
      (name) => getMove(name)?.name ?? name,
    );
    const teammates = normalizeWeightedSection(
      entry.Teammates,
      totalWeight,
      (name) => getSpecies(name, regulationId)?.name ?? name,
      MAX_TEAMMATES,
    );

    // Parse spreads, auto-converting EVs -> SPs and merging identical (nature, sps) buckets.
    const spreadDenominator = spreadsSum || totalWeight;
    const spreadWeights = new Map<string, { nature: UsageSpread["nature"]; sps: UsageSpread["sps"]; weight: number }>();
    if (entry.Spreads && spreadDenominator > 0) {
      for (const [rawSpreadKey, weight] of Object.entries(entry.Spreads)) {
        if (isIgnoredUsageKey(rawSpreadKey)) continue;
        if (typeof weight !== "number" || !Number.isFinite(weight) || weight <= 0) continue;
        const colonIdx = rawSpreadKey.indexOf(":");
        if (colonIdx === -1) continue;
        const naturePart = rawSpreadKey.slice(0, colonIdx);
        const statsPart = rawSpreadKey.slice(colonIdx + 1);
        const parsedStats = parseEvOrSpSpread(statsPart);
        if (!parsedStats) continue;
        const nature = canonicalizeNature(naturePart);
        const key = spreadKey(nature, parsedStats.sps);
        const existing = spreadWeights.get(key);
        if (existing) {
          existing.weight += weight;
        } else {
          spreadWeights.set(key, { nature, sps: parsedStats.sps, weight });
        }
      }
    }

    const spreads: UsageSpread[] = [...spreadWeights.values()]
      .sort((a, b) => b.weight - a.weight)
      .slice(0, MAX_SPREADS)
      .map((item) => ({
        nature: item.nature,
        sps: item.sps,
        percent: clampPercent((item.weight / spreadDenominator) * 100),
      }));

    const rawLead =
      typeof entry.Leads === "number" && Number.isFinite(entry.Leads)
        ? entry.Leads
        : typeof entry["Lead usage"] === "number" && Number.isFinite(entry["Lead usage"])
          ? entry["Lead usage"]
          : undefined;
    const leadsPercent =
      rawLead !== undefined && rawLead >= 0
        ? clampPercent(rawLead <= 1.0001 ? rawLead * 100 : rawLead)
        : undefined;

    profiles[speciesId] = {
      species,
      speciesId,
      usagePercent: round2(usagePercent),
      abilities,
      items,
      moves,
      teammates,
      spreads,
      ...(leadsPercent !== undefined ? { leadsPercent } : {}),
    };
  }

  return profiles;
}

function buildSetFromProfile(
  profile: UsageProfile,
  regulationId: RegulationId,
  usedItemIds: Set<string>,
  dexFacade?: DexFacade,
): PokemonSet {
  const getSpecies = dexFacade ? dexFacade.getSpecies : defaultGetSpecies;
  const getItem = dexFacade ? dexFacade.getItem : defaultGetItem;
  const resolved = getSpecies(profile.species, regulationId);

  const ability = Object.keys(profile.abilities)[0] ?? "";
  let item = "";
  for (const candidateItem of Object.keys(profile.items)) {
    const resolvedItem = getItem(candidateItem);
    const itemId = resolvedItem ? resolvedItem.id : normalizeId(candidateItem);
    if (!itemId || usedItemIds.has(itemId)) continue;
    item = resolvedItem ? resolvedItem.name : candidateItem;
    usedItemIds.add(itemId);
    break;
  }

  const moves = Object.keys(profile.moves).slice(0, 4);
  const topSpread = profile.spreads[0];
  const nature = topSpread?.nature ?? "";
  const sps = topSpread ? { ...topSpread.sps } : emptyStatLine();
  const isMega = deriveIsMega(profile.species, item);

  return {
    species: resolved ? resolved.name : profile.species,
    speciesId: resolved ? resolved.id : profile.speciesId,
    dexNum: resolved ? resolved.num : 0,
    item,
    ability,
    level: CHAMPIONS_LEVEL,
    nature,
    sps,
    moves,
    isMega,
    ...(resolved ? { types: [...resolved.types] } : {}),
  };
}

/**
 * Synthesize representative meta sample teams from a usage table using
 * top-usage seeds and greedy teammate synergy (respecting Species Clause & Item Clause).
 */
export function synthesizeMetaSampleTeams(
  usageTable: Record<string, UsageProfile>,
  regulationId: RegulationId,
  options?: {
    eloCutoff?: number;
    limit?: number;
    dexFacade?: DexFacade;
    sourceProvider?: "smogon" | "pikalytics" | "munchstats" | "cbd";
  },
): Team[] {
  const getSpecies = options?.dexFacade ? options.dexFacade.getSpecies : defaultGetSpecies;
  const sourceProvider = options?.sourceProvider ?? "smogon";
  const providerLabel =
    sourceProvider === "pikalytics"
      ? "Pikalytics"
      : sourceProvider === "munchstats"
        ? "MunchStats"
        : sourceProvider === "cbd"
          ? "Champions Battle Data"
          : "Smogon";
  const sortedProfiles = Object.values(usageTable).sort(
    (a, b) =>
      b.usagePercent - a.usagePercent ||
      (a.usageRank ?? Number.MAX_SAFE_INTEGER) - (b.usageRank ?? Number.MAX_SAFE_INTEGER) ||
      a.species.localeCompare(b.species),
  );
  if (sortedProfiles.length === 0) return [];

  const profileById = new Map(sortedProfiles.map((p) => [p.speciesId, p]));
  const profileByNameId = new Map(sortedProfiles.map((p) => [normalizeId(p.species), p]));
  const limit = Math.max(1, Math.min(options?.limit ?? 10, sortedProfiles.length));
  const idScope =
    sourceProvider === "smogon"
      ? `${sourceProvider}:${regulationId}:${options?.eloCutoff ?? DEFAULT_SMOGON_ELO}`
      : `${sourceProvider}:${regulationId}:usage`;

  const teams: Team[] = [];
  const seenCompositions = new Set<string>();

  for (const seed of sortedProfiles) {
    if (teams.length >= limit) break;

    const chosen: UsageProfile[] = [seed];
    const usedBaseIds = new Set<string>();
    const seedSpecies = getSpecies(seed.species, regulationId);
    usedBaseIds.add(normalizeId(seedSpecies?.baseSpecies ?? seed.species));

    const tryAdd = (candidate: UsageProfile | undefined): boolean => {
      if (!candidate) return false;
      const sp = getSpecies(candidate.species, regulationId);
      const baseId = normalizeId(sp?.baseSpecies ?? candidate.species);
      if (usedBaseIds.has(baseId)) return false;
      usedBaseIds.add(baseId);
      chosen.push(candidate);
      return true;
    };

    const mateNames =
      Object.keys(seed.teammates).length > 0
        ? Object.keys(seed.teammates)
        : (seed.teammateRanks ?? []);
    for (const mateName of mateNames) {
      if (chosen.length >= 6) break;
      const mateKey = normalizeId(mateName);
      const mateProfile = profileById.get(mateKey) ?? profileByNameId.get(mateKey);
      tryAdd(mateProfile);
    }

    for (const fallback of sortedProfiles) {
      if (chosen.length >= 6) break;
      tryAdd(fallback);
    }

    if (chosen.length === 0) continue;
    const compositionKey = chosen
      .map((p) => p.speciesId)
      .sort()
      .join(",");
    if (seenCompositions.has(compositionKey)) continue;
    seenCompositions.add(compositionKey);

    const usedItemIds = new Set<string>();
    const pokemon = chosen.map((profile) =>
      buildSetFromProfile(profile, regulationId, usedItemIds, options?.dexFacade),
    );
    teams.push({
      id: stableTeamId(idScope, compositionKey),
      name: `${providerLabel} Meta #${teams.length + 1} (${seed.species})`,
      regulationId,
      pokemon,
      sourceProvider,
    });
  }

  return teams;
}

export class SmogonProvider implements MetaProvider {
  readonly id = "smogon" as const;
  readonly name = "Smogon Official Usage Stats";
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

  private async discoverMonths(): Promise<string[]> {
    const html = await cachedText(
      this.cache,
      "smogon:stats:index",
      SMOGON_STATS_INDEX_TTL_SECONDS,
      async () => {
        const res = await fetchText(`${SMOGON_STATS_BASE}/`, {
          fetchImpl: this.fetchImpl,
          timeoutMs: this.timeoutMs,
        });
        if (!res.ok) {
          throw new UpstreamError(
            `Failed to fetch Smogon stats index (HTTP ${res.status}).`,
            { url: `${SMOGON_STATS_BASE}/`, status: res.status },
          );
        }
        return res.text;
      },
    );

    const months = parseSmogonMonths(html);
    if (months.length === 0) {
      throw new UpstreamError("Could not find any published month directory in Smogon stats index.", {
        url: `${SMOGON_STATS_BASE}/`,
      });
    }
    return months;
  }

  async discoverLatestMonth(): Promise<string> {
    const months = await this.discoverMonths();
    return months[0]!;
  }

  private async fetchChaosForCutoff(
    month: string,
    formatId: string,
    cutoff: number,
  ): Promise<SmogonChaosFile | null> {
    const url = `${SMOGON_STATS_BASE}/${month}/chaos/${formatId}-${cutoff}.json`;
    const cacheKey = `smogon:chaos:${month}:${formatId}:${cutoff}`;
    const cached = await this.cache.get(cacheKey);
    if (cached !== null) {
      if (cached === SMOGON_CHAOS_NOT_FOUND_SENTINEL) {
        return null;
      }
      try {
        return JSON.parse(cached) as SmogonChaosFile;
      } catch {
        // Reload corrupted cache entry.
      }
    }

    const res = await fetchJson<SmogonChaosFile>(url, {
      fetchImpl: this.fetchImpl,
      timeoutMs: this.timeoutMs,
    });
    if (!res.ok) {
      if (res.status === 404) {
        // Negative-cache 404 chaos probes so unpublished regulations don't trigger repeated probe storms.
        await this.cache.set(
          cacheKey,
          SMOGON_CHAOS_NOT_FOUND_SENTINEL,
          SMOGON_STATS_INDEX_TTL_SECONDS,
        );
        return null;
      }
      throw new UpstreamError(
        `Failed to fetch Smogon chaos stats for ${formatId}-${cutoff} (HTTP ${res.status}).`,
        { url, status: res.status },
      );
    }

    await this.cache.set(cacheKey, JSON.stringify(res.data), SMOGON_CHAOS_TTL_SECONDS);
    return res.data;
  }

  private isSparseChaos(chaos: SmogonChaosFile | null, cutoff: number): boolean {
    if (!chaos || !chaos.data || Object.keys(chaos.data).length === 0) {
      return true;
    }
    const battles = chaos.info?.["number of battles"];
    if (typeof battles === "number") {
      if (battles < 1) return true;
      if (cutoff >= 1760 && battles < SPARSE_HIGH_ELO_MIN_BATTLES) return true;
    }
    return false;
  }

  async getUsageWithMeta(opts: GetUsageOptions): Promise<SmogonUsageResult> {
    const reg = getRegulation(opts.regulationId);
    const requestedElo = opts.eloCutoff ?? DEFAULT_SMOGON_ELO;
    const cutoffs = buildCutoffFallbackChain(requestedElo);
    const availableMonths = await this.discoverMonths();
    const monthsToCheck = availableMonths.slice(0, MAX_MONTH_LOOKBACK);
    const latestMonth = monthsToCheck[0]!;

    const tableCacheKey = `smogon:parsed:${latestMonth}:${reg.id}:${requestedElo}`;
    let resolvedResult: CachedSmogonUsage | null = null;
    const cached = await this.cache.get(tableCacheKey);
    if (cached !== null) {
      try {
        const parsed = JSON.parse(cached) as unknown;
        if (isValidCachedSmogonUsage(parsed)) {
          resolvedResult = parsed;
        }
      } catch {
        // Reload corrupted cache entry.
      }
    }

    if (!resolvedResult) {
      let bestSparse: ResolvedChaosCandidate | null = null;
      let resolvedChaos: ResolvedChaosCandidate | null = null;

      for (const month of monthsToCheck) {
        for (let i = 0; i < cutoffs.length; i++) {
          const cutoff = cutoffs[i]!;
          const isLastCutoff = i === cutoffs.length - 1;
          const chaos = await this.fetchChaosForCutoff(month, reg.smogonStatsFormatId, cutoff);
          if (!chaos) continue;
          const hasData = Boolean(chaos.data && Object.keys(chaos.data).length > 0);
          if (!hasData) continue;
          if (!isLastCutoff && this.isSparseChaos(chaos, cutoff)) {
            bestSparse ??= { chaos, month, cutoff };
            continue;
          }
          resolvedChaos = { chaos, month, cutoff };
          break;
        }
        if (resolvedChaos) break;
      }

      const chosen = resolvedChaos ?? bestSparse;
      if (!chosen) {
        throw new UpstreamDataUnavailableError(
          `Smogon has no published chaos stats for ${reg.name} (${reg.smogonStatsFormatId}) in ${monthsToCheck.join(", ")} (checked cutoffs: ${cutoffs.join(", ")}).`,
          { url: `${SMOGON_STATS_BASE}/${latestMonth}/chaos/` },
        );
      }

      const parsedTable = parseSmogonChaos(chosen.chaos, opts.regulationId, this.dexFacade);
      if (Object.keys(parsedTable).length === 0) {
        throw new UpstreamDataUnavailableError(
          `Smogon chaos stats for ${reg.name} (${reg.smogonStatsFormatId}) contained no valid species entries in ${monthsToCheck.join(", ")}.`,
          { url: `${SMOGON_STATS_BASE}/${latestMonth}/chaos/` },
        );
      }

      const infoCutoff = chosen.chaos.info?.cutoff;
      const actualEloCutoff =
        typeof infoCutoff === "number" && Number.isFinite(infoCutoff) && infoCutoff >= 0
          ? Math.floor(infoCutoff)
          : chosen.cutoff;
      const infoBattles = chosen.chaos.info?.["number of battles"];
      const battles =
        typeof infoBattles === "number" && Number.isFinite(infoBattles) && infoBattles >= 0
          ? Math.floor(infoBattles)
          : undefined;
      const formatId = chosen.chaos.info?.metagame?.trim() || reg.smogonStatsFormatId;

      const notes: string[] = [];
      if (chosen.month !== latestMonth) {
        notes.push(
          `Latest Smogon stats month (${latestMonth}) had no published ${reg.name} chaos data; using ${chosen.month}.`,
        );
      }
      if (actualEloCutoff !== requestedElo) {
        notes.push(
          `Requested Elo cutoff ${requestedElo}+ was unavailable or sparse; using ${actualEloCutoff}+.`,
        );
      }
      if (!resolvedChaos && bestSparse) {
        notes.push(
          battles !== undefined
            ? `Only sparse chaos data was available (${battles} battles).`
            : "Only sparse chaos data was available.",
        );
      }

      resolvedResult = {
        profiles: parsedTable,
        meta: {
          month: chosen.month,
          formatId,
          requestedEloCutoff: requestedElo,
          actualEloCutoff,
          ...(battles !== undefined ? { battles } : {}),
          notes,
        },
      };
      await this.cache.set(
        tableCacheKey,
        JSON.stringify(resolvedResult),
        SMOGON_CHAOS_TTL_SECONDS,
      );
    }

    if (!opts.species) {
      return {
        profiles: resolvedResult.profiles,
        meta: { ...resolvedResult.meta, notes: [...resolvedResult.meta.notes] },
      };
    }

    const getSpecies = this.dexFacade ? this.dexFacade.getSpecies : defaultGetSpecies;
    const resolved = getSpecies(opts.species, opts.regulationId);
    const speciesId = resolved ? resolved.id : normalizeId(opts.species);
    const profile = resolvedResult.profiles[speciesId];
    return {
      profiles: profile ? { [speciesId]: profile } : {},
      meta: { ...resolvedResult.meta, notes: [...resolvedResult.meta.notes] },
    };
  }

  async getUsage(opts: GetUsageOptions): Promise<Record<string, UsageProfile>> {
    const result = await this.getUsageWithMeta(opts);
    return result.profiles;
  }

  async listTopTeams(opts: ListTopTeamsOptions): Promise<Team[]> {
    const usage = await this.getUsage({
      regulationId: opts.regulationId,
      eloCutoff: opts.eloCutoff,
    });
    return synthesizeMetaSampleTeams(usage, opts.regulationId, {
      eloCutoff: opts.eloCutoff,
      limit: opts.limit,
      dexFacade: this.dexFacade,
    });
  }
}
