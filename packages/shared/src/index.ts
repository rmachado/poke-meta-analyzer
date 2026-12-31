import { z } from "zod";

export const RegulationIdSchema = z.enum(["m-a", "m-b", "m-c", "m-d"]);
export type RegulationId = z.infer<typeof RegulationIdSchema>;

export const DEFAULT_REGULATION_ID: RegulationId = "m-d";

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

export interface RegulationDefinition {
  readonly id: RegulationId;
  readonly name: string;
  readonly showdownFormatId: string;
  readonly rules: RegulationRules;
}

const CHAMPIONS_DEFAULT_RULES: RegulationRules = {
  level: 50,
  teamSize: 6,
  doubles: true,
  megaEvolution: true,
  terastallization: false,
  dynamax: false,
  statSystem: "sp",
  maxTotalSp: 66,
  maxStatSp: 32,
  fixedIvs: 31,
};

export const CHAMPIONS_REGULATIONS: readonly RegulationDefinition[] = [
  {
    id: "m-a",
    name: "Regulation M-A",
    showdownFormatId: "gen9championsvgc2026regma",
    rules: { ...CHAMPIONS_DEFAULT_RULES },
  },
  {
    id: "m-b",
    name: "Regulation M-B",
    showdownFormatId: "gen9championsvgc2026regmb",
    rules: { ...CHAMPIONS_DEFAULT_RULES },
  },
  {
    id: "m-c",
    name: "Regulation M-C",
    showdownFormatId: "gen9championsvgc2026regmc",
    rules: { ...CHAMPIONS_DEFAULT_RULES },
  },
  {
    id: "m-d",
    name: "Regulation M-D",
    showdownFormatId: "gen9championsvgc2026regmd",
    rules: { ...CHAMPIONS_DEFAULT_RULES },
  },
];

export function listRegulations(
  activeRegulationId: RegulationId = DEFAULT_REGULATION_ID,
): Regulation[] {
  return CHAMPIONS_REGULATIONS.map((reg) => ({
    ...reg,
    rules: { ...reg.rules },
    active: reg.id === activeRegulationId,
  }));
}
