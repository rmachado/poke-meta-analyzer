import {
  CHAMPIONS_LEVEL,
  CalcInputError,
  calcDamage,
  compareSpeed,
  getMove as defaultGetMove,
  normalizeId,
  type CalcFieldOptions,
  type CalcPokemonInput,
  type CounterCandidate,
  type CounterMatrix,
  type CounterRole,
  type DamageCalcResult,
  type DexFacade,
  type PokemonSet,
  type RegulationId,
  type SpeedRelation,
  type SurviveVerdict,
  type ThreatCounterReport,
  type ThreatModel,
} from "@poke-meta-analyzer/shared";
import type { UsageProfile } from "../providers/base.js";
import { buildRosterPool, type RosterPoolCandidate } from "./rosterPool.js";

const DEFAULT_TOP_PER_THREAT = 10;

const SPEED_CONTROL_MOVES = new Set([
  "tailwind",
  "trickroom",
  "icywind",
  "electroweb",
  "thunderwave",
]);

const REDIRECTOR_MOVES = new Set(["followme", "ragepowder"]);

const WEATHER_SETTER_ABILITIES = new Set([
  "drizzle",
  "drought",
  "sandstream",
  "snowwarning",
]);

export interface CounterMatrixOptions {
  pool?: readonly RosterPoolCandidate[];
  usageSnapshot?: Record<string, UsageProfile>;
  field?: CalcFieldOptions;
  topPerThreat?: number;
  /**
   * When true, expand the sliced candidate list with the top-ranked matches
   * from every `(role × survivability × meta-relevance)` client filter bucket
   * so filters never miss valid matches ranked outside `topPerThreat`.
   */
  ensureFilterCoverage?: boolean;
  generatedAt?: string;
  dexFacade?: DexFacade;
}

const FILTER_ROLE_BUCKETS: readonly ("all" | CounterRole)[] = [
  "all",
  "ohko-check",
  "bulky-check",
  "speed-control",
  "redirector",
  "fake-out-pivot",
  "weather-setter",
];
const FILTER_SURVIVE_BUCKETS = ["all", "always", "roll"] as const;
const FILTER_META_BUCKETS = [false, true] as const;

export function selectCounterCandidates(
  sortedCandidates: readonly CounterCandidate[],
  topPerThreat: number,
  ensureFilterCoverage: boolean,
): CounterCandidate[] {
  if (!ensureFilterCoverage) {
    return sortedCandidates.slice(0, topPerThreat);
  }

  const selectedIndices = new Set<number>();
  const addTopMatching = (
    limit: number,
    predicate: (candidate: CounterCandidate) => boolean,
  ): void => {
    let added = 0;
    for (let i = 0; i < sortedCandidates.length; i++) {
      if (!predicate(sortedCandidates[i]!)) continue;
      selectedIndices.add(i);
      added += 1;
      if (added >= limit) break;
    }
  };

  addTopMatching(topPerThreat, () => true);
  addTopMatching(topPerThreat, (c) => c.isFromUsage || c.usagePercent > 0);

  const comboLimit = Math.min(topPerThreat, 3);
  for (const role of FILTER_ROLE_BUCKETS) {
    for (const minSurvive of FILTER_SURVIVE_BUCKETS) {
      for (const metaOnly of FILTER_META_BUCKETS) {
        if (role === "all" && minSurvive === "all") continue;
        addTopMatching(comboLimit, (c) => {
          if (role !== "all" && !c.roles.includes(role)) return false;
          if (minSurvive === "always" && c.surviveVerdict !== "always") return false;
          if (minSurvive === "roll" && c.surviveVerdict === "never") return false;
          if (metaOnly && !c.isFromUsage && c.usagePercent <= 0) return false;
          return true;
        });
      }
    }
  }

  return [...selectedIndices]
    .sort((a, b) => a - b)
    .map((idx) => sortedCandidates[idx]!);
}

export function emptyDamageResult(defenderHp = 1): DamageCalcResult {
  return {
    move: "—",
    moveType: "Normal",
    category: "Status",
    rolls: Array.from({ length: 16 }, () => 0),
    minDamage: 0,
    maxDamage: 0,
    minPercent: 0,
    maxPercent: 0,
    defenderHp,
    effectiveness: 1,
    koChance: { n: 0, chance: 0, text: "no attacking move" },
    desc: "no attacking move",
  };
}

