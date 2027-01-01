import {
  CHAMPIONS_LEVEL,
  DEFAULT_REGULATION,
  calcEffectiveSpeed,
  deriveIsMega,
  detectPlaystyle,
  getMove as defaultGetMove,
  getNatureMultiplier,
  getSpecies as defaultGetSpecies,
  getTypeEffectiveness as defaultGetTypeEffectiveness,
  normalizeId,
  resolveCalcSpecies,
  type CalcFieldOptions,
  type DefensiveProfile,
  type DefensiveRedFlag,
  type DefensiveTypeEntry,
  type DexFacade,
  type InterleavedSpeedEntry,
  type MatchupCell,
  type MatchupMatrix,
  type MatchupVerdict,
  type OffensiveCoverage,
  type OffensiveCoverageEntry,
  type PokemonSet,
  type RegulationId,
  type Team,
  type TeamEvaluation,
  type ThreatModel,
  type ValidationTeamInput,
} from "@poke-meta-analyzer/shared";
import { canonicalizeNature, clampToChampionsSps } from "../providers/base.js";
import {
  computeSpeedRelations,
  deriveSurviveVerdict,
  emptyDamageResult,
  evaluateAttackOptions,
  findBestAttack,
  invertFieldOptions,
  toCalcInput,
} from "./counterMatrix.js";
import { validateTeam } from "./validator.js";

const ALL_TYPES = [
  "Normal",
  "Fire",
  "Water",
  "Electric",
  "Grass",
  "Ice",
  "Fighting",
  "Poison",
  "Ground",
  "Flying",
  "Psychic",
  "Bug",
  "Rock",
  "Ghost",
  "Dragon",
  "Dark",
  "Steel",
  "Fairy",
] as const;

const WEATHER_SPEED_ABILITIES: Readonly<Record<string, { weather: "Rain" | "Sun" | "Sand" | "Snow"; label: string }>> = {
  swiftswim: { weather: "Rain", label: "Swift Swim (Rain)" },
  chlorophyll: { weather: "Sun", label: "Chlorophyll (Sun)" },
  sandrush: { weather: "Sand", label: "Sand Rush (Sand)" },
  slushrush: { weather: "Snow", label: "Slush Rush (Snow)" },
};

