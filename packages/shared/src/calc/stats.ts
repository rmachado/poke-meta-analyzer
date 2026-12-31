import { toID } from "@pkmn/dex";
import { z } from "zod";
import { DEFAULT_REGULATION, RegulationIdSchema, type RegulationId } from "../formats/registry.js";
import {
  CHAMPIONS_FIXED_IV,
  CHAMPIONS_LEVEL,
  NATURE_MODIFIERS,
  STAT_KEYS,
  type NatureName,
  type StatKey,
  type StatLine,
} from "../models/index.js";
import {
  CalcPokemonInputSchema,
  normalizeNature,
  resolveCalcSpecies,
  resolveFullIvs,
  resolveFullSps,
  type CalcPokemonInput,
} from "./resolve.js";

/** Return the nature multiplier (1.1, 1.0, or 0.9) for a given non-HP stat. */
export function getNatureMultiplier(
  nature: NatureName | "" | undefined,
  stat: Exclude<StatKey, "hp">,
): number {
  if (!nature) return 1.0;
  const mod = NATURE_MODIFIERS[nature];
  if (!mod) return 1.0;
  if (mod.plus === stat && mod.minus === stat) return 1.0;
  if (mod.plus === stat) return 1.1;
  if (mod.minus === stat) return 0.9;
  return 1.0;
}

/**
 * Compute a single exact Pokémon Champions stat integer.
 *
 * At the default Champions Level 50 and fixed 31 IVs:
 * - `HP = base === 1 ? 1 : base + sp + 75` (since `floor((2*base + 31) * 50 / 100) + 60 = base + 75`)
 * - `Other = Math.floor((base + sp + 20) * natureMult)` (since `floor((2*base + 31) * 50 / 100) + 5 = base + 20`)
 *
 * Generalizes cleanly for custom IVs (e.g. `0 Atk` / `0 Spe` for Trick Room) and levels:
 * - `HP = base === 1 ? 1 : Math.floor(((2 * base + iv) * level) / 100) + level + 10 + sp`
 * - `Other = Math.floor((Math.floor(((2 * base + iv) * level) / 100) + 5 + sp) * natureMult)`
 *
 * Verified to match `@smogon/calc` `Stats.calcStatChampions` and Level-50 `Stats.calcStat`
 * with `spToEquivalentEv(sp)` identically across all `base ∈ [1..255]`, `sp ∈ [0..32]`, and all 25 natures.
 */
export function calcStat(
  stat: StatKey,
  base: number,
  sp: number,
  options?: {
    iv?: number;
    level?: number;
    nature?: NatureName | "";
  },
): number {
  const iv = options?.iv ?? CHAMPIONS_FIXED_IV;
  const level = options?.level ?? CHAMPIONS_LEVEL;

  if (stat === "hp") {
    if (base === 1) return 1; // Shedinja always has 1 HP
    if (level === CHAMPIONS_LEVEL && iv === CHAMPIONS_FIXED_IV) {
      return Math.trunc(base + sp + 75);
    }
    return Math.floor(((2 * base + iv) * level) / 100) + level + 10 + sp;
  }

  const natureMult = getNatureMultiplier(options?.nature, stat);
  const core =
    level === CHAMPIONS_LEVEL && iv === CHAMPIONS_FIXED_IV
      ? base + sp + 20
      : Math.floor(((2 * base + iv) * level) / 100) + 5 + sp;
  return Math.floor(core * natureMult);
}

/** Compute all 6 raw integer stats for a Pokémon given base stats, SPs, nature, IVs, and level. */
export function calcStats(
  baseStats: StatLine,
  sps: Partial<StatLine> = {},
  nature: NatureName | "" = "",
  options?: {
    ivs?: Partial<Record<StatKey, number | undefined>>;
    level?: number;
  },
): StatLine {
  const fullSps = resolveFullSps(sps);
  const fullIvs = resolveFullIvs(options?.ivs);
  const level = options?.level ?? CHAMPIONS_LEVEL;

  const result: StatLine = { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
  for (const key of STAT_KEYS) {
    result[key] = calcStat(key, baseStats[key], fullSps[key], {
      iv: fullIvs[key],
      level,
      nature,
    });
  }
  return result;
}

export interface EffectiveStatsResult {
  species: string;
  isMega: boolean;
  rawStats: StatLine;
  effectiveStats: StatLine;
  notes: string[];
}

export const CalcStatsRequestSchema = z.object({
  set: CalcPokemonInputSchema,
  regulationId: RegulationIdSchema.optional(),
});
export type CalcStatsRequest = z.infer<typeof CalcStatsRequestSchema>;

/**
 * Compute both raw Level-50 Champions SP stats and effective battle stats
 * accounting for active held item and ability modifiers without mutating base stats.
 */
export function calcEffectiveStats(
  set: CalcPokemonInput,
  regulationId: RegulationId = DEFAULT_REGULATION,
): EffectiveStatsResult {
  const parsed = CalcPokemonInputSchema.parse(set);
  const resolved = resolveCalcSpecies(parsed, regulationId);
  const { dexSpecies, isMega } = resolved;

  const rawStats = calcStats(
    dexSpecies.baseStats,
    parsed.sps,
    normalizeNature(parsed.nature) ?? "",
    {
      ivs: parsed.ivs,
      level: parsed.level,
    },
  );

  const effectiveStats: StatLine = { ...rawStats };
  const notes: string[] = [];

  const abilityId = toID(parsed.ability);
  if (abilityId === "hugepower" || abilityId === "purepower") {
    effectiveStats.atk = Math.floor(effectiveStats.atk * 2);
    notes.push(`${parsed.ability.trim()} (2× Atk)`);
  }

  const itemId = toID(parsed.item);
  switch (itemId) {
    case "choiceband":
      effectiveStats.atk = Math.floor(effectiveStats.atk * 1.5);
      notes.push("Choice Band (1.5× Atk)");
      break;
    case "choicespecs":
      effectiveStats.spa = Math.floor(effectiveStats.spa * 1.5);
      notes.push("Choice Specs (1.5× SpA)");
      break;
    case "assaultvest":
      effectiveStats.spd = Math.floor(effectiveStats.spd * 1.5);
      notes.push("Assault Vest (1.5× SpD)");
      break;
    case "choicescarf":
      effectiveStats.spe = Math.floor(effectiveStats.spe * 1.5);
      notes.push("Choice Scarf (1.5× Spe)");
      break;
    case "eviolite": {
      const canEvolve = Boolean(dexSpecies.evos && dexSpecies.evos.length > 0);
      if (canEvolve) {
        effectiveStats.def = Math.floor(effectiveStats.def * 1.5);
        effectiveStats.spd = Math.floor(effectiveStats.spd * 1.5);
        notes.push("Eviolite (1.5× Def, 1.5× SpD)");
      }
      break;
    }
    case "ironball":
    case "machobrace":
      effectiveStats.spe = Math.floor(effectiveStats.spe * 0.5);
      notes.push(`${parsed.item.trim()} (0.5× Spe)`);
      break;
    default:
      break;
  }

  return {
    species: dexSpecies.name,
    isMega,
    rawStats,
    effectiveStats,
    notes,
  };
}
