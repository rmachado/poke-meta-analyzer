import {
  CHAMPIONS_LEVEL,
  DEFAULT_REGULATION,
  deriveIsMega,
  getAbility as defaultGetAbility,
  getItem as defaultGetItem,
  getLearnset as defaultGetLearnset,
  getLegalRoster as defaultGetLegalRoster,
  getMove as defaultGetMove,
  normalizeId,
  type DexFacade,
  type NatureName,
  type PokemonSet,
  type RegulationId,
  type RosterEntry,
  type StatLine,
} from "@poke-meta-analyzer/shared";
import {
  canonicalizeNature,
  clampToChampionsSps,
  type UsageProfile,
} from "../providers/base.js";

export interface RosterPoolCandidate {
  set: PokemonSet;
  baseStats: StatLine;
  usagePercent: number;
  usageRank?: number;
  isFromUsage: boolean;
}

export interface RosterPoolOptions {
  regulationId?: RegulationId;
  usageSnapshot?: Record<string, UsageProfile>;
  includeSpeciesIds?: readonly string[];
  dexFacade?: DexFacade;
}

const FAST_BENCHMARK_BASE_SPE = 95;

/**
 * Select a clean Champions-native SP benchmark spread (total = 66 SP, max 32 per stat)
 * and matching offensive nature for a roster pool candidate:
 * - Physical (`atk >= spa`): `Jolly` if `baseSpe >= 95`, else `Adamant`.
 * - Special (`spa > atk`): `Timid` if `baseSpe >= 95`, else `Modest`.
 */
export function buildPoolBenchmarkSpread(baseStats: StatLine): {
  nature: NatureName;
  sps: StatLine;
  category: "Physical" | "Special";
} {
  const isPhysical = baseStats.atk >= baseStats.spa;
  const isFast = baseStats.spe >= FAST_BENCHMARK_BASE_SPE;

  if (isPhysical) {
    if (isFast) {
      return {
        nature: "Jolly",
        sps: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 },
        category: "Physical",
      };
    }
    return {
      nature: "Adamant",
      sps: { hp: 32, atk: 32, def: 0, spa: 0, spd: 2, spe: 0 },
      category: "Physical",
    };
  }

  if (isFast) {
    return {
      nature: "Timid",
      sps: { hp: 2, atk: 0, def: 0, spa: 32, spd: 0, spe: 32 },
      category: "Special",
    };
  }
  return {
    nature: "Modest",
    sps: { hp: 32, atk: 0, def: 0, spa: 32, spd: 2, spe: 0 },
    category: "Special",
  };
}

interface ScoredMove {
  name: string;
  type: string;
  isStab: boolean;
  score: number;
}

