import {
  Field,
  Move,
  Pokemon,
  calculate,
  toID,
  type Move as CalcMove,
  type StatID,
  type StatsTable,
} from "@smogon/calc";

type CalcMoveTarget = CalcMove["target"];
type CalcTerrainType = NonNullable<Field["terrain"]>;
type CalcWeatherType = NonNullable<Field["weather"]>;
import { z } from "zod";
import { getMove, getTypeEffectiveness } from "../dex/facade.js";
import { DEFAULT_REGULATION, RegulationIdSchema, type RegulationId } from "../formats/registry.js";
import { STAT_KEYS, spToEquivalentEv, type StatLine } from "../models/index.js";
import {
  CalcInputError,
  CalcPokemonInputSchema,
  getCalcGeneration,
  normalizeNature,
  resolveCalcSpecies,
  resolveFullIvs,
  resolveFullSps,
  type CalcPokemonInput,
} from "./resolve.js";
import { calcStats } from "./stats.js";

export const CalcWeatherSchema = z.enum(["", "Sun", "Rain", "Sand", "Snow"]);
export type CalcWeather = z.infer<typeof CalcWeatherSchema>;

export const CalcTerrainSchema = z.enum(["", "Electric", "Grassy", "Misty", "Psychic"]);
export type CalcTerrain = z.infer<typeof CalcTerrainSchema>;

export const CalcStatusSchema = z.enum(["", "brn", "par", "psn", "tox", "slp"]);
export type CalcStatus = z.infer<typeof CalcStatusSchema>;

export const CalcGameTypeSchema = z.enum(["Doubles", "Singles"]);
export type CalcGameType = z.infer<typeof CalcGameTypeSchema>;

export const StatBoostsSchema = z.object({
  hp: z.number().int().min(-6).max(6).optional(),
  atk: z.number().int().min(-6).max(6).optional(),
  def: z.number().int().min(-6).max(6).optional(),
  spa: z.number().int().min(-6).max(6).optional(),
  spd: z.number().int().min(-6).max(6).optional(),
  spe: z.number().int().min(-6).max(6).optional(),
});
export type StatBoosts = z.infer<typeof StatBoostsSchema>;

export const CalcFieldOptionsSchema = z.object({
  gameType: CalcGameTypeSchema.default("Doubles"),
  weather: CalcWeatherSchema.default(""),
  terrain: CalcTerrainSchema.default(""),
  isHelpingHand: z.boolean().optional(),
  isReflect: z.boolean().optional(),
  isLightScreen: z.boolean().optional(),
  isAuroraVeil: z.boolean().optional(),
  isFriendGuard: z.boolean().optional(),
  isCrit: z.boolean().optional(),
  isGravity: z.boolean().optional(),
  attackerBoosts: StatBoostsSchema.optional(),
  defenderBoosts: StatBoostsSchema.optional(),
  attackerStatus: CalcStatusSchema.optional(),
  defenderStatus: CalcStatusSchema.optional(),
  isSpread: z.boolean().optional(),
  hits: z.number().int().min(1).max(10).optional(),
});
export type CalcFieldOptions = z.input<typeof CalcFieldOptionsSchema>;

export interface KoChance {
  /** 1 = OHKO, 2 = 2HKO, 3 = 3HKO, 4 = 4HKO, 0 = >4HKO / immune / status. */
  n: number;
  /** Probability in [0..1] (e.g. 1.0 = guaranteed, 0.875 = 87.5%). */
  chance: number;
  /** Human-readable KO summary from `@smogon/calc`. */
  text: string;
}

export interface DamageCalcResult {
  move: string;
  moveType: string;
  category: "Physical" | "Special" | "Status";
  rolls: number[];
  minDamage: number;
  maxDamage: number;
  minPercent: number;
  maxPercent: number;
  defenderHp: number;
  effectiveness: number;
  koChance: KoChance;
  desc: string;
}

