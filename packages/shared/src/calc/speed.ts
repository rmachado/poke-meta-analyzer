import { toID } from "@pkmn/dex";
import { z } from "zod";
import { DEFAULT_REGULATION, RegulationIdSchema, type RegulationId } from "../formats/registry.js";
import type { StatKey, StatLine } from "../models/index.js";
import { CalcTerrainSchema, CalcWeatherSchema } from "./damage.js";
import {
  CalcPokemonInputSchema,
  normalizeNature,
  resolveCalcSpecies,
  type CalcPokemonInput,
} from "./resolve.js";
import { calcStats } from "./stats.js";

const QP_STAT_ORDER: readonly Exclude<StatKey, "hp">[] = ["atk", "def", "spa", "spd", "spe"];

function pokeRound(num: number): number {
  return num % 1 > 0.5 ? Math.ceil(num) : Math.floor(num);
}

function chainMods(mods: readonly number[]): number {
  let m = 4096;
  for (const mod of mods) {
    if (mod !== 4096) {
      m = (m * mod + 2048) >> 12;
    }
  }
  return m;
}

/** Determine the stat boosted by Protosynthesis / Quark Drive using Showdown's tie-break order. */
export function getHighestNonHpStat(rawStats: StatLine): Exclude<StatKey, "hp"> {
  let best: Exclude<StatKey, "hp"> = "atk";
  for (const stat of QP_STAT_ORDER) {
    if (rawStats[stat] > rawStats[best]) {
      best = stat;
    }
  }
  return best;
}

export const SpeedOptionsSchema = z.object({
  weather: CalcWeatherSchema.default(""),
  terrain: CalcTerrainSchema.default(""),
  tailwind: z.boolean().default(false),
  paralyzed: z.boolean().default(false),
  stage: z.number().int().min(-6).max(6).default(0),
  unburdenActive: z.boolean().default(false),
  protosynthesisActive: z.boolean().default(false),
  quarkDriveActive: z.boolean().default(false),
  regulationId: RegulationIdSchema.optional(),
});
export type SpeedOptions = z.input<typeof SpeedOptionsSchema>;

export interface SpeedCalcResult {
  species: string;
  rawSpeed: number;
  effectiveSpeed: number;
  modifiers: string[];
}

/**
 * Compute a Pokémon's effective battle Speed using its **active ability only**
 * (`set.ability`), held item, stat stage (`-6..+6`), weather/terrain, Tailwind,
 * Paralysis, Unburden, and Protosynthesis/Quark Drive.
 */
export function calcEffectiveSpeed(
  set: CalcPokemonInput,
  options?: SpeedOptions,
): SpeedCalcResult {
  const parsed = CalcPokemonInputSchema.parse(set);
  const opts = SpeedOptionsSchema.parse(options ?? {});
  const regulationId: RegulationId = opts.regulationId ?? DEFAULT_REGULATION;
  const resolved = resolveCalcSpecies(parsed, regulationId);

  const rawStats = calcStats(
    resolved.dexSpecies.baseStats,
    parsed.sps,
    normalizeNature(parsed.nature) ?? "",
    {
      ivs: parsed.ivs,
      level: parsed.level,
    },
  );
  const rawSpeed = rawStats.spe;
  const modifiers: string[] = [];

  // 1. Stat stage using exact Pokémon ratio: (2 + s) / 2 or 2 / (2 - s).
  let speed = rawSpeed;
  if (opts.stage > 0) {
    speed = Math.floor((speed * (2 + opts.stage)) / 2);
    modifiers.push(`+${opts.stage} stage`);
  } else if (opts.stage < 0) {
    speed = Math.floor((speed * 2) / (2 - opts.stage));
    modifiers.push(`${opts.stage} stage`);
  }

  // 2. Chained 4096-scale modifiers matching Pokémon Showdown's getFinalSpeed.
  const mods: number[] = [];
  const abilityId = toID(parsed.ability);
  const itemId = toID(parsed.item);
  let unburdenTriggered = false;

  if (abilityId === "swiftswim" && opts.weather === "Rain") {
    mods.push(8192);
    modifiers.push("Swift Swim (2×)");
  } else if (abilityId === "chlorophyll" && opts.weather === "Sun") {
    mods.push(8192);
    modifiers.push("Chlorophyll (2×)");
  } else if (abilityId === "sandrush" && opts.weather === "Sand") {
    mods.push(8192);
    modifiers.push("Sand Rush (2×)");
  } else if (abilityId === "slushrush" && opts.weather === "Snow") {
    mods.push(8192);
    modifiers.push("Slush Rush (2×)");
  } else if (abilityId === "surgesurfer" && opts.terrain === "Electric") {
    mods.push(8192);
    modifiers.push("Surge Surfer (2×)");
  } else if (abilityId === "unburden" && opts.unburdenActive) {
    mods.push(8192);
    modifiers.push("Unburden (2×)");
    unburdenTriggered = true;
  } else if (
    abilityId === "protosynthesis" &&
    (opts.weather === "Sun" || itemId === "boosterenergy" || opts.protosynthesisActive) &&
    getHighestNonHpStat(rawStats) === "spe"
  ) {
    mods.push(6144);
    modifiers.push("Protosynthesis (1.5×)");
  } else if (
    abilityId === "quarkdrive" &&
    (opts.terrain === "Electric" || itemId === "boosterenergy" || opts.quarkDriveActive) &&
    getHighestNonHpStat(rawStats) === "spe"
  ) {
    mods.push(6144);
    modifiers.push("Quark Drive (1.5×)");
  }

  // When Unburden is active, the held item has already been consumed so its speed modifier no longer applies.
  if (!unburdenTriggered) {
    if (itemId === "choicescarf") {
      mods.push(6144);
      modifiers.push("Choice Scarf (1.5×)");
    } else if (itemId === "ironball" || itemId === "machobrace") {
      mods.push(2048);
      modifiers.push(`${parsed.item.trim()} (0.5×)`);
    }
  }

  if (opts.tailwind) {
    mods.push(8192);
    modifiers.push("Tailwind (2×)");
  }

  if (mods.length > 0) {
    speed = pokeRound((speed * chainMods(mods)) / 4096);
  }

  // 3. Paralysis halves effective Speed after other modifiers (Gen 7+).
  if (opts.paralyzed) {
    speed = Math.floor(speed * 0.5);
    modifiers.push("Paralysis (0.5×)");
  }

  return {
    species: resolved.dexSpecies.name,
    rawSpeed,
    effectiveSpeed: speed,
    modifiers,
  };
}

