import { z } from "zod";
import { RegulationIdSchema } from "../formats/registry.js";
import { PokemonSetSchema, TeamSchema } from "./domain.js";
import { CHAMPIONS_MAX_STAT_SP, NatureNameSchema, SpSpreadSchema } from "./stats.js";
import { ValidationResultSchema } from "./validation.js";

export const PercentSchema = z.number().min(0).max(100);
export const PercentDistributionSchema = z.record(z.string(), PercentSchema);

export const CommonSpreadSchema = z.object({
  nature: z.union([NatureNameSchema, z.literal("")]),
  sps: SpSpreadSchema,
  percent: PercentSchema,
  /** Marginal usage % (0..100) for `nature` when reported independently from `sps`. */
  naturePercent: PercentSchema.optional(),
  /** True when `nature` and `sps` were reported independently rather than as a joint spread. */
  isMarginal: z.boolean().optional(),
});
export type CommonSpread = z.infer<typeof CommonSpreadSchema>;

export const MetaThreatSchema = z.object({
  pokemon: PokemonSetSchema,
  teamsUsedOn: z.number().int().nonnegative(),
  usagePercent: PercentSchema,
  /** Official ladder usage rank (1-based) when the source reports rank order without overall %. */
  usageRank: z.number().int().positive().optional(),
  /** Ranked teammate species names (1..N) when the source reports teammate order without %. */
  teammateRanks: z.array(z.string()).optional(),
  itemDistribution: PercentDistributionSchema,
  abilityDistribution: PercentDistributionSchema,
  moveDistribution: PercentDistributionSchema,
  /** Independent marginal nature usage % (0..100), when reported separately from spreads. */
  natureDistribution: PercentDistributionSchema.optional(),
  teammates: PercentDistributionSchema,
  commonSpreads: z.array(CommonSpreadSchema),
});
export type MetaThreat = z.infer<typeof MetaThreatSchema>;

