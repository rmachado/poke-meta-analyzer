import {
  CHAMPIONS_FIXED_IV,
  CHAMPIONS_LEVEL,
  DEFAULT_REGULATION,
  STAT_KEYS,
  calcEffectiveSpeed,
  deriveIsMega,
  getAbility as defaultGetAbility,
  getItem as defaultGetItem,
  getMove as defaultGetMove,
  getNatureMultiplier,
  getRegulation,
  getSpecies as defaultGetSpecies,
  normalizeId,
  resolveCalcSpecies,
  totalSp,
  type CalcPokemonInput,
  type CalcWeather,
  type CommonSpread,
  type DexFacade,
  type MetaArchetype,
  type MetaCore,
  type MetaThreat,
  type NatureName,
  type PokemonSet,
  type RegulationId,
  type SpeedLadderEntry,
  type StatLine,
  type Team,
  type ThreatModel,
  type ThreatModelSource,
} from "@poke-meta-analyzer/shared";
import {
  canonicalizeNature,
  clampToChampionsSps,
  emptyStatLine,
  fnv1aHash,
  spreadKey,
  type UsageProfile,
} from "../providers/base.js";
import { synthesizeMetaSampleTeams } from "../providers/smogon.js";

const MAX_CORE_SIZE_2 = 12;
const MAX_CORE_SIZE_3 = 8;
const MAX_ARCHETYPES = 12;
const MAX_USAGE_ARCHETYPES = 6;
const MAX_TEAMMATES = 12;
const MAX_COMMON_SPREADS = 10;
const DEFAULT_USAGE_TOP_N = 30;
const VARIANT_USAGE_THRESHOLD = 15;

interface WeatherSpeedAbility {
  readonly weather: Exclude<CalcWeather, "">;
  readonly label: string;
}

const WEATHER_SPEED_ABILITIES: Readonly<Record<string, WeatherSpeedAbility>> = {
  swiftswim: { weather: "Rain", label: "Swift Swim (Rain)" },
  chlorophyll: { weather: "Sun", label: "Chlorophyll (Sun)" },
  sandrush: { weather: "Sand", label: "Sand Rush (Sand)" },
  slushrush: { weather: "Snow", label: "Slush Rush (Snow)" },
};

export interface TeamThreatModelOptions {
  regulationId?: RegulationId;
  usageSnapshot?: Record<string, UsageProfile>;
  sourceSummary?: string;
  source?: ThreatModelSource;
  topN?: number;
  generatedAt?: string;
  dexFacade?: DexFacade;
}

export interface UsageThreatModelOptions {
  regulationId?: RegulationId;
  sourceProvider?: "smogon" | "pikalytics" | "munchstats" | "cbd";
  source?: ThreatModelSource;
  topN?: number;
  eloCutoff?: number;
  totalTeams?: number;
  sourceSummary?: string;
  generatedAt?: string;
  dexFacade?: DexFacade;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function clampPercent1(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return round1(Math.min(100, value));
}

function clampPercentExact(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.min(100, value);
}

function sortRecordDesc(record: Record<string, number>, limit?: number): Record<string, number> {
  const entries = Object.entries(record).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const sliced = limit !== undefined ? entries.slice(0, limit) : entries;
  return Object.fromEntries(sliced);
}

function mapToPercentRecord(
  counts: Map<string, number>,
  denominator: number,
  limit?: number,
): Record<string, number> {
  if (denominator <= 0) return {};
  const entries = [...counts.entries()]
    .map(([key, count]): [string, number] => [key, clampPercent1((count / denominator) * 100)])
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const sliced = limit !== undefined ? entries.slice(0, limit) : entries;
  return Object.fromEntries(sliced);
}

function resolveDexGetters(dexFacade?: DexFacade) {
  return {
    getSpecies: dexFacade ? dexFacade.getSpecies : defaultGetSpecies,
    getItem: dexFacade ? dexFacade.getItem : defaultGetItem,
    getAbility: dexFacade ? dexFacade.getAbility : defaultGetAbility,
    getMove: dexFacade ? dexFacade.getMove : defaultGetMove,
  };
}

function resolveCanonicalSpecies(
  rawName: string,
  regulationId: RegulationId,
  dexFacade?: DexFacade,
): { name: string; id: string; num: number; types?: string[]; baseStats?: StatLine } {
  const { getSpecies } = resolveDexGetters(dexFacade);
  const resolved = getSpecies(rawName, regulationId);
  if (resolved) {
    return {
      name: resolved.name,
      id: resolved.id,
      num: resolved.num,
      types: [...resolved.types],
      baseStats: { ...resolved.baseStats },
    };
  }
  return {
    name: rawName.trim(),
    id: normalizeId(rawName),
    num: 0,
  };
}

function normalizeIvsKey(ivs: PokemonSet["ivs"]): string {
  const parts = STAT_KEYS.map((key) => String(ivs?.[key] ?? CHAMPIONS_FIXED_IV));
  return parts.join("/");
}

function hasCustomIvs(ivs: PokemonSet["ivs"]): boolean {
  if (!ivs) return false;
  return STAT_KEYS.some((key) => ivs[key] !== undefined && ivs[key] !== CHAMPIONS_FIXED_IV);
}

function buildTeamContentHash(
  team: Team,
  regulationId: RegulationId,
  dexFacade?: DexFacade,
): string {
  const { getItem, getAbility, getMove } = resolveDexGetters(dexFacade);
  const signatures = team.pokemon
    .map((mon) => {
      const species = resolveCanonicalSpecies(mon.species, regulationId, dexFacade);
      const item = mon.item ? (getItem(mon.item)?.id ?? normalizeId(mon.item)) : "";
      const ability = mon.ability ? (getAbility(mon.ability)?.id ?? normalizeId(mon.ability)) : "";
      const nature = mon.nature ? normalizeId(mon.nature) : "";
      const sps = STAT_KEYS.map((k) => mon.sps[k]).join("/");
      const ivs = normalizeIvsKey(mon.ivs);
      const moves = mon.moves
        .map((m) => (m ? (getMove(m)?.id ?? normalizeId(m)) : ""))
        .filter(Boolean)
        .sort()
        .join(",");
      return `${species.id}@${item}|${ability}|${nature}|${sps}|${ivs}|${moves}`;
    })
    .sort();
  return fnv1aHash(signatures.join(";"));
}

/**
 * Deduplicate identical team inputs by team ID and canonical content hash,
 * preserving first-seen order.
 */
export function deduplicateTeams(
  teams: readonly Team[],
  regulationId: RegulationId = DEFAULT_REGULATION,
  dexFacade?: DexFacade,
): Team[] {
  const seenIds = new Set<string>();
  const seenHashes = new Set<string>();
  const result: Team[] = [];

  for (const team of teams) {
    if (!team.pokemon || team.pokemon.length === 0) continue;
    const id = team.id?.trim();
    if (id && seenIds.has(id)) continue;

    const hash = buildTeamContentHash(team, regulationId, dexFacade);
    if (seenHashes.has(hash)) continue;

    if (id) seenIds.add(id);
    seenHashes.add(hash);
    result.push(team);
  }

  return result;
}

/**
 * Build a sensible, Dex-derived SP benchmark spread (total = 66 SP, max 32 per stat)
 * used strictly as a last-resort fallback when neither observed spreads nor Smogon
 * usage spreads are available.
 */
export function buildBenchmarkSpread(
  speciesNameOrId: string,
  regulationId: RegulationId = DEFAULT_REGULATION,
  dexFacade?: DexFacade,
): { nature: NatureName | ""; sps: StatLine } {
  const resolved = resolveCanonicalSpecies(speciesNameOrId, regulationId, dexFacade);
  const stats = resolved.baseStats;
  if (!stats) {
    return {
      nature: "Careful",
      sps: { hp: 32, atk: 0, def: 17, spa: 0, spd: 17, spe: 0 },
    };
  }

  if (stats.atk > stats.spa + 15) {
    if (stats.spe >= 70) {
      return {
        nature: "Jolly",
        sps: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 },
      };
    }
    return {
      nature: "Adamant",
      sps: { hp: 32, atk: 32, def: 0, spa: 0, spd: 2, spe: 0 },
    };
  }