function selectBenchmarkMoves(
  entry: RosterEntry,
  learnsetMoves: readonly string[],
  preferredCategory: "Physical" | "Special",
  getMove: DexFacade["getMove"],
): string[] {
  const typeSet = new Set(entry.types.map((t) => normalizeId(t)));
  const candidates: ScoredMove[] = [];
  let hasProtect = false;

  for (const moveName of learnsetMoves) {
    const moveId = normalizeId(moveName);
    if (moveId === "protect") {
      hasProtect = true;
      continue;
    }

    const move = getMove(moveName);
    if (!move || move.category === "Status") continue;
    if (move.isZ || move.isMax) continue;
    if (move.basePower <= 0) continue;
    if (move.priority < 0) continue;
    if (move.flags.recharge || move.flags.charge) continue;
    if (move.selfdestruct) continue;

    const acc = move.accuracy === true ? 100 : move.accuracy;
    if (acc < 85) continue;

    const isStab = typeSet.has(normalizeId(move.type));
    const matchesCategory = move.category === preferredCategory;
    const accFactor = acc / 100;
    const categoryFactor = matchesCategory ? 1.0 : 0.65;
    const stabFactor = isStab ? 1.5 : 1.0;
    const spreadFactor = move.target === "allAdjacentFoes" || move.target === "allAdjacent" ? 0.95 : 1.0;

    let penalty = 1.0;
    if (move.recoil) penalty *= 0.92;
    if (move.self?.boosts) {
      const drops = Object.values(move.self.boosts).filter((v) => v < 0);
      if (drops.length > 0) penalty *= 0.9;
    }

    const score = move.basePower * stabFactor * accFactor * categoryFactor * spreadFactor * penalty;
    candidates.push({
      name: move.name,
      type: move.type,
      isStab,
      score,
    });
  }

  candidates.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));

  const targetAttackCount = hasProtect ? 3 : 4;
  const chosen: string[] = [];
  const chosenTypes = new Set<string>();

  // 1. Best STAB move for each distinct STAB type (up to 2).
  for (const cand of candidates) {
    if (chosen.length >= Math.min(2, targetAttackCount)) break;
    if (!cand.isStab || chosenTypes.has(cand.type)) continue;
    chosen.push(cand.name);
    chosenTypes.add(cand.type);
  }

  // 2. Fill remaining attack slots with distinct-type coverage moves.
  for (const cand of candidates) {
    if (chosen.length >= targetAttackCount) break;
    if (chosenTypes.has(cand.type) || chosen.includes(cand.name)) continue;
    chosen.push(cand.name);
    chosenTypes.add(cand.type);
  }

  // 3. Backfill if species has limited move types.
  for (const cand of candidates) {
    if (chosen.length >= targetAttackCount) break;
    if (chosen.includes(cand.name)) continue;
    chosen.push(cand.name);
  }

  if (hasProtect && chosen.length < 4) {
    chosen.push("Protect");
  }

  return chosen;
}

function getPrimaryAbility(entry: RosterEntry): string {
  return entry.abilities["0"] ?? Object.values(entry.abilities)[0] ?? "";
}

function buildUsageCandidateSet(
  entry: RosterEntry,
  profile: UsageProfile,
  dexFacade?: DexFacade,
): PokemonSet | null {
  const getItem = dexFacade ? dexFacade.getItem : defaultGetItem;
  const getAbility = dexFacade ? dexFacade.getAbility : defaultGetAbility;
  const getMove = dexFacade ? dexFacade.getMove : defaultGetMove;

  const sortedItems = Object.entries(profile.items).sort((a, b) => b[1] - a[1]);
  const sortedAbilities = Object.entries(profile.abilities).sort((a, b) => b[1] - a[1]);
  const sortedMoves = Object.entries(profile.moves).sort((a, b) => b[1] - a[1]);

  let item = sortedItems[0]?.[0]?.trim() ?? "";
  if (item) {
    item = getItem(item)?.name ?? item;
  }
  if (entry.isMega && entry.megaStone) {
    item = entry.megaStone;
  }

  let ability = sortedAbilities[0]?.[0]?.trim() ?? "";
  if (ability) {
    ability = getAbility(ability)?.name ?? ability;
  }
  if (!ability) {
    ability = getPrimaryAbility(entry);
  }

  const moves: string[] = [];
  const seenMoves = new Set<string>();
  for (const [rawMove] of sortedMoves) {
    if (moves.length >= 4) break;
    const trimmed = rawMove.trim();
    if (!trimmed) continue;
    const canonical = getMove(trimmed)?.name ?? trimmed;
    const id = normalizeId(canonical);
    if (!id || seenMoves.has(id)) continue;
    seenMoves.add(id);
    moves.push(canonical);
  }

  if (moves.length === 0) {
    return null;
  }

  const benchmark = buildPoolBenchmarkSpread(entry.baseStats);
  let nature: NatureName | "" = benchmark.nature;
  let sps: StatLine = benchmark.sps;

  const topSpread = profile.spreads[0];
  if (topSpread) {
    const parsedNature = canonicalizeNature(topSpread.nature);
    nature = parsedNature || benchmark.nature;
    sps = clampToChampionsSps(topSpread.sps);
  }

  return {
    species: entry.name,
    speciesId: entry.id,
    dexNum: entry.num,
    item,
    ability,
    level: CHAMPIONS_LEVEL,
    nature,
    sps,
    moves,
    isMega: deriveIsMega(entry.name, item),
    types: [...entry.types],
  };
}

