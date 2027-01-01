import {
  CHAMPIONS_LEVEL,
  CHAMPIONS_MAX_STAT_SP,
  CHAMPIONS_MAX_TOTAL_SP,
  STAT_KEYS,
  calcDamage,
  calcEffectiveSpeed,
  calcEffectiveStats,
  compareSpeed,
  getSpecies,
  getTypeEffectiveness,
  normalizeId,
  resolveCalcSpecies,
  totalSp,
  type CalcFieldOptions,
  type CalcPokemonInput,
  type CalcTerrain,
  type CalcWeather,
  type DamageCalcResult,
  type DefensiveProfile,
  type MatchupVerdict,
  type MetaThreat,
  type PokemonSet,
  type RegulationId,
  type SpeedLadderEntry,
  type SpeedRelation,
  type StatBoosts,
  type StatKey,
  type StatLine,
  type SurviveVerdict,
  type ThreatModel,
} from "@poke-meta-analyzer/shared";

export interface HeatmapFieldState {
  tailwindOurs: boolean;
  tailwindTheirs: boolean;
  trickRoom: boolean;
  weather: CalcWeather;
  isReflect: boolean;
  isLightScreen: boolean;
  isHelpingHand: boolean;
}

export const HEATMAP_FIELD_DEFAULTS: HeatmapFieldState = {
  tailwindOurs: false,
  tailwindTheirs: false,
  trickRoom: false,
  weather: "",
  isReflect: false,
  isLightScreen: false,
  isHelpingHand: false,
};

export function isHeatmapFieldNormal(field: HeatmapFieldState): boolean {
  return (
    !field.tailwindOurs &&
    !field.tailwindTheirs &&
    !field.trickRoom &&
    field.weather === "" &&
    !field.isReflect &&
    !field.isLightScreen &&
    !field.isHelpingHand
  );
}

/** Extract the API-relevant CalcFieldOptions (damage modifiers) from heatmap toggles. */
export function toApiCalcField(field: HeatmapFieldState): CalcFieldOptions {
  return {
    gameType: "Doubles",
    weather: field.weather,
    terrain: "",
    ...(field.isReflect ? { isReflect: true } : {}),
    ...(field.isLightScreen ? { isLightScreen: true } : {}),
    ...(field.isHelpingHand ? { isHelpingHand: true } : {}),
  };
}