  if (stats.spa > stats.atk + 15) {
    if (stats.spe >= 70) {
      return {
        nature: "Timid",
        sps: { hp: 2, atk: 0, def: 0, spa: 32, spd: 0, spe: 32 },
      };
    }
    return {
      nature: "Modest",
      sps: { hp: 32, atk: 0, def: 0, spa: 32, spd: 2, spe: 0 },
    };
  }

  const bulkNature: NatureName = stats.def >= stats.spd ? "Bold" : "Careful";
  return {
    nature: bulkNature,
    sps: { hp: 32, atk: 0, def: 17, spa: 0, spd: 17, spe: 0 },
  };
}

function getUniqueTeamSpecies(
  team: Team,
  regulationId: RegulationId,
  dexFacade?: DexFacade,
): string[] {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const mon of team.pokemon) {
    const resolved = resolveCanonicalSpecies(mon.species, regulationId, dexFacade);
    if (!resolved.id || seen.has(resolved.id)) continue;
    seen.add(resolved.id);
    names.push(resolved.name);
  }
  return names.sort((a, b) => a.localeCompare(b));
}

function formatArchetypeName(species: readonly string[]): string {
  if (species.length === 0) return "Empty Team";
  if (species.length <= 3) return species.join(" / ");
  return `${species.slice(0, 3).join(" / ")} (+${species.length - 3})`;
}

/**
 * Detect recurring 2-mon cores (appearing on >= 2 teams OR >= 10% of sample, top 12)
 * and 3-mon cores (appearing on >= 2 teams, top 8) across teams.
 */
export function detectCores(
  teams: readonly Team[],
  regulationId: RegulationId = DEFAULT_REGULATION,
  dexFacade?: DexFacade,
): MetaCore[] {
  const totalTeams = teams.length;
  if (totalTeams === 0) return [];

  const pairCounts = new Map<string, { species: [string, string]; count: number }>();
  const tripleCounts = new Map<string, { species: [string, string, string]; count: number }>();

  for (const team of teams) {
    const unique = getUniqueTeamSpecies(team, regulationId, dexFacade);
    for (let i = 0; i < unique.length; i++) {
      for (let j = i + 1; j < unique.length; j++) {
        const a = unique[i]!;
        const b = unique[j]!;
        const pairKey = `${normalizeId(a)}|${normalizeId(b)}`;
        const existingPair = pairCounts.get(pairKey);
        if (existingPair) {
          existingPair.count += 1;
        } else {
          pairCounts.set(pairKey, { species: [a, b], count: 1 });
        }

        for (let k = j + 1; k < unique.length; k++) {
          const c = unique[k]!;
          const tripleKey = `${pairKey}|${normalizeId(c)}`;
          const existingTriple = tripleCounts.get(tripleKey);
          if (existingTriple) {
            existingTriple.count += 1;
          } else {
            tripleCounts.set(tripleKey, { species: [a, b, c], count: 1 });
          }
        }
      }
    }
  }

  // Exact integer form of `count >= 2 || (count / totalTeams) * 100 >= 10`.
  const meetsPairThreshold = (count: number): boolean =>
    count >= 2 || count * 10 >= totalTeams;
  const meetsTripleThreshold = (count: number): boolean => count >= 2;

  const cores2: MetaCore[] = [...pairCounts.values()]
    .filter((entry) => meetsPairThreshold(entry.count))
    .sort(
      (a, b) =>
        b.count - a.count || a.species.join("|").localeCompare(b.species.join("|")),
    )
    .slice(0, MAX_CORE_SIZE_2)
    .map((entry) => ({
      species: [...entry.species],
      size: 2,
      teamCount: entry.count,
      usagePercent: clampPercent1((entry.count / totalTeams) * 100),
    }));

  const cores3: MetaCore[] = [...tripleCounts.values()]
    .filter((entry) => meetsTripleThreshold(entry.count))
    .sort(
      (a, b) =>
        b.count - a.count || a.species.join("|").localeCompare(b.species.join("|")),
    )
    .slice(0, MAX_CORE_SIZE_3)
    .map((entry) => ({
      species: [...entry.species],
      size: 3,
      teamCount: entry.count,
      usagePercent: clampPercent1((entry.count / totalTeams) * 100),
    }));

  return [...cores2, ...cores3];
}

/**
 * Group teams by exact sorted species composition to produce full archetypes.
 */
export function detectArchetypes(
  teams: readonly Team[],
  regulationId: RegulationId = DEFAULT_REGULATION,
  dexFacade?: DexFacade,
): MetaArchetype[] {
  const totalTeams = teams.length;
  if (totalTeams === 0) return [];

  const groups = new Map<
    string,
    { species: string[]; sampleTeam: Team; teamCount: number }
  >();

  for (const team of teams) {
    const species = getUniqueTeamSpecies(team, regulationId, dexFacade);
    if (species.length === 0) continue;
    const key = species.map(normalizeId).join("|");
    const existing = groups.get(key);
    if (existing) {
      existing.teamCount += 1;
    } else {
      groups.set(key, { species, sampleTeam: team, teamCount: 1 });
    }
  }

  return [...groups.values()]
    .sort(
      (a, b) =>
        b.teamCount - a.teamCount || a.species.join("|").localeCompare(b.species.join("|")),
    )
    .slice(0, MAX_ARCHETYPES)
    .map((entry) => ({
      name: formatArchetypeName(entry.species),
      species: entry.species,
      sampleTeam: entry.sampleTeam,
      teamCount: entry.teamCount,
      usagePercent: clampPercent1((entry.teamCount / totalTeams) * 100),
    }));
}