export interface EvaluateTeamInput {
  team: ValidationTeamInput;
  threatModel: ThreatModel;
  field?: CalcFieldOptions;
  regulationId?: RegulationId;
  generatedAt?: string;
  dexFacade?: DexFacade;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function normalizeTeamForEval(
  rawTeam: ValidationTeamInput,
  regulationId: RegulationId,
  dexFacade?: DexFacade,
): Team {
  const getSpecies = dexFacade ? dexFacade.getSpecies : defaultGetSpecies;

  const pokemon: PokemonSet[] = rawTeam.pokemon.map((raw) => {
    const resolved = raw.species.trim() ? getSpecies(raw.species, regulationId) : null;
    const species = resolved?.name ?? (raw.species.trim() || "Unknown");
    const speciesId = resolved?.id ?? (normalizeId(raw.species) || "unknown");
    const dexNum = resolved?.num ?? raw.dexNum ?? 0;
    const item = raw.item.trim();
    const ability = raw.ability.trim();
    const nature = canonicalizeNature(raw.nature);
    const sps = clampToChampionsSps({
      hp: Number.isFinite(raw.sps.hp) ? raw.sps.hp : 0,
      atk: Number.isFinite(raw.sps.atk) ? raw.sps.atk : 0,
      def: Number.isFinite(raw.sps.def) ? raw.sps.def : 0,
      spa: Number.isFinite(raw.sps.spa) ? raw.sps.spa : 0,
      spd: Number.isFinite(raw.sps.spd) ? raw.sps.spd : 0,
      spe: Number.isFinite(raw.sps.spe) ? raw.sps.spe : 0,
    });
    const moves = raw.moves.map((m) => m.trim()).filter(Boolean).slice(0, 4);
    const types = resolved ? [...resolved.types] : raw.types ? [...raw.types] : undefined;

    return {
      species,
      speciesId,
      dexNum,
      ...(raw.nickname?.trim() ? { nickname: raw.nickname.trim() } : {}),
      ...(raw.gender ? { gender: raw.gender } : {}),
      item,
      ability,
      level: CHAMPIONS_LEVEL,
      nature,
      sps,
      ...(raw.ivs
        ? {
            ivs: {
              ...(raw.ivs.hp !== undefined && Number.isFinite(raw.ivs.hp) ? { hp: Math.max(0, Math.min(31, Math.round(raw.ivs.hp))) } : {}),
              ...(raw.ivs.atk !== undefined && Number.isFinite(raw.ivs.atk) ? { atk: Math.max(0, Math.min(31, Math.round(raw.ivs.atk))) } : {}),
              ...(raw.ivs.def !== undefined && Number.isFinite(raw.ivs.def) ? { def: Math.max(0, Math.min(31, Math.round(raw.ivs.def))) } : {}),
              ...(raw.ivs.spa !== undefined && Number.isFinite(raw.ivs.spa) ? { spa: Math.max(0, Math.min(31, Math.round(raw.ivs.spa))) } : {}),
              ...(raw.ivs.spd !== undefined && Number.isFinite(raw.ivs.spd) ? { spd: Math.max(0, Math.min(31, Math.round(raw.ivs.spd))) } : {}),
              ...(raw.ivs.spe !== undefined && Number.isFinite(raw.ivs.spe) ? { spe: Math.max(0, Math.min(31, Math.round(raw.ivs.spe))) } : {}),
            },
          }
        : {}),
      moves,
      isMega: deriveIsMega(species, item),
      ...(types ? { types } : {}),
    };
  });

  return {
    id: rawTeam.id?.trim() || "evaluated-team",
    name: rawTeam.name?.trim() || "Evaluated Team",
    regulationId,
    pokemon,
    ...(rawTeam.sourceProvider ? { sourceProvider: rawTeam.sourceProvider } : {}),
    ...(rawTeam.sourceUrl ? { sourceUrl: rawTeam.sourceUrl } : {}),
    ...(rawTeam.record ? { record: rawTeam.record } : {}),
    ...(rawTeam.placement !== undefined ? { placement: rawTeam.placement } : {}),
  };
}

function getEffectiveTypes(
  mon: PokemonSet,
  regulationId: RegulationId,
  getSpecies: DexFacade["getSpecies"],
): string[] {
  try {
    return [...resolveCalcSpecies(toCalcInput(mon), regulationId).dexSpecies.types];
  } catch {
    if (mon.types && mon.types.length > 0) return [...mon.types];
    const resolved = getSpecies(mon.species, regulationId);
    return resolved ? [...resolved.types] : [];
  }
}

function computeDefensiveProfile(
  team: Team,
  threatModel: ThreatModel,
  regulationId: RegulationId,
  dexFacade?: DexFacade,
): DefensiveProfile {
  const getSpecies = dexFacade ? dexFacade.getSpecies : defaultGetSpecies;
  const getTypeEffectiveness = dexFacade
    ? dexFacade.getTypeEffectiveness
    : defaultGetTypeEffectiveness;

  const teamTypes = team.pokemon.map((mon) => ({
    species: mon.species,
    types: getEffectiveTypes(mon, regulationId, getSpecies),
  }));

  const threatTypes = threatModel.threats.map((threat) => ({
    usagePercent: threat.usagePercent,
    types: getEffectiveTypes(threat.pokemon, regulationId, getSpecies),
  }));

  const hasUsageWeights = threatTypes.some((t) => t.usagePercent > 0);
  const totalThreats = threatTypes.length;

  const types: DefensiveTypeEntry[] = [];
  const redFlags: DefensiveRedFlag[] = [];

  for (const atkType of ALL_TYPES) {
    let weakCount = 0;
    let quadWeakCount = 0;
    let resistCount = 0;
    let immuneCount = 0;
    const weakPokemon: string[] = [];
    const resistPokemon: string[] = [];
    const immunePokemon: string[] = [];

    for (const member of teamTypes) {
      if (member.types.length === 0) continue;
      const mult = getTypeEffectiveness(atkType, member.types);
      if (mult === 0) {
        immuneCount += 1;
        immunePokemon.push(member.species);
      } else if (mult >= 4) {
        weakCount += 1;
        quadWeakCount += 1;
        weakPokemon.push(member.species);
      } else if (mult >= 2) {
        weakCount += 1;
        weakPokemon.push(member.species);
      } else if (mult <= 0.5) {
        resistCount += 1;
        resistPokemon.push(member.species);
      }
    }

    let metaThreatCount = 0;
    let usageSum = 0;
    for (const threat of threatTypes) {
      if (threat.types.includes(atkType)) {
        metaThreatCount += 1;
        usageSum += threat.usagePercent;
      }
    }

    const metaPrevalencePercent = hasUsageWeights
      ? round1(Math.min(100, usageSum))
      : totalThreats > 0
        ? round1((metaThreatCount / totalThreats) * 100)
        : 0;

    const isRedFlag =
      weakCount >= 3 &&
      metaThreatCount >= 1 &&
      (metaPrevalencePercent >= 15 || metaThreatCount >= Math.max(1, Math.ceil(totalThreats * 0.25)));

    types.push({
      type: atkType,
      weakCount,
      quadWeakCount,
      resistCount,
      immuneCount,
      weakPokemon,
      resistPokemon,
      immunePokemon,
      metaThreatCount,
      metaPrevalencePercent,
      isRedFlag,
    });

    if (isRedFlag) {
      redFlags.push({
        type: atkType,
        weakCount,
        metaThreatCount,
        metaPrevalencePercent,
        weakPokemon,
        reason: `${weakCount} team members weak to ${atkType}, with ${metaThreatCount} meta threat${metaThreatCount === 1 ? "" : "s"} carrying ${atkType} STAB (${metaPrevalencePercent}% prevalence)`,
      });
    }
  }

  redFlags.sort(
    (a, b) =>
      b.weakCount - a.weakCount ||
      b.metaPrevalencePercent - a.metaPrevalencePercent ||
      a.type.localeCompare(b.type),
  );

  return { types, redFlags };
}

function deriveMatchupVerdict(
  bestAttack: ReturnType<typeof emptyDamageResult>,
  threatReturn: ReturnType<typeof emptyDamageResult>,
  speedNormal: "outspeeds" | "slower" | "tie",
): MatchupVerdict {
  const teamHits = bestAttack.koChance.n >= 1 && bestAttack.koChance.n <= 4 ? bestAttack.koChance.n : 99;
  const threatHits = threatReturn.koChance.n >= 1 && threatReturn.koChance.n <= 4 ? threatReturn.koChance.n : 99;

  if (teamHits === 1 && threatHits === 1) {
    const teamLikely = bestAttack.koChance.chance >= 0.5;
    const threatLikely = threatReturn.koChance.chance >= 0.5;
    if (teamLikely && !threatLikely) return "favored";
    if (threatLikely && !teamLikely) return "unfavored";
    if (speedNormal === "outspeeds") return "favored";
    if (speedNormal === "slower") return "unfavored";
    return "even";
  }

  if (teamHits < threatHits) {
    return "favored";
  }

  if (threatHits < teamHits) {
    return "unfavored";
  }

  if (teamHits <= 4 && threatHits <= 4) {
    if (speedNormal === "outspeeds") return "favored";
    if (speedNormal === "slower") return "unfavored";
    return "even";
  }

  // Neither side gets a 4HKO or better: compare raw damage percentages.
  const diff = bestAttack.maxPercent - threatReturn.maxPercent;
  if (diff >= 15) return "favored";
  if (diff <= -15) return "unfavored";
  return "even";
}

function buildInterleavedSpeedLadder(
  team: Team,
  threatModel: ThreatModel,
  regulationId: RegulationId,
): InterleavedSpeedEntry[] {
  const entries: InterleavedSpeedEntry[] = threatModel.speedLadder.map((entry) => ({
    ...entry,
    source: "meta" as const,
  }));

  for (let slot = 0; slot < team.pokemon.length; slot++) {
    const mon = team.pokemon[slot]!;
    const calcInput = toCalcInput(mon);
    let baseSpeed = 0;
    let effectiveSpeed = 0;
    let tailwindSpeed = 0;
    let weatherSpeed: number | undefined;
    let resolvedName = mon.species;
    let resolvedId = mon.speciesId;
    let isMega = mon.isMega;
    const notes: string[] = [];

    try {
      const resolved = resolveCalcSpecies(calcInput, regulationId);
      resolvedName = resolved.dexSpecies.name;
      resolvedId = resolved.dexSpecies.id;
      isMega = resolved.isMega;
      baseSpeed = resolved.dexSpecies.baseStats.spe;
      effectiveSpeed = calcEffectiveSpeed(calcInput, { regulationId }).effectiveSpeed;
      tailwindSpeed = calcEffectiveSpeed(calcInput, { tailwind: true, regulationId }).effectiveSpeed;

      const weatherAbility = WEATHER_SPEED_ABILITIES[normalizeId(mon.ability)];
      if (weatherAbility) {
        weatherSpeed = calcEffectiveSpeed(calcInput, {
          weather: weatherAbility.weather,
          regulationId,
        }).effectiveSpeed;
        notes.push(weatherAbility.label);
      }
    } catch {
      effectiveSpeed = mon.sps.spe;
      tailwindSpeed = effectiveSpeed * 2;
    }

    const itemId = normalizeId(mon.item);
    if (itemId === "choicescarf") {
      notes.push("Choice Scarf");
    } else if (itemId === "ironball" || itemId === "machobrace") {
      notes.push(mon.item.trim());
    }
    if (mon.sps.spe === 0 && getNatureMultiplier(mon.nature, "spe") < 1) {
      notes.push("Min Speed (0 SP, -Spe)");
    }

    entries.push({
      species: resolvedName,
      speciesId: resolvedId,
      isMega,
      item: mon.item,
      ability: mon.ability,
      nature: mon.nature,
      speSp: mon.sps.spe,
      baseSpeed,
      effectiveSpeed,
      tailwindSpeed,
      ...(weatherSpeed !== undefined ? { weatherSpeed } : {}),
      notes,
      source: "team",
      teamSlot: slot,
    });
  }

  return entries.sort(
    (a, b) =>
      b.effectiveSpeed - a.effectiveSpeed ||
      (b.weatherSpeed ?? 0) - (a.weatherSpeed ?? 0) ||
      b.tailwindSpeed - a.tailwindSpeed ||
      a.source.localeCompare(b.source) ||
      a.species.localeCompare(b.species),
  );
}

/**
 * Deterministically evaluate a user's team against a `ThreatModel`:
 * - Full `@pkmn/sim` legality validation (`ValidationResult`)
 * - Fixed playstyle detection (no `Weather Ball`, real Trick Room speed check)
 * - 18-type defensive profile with meta-weighted red flags
 * - Offensive coverage & coverage gaps per threat
 * - `6 × N` matchup matrix preserving every threat's real observed spread/item/ability
 * - Interleaved speed ladder
 */
export function evaluateTeam(input: EvaluateTeamInput): TeamEvaluation {
  const regulationId =
    input.regulationId ??
    input.team.regulationId ??
    input.threatModel.regulationId ??
    DEFAULT_REGULATION;
  const dexFacade = input.dexFacade;
  const getMove = dexFacade ? dexFacade.getMove : defaultGetMove;
  const generatedAt = input.generatedAt ?? new Date().toISOString();
  const field: CalcFieldOptions = { gameType: "Doubles", ...(input.field ?? {}) };
  const reverseField = invertFieldOptions(field);

  // 1. Authoritative validation runs on the raw unmodified team input.
  const validation = validateTeam(input.team, { regulationId });

  // 2. Normalized team copy guarantees valid schema bounds for calc & rendering.
  const team = normalizeTeamForEval(input.team, regulationId, dexFacade);

  // 3. Deterministic playstyle detection.
  const playstyle = detectPlaystyle(team, { regulationId, dexFacade });

  // 4. Defensive profile (all 18 attacking types + meta-weighted red flags).
  const defensiveProfile = computeDefensiveProfile(team, input.threatModel, regulationId, dexFacade);

  // 5. 6 × N matchup matrix & offensive coverage.
  const teamSpecies = team.pokemon.map((p) => p.species);
  const threatSpecies = input.threatModel.threats.map((t) => t.pokemon.species);
  const cells: MatchupCell[][] = [];
  const cellMaxEffectiveness: number[][] = [];
  const cellHasSuperEffective: boolean[][] = [];

  for (let slot = 0; slot < team.pokemon.length; slot++) {
    const mon = team.pokemon[slot]!;
    const monCalc = toCalcInput(mon);
    const row: MatchupCell[] = [];
    const effRow: number[] = [];
    const seRow: boolean[] = [];

    for (let tIdx = 0; tIdx < input.threatModel.threats.length; tIdx++) {
      const threat = input.threatModel.threats[tIdx]!;
      const threatCalc = toCalcInput(threat.pokemon);
      const attackEval = evaluateAttackOptions(monCalc, threatCalc, field, regulationId, getMove);
      const bestAttack = attackEval.bestAttack;
      const threatReturn = findBestAttack(
        threatCalc,
        monCalc,
        reverseField,
        regulationId,
        getMove,
      );
      const surviveVerdict = deriveSurviveVerdict(threatReturn);
      const speeds = computeSpeedRelations(monCalc, threatCalc, field, regulationId);
      const verdict = deriveMatchupVerdict(bestAttack, threatReturn, speeds.speedNormal);

      effRow.push(attackEval.maxEffectiveness);
      seRow.push(attackEval.hasSuperEffective);
      row.push({
        teamSlot: slot,
        teamSpecies: mon.species,
        threatIndex: tIdx,
        threatSpecies: threat.pokemon.species,
        threatSpeciesId: threat.pokemon.speciesId,
        bestAttack,
        threatReturn,
        surviveVerdict,
        speedNormal: speeds.speedNormal,
        speedTailwind: speeds.speedTailwind,
        speedTrickRoom: speeds.speedTrickRoom,
        verdict,
      });
    }

    cells.push(row);
    cellMaxEffectiveness.push(effRow);
    cellHasSuperEffective.push(seRow);
  }

  const matchupMatrix: MatchupMatrix = { teamSpecies, threatSpecies, cells };

  const coverageEntries: OffensiveCoverageEntry[] = [];
  const coverageGaps: OffensiveCoverageEntry[] = [];

  for (let tIdx = 0; tIdx < input.threatModel.threats.length; tIdx++) {
    const threat = input.threatModel.threats[tIdx]!;
    let bestSlot = 0;
    let bestSpecies = team.pokemon[0]?.species ?? "—";
    let bestCalc = emptyDamageResult();
    let maxEffectiveness = 0;
    let hasOhkoAnswer = false;
    let has2hkoAnswer = false;
    let hasSuperEffective = false;

    for (let slot = 0; slot < cells.length; slot++) {
      const cell = cells[slot]?.[tIdx];
      if (!cell) continue;
      const calc = cell.bestAttack;
      const slotMaxEff = cellMaxEffectiveness[slot]?.[tIdx] ?? 0;
      const slotHasSe = cellHasSuperEffective[slot]?.[tIdx] ?? false;

      if (slotMaxEff > maxEffectiveness) {
        maxEffectiveness = slotMaxEff;
      }
      if (slotHasSe) {
        hasSuperEffective = true;
      }
      if (calc.koChance.n === 1 && calc.koChance.chance >= 0.5) {
        hasOhkoAnswer = true;
      }
      if (calc.koChance.n === 1 || calc.koChance.n === 2) {
        has2hkoAnswer = true;
      }

      if (
        slot === 0 ||
        calc.maxPercent > bestCalc.maxPercent ||
        (calc.maxPercent === bestCalc.maxPercent && calc.minPercent > bestCalc.minPercent) ||
        (calc.maxPercent === bestCalc.maxPercent &&
          calc.minPercent === bestCalc.minPercent &&
          calc.effectiveness > bestCalc.effectiveness)
      ) {
        bestSlot = slot;
        bestSpecies = cell.teamSpecies;
        bestCalc = calc;
      }
    }

    const isCoverageGap = !has2hkoAnswer && !hasSuperEffective;
    const entry: OffensiveCoverageEntry = {
      threatSpecies: threat.pokemon.species,
      threatSpeciesId: threat.pokemon.speciesId,
      usagePercent: threat.usagePercent,
      bestAttackerSlot: bestSlot,
      bestAttackerSpecies: bestSpecies,
      bestMove: bestCalc.move,
      maxEffectiveness,
      bestCalc,
      hasOhkoAnswer,
      has2hkoAnswer,
      hasSuperEffective,
      isCoverageGap,
    };

    coverageEntries.push(entry);
    if (isCoverageGap) {
      coverageGaps.push(entry);
    }
  }

  const offensiveCoverage: OffensiveCoverage = {
    threats: coverageEntries,
    coverageGaps,
  };

  // 6. Interleaved speed ladder.
  const interleavedSpeedLadder = buildInterleavedSpeedLadder(
    team,
    input.threatModel,
    regulationId,
  );

  return {
    regulationId,
    team,
    validation,
    playstyle,
    defensiveProfile,
    offensiveCoverage,
    matchupMatrix,
    interleavedSpeedLadder,
    generatedAt,
  };
}