export const CalcDamageRequestSchema = z.object({
  attacker: CalcPokemonInputSchema,
  defender: CalcPokemonInputSchema,
  move: z.string().min(1),
  field: CalcFieldOptionsSchema.optional(),
  regulationId: RegulationIdSchema.optional(),
});
export type CalcDamageRequest = z.infer<typeof CalcDamageRequestSchema>;

function applyCalcStateWithClonePreservation(
  pokemon: Pokemon,
  exactStats: StatLine,
  explicitAbility: Pokemon["ability"],
): void {
  const sync = (target: Pokemon): void => {
    for (const key of STAT_KEYS) {
      target.rawStats[key as StatID] = exactStats[key];
      target.stats[key as StatID] = exactStats[key];
    }
    target.originalCurHP = exactStats.hp;
    target.ability = explicitAbility;
  };

  const baseClone = pokemon.clone.bind(pokemon);
  pokemon.clone = () => {
    const cloned = baseClone();
    applyCalcStateWithClonePreservation(cloned, exactStats, explicitAbility);
    return cloned;
  };
  sync(pokemon);
}

function buildCalcPokemon(
  input: CalcPokemonInput,
  regulationId: RegulationId,
  boosts?: StatBoosts,
  status?: "" | "brn" | "par" | "psn" | "tox" | "slp",
): Pokemon {
  const parsed = CalcPokemonInputSchema.parse(input);
  const resolved = resolveCalcSpecies(parsed, regulationId);
  const gen = getCalcGeneration();
  const sps = resolveFullSps(parsed.sps);
  const ivs = resolveFullIvs(parsed.ivs);
  const nature = normalizeNature(parsed.nature);

  // Map native Champions SPs (0..32) to exact Level-50 equivalent EVs (0..252).
  // At Level 50 with default 31 IVs, floor(ev/4)/2 === sp identically for all sp in [0..32].
  const evs: StatsTable = {
    hp: spToEquivalentEv(sps.hp),
    atk: spToEquivalentEv(sps.atk),
    def: spToEquivalentEv(sps.def),
    spa: spToEquivalentEv(sps.spa),
    spd: spToEquivalentEv(sps.spd),
    spe: spToEquivalentEv(sps.spe),
  };

  const trimmedAbility = parsed.ability.trim();
  const trimmedItem = parsed.item.trim();

  const pokemon = new Pokemon(gen, resolved.calcSpeciesName, {
    level: parsed.level,
    nature: nature ?? "Serious",
    evs,
    ivs,
    ...(trimmedAbility ? { ability: trimmedAbility } : {}),
    ...(trimmedItem ? { item: trimmedItem } : {}),
    ...(parsed.gender === "M" || parsed.gender === "F" ? { gender: parsed.gender } : {}),
    ...(boosts ? { boosts } : {}),
    ...(status ? { status } : {}),
    ...(resolved.calcOverrides ? { overrides: resolved.calcOverrides } : {}),
  });

  // Never let @smogon/calc silently substitute a species' slot-0 ability when none was provided,
  // and ensure exact Champions SP integer stats (including even non-31 IVs with sp > 0)
  // survive @smogon/calc's internal Pokemon.clone() calls inside calculate().
  const explicitAbility = trimmedAbility ? pokemon.ability : undefined;
  const exactStats = calcStats(resolved.dexSpecies.baseStats, sps, nature ?? "", {
    ivs,
    level: parsed.level,
  });
  applyCalcStateWithClonePreservation(pokemon, exactStats, explicitAbility);

  return pokemon;
}