function buildSpeedEntryForSet(
  set: PokemonSet,
  regulationId: RegulationId,
  extraNotes: readonly string[] = [],
): SpeedLadderEntry {
  const calcSet: CalcPokemonInput = { ...set, level: CHAMPIONS_LEVEL };
  const resolved = resolveCalcSpecies(calcSet, regulationId);
  const baseResult = calcEffectiveSpeed(calcSet, { regulationId });
  const tailwindResult = calcEffectiveSpeed(calcSet, { tailwind: true, regulationId });

  const abilityId = normalizeId(set.ability);
  const weatherAbility = WEATHER_SPEED_ABILITIES[abilityId];
  let weatherSpeed: number | undefined;
  if (weatherAbility) {
    weatherSpeed = calcEffectiveSpeed(calcSet, {
      weather: weatherAbility.weather,
      regulationId,
    }).effectiveSpeed;
  }

  const notes: string[] = [];
  const itemId = normalizeId(set.item);
  if (itemId === "choicescarf") {
    notes.push("Choice Scarf");
  } else if (itemId === "ironball" || itemId === "machobrace") {
    notes.push(set.item.trim());
  }
  if (weatherAbility) {
    notes.push(weatherAbility.label);
  }
  if (set.sps.spe === 0 && getNatureMultiplier(set.nature, "spe") < 1) {
    notes.push("Min Speed (0 SP, -Spe)");
  }
  for (const note of extraNotes) {
    if (!notes.includes(note)) notes.push(note);
  }

  return {
    species: resolved.dexSpecies.name,
    speciesId: resolved.dexSpecies.id,
    isMega: resolved.isMega,
    item: set.item,
    ability: set.ability,
    nature: set.nature,
    speSp: set.sps.spe,
    baseSpeed: resolved.dexSpecies.baseStats.spe,
    effectiveSpeed: baseResult.effectiveSpeed,
    tailwindSpeed: tailwindResult.effectiveSpeed,
    ...(weatherSpeed !== undefined ? { weatherSpeed } : {}),
    notes,
  };
}

/**
 * Build a sorted Meta Speed Ladder for all threats using `@poke-meta-analyzer/shared`'s
 * `calcEffectiveSpeed`, including Choice Scarf and weather speed-doubling ability
 * variants whenever those options have >= 15% usage on a threat.
 */
export function buildSpeedLadder(
  threats: readonly MetaThreat[],
  regulationId: RegulationId = DEFAULT_REGULATION,
): SpeedLadderEntry[] {
  const entries: SpeedLadderEntry[] = [];

  for (const threat of threats) {
    const baseSet = threat.pokemon;
    const baseEntry = buildSpeedEntryForSet(baseSet, regulationId);
    entries.push(baseEntry);

    // Emit Choice Scarf variant when Scarf has >= 15% usage and is not already the representative item.
    // Mega forms cannot hold Choice Scarf.
    const baseItemId = normalizeId(baseSet.item);
    if (!baseEntry.isMega && baseItemId !== "choicescarf") {
      const scarfPct = Object.entries(threat.itemDistribution).find(
        ([itemName]) => normalizeId(itemName) === "choicescarf",
      )?.[1];
      if (scarfPct !== undefined && scarfPct >= VARIANT_USAGE_THRESHOLD) {
        const scarfSet: PokemonSet = {
          ...baseSet,
          item: "Choice Scarf",
          isMega: deriveIsMega(baseSet.species, "Choice Scarf"),
        };
        entries.push(buildSpeedEntryForSet(scarfSet, regulationId));
      }
    }

    // Emit weather-ability variants when a speed-doubling ability has >= 15% usage
    // and differs from the representative ability.
    const baseAbilityId = normalizeId(baseSet.ability);
    for (const [abilityName, pct] of Object.entries(threat.abilityDistribution)) {
      if (pct < VARIANT_USAGE_THRESHOLD) continue;
      const abilityId = normalizeId(abilityName);
      if (abilityId === baseAbilityId) continue;
      if (!WEATHER_SPEED_ABILITIES[abilityId]) continue;

      const weatherSet: PokemonSet = {
        ...baseSet,
        ability: abilityName,
      };
      entries.push(buildSpeedEntryForSet(weatherSet, regulationId));
    }
  }

  return entries.sort(
    (a, b) =>
      b.effectiveSpeed - a.effectiveSpeed ||
      (b.weatherSpeed ?? 0) - (a.weatherSpeed ?? 0) ||
      b.tailwindSpeed - a.tailwindSpeed ||
      a.species.localeCompare(b.species) ||
      a.item.localeCompare(b.item) ||
      a.ability.localeCompare(b.ability),
  );
}

interface SpeciesAccumulator {
  species: string;
  speciesId: string;
  dexNum: number;
  types?: string[];
  teamsUsedOn: number;
  items: Map<string, number>;
  abilities: Map<string, number>;
  moves: Map<string, number>;
  teammates: Map<string, number>;
  spreads: Map<
    string,
    {
      nature: NatureName | "";
      sps: StatLine;
      count: number;
      ivCounts: Map<string, { ivs: NonNullable<PokemonSet["ivs"]>; count: number }>;
    }
  >;
  observedSpreadCount: number;
  observedNatures: Map<NatureName, number>;
  marginalNatures: Map<NatureName, { count: number; naturePercent?: number }>;
  marginalSpreads: Map<
    string,
    {
      nature: NatureName | "";
      sps: StatLine;
      count: number;
      naturePercent?: number;
      spreadPercent?: number;
    }
  >;
}

function buildMarginalSpreadMeta(spread: CommonSpread | undefined): PokemonSet["spreadMeta"] {
  if (!spread?.isMarginal) return undefined;
  return {
    isMarginal: true,
    ...(spread.naturePercent !== undefined ? { naturePercent: spread.naturePercent } : {}),
    spreadPercent: spread.percent,
  };
}

function incrementCount(map: Map<string, number>, key: string): void {
  map.set(key, (map.get(key) ?? 0) + 1);
}

function lookupUsageProfile(
  snapshot: Record<string, UsageProfile> | undefined,
  speciesId: string,
  regulationId: RegulationId,
  dexFacade?: DexFacade,
): UsageProfile | undefined {
  if (!snapshot) return undefined;
  const exact = snapshot[speciesId];
  if (exact) return exact;
  // In-game Champions sources (MunchStats / CBD) group Mega forms under their base species ID.
  const { getSpecies } = resolveDexGetters(dexFacade);
  const dex = getSpecies(speciesId, regulationId);
  if (dex?.baseSpecies) {
    const baseId = normalizeId(dex.baseSpecies);
    if (baseId && baseId !== speciesId) {
      return snapshot[baseId];
    }
  }
  return undefined;
}

