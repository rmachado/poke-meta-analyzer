import { Generations, toID, type Pokemon } from "@smogon/calc";
import type { Species } from "@pkmn/dex";
import { z } from "zod";
import { getMegaFormForStone, getModDex, getSpecies } from "../dex/facade.js";
import { DEFAULT_REGULATION, type RegulationId } from "../formats/registry.js";
import {
  CHAMPIONS_FIXED_IV,
  CHAMPIONS_LEVEL,
  CHAMPIONS_MAX_STAT_SP,
  CHAMPIONS_MAX_TOTAL_SP,
  NatureNameSchema,
  PartialIvsSchema,
  totalSp,
  type NatureName,
  type StatLine,
} from "../models/index.js";

export type CalcGeneration = ReturnType<typeof Generations.get>;
export type CalcSpecie = Pokemon["species"];

const ZERO_SP: StatLine = { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };

const PartialSpInputSchema = z
  .object({
    hp: z.number().int().min(0).max(CHAMPIONS_MAX_STAT_SP).optional(),
    atk: z.number().int().min(0).max(CHAMPIONS_MAX_STAT_SP).optional(),
    def: z.number().int().min(0).max(CHAMPIONS_MAX_STAT_SP).optional(),
    spa: z.number().int().min(0).max(CHAMPIONS_MAX_STAT_SP).optional(),
    spd: z.number().int().min(0).max(CHAMPIONS_MAX_STAT_SP).optional(),
    spe: z.number().int().min(0).max(CHAMPIONS_MAX_STAT_SP).optional(),
  })
  .transform((partial): StatLine => ({
    hp: partial.hp ?? 0,
    atk: partial.atk ?? 0,
    def: partial.def ?? 0,
    spa: partial.spa ?? 0,
    spd: partial.spd ?? 0,
    spe: partial.spe ?? 0,
  }))
  .superRefine((spread, ctx) => {
    const total = totalSp(spread);
    if (total > CHAMPIONS_MAX_TOTAL_SP) {
      ctx.addIssue({
        code: "custom",
        message: `Total SP (${total}) exceeds Champions maximum of ${CHAMPIONS_MAX_TOTAL_SP}`,
      });
    }
  });

/**
 * Input schema for Champions stat, speed, and damage calculators.
 * Accepts full `PokemonSet` objects as well as minimal calc payloads with partial SPs.
 */
export const CalcPokemonInputSchema = z.object({
  species: z.string().min(1),
  speciesId: z.string().optional(),
  dexNum: z.number().int().nonnegative().optional(),
  nickname: z.string().optional(),
  gender: z.enum(["M", "F", ""]).optional(),
  item: z.string().default(""),
  ability: z.string().default(""),
  level: z.number().int().min(1).max(100).default(CHAMPIONS_LEVEL),
  nature: z.union([NatureNameSchema, z.literal("")]).default(""),
  sps: PartialSpInputSchema.default(ZERO_SP),
  ivs: PartialIvsSchema.optional(),
  moves: z.array(z.string()).max(4).default([]),
  isMega: z.boolean().optional(),
  types: z.array(z.string()).optional(),
});
export type CalcPokemonInput = z.input<typeof CalcPokemonInputSchema>;
export type NormalizedCalcPokemon = z.output<typeof CalcPokemonInputSchema>;

/** Resolved species metadata combining `@pkmn/dex` / Champions mod data and `@smogon/calc`. */
export interface ResolvedCalcSpecies {
  dexSpecies: Species;
  calcSpeciesName: string;
  calcOverrides?: Partial<CalcSpecie>;
  isMega: boolean;
}

const GEN9_CALC = Generations.get(9);

/** Shared `@smogon/calc` Gen 9 instance (complete item/move/ability/mechanics support). */
export function getCalcGeneration(): CalcGeneration {
  return GEN9_CALC;
}

const CALC_SPECIES_ALIASES: Readonly<Record<string, string>> = {
  aegislash: "Aegislash-Shield",
};

function getDexSpeciesWithFallback(nameOrId: string, regulationId: RegulationId): Species | null {
  try {
    const modDex = getModDex(regulationId);
    const modSpecies = modDex.species.get(nameOrId);
    if (modSpecies.exists && modSpecies.num > 0) {
      return modSpecies;
    }
  } catch {
    // Regulation may not bundle mod data (e.g. m-a); fall back to base dex facade.
  }
  return getSpecies(nameOrId, regulationId);
}

/** Error thrown when a calc request references an unknown species or move. */
export class CalcInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CalcInputError";
  }
}

/**
 * Resolve a calc input's effective species (handling Mega Evolution via species
 * form name or `isMega` + held Mega Stone, plus `@smogon/calc` overrides for
 * any Champions Mega/form missing from `@smogon/calc`'s default Gen 9 table).
 */
