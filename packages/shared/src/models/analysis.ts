import { z } from "zod";
import { RegulationIdSchema } from "../formats/registry.js";
import { PokemonSetSchema, TeamSchema } from "./domain.js";
import { CHAMPIONS_MAX_STAT_SP, NatureNameSchema, SpSpreadSchema } from "./stats.js";

export const PercentSchema = z.number().min(0).max(100);
export const PercentDistributionSchema = z.record(z.string(), PercentSchema);

export const CommonSpreadSchema = z.object({
  nature: z.union([NatureNameSchema, z.literal("")]),
  sps: SpSpreadSchema,
  percent: PercentSchema,
});
export type CommonSpread = z.infer<typeof CommonSpreadSchema>;

export const MetaThreatSchema = z.object({
  pokemon: PokemonSetSchema,
  teamsUsedOn: z.number().int().nonnegative(),
  usagePercent: PercentSchema,
  itemDistribution: PercentDistributionSchema,
  abilityDistribution: PercentDistributionSchema,
  moveDistribution: PercentDistributionSchema,
  teammates: PercentDistributionSchema,
  commonSpreads: z.array(CommonSpreadSchema),
});
export type MetaThreat = z.infer<typeof MetaThreatSchema>;

export const MetaCoreSchema = z.object({
  species: z.array(z.string()).min(2).max(3),
  size: z.union([z.literal(2), z.literal(3)]),
  teamCount: z.number().int().nonnegative(),
  usagePercent: PercentSchema,
});
export type MetaCore = z.infer<typeof MetaCoreSchema>;

export const MetaArchetypeSchema = z.object({
  name: z.string().min(1),
  species: z.array(z.string()),
  sampleTeam: TeamSchema,
  teamCount: z.number().int().nonnegative(),
  usagePercent: PercentSchema,
});
export type MetaArchetype = z.infer<typeof MetaArchetypeSchema>;

export const SpeedLadderEntrySchema = z.object({
  species: z.string().min(1),
  speciesId: z.string().min(1),
  isMega: z.boolean(),
  item: z.string(),
  ability: z.string(),
  nature: z.union([NatureNameSchema, z.literal("")]),
  speSp: z.number().int().min(0).max(CHAMPIONS_MAX_STAT_SP),
  baseSpeed: z.number().int().nonnegative(),
  effectiveSpeed: z.number().int().nonnegative(),
  tailwindSpeed: z.number().int().nonnegative(),
  weatherSpeed: z.number().int().nonnegative().optional(),
  notes: z.array(z.string()),
});
export type SpeedLadderEntry = z.infer<typeof SpeedLadderEntrySchema>;

export const ThreatModelSchema = z.object({
  regulationId: RegulationIdSchema,
  sourceSummary: z.string(),
  totalTeams: z.number().int().nonnegative(),
  threats: z.array(MetaThreatSchema),
  cores: z.array(MetaCoreSchema),
  archetypes: z.array(MetaArchetypeSchema),
  speedLadder: z.array(SpeedLadderEntrySchema),
  generatedAt: z.string().min(1),
});
export type ThreatModel = z.infer<typeof ThreatModelSchema>;