export const MetaCoreSchema = z.object({
  species: z.array(z.string()).min(2).max(3),
  size: z.union([z.literal(2), z.literal(3)]),
  teamCount: z.number().int().nonnegative(),
  usagePercent: PercentSchema,
  /** 1-based rank derived from reciprocal teammate rankings when source omits %. */
  rank: z.number().int().positive().optional(),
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

export const ThreatModelSourceProviderSchema = z.enum([
  "smogon",
  "pikalytics",
  "labmaus",
  "pokepaste",
  "munchstats",
  "cbd",
  "limitless",
  "inline",
  "mixed",
]);
export type ThreatModelSourceProvider = z.infer<typeof ThreatModelSourceProviderSchema>;

export const ThreatModelDataKindSchema = z.enum([
  "ladder-usage",
  "tournament-teams",
  "custom-teams",
  "mixed",
]);
export type ThreatModelDataKind = z.infer<typeof ThreatModelDataKindSchema>;

export const ThreatModelRequestedProviderSchema = z.enum([
  "auto",
  "smogon",
  "pikalytics",
  "labmaus",
  "pokepaste",
  "munchstats",
  "cbd",
  "limitless",
]);
export type ThreatModelRequestedProvider = z.infer<typeof ThreatModelRequestedProviderSchema>;

export const ThreatModelSourceSchema = z.object({
  provider: ThreatModelSourceProviderSchema,
  dataKind: ThreatModelDataKindSchema,
  requestedProvider: ThreatModelRequestedProviderSchema.optional(),
  requestedRegulationId: RegulationIdSchema,
  actualRegulationId: RegulationIdSchema,
  formatId: z.string().min(1).optional(),
  month: z.string().min(1).optional(),
  updatedAt: z.string().min(1).optional(),
  attribution: z.string().min(1).optional(),
  attributionUrl: z.string().min(1).optional(),
  requestedEloCutoff: z.number().int().min(0).optional(),
  actualEloCutoff: z.number().int().min(0).optional(),
  battles: z.number().int().nonnegative().optional(),
  isFallback: z.boolean(),
  fallbackReason: z.string().min(1).optional(),
  notes: z.array(z.string()).optional(),
});
export type ThreatModelSource = z.infer<typeof ThreatModelSourceSchema>;

export const ThreatModelSchema = z.object({
  regulationId: RegulationIdSchema,
  sourceSummary: z.string(),
  source: ThreatModelSourceSchema.optional(),
  totalTeams: z.number().int().nonnegative(),
  threats: z.array(MetaThreatSchema),
  cores: z.array(MetaCoreSchema),
  archetypes: z.array(MetaArchetypeSchema),
  speedLadder: z.array(SpeedLadderEntrySchema),
  generatedAt: z.string().min(1),
});
export type ThreatModel = z.infer<typeof ThreatModelSchema>;

export const CounterRoleSchema = z.enum([
  "ohko-check",
  "bulky-check",
  "speed-control",
  "redirector",
  "fake-out-pivot",
  "weather-setter",
]);
export type CounterRole = z.infer<typeof CounterRoleSchema>;

export const SpeedRelationSchema = z.enum(["outspeeds", "slower", "tie"]);
export type SpeedRelation = z.infer<typeof SpeedRelationSchema>;

export const SurviveVerdictSchema = z.enum(["always", "roll", "never"]);
export type SurviveVerdict = z.infer<typeof SurviveVerdictSchema>;

export const MatchupVerdictSchema = z.enum(["favored", "even", "unfavored"]);
export type MatchupVerdict = z.infer<typeof MatchupVerdictSchema>;

export const KoChanceSummarySchema = z.object({
  n: z.number().int().min(0).max(4),
  chance: z.number().min(0).max(1),
  text: z.string(),
});

export const DamageCalcSummarySchema = z.object({
  move: z.string(),
  moveType: z.string(),
  category: z.enum(["Physical", "Special", "Status"]),
  rolls: z.array(z.number()),
  minDamage: z.number(),
  maxDamage: z.number(),
  minPercent: z.number(),
  maxPercent: z.number(),
  defenderHp: z.number(),
  effectiveness: z.number(),
  koChance: KoChanceSummarySchema,
  desc: z.string(),
});

export const CounterCandidateSchema = z.object({
  pokemon: PokemonSetSchema,
  threatSpecies: z.string().min(1),
  threatSpeciesId: z.string().min(1),
  bestAttack: DamageCalcSummarySchema,
  threatReturn: DamageCalcSummarySchema,
  surviveVerdict: SurviveVerdictSchema,
  survivesTwoHits: z.boolean(),
  speedNormal: SpeedRelationSchema,
  speedTailwind: SpeedRelationSchema,
  speedTrickRoom: SpeedRelationSchema,
  roles: z.array(CounterRoleSchema),
  matchupTier: z.number().int().min(0).max(4),
  surviveTier: z.number().int().min(0).max(3),
  speedTier: z.number().int().min(0).max(2),
  usagePercent: PercentSchema,
  usageRank: z.number().int().positive().optional(),
  score: z.number(),
  isFromUsage: z.boolean(),
});
export type CounterCandidate = z.infer<typeof CounterCandidateSchema>;

export const ThreatCounterReportSchema = z.object({
  threatSpecies: z.string().min(1),
  threatSpeciesId: z.string().min(1),
  usagePercent: PercentSchema,
  usageRank: z.number().int().positive().optional(),
  threatPokemon: PokemonSetSchema,
  counters: z.array(CounterCandidateSchema),
});
export type ThreatCounterReport = z.infer<typeof ThreatCounterReportSchema>;

export const CounterMatrixSchema = z.object({
  regulationId: RegulationIdSchema,
  poolSize: z.number().int().nonnegative(),
  threats: z.array(ThreatCounterReportSchema),
  generatedAt: z.string().min(1),
});
export type CounterMatrix = z.infer<typeof CounterMatrixSchema>;

export const PlaystyleTagSchema = z.enum([
  "rain",
  "sun",
  "sand",
  "snow",
  "trick-room",
  "tailwind",
  "screens",
  "hyper-offense",
  "balance",
]);
export type PlaystyleTag = z.infer<typeof PlaystyleTagSchema>;

export const PlaystyleDetailsSchema = z.object({
  weatherSetters: z.array(
    z.object({
      species: z.string(),
      weather: z.enum(["Rain", "Sun", "Sand", "Snow"]),
      via: z.string(),
    }),
  ),
  trickRoomSetters: z.array(z.string()),
  slowPokemon: z.array(
    z.object({
      species: z.string(),
      baseSpeed: z.number().int().nonnegative(),
      effectiveSpeed: z.number().int().nonnegative(),
    }),
  ),
  tailwindSetters: z.array(z.string()),
  screenSetters: z.array(
    z.object({
      species: z.string(),
      moves: z.array(z.string()),
    }),
  ),
  offensivePokemonCount: z.number().int().nonnegative(),
});
export type PlaystyleDetails = z.infer<typeof PlaystyleDetailsSchema>;

export const PlaystyleDetectionResultSchema = z.object({
  primary: PlaystyleTagSchema,
  styles: z.array(PlaystyleTagSchema),
  scores: z.record(z.string(), z.number()),
  reasons: z.array(z.string()),
  details: PlaystyleDetailsSchema,
});
export type PlaystyleDetectionResult = z.infer<typeof PlaystyleDetectionResultSchema>;

export const DefensiveTypeEntrySchema = z.object({
  type: z.string().min(1),
  weakCount: z.number().int().nonnegative(),
  quadWeakCount: z.number().int().nonnegative(),
  resistCount: z.number().int().nonnegative(),
  immuneCount: z.number().int().nonnegative(),
  weakPokemon: z.array(z.string()),
  resistPokemon: z.array(z.string()),
  immunePokemon: z.array(z.string()),
  metaThreatCount: z.number().int().nonnegative(),
  metaPrevalencePercent: PercentSchema,
  isRedFlag: z.boolean(),
});
export type DefensiveTypeEntry = z.infer<typeof DefensiveTypeEntrySchema>;

export const DefensiveRedFlagSchema = z.object({
  type: z.string().min(1),
  weakCount: z.number().int().nonnegative(),
  metaThreatCount: z.number().int().nonnegative(),
  metaPrevalencePercent: PercentSchema,
  weakPokemon: z.array(z.string()),
  reason: z.string(),
});
export type DefensiveRedFlag = z.infer<typeof DefensiveRedFlagSchema>;

export const DefensiveProfileSchema = z.object({
  types: z.array(DefensiveTypeEntrySchema),
  redFlags: z.array(DefensiveRedFlagSchema),
});
export type DefensiveProfile = z.infer<typeof DefensiveProfileSchema>;

export const OffensiveCoverageEntrySchema = z.object({
  threatSpecies: z.string().min(1),
  threatSpeciesId: z.string().min(1),
  usagePercent: PercentSchema,
  bestAttackerSlot: z.number().int().nonnegative(),
  bestAttackerSpecies: z.string(),
  bestMove: z.string(),
  maxEffectiveness: z.number(),
  bestCalc: DamageCalcSummarySchema,
  hasOhkoAnswer: z.boolean(),
  has2hkoAnswer: z.boolean(),
  hasSuperEffective: z.boolean(),
  isCoverageGap: z.boolean(),
});
export type OffensiveCoverageEntry = z.infer<typeof OffensiveCoverageEntrySchema>;

export const OffensiveCoverageSchema = z.object({
  threats: z.array(OffensiveCoverageEntrySchema),
  coverageGaps: z.array(OffensiveCoverageEntrySchema),
});
export type OffensiveCoverage = z.infer<typeof OffensiveCoverageSchema>;

export const MatchupCellSchema = z.object({
  teamSlot: z.number().int().nonnegative(),
  teamSpecies: z.string(),
  threatIndex: z.number().int().nonnegative(),
  threatSpecies: z.string(),
  threatSpeciesId: z.string(),
  bestAttack: DamageCalcSummarySchema,
  threatReturn: DamageCalcSummarySchema,
  surviveVerdict: SurviveVerdictSchema,
  speedNormal: SpeedRelationSchema,
  speedTailwind: SpeedRelationSchema,
  speedTrickRoom: SpeedRelationSchema,
  verdict: MatchupVerdictSchema,
});
export type MatchupCell = z.infer<typeof MatchupCellSchema>;

export const MatchupMatrixSchema = z.object({
  teamSpecies: z.array(z.string()),
  threatSpecies: z.array(z.string()),
  cells: z.array(z.array(MatchupCellSchema)),
});
export type MatchupMatrix = z.infer<typeof MatchupMatrixSchema>;

export const InterleavedSpeedEntrySchema = SpeedLadderEntrySchema.extend({
  source: z.enum(["team", "meta"]),
  teamSlot: z.number().int().nonnegative().optional(),
});
export type InterleavedSpeedEntry = z.infer<typeof InterleavedSpeedEntrySchema>;

export const TeamEvaluationSchema = z.object({
  regulationId: RegulationIdSchema,
  team: TeamSchema,
  validation: ValidationResultSchema,
  playstyle: PlaystyleDetectionResultSchema,
  defensiveProfile: DefensiveProfileSchema,
  offensiveCoverage: OffensiveCoverageSchema,
  matchupMatrix: MatchupMatrixSchema,
  interleavedSpeedLadder: z.array(InterleavedSpeedEntrySchema),
  generatedAt: z.string().min(1),
});
export type TeamEvaluation = z.infer<typeof TeamEvaluationSchema>;