export function resolveCalcSpecies(
  input: Pick<CalcPokemonInput, "species" | "item" | "isMega">,
  regulationId: RegulationId = DEFAULT_REGULATION,
): ResolvedCalcSpecies {
  const rawName = input.species.trim();
  const item = (input.item ?? "").trim();

  let dexSpecies = getDexSpeciesWithFallback(rawName, regulationId);
  if (!dexSpecies) {
    dexSpecies = getSpecies(rawName, regulationId);
  }
  if (!dexSpecies) {
    throw new CalcInputError(`Unknown Pokémon species: "${input.species}"`);
  }

  let isMega = Boolean(dexSpecies.isMega || (dexSpecies.requiredItem && getMegaFormForStone(dexSpecies.requiredItem)));
  if (input.isMega !== false && item && !isMega) {
    const megaName = getMegaFormForStone(item, dexSpecies.baseSpecies);
    if (megaName) {
      const megaSpecies = getDexSpeciesWithFallback(megaName, regulationId) ?? getSpecies(megaName, regulationId);
      if (megaSpecies) {
        dexSpecies = megaSpecies;
        isMega = true;
      }
    }
  }

  // If regulation mod dex provides updated stats/types for this species, prefer it.
  try {
    const modDex = getModDex(regulationId);
    const modEntry = modDex.species.get(dexSpecies.id);
    if (modEntry.exists && modEntry.num > 0) {
      dexSpecies = modEntry;
    }
  } catch {
    // Ignore regulations without bundled mod data.
  }

  const gen = getCalcGeneration();
  const alias = CALC_SPECIES_ALIASES[dexSpecies.id];
  const candidateName = alias ?? dexSpecies.name;
  const calcEntry = gen.species.get(toID(candidateName));

  if (calcEntry) {
    // Ensure base stats/types match our authoritative Dex entry if they ever diverge.
    const typesMatch =
      calcEntry.types.length === dexSpecies.types.length &&
      calcEntry.types.every((t, i) => t === dexSpecies.types[i]);
    const statsMatch =
      calcEntry.baseStats.hp === dexSpecies.baseStats.hp &&
      calcEntry.baseStats.atk === dexSpecies.baseStats.atk &&
      calcEntry.baseStats.def === dexSpecies.baseStats.def &&
      calcEntry.baseStats.spa === dexSpecies.baseStats.spa &&
      calcEntry.baseStats.spd === dexSpecies.baseStats.spd &&
      calcEntry.baseStats.spe === dexSpecies.baseStats.spe;

    if (typesMatch && statsMatch) {
      return { dexSpecies, calcSpeciesName: calcEntry.name, isMega };
    }
  }

  const types = (
    dexSpecies.types.length >= 2
      ? [dexSpecies.types[0], dexSpecies.types[1]]
      : [dexSpecies.types[0] ?? "Normal"]
  ) as CalcSpecie["types"];

  const calcOverrides: Partial<CalcSpecie> = {
    name: dexSpecies.name as CalcSpecie["name"],
    types,
    baseStats: { ...dexSpecies.baseStats },
    weightkg: dexSpecies.weightkg,
    nfe: Boolean(dexSpecies.evos && dexSpecies.evos.length > 0),
    abilities: { 0: (dexSpecies.abilities[0] ?? "") as NonNullable<CalcSpecie["abilities"]>[0] },
  };

  return {
    dexSpecies,
    calcSpeciesName: calcEntry ? calcEntry.name : dexSpecies.name,
    calcOverrides,
    isMega,
  };
}

/** Resolve full 6-stat IVs defaulting omitted stats to Champions fixed 31 IVs. */
export function resolveFullIvs(ivs?: Partial<Record<keyof StatLine, number | undefined>>): StatLine {
  return {
    hp: ivs?.hp ?? CHAMPIONS_FIXED_IV,
    atk: ivs?.atk ?? CHAMPIONS_FIXED_IV,
    def: ivs?.def ?? CHAMPIONS_FIXED_IV,
    spa: ivs?.spa ?? CHAMPIONS_FIXED_IV,
    spd: ivs?.spd ?? CHAMPIONS_FIXED_IV,
    spe: ivs?.spe ?? CHAMPIONS_FIXED_IV,
  };
}

/** Resolve full 6-stat SPs defaulting omitted stats to 0. */
export function resolveFullSps(sps?: Partial<StatLine>): StatLine {
  return {
    hp: sps?.hp ?? 0,
    atk: sps?.atk ?? 0,
    def: sps?.def ?? 0,
    spa: sps?.spa ?? 0,
    spd: sps?.spd ?? 0,
    spe: sps?.spe ?? 0,
  };
}

/** Normalize optional nature string to a valid `NatureName` or `undefined`. */
export function normalizeNature(nature?: NatureName | ""): NatureName | undefined {
  return nature ? nature : undefined;
}