function convertUsageSpreadsToCommon(
  profile: UsageProfile | undefined,
): CommonSpread[] {
  if (!profile || profile.spreads.length === 0) return [];
  return profile.spreads.slice(0, MAX_COMMON_SPREADS).map((spread) => ({
    nature: canonicalizeNature(spread.nature),
    sps: clampToChampionsSps(spread.sps),
    percent: clampPercent1(spread.percent),
    ...(spread.naturePercent !== undefined
      ? { naturePercent: clampPercent1(spread.naturePercent) }
      : {}),
    ...(spread.isMarginal ? { isMarginal: true } : {}),
  }));
}

/**
 * Build a deterministic ThreatModel from a list of teams (e.g. LabMaus/Pikalytics + user pastes).
 *
 * - Deduplicates identical team inputs by ID and content hash.
 * - Computes exact `usagePercent = round(teamsUsedOn / totalTeams * 100, 1)`.
 * - Computes `moveDistribution` / `itemDistribution` / `abilityDistribution` over `teamsUsedOn`
 *   so a move appearing on every set reports `100.0`, never `25.0`.
 * - Preserves observed SP spreads verbatim; enriches missing spreads from `usageSnapshot`
 *   when provided, falling back to a Dex-based SP benchmark only when no spread exists.
 */
