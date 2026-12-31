import { z } from "zod";
import { RegulationIdSchema, type RegulationId } from "../formats/registry.js";

export const ValidationCodeSchema = z.enum([
  "TEAM_SIZE",
  "SPECIES_CLAUSE",
  "ITEM_CLAUSE",
  "ILLEGAL_SPECIES",
  "ILLEGAL_MEGA",
  "ILLEGAL_ITEM",
  "ILLEGAL_ABILITY",
  "ILLEGAL_MOVE",
  "DUPLICATE_MOVE",
  "MOVE_COUNT",
  "ILLEGAL_NATURE",
  "SP_STAT_OVER_CAP",
  "SP_TOTAL_OVER_BUDGET",
  "FORMAT_RULE",
]);
export type ValidationCode = z.infer<typeof ValidationCodeSchema>;

export const ValidationSeveritySchema = z.enum(["error", "warning"]);
export type ValidationSeverity = z.infer<typeof ValidationSeveritySchema>;

export const ValidationFieldSchema = z.enum([
  "species",
  "item",
  "ability",
  "moves",
  "nature",
  "sps",
  "team",
]);
export type ValidationField = z.infer<typeof ValidationFieldSchema>;

export const ValidationIssueSchema = z.object({
  code: ValidationCodeSchema,
  severity: ValidationSeveritySchema,
  slot: z.number().int().nonnegative().optional(),
  pokemon: z.string().optional(),
  field: ValidationFieldSchema.optional(),
  message: z.string(),
});
export type ValidationIssue = z.infer<typeof ValidationIssueSchema>;

export interface ValidationResult {
  valid: boolean;
  regulationId: RegulationId;
  formatId: string;
  teamIssues: ValidationIssue[];
  pokemonIssues: Record<number, ValidationIssue[]>;
  rawProblems: string[];
}

export const ValidationResultSchema = z.object({
  valid: z.boolean(),
  regulationId: RegulationIdSchema,
  formatId: z.string(),
  teamIssues: z.array(ValidationIssueSchema),
  pokemonIssues: z.record(z.string(), z.array(ValidationIssueSchema)),
  rawProblems: z.array(z.string()),
});

const ValidationStatLineSchema = z.object({
  hp: z.number().finite(),
  atk: z.number().finite(),
  def: z.number().finite(),
  spa: z.number().finite(),
  spd: z.number().finite(),
  spe: z.number().finite(),
});

const ValidationIvsSchema = z.object({
  hp: z.number().finite().optional(),
  atk: z.number().finite().optional(),
  def: z.number().finite().optional(),
  spa: z.number().finite().optional(),
  spd: z.number().finite().optional(),
  spe: z.number().finite().optional(),
});

/**
 * Permissive per-Pokémon input schema accepted by validation APIs so illegal
 * SP spreads, natures, move counts, and Mega flags produce structured
 * `ValidationIssue` diagnostics instead of failing request parsing with HTTP 422.
 */
export const ValidationPokemonInputSchema = z.object({
  species: z.string(),
  speciesId: z.string().optional(),
  dexNum: z.number().int().nonnegative().optional(),
  nickname: z.string().optional(),
  gender: z.enum(["M", "F", ""]).optional(),
  item: z.string().default(""),
  ability: z.string().default(""),
  level: z.number().int().optional(),
  nature: z.string().default(""),
  sps: ValidationStatLineSchema,
  ivs: ValidationIvsSchema.optional(),
  moves: z.array(z.string()),
  isMega: z.boolean().optional(),
  types: z.array(z.string()).optional(),
});
export type ValidationPokemonInput = z.infer<typeof ValidationPokemonInputSchema>;

/**
 * Permissive team input schema accepted by validation APIs. Any valid `Team`
 * satisfies this shape cleanly, while out-of-range sets are reported as
 * structured legality diagnostics.
 */
export const ValidationTeamInputSchema = z.object({
  id: z.string().optional(),
  name: z.string().optional(),
  regulationId: RegulationIdSchema.optional(),
  pokemon: z.array(ValidationPokemonInputSchema),
  sourceProvider: z.string().optional(),
  sourceUrl: z.string().optional(),
  record: z.string().optional(),
  placement: z.number().int().positive().optional(),
});
export type ValidationTeamInput = z.infer<typeof ValidationTeamInputSchema>;

export const ValidateRequestSchema = z
  .object({
    regulationId: RegulationIdSchema.optional(),
    team: ValidationTeamInputSchema.optional(),
    pokepaste: z.string().optional(),
    allowIncomplete: z.boolean().optional(),
  })
  .refine(
    (data) => {
      const hasTeam = data.team !== undefined;
      const hasPaste = data.pokepaste !== undefined && data.pokepaste.trim().length > 0;
      return hasTeam !== hasPaste;
    },
    {
      message: "Provide exactly one of 'team' or a non-empty 'pokepaste'.",
    },
  );
export type ValidateRequest = z.infer<typeof ValidateRequestSchema>;
