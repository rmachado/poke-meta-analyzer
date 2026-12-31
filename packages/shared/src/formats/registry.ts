import { z } from "zod";
import {
  CHAMPIONS_FIXED_IV,
  CHAMPIONS_MAX_STAT_SP,
  CHAMPIONS_MAX_TOTAL_SP,
} from "../models/stats.js";

export const RegulationIdSchema = z.enum(["m-a", "m-b", "m-c", "m-d"]);
export type RegulationId = z.infer<typeof RegulationIdSchema>;

export const DEFAULT_REGULATION: RegulationId = "m-d";
/** @deprecated Prefer DEFAULT_REGULATION. Kept for server compatibility. */
export const DEFAULT_REGULATION_ID: RegulationId = DEFAULT_REGULATION;

const IsoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD ISO date");

export const DateWindowSchema = z.object({
  start: IsoDateSchema.nullable(),
  end: IsoDateSchema.nullable(),
});
export type DateWindow = z.infer<typeof DateWindowSchema>;

export const RegulationRulesSchema = z.object({
  level: z.number().int().positive(),
  teamSize: z.number().int().positive(),
  doubles: z.boolean(),
  megaEvolution: z.boolean(),
  terastallization: z.boolean(),
  dynamax: z.boolean(),
  statSystem: z.literal("sp"),
  maxTotalSp: z.number().int().positive(),
  maxStatSp: z.number().int().positive(),
  fixedIvs: z.number().int().nonnegative(),
});
export type RegulationRules = z.infer<typeof RegulationRulesSchema>;

export const RegulationSchema = z.object({
  id: RegulationIdSchema,
  name: z.string(),
  showdownFormatId: z.string(),
  active: z.boolean(),
  rules: RegulationRulesSchema,
});
export type Regulation = z.infer<typeof RegulationSchema>;

export const RegulationDefinitionSchema = z.object({
  id: RegulationIdSchema,
  name: z.string(),
  showdownFormatId: z.string(),
  pikalyticsFormatId: z.string(),
  smogonStatsFormatId: z.string(),
  dateWindow: DateWindowSchema,
  rules: RegulationRulesSchema,
});
export type RegulationDefinition = z.infer<typeof RegulationDefinitionSchema>;

const CHAMPIONS_DEFAULT_RULES: RegulationRules = {
  level: 50,
  teamSize: 6,
  doubles: true,
  megaEvolution: true,
  terastallization: false,
  dynamax: false,
  statSystem: "sp",
  maxTotalSp: CHAMPIONS_MAX_TOTAL_SP,
  maxStatSp: CHAMPIONS_MAX_STAT_SP,
  fixedIvs: CHAMPIONS_FIXED_IV,
};

/**
 * Declarative Champions regulation registry.
 * Add future regulations (e.g. "m-e") by adding a single entry here and to RegulationIdSchema.
 */
export const REGULATION_REGISTRY: Readonly<Record<RegulationId, RegulationDefinition>> = {
  "m-a": {
    id: "m-a",
    name: "Regulation M-A",
    showdownFormatId: "gen9championsvgc2026regma",
    pikalyticsFormatId: "gen9championsvgc2026regma",
    smogonStatsFormatId: "gen9championsvgc2026regma",
    dateWindow: { start: null, end: null },
    rules: { ...CHAMPIONS_DEFAULT_RULES },
  },
  "m-b": {
    id: "m-b",
    name: "Regulation M-B",
    showdownFormatId: "gen9championsvgc2026regmb",
    pikalyticsFormatId: "gen9championsvgc2026regmb",
    smogonStatsFormatId: "gen9championsvgc2026regmb",
    dateWindow: { start: null, end: null },
    rules: { ...CHAMPIONS_DEFAULT_RULES },
  },
  "m-c": {
    id: "m-c",
    name: "Regulation M-C",
    showdownFormatId: "gen9championsvgc2026regmc",
    pikalyticsFormatId: "gen9championsvgc2026regmc",
    smogonStatsFormatId: "gen9championsvgc2026regmc",
    dateWindow: { start: null, end: null },
    rules: { ...CHAMPIONS_DEFAULT_RULES },
  },
  "m-d": {
    id: "m-d",
    name: "Regulation M-D",
    showdownFormatId: "gen9championsvgc2026regmd",
    pikalyticsFormatId: "gen9championsvgc2026regmd",
    smogonStatsFormatId: "gen9championsvgc2026regmd",
    dateWindow: { start: null, end: null },
    rules: { ...CHAMPIONS_DEFAULT_RULES },
  },
};

export const CHAMPIONS_REGULATIONS: readonly RegulationDefinition[] = Object.values(
  REGULATION_REGISTRY,
);

export function getRegulation(id: RegulationId = DEFAULT_REGULATION): RegulationDefinition {
  return REGULATION_REGISTRY[id];
}

export function listRegulationDefinitions(): RegulationDefinition[] {
  return CHAMPIONS_REGULATIONS.map((reg) => ({
    ...reg,
    dateWindow: { ...reg.dateWindow },
    rules: { ...reg.rules },
  }));
}

export function listRegulations(
  activeRegulationId: RegulationId = DEFAULT_REGULATION,
): Regulation[] {
  return CHAMPIONS_REGULATIONS.map((reg) => ({
    id: reg.id,
    name: reg.name,
    showdownFormatId: reg.showdownFormatId,
    rules: { ...reg.rules },
    active: reg.id === activeRegulationId,
  }));
}