export function buildThreatModelFromTeams(
  rawTeams: readonly Team[],
  options?: TeamThreatModelOptions,
): ThreatModel {
  const regulationId = options?.regulationId ?? DEFAULT_REGULATION;
  const reg = getRegulation(regulationId);
  const dexFacade = options?.dexFacade;
  const { getItem, getAbility, getMove } = resolveDexGetters(dexFacade);
  const generatedAt = options?.generatedAt ?? new Date().toISOString();

  const teams = deduplicateTeams(rawTeams, regulationId, dexFacade);
  const totalTeams = teams.length;

  const sourceSummary =
    options?.sourceSummary ??
    `${totalTeams} ${totalTeams === 1 ? "team" : "teams"} (${reg.name})`;

  if (totalTeams === 0) {
    return {
      regulationId,
      sourceSummary,
      ...(options?.source ? { source: options.source } : {}),
      totalTeams: 0,
      threats: [],
      cores: [],
      archetypes: [],
      speedLadder: [],
      generatedAt,
    };
  }

  const accumulators = new Map<string, SpeciesAccumulator>();

  for (const team of teams) {
    const teamSpeciesEntries: Array<{
      resolved: ReturnType<typeof resolveCanonicalSpecies>;
      mon: PokemonSet;
    }> = [];
    const seenSpeciesIds = new Set<string>();

    for (const mon of team.pokemon) {
      const resolved = resolveCanonicalSpecies(mon.species, regulationId, dexFacade);
      if (!resolved.id || seenSpeciesIds.has(resolved.id)) continue;
      seenSpeciesIds.add(resolved.id);
      teamSpeciesEntries.push({ resolved, mon });
    }

    for (const { resolved, mon } of teamSpeciesEntries) {
      let acc = accumulators.get(resolved.id);
      if (!acc) {
        acc = {
          species: resolved.name,
          speciesId: resolved.id,
          dexNum: resolved.num,
          ...(resolved.types ? { types: resolved.types } : {}),
          teamsUsedOn: 0,
          items: new Map(),
          abilities: new Map(),
          moves: new Map(),
          teammates: new Map(),
          spreads: new Map(),
          observedSpreadCount: 0,
          observedNatures: new Map(),
          marginalNatures: new Map(),
          marginalSpreads: new Map(),
        };
        accumulators.set(resolved.id, acc);
      }

      acc.teamsUsedOn += 1;

      const canonicalItem = mon.item.trim()
        ? (getItem(mon.item)?.name ?? mon.item.trim())
        : "";
      if (canonicalItem) {
        incrementCount(acc.items, canonicalItem);
      }

      const canonicalAbility = mon.ability.trim()
        ? (getAbility(mon.ability)?.name ?? mon.ability.trim())
        : "";
      if (canonicalAbility) {
        incrementCount(acc.abilities, canonicalAbility);
      }

      const seenMoves = new Set<string>();
      for (const rawMove of mon.moves) {
        const trimmed = rawMove.trim();
        if (!trimmed) continue;
        const canonicalMove = getMove(trimmed)?.name ?? trimmed;
        const moveId = normalizeId(canonicalMove);
        if (!moveId || seenMoves.has(moveId)) continue;
        seenMoves.add(moveId);
        incrementCount(acc.moves, canonicalMove);
      }

      for (const other of teamSpeciesEntries) {
        if (other.resolved.id === resolved.id) continue;
        incrementCount(acc.teammates, other.resolved.name);
      }

      const isMarginalSet = Boolean(mon.spreadMeta?.isMarginal);
      if (mon.nature && !isMarginalSet) {
        acc.observedNatures.set(mon.nature, (acc.observedNatures.get(mon.nature) ?? 0) + 1);
      }

      // Preserve observed SP spread verbatim. Never count synthetic marginal pairings
      // (e.g. Pikalytics "Top on ladder" nature + spread) as observed joint spreads.
      const monSps: StatLine | null = totalSp(mon.sps) > 0 ? clampToChampionsSps(mon.sps) : null;

      if (isMarginalSet) {
        if (monSps) {
          const key = spreadKey(mon.nature, monSps);
          const existing = acc.marginalSpreads.get(key);
          if (existing) {
            existing.count += 1;
          } else {
            acc.marginalSpreads.set(key, {
              nature: mon.nature,
              sps: monSps,
              count: 1,
              ...(mon.spreadMeta?.naturePercent !== undefined
                ? { naturePercent: mon.spreadMeta.naturePercent }
                : {}),
              ...(mon.spreadMeta?.spreadPercent !== undefined
                ? { spreadPercent: mon.spreadMeta.spreadPercent }
                : {}),
            });
          }
        } else if (mon.nature) {
          const existing = acc.marginalNatures.get(mon.nature);
          if (existing) {
            existing.count += 1;
          } else {
            acc.marginalNatures.set(mon.nature, {
              count: 1,
              ...(mon.spreadMeta?.naturePercent !== undefined
                ? { naturePercent: mon.spreadMeta.naturePercent }
                : {}),
            });
          }
        }
        continue;
      }

      // If missing (`totalSp === 0`), enrich from usage snapshot when provided rather
      // than guessing max-max. Skip counting marginal snapshot spreads as observed.
      let nature: NatureName | "" = mon.nature;
      let sps: StatLine | null = monSps;
      let snapshotWasMarginal = false;

      if (!sps) {
        const snapshotSpread = lookupUsageProfile(
          options?.usageSnapshot,
          resolved.id,
          regulationId,
          dexFacade,
        )?.spreads[0];
        if (snapshotSpread) {
          if (snapshotSpread.isMarginal) {
            snapshotWasMarginal = true;
          } else {
            sps = clampToChampionsSps(snapshotSpread.sps);
            if (!nature) {
              nature = canonicalizeNature(snapshotSpread.nature);
            }
          }
        }
      }

      if (sps && !snapshotWasMarginal) {
        const key = spreadKey(nature, sps);
        let spreadBucket = acc.spreads.get(key);
        if (!spreadBucket) {
          spreadBucket = { nature, sps, count: 0, ivCounts: new Map() };
          acc.spreads.set(key, spreadBucket);
        }
        spreadBucket.count += 1;
        acc.observedSpreadCount += 1;

        if (hasCustomIvs(mon.ivs) && mon.ivs) {
          const ivKey = normalizeIvsKey(mon.ivs);
          const existingIv = spreadBucket.ivCounts.get(ivKey);
          if (existingIv) {
            existingIv.count += 1;
          } else {
            spreadBucket.ivCounts.set(ivKey, { ivs: { ...mon.ivs }, count: 1 });
          }
        }
      }
    }
  }

  let threats: MetaThreat[] = [...accumulators.values()]
    .map((acc): MetaThreat => {
      const itemDistribution = mapToPercentRecord(acc.items, acc.teamsUsedOn);
      const abilityDistribution = mapToPercentRecord(acc.abilities, acc.teamsUsedOn);
      const moveDistribution = mapToPercentRecord(acc.moves, acc.teamsUsedOn);
      const teammates = mapToPercentRecord(acc.teammates, acc.teamsUsedOn, MAX_TEAMMATES);

      const repItem = Object.keys(itemDistribution)[0] ?? "";
      const repAbility = Object.keys(abilityDistribution)[0] ?? "";
      const repMoves = Object.keys(moveDistribution).slice(0, 4);

      const sortedSpreads = [...acc.spreads.values()].sort(
        (a, b) => b.count - a.count || spreadKey(a.nature, a.sps).localeCompare(spreadKey(b.nature, b.sps)),
      );

      let repNature: NatureName | "";
      let repSps: StatLine;
      let repIvs: PokemonSet["ivs"] | undefined;
      let repSpreadMeta: PokemonSet["spreadMeta"] | undefined;
      let commonSpreads: CommonSpread[];

      if (sortedSpreads.length > 0 && acc.observedSpreadCount > 0) {
        const topSpread = sortedSpreads[0]!;
        repNature = topSpread.nature;
        repSps = { ...topSpread.sps };

        const topIv = [...topSpread.ivCounts.values()].sort((a, b) => b.count - a.count)[0];
        if (topIv && topIv.count * 2 >= topSpread.count) {
          repIvs = { ...topIv.ivs };
        }

        commonSpreads = sortedSpreads.slice(0, MAX_COMMON_SPREADS).map((entry) => ({
          nature: entry.nature,
          sps: { ...entry.sps },
          percent: clampPercent1((entry.count / acc.observedSpreadCount) * 100),
        }));
      } else {
        const snapshotCommon = convertUsageSpreadsToCommon(
          lookupUsageProfile(options?.usageSnapshot, acc.speciesId, regulationId, dexFacade),
        );
        const sortedMarginalSpreads = [...acc.marginalSpreads.values()].sort(
          (a, b) =>
            b.count - a.count ||
            spreadKey(a.nature, a.sps).localeCompare(spreadKey(b.nature, b.sps)),
        );
        if (snapshotCommon.length > 0) {
          repNature = snapshotCommon[0]!.nature;
          repSps = { ...snapshotCommon[0]!.sps };
          repSpreadMeta = buildMarginalSpreadMeta(snapshotCommon[0]);
          commonSpreads = snapshotCommon;
        } else if (sortedMarginalSpreads.length > 0) {
          const topMarginal = sortedMarginalSpreads[0]!;
          repNature = topMarginal.nature;
          repSps = { ...topMarginal.sps };
          repSpreadMeta = {
            isMarginal: true,
            ...(topMarginal.naturePercent !== undefined
              ? { naturePercent: clampPercent1(topMarginal.naturePercent) }
              : {}),
            ...(topMarginal.spreadPercent !== undefined
              ? { spreadPercent: clampPercent1(topMarginal.spreadPercent) }
              : {}),
          };
          commonSpreads = sortedMarginalSpreads.slice(0, MAX_COMMON_SPREADS).map((entry) => ({
            nature: entry.nature,
            sps: { ...entry.sps },
            percent: clampPercent1(entry.spreadPercent ?? 0),
            ...(entry.naturePercent !== undefined
              ? { naturePercent: clampPercent1(entry.naturePercent) }
              : {}),
            isMarginal: true,
          }));
        } else {
          const topObservedNature = [...acc.observedNatures.entries()].sort(
            (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
          )[0]?.[0];
          const topMarginalNature = [...acc.marginalNatures.entries()].sort(
            (a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0]),
          )[0];

          if (!topObservedNature && topMarginalNature) {
            const [marginalNature, meta] = topMarginalNature;
            repNature = marginalNature;
            repSps = emptyStatLine();
            repSpreadMeta = {
              isMarginal: true,
              ...(meta.naturePercent !== undefined
                ? { naturePercent: clampPercent1(meta.naturePercent) }
                : {}),
            };
            commonSpreads = [];
          } else {
            const benchmark = buildBenchmarkSpread(acc.species, regulationId, dexFacade);
            repNature = topObservedNature ?? benchmark.nature;
            repSps = benchmark.sps;
            commonSpreads = [
              {
                nature: repNature,
                sps: { ...repSps },
                percent: 100,
              },
            ];
          }
        }
      }

      const pokemon: PokemonSet = {
        species: acc.species,
        speciesId: acc.speciesId,
        dexNum: acc.dexNum,
        item: repItem,
        ability: repAbility,
        level: CHAMPIONS_LEVEL,
        nature: repNature,
        sps: repSps,
        ...(repIvs ? { ivs: repIvs } : {}),
        moves: repMoves,
        isMega: deriveIsMega(acc.species, repItem),
        ...(acc.types ? { types: acc.types } : {}),
        ...(repSpreadMeta ? { spreadMeta: repSpreadMeta } : {}),
      };

      return {
        pokemon,
        teamsUsedOn: acc.teamsUsedOn,
        usagePercent: clampPercent1((acc.teamsUsedOn / totalTeams) * 100),
        itemDistribution,
        abilityDistribution,
        moveDistribution,
        teammates,
        commonSpreads,
      };
    })
    .sort(
      (a, b) =>
        b.usagePercent - a.usagePercent ||
        b.teamsUsedOn - a.teamsUsedOn ||
        a.pokemon.species.localeCompare(b.pokemon.species),
    );

  if (options?.topN !== undefined && options.topN > 0) {
    threats = threats.slice(0, options.topN);
  }

  const cores = detectCores(teams, regulationId, dexFacade);
  const archetypes = detectArchetypes(teams, regulationId, dexFacade);
  const speedLadder = buildSpeedLadder(threats, regulationId);

  return {
    regulationId,
    sourceSummary,
    ...(options?.source ? { source: options.source } : {}),
    totalTeams,
    threats,
    cores,
    archetypes,
    speedLadder,
    generatedAt,
  };
}