function buildCalcMove(
  moveName: string,
  attacker: Pokemon,
  fieldOpts: z.output<typeof CalcFieldOptionsSchema>,
): CalcMove {
  const gen = getCalcGeneration();
  const trimmed = moveName.trim();
  const moveId = toID(trimmed);
  const calcEntry = gen.moves.get(moveId);
  const dexEntry = calcEntry ? null : getMove(trimmed);

  if (!calcEntry && !dexEntry) {
    throw new CalcInputError(`Unknown move: "${moveName}"`);
  }

  let targetOverride: CalcMoveTarget | undefined;
  if (fieldOpts.isSpread === true) {
    targetOverride = "allAdjacentFoes";
  } else if (fieldOpts.isSpread === false) {
    targetOverride = "normal";
  }

  const overrides: NonNullable<ConstructorParameters<typeof Move>[2]>["overrides"] = calcEntry
    ? targetOverride
      ? { target: targetOverride }
      : undefined
    : {
        basePower: dexEntry!.basePower,
        type: dexEntry!.type as CalcMove["type"],
        category: dexEntry!.category as CalcMove["category"],
        target: (targetOverride ?? dexEntry!.target) as CalcMoveTarget,
        priority: dexEntry!.priority,
        flags: {
          contact: (dexEntry!.flags.contact ? 1 : 0) as 0 | 1,
          bite: (dexEntry!.flags.bite ? 1 : 0) as 0 | 1,
          sound: (dexEntry!.flags.sound ? 1 : 0) as 0 | 1,
          punch: (dexEntry!.flags.punch ? 1 : 0) as 0 | 1,
          bullet: (dexEntry!.flags.bullet ? 1 : 0) as 0 | 1,
          pulse: (dexEntry!.flags.pulse ? 1 : 0) as 0 | 1,
          slicing: (dexEntry!.flags.slicing ? 1 : 0) as 0 | 1,
          wind: (dexEntry!.flags.wind ? 1 : 0) as 0 | 1,
        },
      };

  return new Move(gen, calcEntry ? calcEntry.name : dexEntry!.name, {
    ability: attacker.ability,
    item: attacker.item,
    isCrit: Boolean(fieldOpts.isCrit),
    ...(fieldOpts.hits !== undefined ? { hits: fieldOpts.hits } : {}),
    ...(overrides ? { overrides } : {}),
  });
}

function normalizeRolls(damage: number | number[] | number[][]): number[] {
  if (typeof damage === "number") {
    return Array.from({ length: 16 }, () => damage);
  }
  if (damage.length === 0) {
    return Array.from({ length: 16 }, () => 0);
  }
  if (typeof damage[0] === "number") {
    const arr = damage as number[];
    if (arr.length === 16) return [...arr];
    return Array.from({ length: 16 }, (_, i) => arr[Math.min(i, arr.length - 1)] ?? 0);
  }
  // Multi-hit / Parental Bond: array of per-hit 16-roll arrays.
  const hitArrays = damage as number[][];
  return Array.from({ length: 16 }, (_, rollIdx) => {
    let sum = 0;
    for (const hit of hitArrays) {
      sum += hit[Math.min(rollIdx, hit.length - 1)] ?? 0;
    }
    return sum;
  });
}