export const SpeedComparisonSideStateSchema = z.object({
  stage: z.number().int().min(-6).max(6).default(0),
  paralyzed: z.boolean().default(false),
  unburdenActive: z.boolean().default(false),
  protosynthesisActive: z.boolean().default(false),
  quarkDriveActive: z.boolean().default(false),
});
export type SpeedComparisonSideState = z.input<typeof SpeedComparisonSideStateSchema>;

export const SpeedFieldOptionsSchema = z.object({
  weather: CalcWeatherSchema.default(""),
  terrain: CalcTerrainSchema.default(""),
  trickRoom: z.boolean().default(false),
  subjectTailwind: z.boolean().default(false),
  opponentTailwind: z.boolean().default(false),
  subjectState: SpeedComparisonSideStateSchema.optional(),
  opponentStates: z.array(SpeedComparisonSideStateSchema).optional(),
});
export type SpeedFieldOptions = z.input<typeof SpeedFieldOptionsSchema>;

export type SpeedOutcome = "outspeeds" | "slower" | "tie";

export interface SpeedComparisonEntry {
  opponent: string;
  opponentRawSpeed: number;
  opponentEffectiveSpeed: number;
  opponentModifiers: string[];
  outcome: SpeedOutcome;
  speedDiff: number;
}

export interface SpeedComparisonResult {
  subject: string;
  subjectRawSpeed: number;
  subjectEffectiveSpeed: number;
  subjectModifiers: string[];
  trickRoom: boolean;
  comparisons: SpeedComparisonEntry[];
}

export const CalcSpeedRequestSchema = z.object({
  subject: CalcPokemonInputSchema,
  opponents: z.array(CalcPokemonInputSchema).default([]),
  field: SpeedFieldOptionsSchema.optional(),
  regulationId: RegulationIdSchema.optional(),
});
export type CalcSpeedRequest = z.infer<typeof CalcSpeedRequestSchema>;

/**
 * Compare a subject Pokémon's effective Speed against one or more opponents.
 *
 * Weather and terrain apply to BOTH sides; Tailwind is side-specific
 * (`subjectTailwind` vs `opponentTailwind`). Under Trick Room (`trickRoom: true`),
 * the **lower** effective Speed `"outspeeds"`.
 */
export function compareSpeed(
  subjectInput: CalcPokemonInput,
  opponentsInput: readonly CalcPokemonInput[],
  fieldOptions?: SpeedFieldOptions,
  regulationId: RegulationId = DEFAULT_REGULATION,
): SpeedComparisonResult {
  const field = SpeedFieldOptionsSchema.parse(fieldOptions ?? {});

  const subjectResult = calcEffectiveSpeed(subjectInput, {
    weather: field.weather,
    terrain: field.terrain,
    tailwind: field.subjectTailwind,
    stage: field.subjectState?.stage ?? 0,
    paralyzed: field.subjectState?.paralyzed ?? false,
    unburdenActive: field.subjectState?.unburdenActive ?? false,
    protosynthesisActive: field.subjectState?.protosynthesisActive ?? false,
    quarkDriveActive: field.subjectState?.quarkDriveActive ?? false,
    regulationId,
  });

  const comparisons: SpeedComparisonEntry[] = opponentsInput.map((opponent, idx) => {
    const oppState = field.opponentStates?.[idx];
    const oppResult = calcEffectiveSpeed(opponent, {
      weather: field.weather,
      terrain: field.terrain,
      tailwind: field.opponentTailwind,
      stage: oppState?.stage ?? 0,
      paralyzed: oppState?.paralyzed ?? false,
      unburdenActive: oppState?.unburdenActive ?? false,
      protosynthesisActive: oppState?.protosynthesisActive ?? false,
      quarkDriveActive: oppState?.quarkDriveActive ?? false,
      regulationId,
    });

    const speedDiff = subjectResult.effectiveSpeed - oppResult.effectiveSpeed;
    let outcome: SpeedOutcome;
    if (speedDiff === 0) {
      outcome = "tie";
    } else if (field.trickRoom) {
      outcome = speedDiff < 0 ? "outspeeds" : "slower";
    } else {
      outcome = speedDiff > 0 ? "outspeeds" : "slower";
    }

    return {
      opponent: oppResult.species,
      opponentRawSpeed: oppResult.rawSpeed,
      opponentEffectiveSpeed: oppResult.effectiveSpeed,
      opponentModifiers: oppResult.modifiers,
      outcome,
      speedDiff,
    };
  });

  return {
    subject: subjectResult.species,
    subjectRawSpeed: subjectResult.rawSpeed,
    subjectEffectiveSpeed: subjectResult.effectiveSpeed,
    subjectModifiers: subjectResult.modifiers,
    trickRoom: field.trickRoom,
    comparisons,
  };
}