/**
 * Derive a `UsageProfile` snapshot covering **every** species appearing in
 * `rawTeams` (untruncated by `topN`).
 *
 * Used by team/paste analysis mode so `buildCounterMatrix` / `buildRosterPool`
 * populate accurate field-level `usagePercent`, `isFromUsage: true`, and
 * observed sets rather than leaving every candidate at `0%`.
 */
export function buildUsageSnapshotFromTeams(
  rawTeams: readonly Team[],
  options?: Pick<TeamThreatModelOptions, "regulationId" | "dexFacade" | "usageSnapshot">,
): Record<string, UsageProfile> {
  const fullModel = buildThreatModelFromTeams(rawTeams, {
    regulationId: options?.regulationId,
    dexFacade: options?.dexFacade,
    ...(options?.usageSnapshot ? { usageSnapshot: options.usageSnapshot } : {}),
    topN: undefined,
  });

  const snapshot: Record<string, UsageProfile> = {};
  for (const threat of fullModel.threats) {
    snapshot[threat.pokemon.speciesId] = {
      species: threat.pokemon.species,
      speciesId: threat.pokemon.speciesId,
      usagePercent: threat.usagePercent,
      ...(threat.usageRank !== undefined ? { usageRank: threat.usageRank } : {}),
      abilities: { ...threat.abilityDistribution },
      items: { ...threat.itemDistribution },
      moves: { ...threat.moveDistribution },
      teammates: { ...threat.teammates },
      ...(threat.teammateRanks ? { teammateRanks: [...threat.teammateRanks] } : {}),
      spreads: threat.commonSpreads.map((s) => ({
        nature: s.nature,
        sps: { ...s.sps },
        percent: s.percent,
        ...(s.naturePercent !== undefined ? { naturePercent: s.naturePercent } : {}),
        ...(s.isMarginal !== undefined ? { isMarginal: s.isMarginal } : {}),
      })),
    };
  }
  return snapshot;
}

function normalizePercentRecord(
  raw: Record<string, number>,
  limit?: number,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [key, val] of Object.entries(raw)) {
    const trimmed = key.trim();
    if (!trimmed || !Number.isFinite(val) || val <= 0) continue;
    out[trimmed] = clampPercent1(val);
  }
  return sortRecordDesc(out, limit);
}

/**
 * Derive ranked 2-mon (top 12) and 3-mon (top 8) cores from ranked teammate lists
 * (e.g. MunchStats / CBD in-game data) when co-occurrence percentages are absent.
 *
 * Uses mutual teammate-rank affinity without fabricating percentages (`usagePercent: 0`,
 * 1-based `rank`).
 */
function detectCoresFromRankedTeammates(
  profileById: ReadonlyMap<string, UsageProfile>,
  regulationId: RegulationId,
  dexFacade?: DexFacade,
): MetaCore[] {
  const mateRankByPair = new Map<string, number>();

  for (const profile of profileById.values()) {
    const ranks = profile.teammateRanks ?? [];
    for (let i = 0; i < ranks.length; i++) {
      const mateName = ranks[i]!;
      const mateResolved = resolveCanonicalSpecies(mateName, regulationId, dexFacade);
      const mateId = mateResolved.id || normalizeId(mateName);
      if (!profileById.has(mateId) || mateId === profile.speciesId) continue;
      const key = `${profile.speciesId}->${mateId}`;
      if (!mateRankByPair.has(key)) {
        mateRankByPair.set(key, i + 1);
      }
    }
  }

  if (mateRankByPair.size === 0) return [];

  const ids = [...profileById.keys()].sort();
  const pairScore = new Map<
    string,
    { species: [string, string]; score: number; mutual: boolean }
  >();

  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const idA = ids[i]!;
      const idB = ids[j]!;
      const rAB = mateRankByPair.get(`${idA}->${idB}`);
      const rBA = mateRankByPair.get(`${idB}->${idA}`);
      if (rAB === undefined && rBA === undefined) continue;

      const pA = profileById.get(idA)!;
      const pB = profileById.get(idB)!;
      const rankA = pA.usageRank ?? 50;
      const rankB = pB.usageRank ?? 50;
      const ladderBonus = 0.25 / Math.sqrt(Math.max(1, rankA * rankB));

      const mutual = rAB !== undefined && rBA !== undefined;
      const score = mutual
        ? 1 / rAB + 1 / rBA + ladderBonus
        : 0.35 / (rAB ?? rBA!) + ladderBonus * 0.5;

      const speciesPair: [string, string] =
        pA.species.localeCompare(pB.species) <= 0
          ? [pA.species, pB.species]
          : [pB.species, pA.species];
      pairScore.set(`${idA}|${idB}`, { species: speciesPair, score, mutual });
    }
  }

  const allPairs = [...pairScore.values()].sort(
    (a, b) =>
      Number(b.mutual) - Number(a.mutual) ||
      b.score - a.score ||
      a.species.join("|").localeCompare(b.species.join("|")),
  );

  const cores2: MetaCore[] = allPairs.slice(0, MAX_CORE_SIZE_2).map((entry, idx) => ({
    species: [...entry.species],
    size: 2,
    teamCount: 0,
    usagePercent: 0,
    rank: idx + 1,
  }));

  const triples: Array<{ species: [string, string, string]; score: number; mutualCount: number }> =
    [];
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const idA = ids[i]!;
      const idB = ids[j]!;
      const ab = pairScore.get(`${idA}|${idB}`);
      if (!ab) continue;

      for (let k = j + 1; k < ids.length; k++) {
        const idC = ids[k]!;
        const ac = pairScore.get(`${idA}|${idC}`);
        const bc = pairScore.get(`${idB}|${idC}`);
        if (!ac || !bc) continue;

        const pA = profileById.get(idA)!;
        const pB = profileById.get(idB)!;
        const pC = profileById.get(idC)!;
        const sortedNames = [pA.species, pB.species, pC.species].sort((a, b) =>
          a.localeCompare(b),
        ) as [string, string, string];
        const mutualCount = Number(ab.mutual) + Number(ac.mutual) + Number(bc.mutual);
        triples.push({
          species: sortedNames,
          score: ab.score + ac.score + bc.score,
          mutualCount,
        });
      }
    }
  }

  triples.sort(
    (a, b) =>
      b.mutualCount - a.mutualCount ||
      b.score - a.score ||
      a.species.join("|").localeCompare(b.species.join("|")),
  );

  const cores3: MetaCore[] = triples.slice(0, MAX_CORE_SIZE_3).map((entry, idx) => ({
    species: [...entry.species],
    size: 3,
    teamCount: 0,
    usagePercent: 0,
    rank: idx + 1,
  }));

  return [...cores2, ...cores3];
}