function computeEffectiveness(
  move: CalcMove,
  attacker: Pokemon,
  defender: Pokemon,
  fieldOpts: z.output<typeof CalcFieldOptionsSchema>,
  maxDamage: number,
): number {
  if (move.category === "Status") return 1;
  if (maxDamage === 0) return 0;

  const moveId = toID(move.name);
  const attackerAbility = toID(attacker.ability ?? "");
  const defenderTypes = defender.types.filter((t) => {
    // Scrappy / Mind's Eye remove Ghost's immunity to Normal/Fighting.
    if (
      t === "Ghost" &&
      (move.type === "Normal" || move.type === "Fighting") &&
      (attackerAbility === "scrappy" || attackerAbility === "mindseye")
    ) {
      return false;
    }
    // Gravity / Iron Ball ground Flying-types against Ground moves.
    if (
      t === "Flying" &&
      move.type === "Ground" &&
      (fieldOpts.isGravity || toID(defender.item ?? "") === "ironball")
    ) {
      return false;
    }
    return true;
  });

  if (moveId === "freezedry") {
    let eff = 1;
    for (const t of defenderTypes) {
      eff *= t === "Water" ? 2 : getTypeEffectiveness("Ice", [t]);
    }
    return eff;
  }

  if (moveId === "flyingpress") {
    return (
      getTypeEffectiveness("Fighting", defenderTypes) *
      getTypeEffectiveness("Flying", defenderTypes)
    );
  }

  return getTypeEffectiveness(move.type, defenderTypes);
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * Calculate accurate Doubles/Singles Level-50 Champions damage using `@smogon/calc`.
 */
export function calcDamage(
  attackerInput: CalcPokemonInput,
  defenderInput: CalcPokemonInput,
  moveName: string,
  fieldOptions?: CalcFieldOptions,
  regulationId: RegulationId = DEFAULT_REGULATION,
): DamageCalcResult {
  const gen = getCalcGeneration();
  const fieldOpts = CalcFieldOptionsSchema.parse(fieldOptions ?? {});

  const attacker = buildCalcPokemon(
    attackerInput,
    regulationId,
    fieldOpts.attackerBoosts,
    fieldOpts.attackerStatus,
  );
  const defender = buildCalcPokemon(
    defenderInput,
    regulationId,
    fieldOpts.defenderBoosts,
    fieldOpts.defenderStatus,
  );
  const move = buildCalcMove(moveName, attacker, fieldOpts);

  const field = new Field({
    gameType: fieldOpts.gameType,
    ...(fieldOpts.weather ? { weather: fieldOpts.weather as CalcWeatherType } : {}),
    ...(fieldOpts.terrain ? { terrain: fieldOpts.terrain as CalcTerrainType } : {}),
    isGravity: Boolean(fieldOpts.isGravity),
    attackerSide: {
      isHelpingHand: Boolean(fieldOpts.isHelpingHand),
    },
    defenderSide: {
      isReflect: Boolean(fieldOpts.isReflect),
      isLightScreen: Boolean(fieldOpts.isLightScreen),
      isAuroraVeil: Boolean(fieldOpts.isAuroraVeil),
      isFriendGuard: Boolean(fieldOpts.isFriendGuard),
    },
  });

  const result = calculate(gen, attacker, defender, move, field);
  const rolls = normalizeRolls(result.damage);
  const [minDamage, maxDamage] = result.range();
  const defenderHp = defender.maxHP();
  const category = (result.move.category || "Status") as "Physical" | "Special" | "Status";
  const effectiveness = computeEffectiveness(result.move, attacker, defender, fieldOpts, maxDamage);

  if (category === "Status") {
    return {
      move: result.move.name,
      moveType: result.move.type,
      category,
      rolls,
      minDamage: 0,
      maxDamage: 0,
      minPercent: 0,
      maxPercent: 0,
      defenderHp,
      effectiveness: 1,
      koChance: { n: 0, chance: 0, text: "status move" },
      desc: `${attacker.name} ${result.move.name} vs. ${defender.name}: status move`,
    };
  }

  // @smogon/calc's getKOChance() and display()/desc() throw when maxDamage === 0.
  if (maxDamage === 0) {
    return {
      move: result.move.name,
      moveType: result.move.type,
      category,
      rolls,
      minDamage: 0,
      maxDamage: 0,
      minPercent: 0,
      maxPercent: 0,
      defenderHp,
      effectiveness: 0,
      koChance: { n: 0, chance: 0, text: "no effect" },
      desc: `${attacker.name} ${result.move.name} vs. ${defender.name}: 0-0 (0%) -- no effect`,
    };
  }

  const rawKo = result.kochance(true);
  const n = rawKo.n >= 1 && rawKo.n <= 4 ? rawKo.n : 0;
  const chance = typeof rawKo.chance === "number" ? rawKo.chance : 0;

  return {
    move: result.move.name,
    moveType: result.move.type,
    category,
    rolls,
    minDamage,
    maxDamage,
    minPercent: round1((minDamage / defenderHp) * 100),
    maxPercent: round1((maxDamage / defenderHp) * 100),
    defenderHp,
    effectiveness,
    koChance: {
      n,
      chance,
      text: rawKo.text,
    },
    desc: result.desc(),
  };
}