export function toCalcInput(set: PokemonSet): CalcPokemonInput {
  return {
    species: set.species,
    speciesId: set.speciesId,
    dexNum: set.dexNum,
    item: set.item,
    ability: set.ability,
    level: CHAMPIONS_LEVEL,
    nature: set.nature,
    sps: set.sps,
    ...(set.ivs ? { ivs: set.ivs } : {}),
    ...(set.gender ? { gender: set.gender } : {}),
    moves: set.moves,
    isMega: set.isMega,
  };
}

export interface AttackEvaluation {
  bestAttack: DamageCalcResult;
  maxEffectiveness: number;
  hasSuperEffective: boolean;
}

/**
 * Invert directional `CalcFieldOptions` when computing the reverse attack
 * (`defender` attacking `attacker`).
 *
 * - Symmetric global conditions (`gameType`, `weather`, `terrain`, `isGravity`) carry over.
 * - `attackerBoosts` / `defenderBoosts` and `attackerStatus` / `defenderStatus` swap sides.
 * - One-way forward modifiers (`isHelpingHand`, defender-side screens/`isFriendGuard`,
 *   `isCrit`, `isSpread`, `hits`) are omitted so they never leak onto the reverse calc.
 */
export function invertFieldOptions(field: CalcFieldOptions | undefined): CalcFieldOptions {
  if (!field) return { gameType: "Doubles" };
  return {
    gameType: field.gameType ?? "Doubles",
    weather: field.weather ?? "",
    terrain: field.terrain ?? "",
    ...(field.isGravity !== undefined ? { isGravity: field.isGravity } : {}),
    ...(field.defenderBoosts ? { attackerBoosts: field.defenderBoosts } : {}),
    ...(field.attackerBoosts ? { defenderBoosts: field.attackerBoosts } : {}),
    ...(field.defenderStatus !== undefined ? { attackerStatus: field.defenderStatus } : {}),
    ...(field.attackerStatus !== undefined ? { defenderStatus: field.attackerStatus } : {}),
  };
}

/**
 * Evaluate all damaging moves from `attacker` into `defender`, returning both
 * the highest-damage calc and the maximum type effectiveness across every move
 * (so a weaker super-effective move is never masked by a stronger neutral move).
 */
export function evaluateAttackOptions(
  attacker: CalcPokemonInput,
  defender: CalcPokemonInput,
  field: CalcFieldOptions | undefined,
  regulationId: RegulationId,
  getMove: DexFacade["getMove"],
): AttackEvaluation {
  let best: DamageCalcResult | null = null;
  let maxEffectiveness = 0;
  let hasSuperEffective = false;

  for (const moveName of attacker.moves ?? []) {
    const trimmed = moveName.trim();
    if (!trimmed) continue;
    const move = getMove(trimmed);
    if (move && move.category === "Status") continue;

    let res: DamageCalcResult;
    try {
      res = calcDamage(attacker, defender, trimmed, field, regulationId);
    } catch (err) {
      if (err instanceof CalcInputError) continue;
      throw err;
    }
    if (res.category === "Status") continue;

    if (res.effectiveness > maxEffectiveness) {
      maxEffectiveness = res.effectiveness;
    }
    if (res.effectiveness >= 2) {
      hasSuperEffective = true;
    }

    if (
      !best ||
      res.maxPercent > best.maxPercent ||
      (res.maxPercent === best.maxPercent && res.minPercent > best.minPercent) ||
      (res.maxPercent === best.maxPercent &&
        res.minPercent === best.minPercent &&
        res.koChance.chance > best.koChance.chance)
    ) {
      best = res;
    }
  }

  return {
    bestAttack: best ?? emptyDamageResult(),
    maxEffectiveness,
    hasSuperEffective,
  };
}

/**
 * Compute the best attacking damage calc from `attacker` into `defender`,
 * preserving both Pokémon's real observed spread, item, and active ability.
 */
export function findBestAttack(
  attacker: CalcPokemonInput,
  defender: CalcPokemonInput,
  field: CalcFieldOptions | undefined,
  regulationId: RegulationId,
  getMove: DexFacade["getMove"],
): DamageCalcResult {
  return evaluateAttackOptions(attacker, defender, field, regulationId, getMove).bestAttack;
}

export function deriveSurviveVerdict(threatReturn: DamageCalcResult): SurviveVerdict {
  if (threatReturn.koChance.n === 1) {
    return threatReturn.koChance.chance >= 1 ? "never" : "roll";
  }
  return "always";
}