/**
 * Derive estimated 2-mon (top 12) and 3-mon (top 8) cores from teammate
 * co-occurrence conditional percentages in usage statistics (or ranked teammate
 * affinity when only ranks are available, e.g. MunchStats / CBD).
 */
function detectCoresFromUsage(
  profiles: readonly UsageProfile[],
  totalTeams: number,
  regulationId: RegulationId,
  dexFacade?: DexFacade,
): MetaCore[] {
  if (profiles.length < 2) return [];

  const profileById = new Map<string, UsageProfile>();
  const matePctByPair = new Map<string, number>();

  for (const profile of profiles) {
    const resolved = resolveCanonicalSpecies(profile.species, regulationId, dexFacade);
    const id = resolved.id || profile.speciesId;
    profileById.set(id, { ...profile, species: resolved.name, speciesId: id });
  }

  for (const profile of profileById.values()) {
    for (const [mateName, pct] of Object.entries(profile.teammates)) {
      if (!Number.isFinite(pct) || pct <= 0) continue;
      const mateResolved = resolveCanonicalSpecies(mateName, regulationId, dexFacade);
      const mateId = mateResolved.id || normalizeId(mateName);
      if (!profileById.has(mateId) || mateId === profile.speciesId) continue;
      matePctByPair.set(`${profile.speciesId}->${mateId}`, Math.min(100, pct));
    }
  }

  if (matePctByPair.size === 0) {
    return detectCoresFromRankedTeammates(profileById, regulationId, dexFacade);
  }

  const pairUsage = new Map<string, { ids: [string, string]; species: [string, string]; usage: number }>();
  const ids = [...profileById.keys()].sort();

  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const idA = ids[i]!;
      const idB = ids[j]!;
      const pA = profileById.get(idA)!;
      const pB = profileById.get(idB)!;

      const pBGivenA = matePctByPair.get(`${idA}->${idB}`);
      const pAGivenB = matePctByPair.get(`${idB}->${idA}`);
      if (pBGivenA === undefined && pAGivenB === undefined) continue;

      const estimates: number[] = [];
      if (pBGivenA !== undefined) {
        estimates.push((pA.usagePercent * pBGivenA) / 100);
      }
      if (pAGivenB !== undefined) {
        estimates.push((pB.usagePercent * pAGivenB) / 100);
      }

      const avgEstimate = estimates.reduce((sum, v) => sum + v, 0) / estimates.length;
      const bounded = Math.min(pA.usagePercent, pB.usagePercent, avgEstimate);
      const usage = clampPercent1(bounded);
      if (usage <= 0) continue;

      const speciesPair: [string, string] =
        pA.species.localeCompare(pB.species) <= 0
          ? [pA.species, pB.species]
          : [pB.species, pA.species];
      pairUsage.set(`${idA}|${idB}`, { ids: [idA, idB], species: speciesPair, usage });
    }
  }

  const cores2: MetaCore[] = [...pairUsage.values()]
    .sort((a, b) => b.usage - a.usage || a.species.join("|").localeCompare(b.species.join("|")))
    .slice(0, MAX_CORE_SIZE_2)
    .map((entry) => ({
      species: [...entry.species],
      size: 2,
      teamCount: totalTeams > 0 ? Math.round((entry.usage / 100) * totalTeams) : 0,
      usagePercent: entry.usage,
    }));

  const tripleUsage = new Map<string, { species: [string, string, string]; usage: number }>();
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const idA = ids[i]!;
      const idB = ids[j]!;
      const pairAB = pairUsage.get(`${idA}|${idB}`);
      if (!pairAB) continue;

      for (let k = j + 1; k < ids.length; k++) {
        const idC = ids[k]!;
        const pairAC = pairUsage.get(`${idA}|${idC}`);
        const pairBC = pairUsage.get(`${idB}|${idC}`);
        if (!pairAC || !pairBC) continue;

        const pA = profileById.get(idA)!;
        const pB = profileById.get(idB)!;
        const pC = profileById.get(idC)!;

        const ests: number[] = [];
        const ba = matePctByPair.get(`${idA}->${idB}`);
        const ca = matePctByPair.get(`${idA}->${idC}`);
        if (ba !== undefined && ca !== undefined) {
          ests.push(pA.usagePercent * (ba / 100) * (ca / 100));
        }
        const ab = matePctByPair.get(`${idB}->${idA}`);
        const cb = matePctByPair.get(`${idB}->${idC}`);
        if (ab !== undefined && cb !== undefined) {
          ests.push(pB.usagePercent * (ab / 100) * (cb / 100));
        }
        const ac = matePctByPair.get(`${idC}->${idA}`);
        const bc = matePctByPair.get(`${idC}->${idB}`);
        if (ac !== undefined && bc !== undefined) {
          ests.push(pC.usagePercent * (ac / 100) * (bc / 100));
        }

        const rawEst =
          ests.length > 0
            ? ests.reduce((sum, v) => sum + v, 0) / ests.length
            : Math.min(pairAB.usage, pairAC.usage, pairBC.usage);
        const bounded = Math.min(pairAB.usage, pairAC.usage, pairBC.usage, rawEst);
        const usage = clampPercent1(bounded);
        if (usage <= 0) continue;

        const sortedNames = [pA.species, pB.species, pC.species].sort((a, b) =>
          a.localeCompare(b),
        ) as [string, string, string];
        tripleUsage.set(`${idA}|${idB}|${idC}`, { species: sortedNames, usage });
      }
    }
  }

  const cores3: MetaCore[] = [...tripleUsage.values()]
    .sort((a, b) => b.usage - a.usage || a.species.join("|").localeCompare(b.species.join("|")))
    .slice(0, MAX_CORE_SIZE_3)
    .map((entry) => ({
      species: [...entry.species],
      size: 3,
      teamCount: totalTeams > 0 ? Math.round((entry.usage / 100) * totalTeams) : 0,
      usagePercent: entry.usage,
    }));

  return [...cores2, ...cores3];
}

/**
 * Build a complete ThreatModel directly from Smogon or Pikalytics usage stats
 * without requiring team URLs.
 */