/** Cache key covering only fields that change server-computed damage numbers. */
export function getApiFieldKey(field: HeatmapFieldState): string {
  return JSON.stringify(toApiCalcField(field));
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

export function emptyDamageResult(move = "—", defenderHp = 1): DamageCalcResult {
  return {
    move,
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

export function deriveSurviveVerdict(threatReturn: DamageCalcResult): SurviveVerdict {
  if (threatReturn.koChance.n === 1) {
    return threatReturn.koChance.chance >= 1 ? "never" : "roll";
  }
  return "always";
}

/**
 * Matches server `deriveMatchupVerdict` in `packages/server/src/engine/evaluator.ts`
 * so speed-only field toggles (Tailwind ours/theirs, Trick Room) immediately
 * re-color heatmap cells consistently.
 */
export function deriveDisplayedVerdict(
  bestAttack: DamageCalcResult,
  threatReturn: DamageCalcResult,
  speedRelation: SpeedRelation,
): MatchupVerdict {
  const teamHits =
    bestAttack.koChance.n >= 1 && bestAttack.koChance.n <= 4 ? bestAttack.koChance.n : 99;
  const threatHits =
    threatReturn.koChance.n >= 1 && threatReturn.koChance.n <= 4 ? threatReturn.koChance.n : 99;

  if (teamHits === 1 && threatHits === 1) {
    const teamLikely = bestAttack.koChance.chance >= 0.5;
    const threatLikely = threatReturn.koChance.chance >= 0.5;
    if (teamLikely && !threatLikely) return "favored";
    if (threatLikely && !teamLikely) return "unfavored";
    if (speedRelation === "outspeeds") return "favored";
    if (speedRelation === "slower") return "unfavored";
    return "even";
  }

  if (teamHits < threatHits) {
    return "favored";
  }

  if (threatHits < teamHits) {
    return "unfavored";
  }

  if (teamHits <= 4 && threatHits <= 4) {
    if (speedRelation === "outspeeds") return "favored";
    if (speedRelation === "slower") return "unfavored";
    return "even";
  }

  const diff = bestAttack.maxPercent - threatReturn.maxPercent;
  if (diff >= 15) return "favored";
  if (diff <= -15) return "unfavored";
  return "even";
}

export function computeCellSpeedRelation(
  teamMon: PokemonSet,
  threatMon: PokemonSet,
  field: Pick<HeatmapFieldState, "weather" | "tailwindOurs" | "tailwindTheirs" | "trickRoom">,
  regulationId: RegulationId,
): SpeedRelation {
  try {
    return (
      compareSpeed(
        toCalcInput(teamMon),
        [toCalcInput(threatMon)],
        {
          weather: field.weather,
          subjectTailwind: field.tailwindOurs,
          opponentTailwind: field.tailwindTheirs,
          trickRoom: field.trickRoom,
        },
        regulationId,
      ).comparisons[0]?.outcome ?? "tie"
    );
  } catch {
    return "tie";
  }
}

export function getThreatsCarryingType(
  threats: readonly MetaThreat[],
  atkType: string,
  regulationId: RegulationId,
  limit = 6,
): MetaThreat[] {
  const target = atkType.toLowerCase();
  const matches = threats.filter((threat) => {
    const types =
      threat.pokemon.types && threat.pokemon.types.length > 0
        ? threat.pokemon.types
        : (getSpecies(threat.pokemon.species, regulationId)?.types ?? []);
    return types.some((t) => t.toLowerCase() === target);
  });
  return matches
    .sort((a, b) => b.usagePercent - a.usagePercent || a.pokemon.species.localeCompare(b.pokemon.species))
    .slice(0, limit);
}

export function formatCellKo(calc: DamageCalcResult): string {
  if (calc.category === "Status" || calc.maxPercent <= 0) {
    return "—";
  }
  if (calc.koChance.n === 1) {
    return "OHKO";
  }
  if (calc.koChance.n === 2) {
    return "2HKO";
  }
  return `${Math.round(calc.maxPercent)}%`;
}

export function speedArrowMeta(rel: SpeedRelation): {
  arrow: "▲" | "=" | "▼";
  label: string;
  className: string;
} {
  if (rel === "outspeeds") {
    return { arrow: "▲", label: "Outspeeds", className: "text-emerald-300" };
  }
  if (rel === "tie") {
    return { arrow: "=", label: "Speed tie", className: "text-amber-300" };
  }
  return { arrow: "▼", label: "Slower", className: "text-rose-300" };
}

export function verdictCellClasses(verdict: MatchupVerdict): {
  button: string;
  badge: string;
  label: string;
} {
  if (verdict === "favored") {
    return {
      button:
        "border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-100",
      badge: "text-emerald-300",
      label: "Favored",
    };
  }
  if (verdict === "unfavored") {
    return {
      button: "border-rose-500/40 bg-rose-500/15 hover:bg-rose-500/25 text-rose-100",
      badge: "text-rose-300",
      label: "Unfavored",
    };
  }
  return {
    button: "border-amber-500/40 bg-amber-500/15 hover:bg-amber-500/25 text-amber-100",
    badge: "text-amber-300",
    label: "Even",
  };
}

export function formatRollRange(rolls: readonly number[]): string {
  if (rolls.length === 0) return "—";
  return `(${rolls.join(", ")})`;
}

export function formatEffectivenessBadge(effectiveness: number): {
  label: string;
  className: string;
} | null {
  if (effectiveness === 0) {
    return { label: "0×", className: "border-slate-700 bg-slate-800 text-slate-400" };
  }
  if (effectiveness >= 4) {
    return { label: "4×", className: "border-emerald-400/60 bg-emerald-500/25 text-emerald-200" };
  }
  if (effectiveness >= 2) {
    return { label: "2×", className: "border-emerald-500/45 bg-emerald-500/15 text-emerald-300" };
  }
  if (effectiveness <= 0.25) {
    return { label: "¼×", className: "border-rose-500/45 bg-rose-500/15 text-rose-300" };
  }
  if (effectiveness <= 0.5) {
    return { label: "½×", className: "border-amber-500/45 bg-amber-500/15 text-amber-300" };
  }
  return null;
}

/**
 * Clamp a single stat SP adjustment within native Champions rules:
 * `0–32` per stat and `<= 66` total SP budget. If the current spread already
 * exceeds 66 (e.g. an illegal WIP team), reductions are always allowed.
 */
export function clampStatSpWithBudget(
  currentSps: StatLine,
  stat: StatKey,
  requested: number,
): StatLine {
  const safeRequested = Number.isFinite(requested) ? Math.round(requested) : 0;
  const clampedPerStat = Math.max(0, Math.min(CHAMPIONS_MAX_STAT_SP, safeRequested));
  const currentVal = currentSps[stat];

  if (clampedPerStat <= currentVal) {
    return { ...currentSps, [stat]: clampedPerStat };
  }

  const otherTotal = totalSp(currentSps) - currentVal;
  const maxAllowed = Math.max(
    currentVal,
    Math.min(CHAMPIONS_MAX_STAT_SP, CHAMPIONS_MAX_TOTAL_SP - otherTotal),
  );
  // If already over budget, do not allow further increases.
  const finalVal = otherTotal + currentVal > CHAMPIONS_MAX_TOTAL_SP ? currentVal : Math.min(clampedPerStat, maxAllowed);
  return { ...currentSps, [stat]: finalVal };
}

export function getMaxAllowedSpForStat(currentSps: StatLine, stat: StatKey): number {
  const currentVal = currentSps[stat];
  const otherTotal = totalSp(currentSps) - currentVal;
  if (otherTotal + currentVal >= CHAMPIONS_MAX_TOTAL_SP) {
    return currentVal;
  }
  return Math.max(
    currentVal,
    Math.min(CHAMPIONS_MAX_STAT_SP, CHAMPIONS_MAX_TOTAL_SP - otherTotal),
  );
}

export function isValidChampionsSpread(sps: StatLine): boolean {
  for (const key of STAT_KEYS) {
    const val = sps[key];
    if (!Number.isFinite(val) || !Number.isInteger(val) || val < 0 || val > CHAMPIONS_MAX_STAT_SP) {
      return false;
    }
  }
  return totalSp(sps) <= CHAMPIONS_MAX_TOTAL_SP;
}

export function spsEqual(a: StatLine, b: StatLine): boolean {
  return (
    a.hp === b.hp &&
    a.atk === b.atk &&
    a.def === b.def &&
    a.spa === b.spa &&
    a.spd === b.spd &&
    a.spe === b.spe
  );
}

export type SpreadModeOption = "auto" | "spread" | "single";

export interface InlineCalcOptions {
  weather: CalcWeather;
  terrain: CalcTerrain;
  spreadMode: SpreadModeOption;
  isHelpingHand: boolean;
  userCrit: boolean;
  threatCrit: boolean;
  userBurned: boolean;
  threatBurned: boolean;
  threatReflect: boolean;
  threatLightScreen: boolean;
  threatAuroraVeil: boolean;
  userReflect: boolean;
  userLightScreen: boolean;
  userAuroraVeil: boolean;
  userFriendGuard: boolean;
  userBoosts: StatBoosts;
  threatBoosts: StatBoosts;
  tailwindOurs: boolean;
  tailwindTheirs: boolean;
  trickRoom: boolean;
}

export function createInitialInlineCalcOptions(heatmapField: HeatmapFieldState): InlineCalcOptions {
  return {
    weather: heatmapField.weather,
    terrain: "",
    spreadMode: "auto",
    isHelpingHand: heatmapField.isHelpingHand,
    userCrit: false,
    threatCrit: false,
    userBurned: false,
    threatBurned: false,
    threatReflect: heatmapField.isReflect,
    threatLightScreen: heatmapField.isLightScreen,
    threatAuroraVeil: false,
    userReflect: false,
    userLightScreen: false,
    userAuroraVeil: false,
    userFriendGuard: false,
    userBoosts: {},
    threatBoosts: {},
    tailwindOurs: heatmapField.tailwindOurs,
    tailwindTheirs: heatmapField.tailwindTheirs,
    trickRoom: heatmapField.trickRoom,
  };
}

export interface MatchupBreakdown {
  userStats: StatLine | null;
  threatStats: StatLine | null;
  userMoves: DamageCalcResult[];
  threatMoves: DamageCalcResult[];
  bestUserMove: DamageCalcResult;
  bestThreatMove: DamageCalcResult;
  surviveVerdict: SurviveVerdict;
  speedRelation: SpeedRelation;
  userEffectiveSpeed: number;
  threatEffectiveSpeed: number;
  userSpeedModifiers: string[];
  threatSpeedModifiers: string[];
  verdict: MatchupVerdict;
}

function pickBestMove(results: readonly DamageCalcResult[]): DamageCalcResult {
  let best: DamageCalcResult | null = null;
  for (const res of results) {
    if (res.category === "Status") continue;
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
  return best ?? emptyDamageResult();
}

function cleanBoosts(boosts: StatBoosts): StatBoosts | undefined {
  const entries = Object.entries(boosts).filter(
    ([, val]) => typeof val === "number" && val !== 0,
  );
  if (entries.length === 0) return undefined;
  return Object.fromEntries(entries) as StatBoosts;
}

export function computeMatchupBreakdown(
  teamMon: PokemonSet,
  threatMon: PokemonSet,
  spsOverride: StatLine,
  options: InlineCalcOptions,
  regulationId: RegulationId,
): MatchupBreakdown {
  const tunedUserMon: PokemonSet = { ...teamMon, sps: spsOverride };
  const userInput = toCalcInput(tunedUserMon);
  const threatInput = toCalcInput(threatMon);

  let userStats: StatLine | null = null;
  let threatStats: StatLine | null = null;
  try {
    userStats = calcEffectiveStats(userInput, regulationId).rawStats;
  } catch {
    userStats = null;
  }
  try {
    threatStats = calcEffectiveStats(threatInput, regulationId).rawStats;
  } catch {
    threatStats = null;
  }

  const isSpread =
    options.spreadMode === "spread" ? true : options.spreadMode === "single" ? false : undefined;
  const userBoosts = cleanBoosts(options.userBoosts);
  const threatBoosts = cleanBoosts(options.threatBoosts);

  const forwardField: CalcFieldOptions = {
    gameType: "Doubles",
    weather: options.weather,
    terrain: options.terrain,
    ...(options.isHelpingHand ? { isHelpingHand: true } : {}),
    ...(options.userCrit ? { isCrit: true } : {}),
    ...(options.userBurned ? { attackerStatus: "brn" } : {}),
    ...(options.threatBurned ? { defenderStatus: "brn" } : {}),
    ...(options.threatReflect ? { isReflect: true } : {}),
    ...(options.threatLightScreen ? { isLightScreen: true } : {}),
    ...(options.threatAuroraVeil ? { isAuroraVeil: true } : {}),
    ...(isSpread !== undefined ? { isSpread } : {}),
    ...(userBoosts ? { attackerBoosts: userBoosts } : {}),
    ...(threatBoosts ? { defenderBoosts: threatBoosts } : {}),
  };

  const reverseField: CalcFieldOptions = {
    gameType: "Doubles",
    weather: options.weather,
    terrain: options.terrain,
    ...(options.threatCrit ? { isCrit: true } : {}),
    ...(options.threatBurned ? { attackerStatus: "brn" } : {}),
    ...(options.userBurned ? { defenderStatus: "brn" } : {}),
    ...(options.userReflect ? { isReflect: true } : {}),
    ...(options.userLightScreen ? { isLightScreen: true } : {}),
    ...(options.userAuroraVeil ? { isAuroraVeil: true } : {}),
    ...(options.userFriendGuard ? { isFriendGuard: true } : {}),
    ...(isSpread !== undefined ? { isSpread } : {}),
    ...(threatBoosts ? { attackerBoosts: threatBoosts } : {}),
    ...(userBoosts ? { defenderBoosts: userBoosts } : {}),
  };

  const userMoves = tunedUserMon.moves
    .map((m) => m.trim())
    .filter(Boolean)
    .slice(0, 4)
    .map((moveName) => {
      try {
        return calcDamage(userInput, threatInput, moveName, forwardField, regulationId);
      } catch (err) {
        const res = emptyDamageResult(moveName, threatStats?.hp ?? 1);
        res.desc = err instanceof Error ? err.message : `Unable to calculate ${moveName}`;
        res.koChance = { n: 0, chance: 0, text: "calc unavailable" };
        return res;
      }
    });

  const threatMoves = threatMon.moves
    .map((m) => m.trim())
    .filter(Boolean)
    .slice(0, 4)
    .map((moveName) => {
      try {
        return calcDamage(threatInput, userInput, moveName, reverseField, regulationId);
      } catch (err) {
        const res = emptyDamageResult(moveName, userStats?.hp ?? 1);
        res.desc = err instanceof Error ? err.message : `Unable to calculate ${moveName}`;
        res.koChance = { n: 0, chance: 0, text: "calc unavailable" };
        return res;
      }
    });

  let speedRelation: SpeedRelation = "tie";
  let userEffectiveSpeed = userStats?.spe ?? 0;
  let threatEffectiveSpeed = threatStats?.spe ?? 0;
  let userSpeedModifiers: string[] = [];
  let threatSpeedModifiers: string[] = [];

  try {
    const cmp = compareSpeed(
      userInput,
      [threatInput],
      {
        weather: options.weather,
        terrain: options.terrain,
        subjectTailwind: options.tailwindOurs,
        opponentTailwind: options.tailwindTheirs,
        trickRoom: options.trickRoom,
        subjectState: { stage: options.userBoosts.spe ?? 0 },
        opponentStates: [{ stage: options.threatBoosts.spe ?? 0 }],
      },
      regulationId,
    );
    userEffectiveSpeed = cmp.subjectEffectiveSpeed;
    userSpeedModifiers = cmp.subjectModifiers;
    const opp = cmp.comparisons[0];
    if (opp) {
      speedRelation = opp.outcome;
      threatEffectiveSpeed = opp.opponentEffectiveSpeed;
      threatSpeedModifiers = opp.opponentModifiers;
    }
  } catch {
    speedRelation = "tie";
  }

  const bestUserMove = pickBestMove(userMoves);
  const bestThreatMove = pickBestMove(threatMoves);
  const surviveVerdict = deriveSurviveVerdict(bestThreatMove);
  const verdict = deriveDisplayedVerdict(bestUserMove, bestThreatMove, speedRelation);

  return {
    userStats,
    threatStats,
    userMoves,
    threatMoves,
    bestUserMove,
    bestThreatMove,
    surviveVerdict,
    speedRelation,
    userEffectiveSpeed,
    threatEffectiveSpeed,
    userSpeedModifiers,
    threatSpeedModifiers,
    verdict,
  };
}

export interface InterleavedLadderOptions {
  tailwindOurs: boolean;
  tailwindTheirs: boolean;
  trickRoom: boolean;
  weather: CalcWeather;
  terrain: CalcTerrain;
  teamScarfPreview: boolean;
  teamStage: number;
  metaStage: number;
}

export const INTERLEAVED_LADDER_DEFAULTS: InterleavedLadderOptions = {
  tailwindOurs: false,
  tailwindTheirs: false,
  trickRoom: false,
  weather: "",
  terrain: "",
  teamScarfPreview: false,
  teamStage: 0,
  metaStage: 0,
};

export interface ComputedInterleavedSpeedRow {
  key: string;
  source: "team" | "meta";
  teamSlot?: number;
  species: string;
  speciesId: string;
  dexNum?: number;
  item: string;
  ability: string;
  nature: string;
  isMega: boolean;
  speSp: number;
  baseSpeed: number;
  rawSpeed: number;
  effectiveSpeed: number;
  modifiers: string[];
  notes: string[];
  isFastestUnderTr: boolean;
  /** Difference from the immediately slower (or faster under TR) adjacent entry, for +1 speed creep spotting. */
  gapToNext: number | null;
}

function buildMetaSpeedInput(
  entry: SpeedLadderEntry,
  matched: MetaThreat | undefined,
): CalcPokemonInput {
  return {
    species: entry.species,
    speciesId: entry.speciesId,
    ...(matched ? { dexNum: matched.pokemon.dexNum } : {}),
    item: entry.item,
    ability: entry.ability,
    level: CHAMPIONS_LEVEL,
    nature: entry.nature,
    sps: matched
      ? { ...matched.pokemon.sps, spe: entry.speSp }
      : { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: entry.speSp },
    ...(matched?.pokemon.ivs ? { ivs: matched.pokemon.ivs } : {}),
    isMega: entry.isMega,
  };
}

export function computeInterleavedSpeedRows(
  teamPokemon: readonly PokemonSet[],
  threatModel: ThreatModel,
  options: InterleavedLadderOptions,
  regulationId: RegulationId = threatModel.regulationId,
): ComputedInterleavedSpeedRow[] {
  const threatById = new Map<string, MetaThreat>();
  for (const threat of threatModel.threats) {
    threatById.set(threat.pokemon.speciesId, threat);
  }

  const rows: ComputedInterleavedSpeedRow[] = [];

  for (let slot = 0; slot < teamPokemon.length; slot++) {
    const mon = teamPokemon[slot]!;
    const alreadyScarf = normalizeId(mon.item) === "choicescarf";
    const applyPreviewScarf = options.teamScarfPreview && !alreadyScarf;
    const calcInput: CalcPokemonInput = {
      ...toCalcInput(mon),
      ...(applyPreviewScarf ? { item: "Choice Scarf" } : {}),
    };

    const dex = getSpecies(mon.species, regulationId);
    const baseSpeed = dex?.baseStats.spe ?? 0;

    try {
      const calc = calcEffectiveSpeed(calcInput, {
        weather: options.weather,
        terrain: options.terrain,
        tailwind: options.tailwindOurs,
        stage: options.teamStage,
        regulationId,
      });
      const modifiers = applyPreviewScarf
        ? calc.modifiers.map((m) =>
            m === "Choice Scarf (1.5×)" ? "Scarf preview (1.5×)" : m,
          )
        : calc.modifiers;
      rows.push({
        key: `team-${slot}-${mon.speciesId}`,
        source: "team",
        teamSlot: slot,
        species: mon.species,
        speciesId: mon.speciesId,
        dexNum: mon.dexNum,
        item: mon.item,
        ability: mon.ability,
        nature: mon.nature,
        isMega: mon.isMega,
        speSp: mon.sps.spe,
        baseSpeed,
        rawSpeed: calc.rawSpeed,
        effectiveSpeed: calc.effectiveSpeed,
        modifiers,
        notes: alreadyScarf ? ["Choice Scarf"] : [],
        isFastestUnderTr: false,
        gapToNext: null,
      });
    } catch {
      rows.push({
        key: `team-${slot}-${mon.speciesId}`,
        source: "team",
        teamSlot: slot,
        species: mon.species,
        speciesId: mon.speciesId,
        dexNum: mon.dexNum,
        item: mon.item,
        ability: mon.ability,
        nature: mon.nature,
        isMega: mon.isMega,
        speSp: mon.sps.spe,
        baseSpeed,
        rawSpeed: mon.sps.spe,
        effectiveSpeed: mon.sps.spe,
        modifiers: [],
        notes: [],
        isFastestUnderTr: false,
        gapToNext: null,
      });
    }
  }

  for (let idx = 0; idx < threatModel.speedLadder.length; idx++) {
    const entry = threatModel.speedLadder[idx]!;
    const matched = threatById.get(entry.speciesId);
    const calcInput = buildMetaSpeedInput(entry, matched);
    try {
      const calc = calcEffectiveSpeed(calcInput, {
        weather: options.weather,
        terrain: options.terrain,
        tailwind: options.tailwindTheirs,
        stage: options.metaStage,
        regulationId,
      });
      rows.push({
        key: `meta-${idx}-${entry.speciesId}`,
        source: "meta",
        species: entry.species,
        speciesId: entry.speciesId,
        dexNum: matched?.pokemon.dexNum,
        item: entry.item,
        ability: entry.ability,
        nature: entry.nature,
        isMega: entry.isMega,
        speSp: entry.speSp,
        baseSpeed: entry.baseSpeed,
        rawSpeed: calc.rawSpeed,
        effectiveSpeed: calc.effectiveSpeed,
        modifiers: calc.modifiers,
        notes: entry.notes,
        isFastestUnderTr: false,
        gapToNext: null,
      });
    } catch {
      const fallback = options.tailwindTheirs ? entry.tailwindSpeed : entry.effectiveSpeed;
      rows.push({
        key: `meta-${idx}-${entry.speciesId}`,
        source: "meta",
        species: entry.species,
        speciesId: entry.speciesId,
        dexNum: matched?.pokemon.dexNum,
        item: entry.item,
        ability: entry.ability,
        nature: entry.nature,
        isMega: entry.isMega,
        speSp: entry.speSp,
        baseSpeed: entry.baseSpeed,
        rawSpeed: entry.effectiveSpeed,
        effectiveSpeed: fallback,
        modifiers: options.tailwindTheirs ? ["Tailwind (2×)"] : [],
        notes: entry.notes,
        isFastestUnderTr: false,
        gapToNext: null,
      });
    }
  }

  rows.sort((a, b) => {
    if (options.trickRoom) {
      return (
        a.effectiveSpeed - b.effectiveSpeed ||
        a.baseSpeed - b.baseSpeed ||
        (a.source === "team" ? -1 : 1) - (b.source === "team" ? -1 : 1) ||
        a.species.localeCompare(b.species)
      );
    }
    return (
      b.effectiveSpeed - a.effectiveSpeed ||
      b.baseSpeed - a.baseSpeed ||
      (a.source === "team" ? -1 : 1) - (b.source === "team" ? -1 : 1) ||
      a.species.localeCompare(b.species)
    );
  });

  if (options.trickRoom && rows.length > 0) {
    const minSpeed = rows[0]!.effectiveSpeed;
    for (const row of rows) {
      if (row.effectiveSpeed === minSpeed) {
        row.isFastestUnderTr = true;
      }
    }
  }

  for (let i = 0; i < rows.length - 1; i++) {
    rows[i]!.gapToNext = rows[i]!.effectiveSpeed - rows[i + 1]!.effectiveSpeed;
  }

  return rows;
}

const ACTIVE_IMMUNITY_ABILITIES: Readonly<Record<string, readonly string[]>> = {
  levitate: ["Ground"],
  eartheater: ["Ground"],
  flashfire: ["Fire"],
  wellbakedbody: ["Fire"],
  waterabsorb: ["Water"],
  stormdrain: ["Water"],
  dryskin: ["Water"],
  voltabsorb: ["Electric"],
  lightningrod: ["Electric"],
  motordrive: ["Electric"],
  sapsipper: ["Grass"],
};

export type DefensiveGapSeverity = "red-flag" | "uncovered" | "single-uncovered";

export interface DefensiveGapType {
  type: string;
  severity: DefensiveGapSeverity;
  weakCount: number;
  quadWeakCount: number;
  resistCount: number;
  immuneCount: number;
  weakPokemon: string[];
  metaThreatCount: number;
  metaPrevalencePercent: number;
}

export interface DefensiveGapCoverageDetail {
  type: string;
  multiplier: number;
  source: "type" | "ability";
  abilityName?: string;
}

export interface DefensiveGapWeaknessDetail {
  type: string;
  multiplier: number;
}

export interface DefensiveGapSuggestion {
  threat: MetaThreat;
  types: string[];
  covered: DefensiveGapCoverageDetail[];
  weakTo: DefensiveGapWeaknessDetail[];
}

const GAP_SEVERITY_RANK: Readonly<Record<DefensiveGapSeverity, number>> = {
  "red-flag": 3,
  uncovered: 2,
  "single-uncovered": 1,
};

function getEffectiveThreatTypes(mon: PokemonSet, regulationId: RegulationId): string[] {
  try {
    return [...resolveCalcSpecies(toCalcInput(mon), regulationId).dexSpecies.types];
  } catch {
    if (mon.types && mon.types.length > 0) return [...mon.types];
    return [...(getSpecies(mon.species, regulationId)?.types ?? [])];
  }
}

export function getDefensiveGapTypes(defensiveProfile: DefensiveProfile): DefensiveGapType[] {
  const gaps: DefensiveGapType[] = [];

  for (const entry of defensiveProfile.types) {
    let severity: DefensiveGapSeverity | null = null;
    if (entry.isRedFlag) {
      severity = "red-flag";
    } else if (entry.weakCount >= 2 && entry.resistCount + entry.immuneCount === 0) {
      severity = "uncovered";
    } else if (
      entry.weakCount >= 1 &&
      entry.resistCount + entry.immuneCount === 0 &&
      entry.metaThreatCount > 0
    ) {
      severity = "single-uncovered";
    }

    if (!severity) continue;

    gaps.push({
      type: entry.type,
      severity,
      weakCount: entry.weakCount,
      quadWeakCount: entry.quadWeakCount,
      resistCount: entry.resistCount,
      immuneCount: entry.immuneCount,
      weakPokemon: entry.weakPokemon,
      metaThreatCount: entry.metaThreatCount,
      metaPrevalencePercent: entry.metaPrevalencePercent,
    });
  }

  return gaps.sort(
    (a, b) =>
      GAP_SEVERITY_RANK[b.severity] - GAP_SEVERITY_RANK[a.severity] ||
      b.weakCount - a.weakCount ||
      b.metaPrevalencePercent - a.metaPrevalencePercent ||
      a.type.localeCompare(b.type),
  );
}

export interface DefensiveGapSuggestionParams {
  gapTypes: readonly DefensiveGapType[];
  threats: readonly MetaThreat[];
  teamPokemon: readonly PokemonSet[];
  regulationId: RegulationId;
  filterType?: string | null;
  limit?: number;
}

/**
 * Suggest meta Pokémon (excluding species already on the team) that best cover
 * the team's defensive coverage gaps via type resistances/immunities or their
 * active observed immunity ability (e.g. Levitate, Storm Drain, Flash Fire).
 *
 * Unfiltered: ranks by gaps covered DESC, weaknesses to other gaps ASC, then
 * meta usage DESC (`usagePercent` DESC, `usageRank` ASC).
 * Filtered to a single gap type: ranks strictly by meta usage DESC first.
 */
export function getDefensiveGapSuggestions({
  gapTypes,
  threats,
  teamPokemon,
  regulationId,
  filterType = null,
  limit = 9,
}: DefensiveGapSuggestionParams): DefensiveGapSuggestion[] {
  if (gapTypes.length === 0 || threats.length === 0) return [];

  const teamIds = new Set(
    teamPokemon.map((mon) => normalizeId(mon.speciesId || mon.species)).filter(Boolean),
  );
  const seenIds = new Set<string>();
  const suggestions: DefensiveGapSuggestion[] = [];

  for (const threat of threats) {
    const threatId = normalizeId(threat.pokemon.speciesId || threat.pokemon.species);
    if (!threatId || teamIds.has(threatId) || seenIds.has(threatId)) continue;
    seenIds.add(threatId);

    const types = getEffectiveThreatTypes(threat.pokemon, regulationId);
    if (types.length === 0) continue;

    const abilityImmunities =
      ACTIVE_IMMUNITY_ABILITIES[normalizeId(threat.pokemon.ability)] ?? [];
    const covered: DefensiveGapCoverageDetail[] = [];
    const weakTo: DefensiveGapWeaknessDetail[] = [];

    for (const gap of gapTypes) {
      if (abilityImmunities.includes(gap.type)) {
        covered.push({
          type: gap.type,
          multiplier: 0,
          source: "ability",
          abilityName: threat.pokemon.ability.trim(),
        });
        continue;
      }

      const mult = getTypeEffectiveness(gap.type, types);
      if (mult === 0) {
        covered.push({ type: gap.type, multiplier: 0, source: "type" });
      } else if (mult <= 0.5) {
        covered.push({ type: gap.type, multiplier: mult, source: "type" });
      } else if (mult >= 2) {
        weakTo.push({ type: gap.type, multiplier: mult });
      }
    }

    if (covered.length === 0) continue;
    if (filterType && !covered.some((c) => c.type === filterType)) continue;

    suggestions.push({ threat, types, covered, weakTo });
  }

  suggestions.sort((a, b) => {
    const usageDiff = b.threat.usagePercent - a.threat.usagePercent;
    const rankDiff =
      (a.threat.usageRank ?? Number.MAX_SAFE_INTEGER) -
      (b.threat.usageRank ?? Number.MAX_SAFE_INTEGER);
    const immuneDiff =
      b.covered.filter((c) => c.multiplier === 0).length -
      a.covered.filter((c) => c.multiplier === 0).length;

    if (filterType) {
      return (
        usageDiff ||
        rankDiff ||
        b.covered.length - a.covered.length ||
        a.weakTo.length - b.weakTo.length ||
        immuneDiff ||
        a.threat.pokemon.species.localeCompare(b.threat.pokemon.species)
      );
    }

    return (
      b.covered.length - a.covered.length ||
      a.weakTo.length - b.weakTo.length ||
      usageDiff ||
      rankDiff ||
      immuneDiff ||
      a.threat.pokemon.species.localeCompare(b.threat.pokemon.species)
    );
  });

  return limit > 0 ? suggestions.slice(0, limit) : suggestions;
}