export function deriveSurvivesTwoHits(threatReturn: DamageCalcResult): boolean {
  if (threatReturn.category === "Status" || threatReturn.maxDamage === 0) return true;
  if (threatReturn.koChance.n === 0 || threatReturn.koChance.n >= 3) return true;
  return threatReturn.maxPercent < 50;
}

export function computeSpeedRelations(
  subject: CalcPokemonInput,
  opponent: CalcPokemonInput,
  field: CalcFieldOptions | undefined,
  regulationId: RegulationId,
): {
  speedNormal: SpeedRelation;
  speedTailwind: SpeedRelation;
  speedTrickRoom: SpeedRelation;
} {
  const weather = field?.weather ?? "";
  const terrain = field?.terrain ?? "";

  try {
    const normal = compareSpeed(
      subject,
      [opponent],
      { weather, terrain, trickRoom: false },
      regulationId,
    ).comparisons[0]?.outcome ?? "tie";

    const tailwind = compareSpeed(
      subject,
      [opponent],
      { weather, terrain, subjectTailwind: true, trickRoom: false },
      regulationId,
    ).comparisons[0]?.outcome ?? "tie";

    const trickRoom = compareSpeed(
      subject,
      [opponent],
      { weather, terrain, trickRoom: true },
      regulationId,
    ).comparisons[0]?.outcome ?? "tie";

    return { speedNormal: normal, speedTailwind: tailwind, speedTrickRoom: trickRoom };
  } catch (err) {
    if (err instanceof CalcInputError) {
      return { speedNormal: "tie", speedTailwind: "tie", speedTrickRoom: "tie" };
    }
    throw err;
  }
}

function assignCounterRoles(
  candidate: PokemonSet,
  bestAttack: DamageCalcResult,
  surviveVerdict: SurviveVerdict,
  survivesTwoHits: boolean,
  speedNormal: SpeedRelation,
): CounterRole[] {
  const roles: CounterRole[] = [];
  const moveIds = new Set(candidate.moves.map((m) => normalizeId(m)).filter(Boolean));
  const abilityId = normalizeId(candidate.ability);

  const isOhko = bestAttack.koChance.n === 1 && bestAttack.koChance.chance >= 0.5;
  const is2hko = bestAttack.koChance.n === 1 || bestAttack.koChance.n === 2;

  if (isOhko && (speedNormal === "outspeeds" || surviveVerdict !== "never")) {
    roles.push("ohko-check");
  }
  if (survivesTwoHits && is2hko) {
    roles.push("bulky-check");
  }
  if ([...SPEED_CONTROL_MOVES].some((m) => moveIds.has(m))) {
    roles.push("speed-control");
  }
  if ([...REDIRECTOR_MOVES].some((m) => moveIds.has(m))) {
    roles.push("redirector");
  }
  if (moveIds.has("fakeout") || moveIds.has("partingshot") || abilityId === "intimidate") {
    roles.push("fake-out-pivot");
  }
  if (WEATHER_SETTER_ABILITIES.has(abilityId)) {
    roles.push("weather-setter");
  }

  return roles;
}

function computeCounterTiers(
  bestAttack: DamageCalcResult,
  surviveVerdict: SurviveVerdict,
  survivesTwoHits: boolean,
  speedNormal: SpeedRelation,
  usagePercent: number,
): {
  matchupTier: number;
  surviveTier: number;
  speedTier: number;
  score: number;
} {
  const isOhko = bestAttack.koChance.n === 1 && bestAttack.koChance.chance >= 0.5;
  const is2hko = bestAttack.koChance.n === 1 || bestAttack.koChance.n === 2;

  let matchupTier = 0;
  if (isOhko && (surviveVerdict === "always" || speedNormal === "outspeeds")) {
    matchupTier = 4; // OHKO + survive/outspeed
  } else if (is2hko && survivesTwoHits) {
    matchupTier = 3; // 2HKO + survive 2 hits (bulky check)
  } else if (isOhko) {
    matchupTier = 2; // OHKO-glass
  } else if (is2hko) {
    matchupTier = 1; // 2HKO
  }

  let surviveTier = 0;
  if (survivesTwoHits) {
    surviveTier = 3;
  } else if (surviveVerdict === "always") {
    surviveTier = 2;
  } else if (surviveVerdict === "roll") {
    surviveTier = 1;
  }

  const speedTier = speedNormal === "outspeeds" ? 2 : speedNormal === "tie" ? 1 : 0;
  const usageBonus = Math.max(0, Math.min(100, usagePercent));
  const score =
    Math.round(
      (matchupTier * 100000 + surviveTier * 10000 + speedTier * 1000 + usageBonus) * 10,
    ) / 10;

  return { matchupTier, surviveTier, speedTier, score };
}