export function buildThreatModelFromUsage(
  usageTable: Record<string, UsageProfile>,
  options?: UsageThreatModelOptions,
): ThreatModel {
  const regulationId = options?.regulationId ?? DEFAULT_REGULATION;
  const reg = getRegulation(regulationId);
  const dexFacade = options?.dexFacade;
  const generatedAt = options?.generatedAt ?? new Date().toISOString();
  const totalTeams = options?.totalTeams ?? 0;
  const topN = Math.max(1, options?.topN ?? DEFAULT_USAGE_TOP_N);
  const sourceProvider: "smogon" | "pikalytics" | "munchstats" | "cbd" =
    options?.sourceProvider ??
    (options?.source?.provider === "pikalytics"
      ? "pikalytics"
      : options?.source?.provider === "munchstats"
        ? "munchstats"
        : options?.source?.provider === "cbd"
          ? "cbd"
          : "smogon");

  const eloSuffix =
    sourceProvider === "smogon" && options?.eloCutoff !== undefined
      ? `, ${options.eloCutoff}+`
      : "";
  const providerDisplayName =
    sourceProvider === "pikalytics"
      ? "Pikalytics Usage Stats"
      : sourceProvider === "munchstats"
        ? "MunchStats (In-Game Champions)"
        : sourceProvider === "cbd"
          ? "Champions Battle Data"
          : "Smogon Usage Stats";
  const sourceSummary =
    options?.sourceSummary ?? `${providerDisplayName} (${reg.name}${eloSuffix})`;

  const sortedProfiles = Object.values(usageTable)
    .sort(
      (a, b) =>
        b.usagePercent - a.usagePercent ||
        (a.usageRank ?? Number.MAX_SAFE_INTEGER) - (b.usageRank ?? Number.MAX_SAFE_INTEGER) ||
        a.species.localeCompare(b.species),
    )
    .slice(0, topN);

  if (sortedProfiles.length === 0) {
    return {
      regulationId,
      sourceSummary,
      ...(options?.source ? { source: options.source } : {}),
      totalTeams,
      threats: [],
      cores: [],
      archetypes: [],
      speedLadder: [],
      generatedAt,
    };
  }

  const threats: MetaThreat[] = sortedProfiles.map((profile): MetaThreat => {
    const resolved = resolveCanonicalSpecies(profile.species, regulationId, dexFacade);
    const itemDistribution = normalizePercentRecord(profile.items);
    const abilityDistribution = normalizePercentRecord(profile.abilities);
    const moveDistribution = normalizePercentRecord(profile.moves);
    const natureDistribution = profile.natures
      ? normalizePercentRecord(profile.natures)
      : undefined;
    const teammates = normalizePercentRecord(profile.teammates, MAX_TEAMMATES);

    const repItem = Object.keys(itemDistribution)[0] ?? "";
    const repAbility = Object.keys(abilityDistribution)[0] ?? "";
    const repMoves = Object.keys(moveDistribution).slice(0, 4);

    let commonSpreads: CommonSpread[] = convertUsageSpreadsToCommon(profile);
    let repNature: NatureName | "";
    let repSps: StatLine;

    if (commonSpreads.length > 0) {
      repNature = commonSpreads[0]!.nature;
      repSps = { ...commonSpreads[0]!.sps };
      // If spreads lacked a nature (marginal data), fall back to top marginal nature.
      if (!repNature && natureDistribution) {
        const topNatureEntry = Object.entries(natureDistribution)[0];
        if (topNatureEntry) {
          const parsedNature = canonicalizeNature(topNatureEntry[0]);
          if (parsedNature) {
            repNature = parsedNature;
            commonSpreads[0] = {
              ...commonSpreads[0]!,
              nature: parsedNature,
              naturePercent: topNatureEntry[1],
              isMarginal: true,
            };
          }
        }
      }
    } else {
      const benchmark = buildBenchmarkSpread(resolved.name, regulationId, dexFacade);
      repNature = benchmark.nature;
      repSps = emptyStatLine();
      Object.assign(repSps, benchmark.sps);
      commonSpreads = [
        {
          nature: repNature,
          sps: { ...repSps },
          percent: 100,
        },
      ];
    }

    const repSpreadMeta = buildMarginalSpreadMeta(commonSpreads[0]);
    const usagePercent = clampPercentExact(profile.usagePercent);
    const pokemon: PokemonSet = {
      species: resolved.name,
      speciesId: resolved.id,
      dexNum: resolved.num,
      item: repItem,
      ability: repAbility,
      level: CHAMPIONS_LEVEL,
      nature: repNature,
      sps: repSps,
      moves: repMoves,
      isMega: deriveIsMega(resolved.name, repItem),
      ...(resolved.types ? { types: resolved.types } : {}),
      ...(repSpreadMeta ? { spreadMeta: repSpreadMeta } : {}),
    };

    return {
      pokemon,
      teamsUsedOn: totalTeams > 0 ? Math.round((usagePercent / 100) * totalTeams) : 0,
      usagePercent,
      ...(profile.usageRank !== undefined ? { usageRank: profile.usageRank } : {}),
      ...(profile.teammateRanks && profile.teammateRanks.length > 0
        ? { teammateRanks: [...profile.teammateRanks] }
        : {}),
      itemDistribution,
      abilityDistribution,
      moveDistribution,
      ...(natureDistribution && Object.keys(natureDistribution).length > 0
        ? { natureDistribution }
        : {}),
      teammates,
      commonSpreads,
    };
  });

  const cores = detectCoresFromUsage(sortedProfiles, totalTeams, regulationId, dexFacade);

  const topUsageTable: Record<string, UsageProfile> = Object.fromEntries(
    sortedProfiles.map((p) => [p.speciesId, p]),
  );
  const sampleTeams = synthesizeMetaSampleTeams(topUsageTable, regulationId, {
    ...(sourceProvider === "smogon" && options?.eloCutoff !== undefined
      ? { eloCutoff: options.eloCutoff }
      : {}),
    limit: Math.min(MAX_USAGE_ARCHETYPES, sortedProfiles.length),
    dexFacade,
    sourceProvider,
  });
  const archetypes: MetaArchetype[] = sampleTeams.map((sampleTeam) => {
    const species = getUniqueTeamSpecies(sampleTeam, regulationId, dexFacade);
    return {
      name: formatArchetypeName(species),
      species,
      sampleTeam,
      teamCount: 0,
      usagePercent: 0,
    };
  });

  const speedLadder = buildSpeedLadder(threats, regulationId);

  return {
    regulationId,
    sourceSummary,
    ...(options?.source ? { source: options.source } : {}),
    totalTeams,
    threats,
    cores,
    archetypes,
    speedLadder,
    generatedAt,
  };
}