/**
 * Build a deterministic benchmark set for a single legal roster entry using
 * its learnset, primary active ability, proper Mega Stone (if Mega), and a
 * Champions-native `<= 66` SP spread (`Jolly` for fast physical `baseSpe >= 95`).
 */
export function buildBenchmarkSetForEntry(
  entry: RosterEntry,
  learnsetMoves: readonly string[],
  dexFacade?: DexFacade,
): PokemonSet {
  const getMove = dexFacade ? dexFacade.getMove : defaultGetMove;
  const benchmark = buildPoolBenchmarkSpread(entry.baseStats);
  const moves = selectBenchmarkMoves(entry, learnsetMoves, benchmark.category, getMove);
  const item = entry.isMega ? (entry.megaStone ?? entry.requiredItem ?? "") : "";
  const ability = getPrimaryAbility(entry);

  return {
    species: entry.name,
    speciesId: entry.id,
    dexNum: entry.num,
    item,
    ability,
    level: CHAMPIONS_LEVEL,
    nature: benchmark.nature,
    sps: { ...benchmark.sps },
    moves,
    isMega: deriveIsMega(entry.name, item),
    types: [...entry.types],
  };
}

// Memoize benchmark-only pools per regulationId for fast repeat calls across requests.
// Keyed only when no custom `dexFacade` or `usageSnapshot` is supplied.
const cachedBenchmarkPools = new Map<RegulationId, RosterPoolCandidate[]>();

/**
 * Build the legal candidate pool for counter matrix evaluation from
 * `getLegalRoster(regulationId)`: base forms, selectable forms, and legal Megas.
 *
 * Uses observed top item/ability/moves/SP spread whenever `usageSnapshot` has
 * data for a species; otherwise constructs a deterministic benchmark set.
 */
export async function buildRosterPool(
  options?: RosterPoolOptions,
): Promise<RosterPoolCandidate[]> {
  const regulationId = options?.regulationId ?? DEFAULT_REGULATION;
  const dexFacade = options?.dexFacade;
  const usageSnapshot = options?.usageSnapshot;
  const includeFilter =
    options?.includeSpeciesIds && options.includeSpeciesIds.length > 0
      ? new Set(options.includeSpeciesIds.map(normalizeId))
      : null;

  const canUseCache = !dexFacade && !usageSnapshot && !includeFilter;
  if (canUseCache) {
    const cached = cachedBenchmarkPools.get(regulationId);
    if (cached) return cached;
  }

  const getLegalRoster = dexFacade ? dexFacade.getLegalRoster : defaultGetLegalRoster;
  const getLearnset = dexFacade ? dexFacade.getLearnset : defaultGetLearnset;

  const roster = getLegalRoster(regulationId);
  const candidates: RosterPoolCandidate[] = [];

  for (const entry of roster) {
    if (includeFilter && !includeFilter.has(entry.id) && !includeFilter.has(normalizeId(entry.name))) {
      continue;
    }

    const profile = usageSnapshot?.[entry.id];
    if (profile) {
      const usageSet = buildUsageCandidateSet(entry, profile, dexFacade);
      if (usageSet) {
        candidates.push({
          set: usageSet,
          baseStats: { ...entry.baseStats },
          usagePercent: profile.usagePercent,
          ...(profile.usageRank !== undefined ? { usageRank: profile.usageRank } : {}),
          isFromUsage: true,
        });
        continue;
      }
    }

    const learnsetMoves = await getLearnset(entry.id, regulationId);
    const benchmarkSet = buildBenchmarkSetForEntry(entry, learnsetMoves, dexFacade);
    candidates.push({
      set: benchmarkSet,
      baseStats: { ...entry.baseStats },
      usagePercent: profile?.usagePercent ?? 0,
      ...(profile?.usageRank !== undefined ? { usageRank: profile.usageRank } : {}),
      isFromUsage: false,
    });
  }

  if (canUseCache) {
    cachedBenchmarkPools.set(regulationId, candidates);
  }

  return candidates;
}
