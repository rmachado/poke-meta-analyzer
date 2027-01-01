import { z } from "zod";
import { getSpecies, isMegaSpecies, isMegaStone } from "../dex/facade.js";
import { RegulationIdSchema } from "../formats/registry.js";
import {
  CHAMPIONS_FIXED_IV,
  CHAMPIONS_LEVEL,
  NatureNameSchema,
  SpSpreadSchema,
} from "./stats.js";

/** Derive whether a Pokémon set is Mega strictly from Dex species form or held Mega Stone. */
export function deriveIsMega(speciesNameOrId: string, itemName: string): boolean {
  const species = getSpecies(speciesNameOrId);
  if (species && isMegaSpecies(species)) return true;
  return Boolean(itemName && isMegaStone(itemName));
}

export const PartialIvsSchema = z.object({
  hp: z.number().int().min(0).max(CHAMPIONS_FIXED_IV).optional(),
  atk: z.number().int().min(0).max(CHAMPIONS_FIXED_IV).optional(),
  def: z.number().int().min(0).max(CHAMPIONS_FIXED_IV).optional(),
  spa: z.number().int().min(0).max(CHAMPIONS_FIXED_IV).optional(),
  spd: z.number().int().min(0).max(CHAMPIONS_FIXED_IV).optional(),
  spe: z.number().int().min(0).max(CHAMPIONS_FIXED_IV).optional(),
});

export const SpreadSourceMetadataSchema = z.object({
  /** True when `nature` and `sps` come from independent marginals rather than an observed joint spread. */
  isMarginal: z.boolean().optional(),
  /** Marginal usage % (0..100) for `nature` when reported independently. */
  naturePercent: z.number().min(0).max(100).optional(),
  /** Source usage % (0..100) for `sps` when reported independently. */
  spreadPercent: z.number().min(0).max(100).optional(),
});
export type SpreadSourceMetadata = z.infer<typeof SpreadSourceMetadataSchema>;

export const PokemonSetSchema = z
  .object({
    species: z.string().min(1),
    speciesId: z.string().min(1),
    dexNum: z.number().int().nonnegative(),
    nickname: z.string().optional(),
    gender: z.enum(["M", "F", ""]).optional(),
    item: z.string(),
    ability: z.string(),
    level: z.number().int().min(1).max(100).default(CHAMPIONS_LEVEL),
    nature: z.union([NatureNameSchema, z.literal("")]),
    sps: SpSpreadSchema,
    ivs: PartialIvsSchema.optional(),
    moves: z.array(z.string()).max(4),
    isMega: z.boolean(),
    types: z.array(z.string()).optional(),
    spreadMeta: SpreadSourceMetadataSchema.optional(),
  })
  .superRefine((set, ctx) => {
    const expectedIsMega = deriveIsMega(set.species, set.item);
    if (set.isMega !== expectedIsMega) {
      ctx.addIssue({
        code: "custom",
        path: ["isMega"],
        message: `isMega must be ${expectedIsMega} for species "${set.species}" holding "${set.item}"`,
      });
    }
  });
export type PokemonSet = z.infer<typeof PokemonSetSchema>;

export const TeamSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  regulationId: RegulationIdSchema,
  pokemon: z.array(PokemonSetSchema),
  sourceProvider: z.string().optional(),
  sourceUrl: z.string().optional(),
  record: z.string().optional(),
  placement: z.number().int().positive().optional(),
});
export type Team = z.infer<typeof TeamSchema>;

export const RuntimeNameSchema = z.enum(["node", "cloudflare-workers"]);
export type RuntimeName = z.infer<typeof RuntimeNameSchema>;

export const HealthResponseSchema = z.object({
  healthy: z.literal(true),
  runtime: RuntimeNameSchema,
  defaultRegulation: RegulationIdSchema,
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const ApiErrorResponseSchema = z.object({
  error: z.string(),
  code: z.string().optional(),
  details: z.unknown().optional(),
});
export type ApiErrorResponse = z.infer<typeof ApiErrorResponseSchema>;