/**
 * Evaluate a deterministic counter matrix across `threatModel.threats` using
 * each threat's **real observed spread, item, and active ability** without
 * overwriting it.
 *
 * Ranks genuine checks/counters strictly ahead of frail OHKO'd picks:
 * `(matchupTier DESC, surviveTier DESC, speedTier DESC, usageBonus DESC)`.
 */
export async function buildCounterMatrix(
  threatModel: ThreatModel,
  options?: CounterMatrixOptions,
): Promise<CounterMatrix> {
  const regulationId = threatModel.regulationId;
  const dexFacade = options?.dexFacade;
  const getMove = dexFacade ? dexFacade.getMove : defaultGetMove;
  const topPerThreat = Math.max(1, options?.topPerThreat ?? DEFAULT_TOP_PER_THREAT);
  const generatedAt = options?.generatedAt ?? new Date().toISOString();
  const field: CalcFieldOptions = { gameType: "Doubles", ...(options?.field ?? {}) };
  const reverseField = invertFieldOptions(field);

  const pool =
    options?.pool ??
    (await buildRosterPool({
      regulationId,
      usageSnapshot: options?.usageSnapshot,
      dexFacade,
    }));

  const threatReports: ThreatCounterReport[] = [];

  for (const threat of threatModel.threats) {
    const threatCalcInput = toCalcInput(threat.pokemon);
    const threatId = normalizeId(threat.pokemon.speciesId || threat.pokemon.species);
    const candidates: CounterCandidate[] = [];

    for (const entry of pool) {
      // Skip self-mirror entries (exact same species/form ID).
      if (normalizeId(entry.set.speciesId || entry.set.species) === threatId) {
        continue;
      }

      const candCalcInput = toCalcInput(entry.set);
      const bestAttack = findBestAttack(candCalcInput, threatCalcInput, field, regulationId, getMove);
      const threatReturn = findBestAttack(
        threatCalcInput,
        candCalcInput,
        reverseField,
        regulationId,
        getMove,
      );
      const surviveVerdict = deriveSurviveVerdict(threatReturn);
      const survivesTwoHits = deriveSurvivesTwoHits(threatReturn);
      const speeds = computeSpeedRelations(candCalcInput, threatCalcInput, field, regulationId);
      const roles = assignCounterRoles(
        entry.set,
        bestAttack,
        surviveVerdict,
        survivesTwoHits,
        speeds.speedNormal,
      );
      const tiers = computeCounterTiers(
        bestAttack,
        surviveVerdict,
        survivesTwoHits,
        speeds.speedNormal,
        entry.usagePercent,
      );

      candidates.push({
        pokemon: entry.set,
        threatSpecies: threat.pokemon.species,
        threatSpeciesId: threat.pokemon.speciesId,
        bestAttack,
        threatReturn,
        surviveVerdict,
        survivesTwoHits,
        speedNormal: speeds.speedNormal,
        speedTailwind: speeds.speedTailwind,
        speedTrickRoom: speeds.speedTrickRoom,
        roles,
        matchupTier: tiers.matchupTier,
        surviveTier: tiers.surviveTier,
        speedTier: tiers.speedTier,
        usagePercent: entry.usagePercent,
        score: tiers.score,
        isFromUsage: entry.isFromUsage,
      });
    }

    candidates.sort(
      (a, b) =>
        b.matchupTier - a.matchupTier ||
        b.surviveTier - a.surviveTier ||
        b.speedTier - a.speedTier ||
        b.usagePercent - a.usagePercent ||
        b.bestAttack.maxPercent - a.bestAttack.maxPercent ||
        a.threatReturn.maxPercent - b.threatReturn.maxPercent ||
        a.pokemon.species.localeCompare(b.pokemon.species),
    );

    threatReports.push({
      threatSpecies: threat.pokemon.species,
      threatSpeciesId: threat.pokemon.speciesId,
      usagePercent: threat.usagePercent,
      threatPokemon: threat.pokemon,
      counters: selectCounterCandidates(
        candidates,
        topPerThreat,
        Boolean(options?.ensureFilterCoverage),
      ),
    });
  }

  return {
    regulationId,
    poolSize: pool.length,
    threats: threatReports,
    generatedAt,
  };
}
