import { z } from "zod";
import {
  CHAMPIONS_FIXED_IV,
  CHAMPIONS_LEVEL,
  CHAMPIONS_MAX_STAT_SP,
  CHAMPIONS_MAX_TOTAL_SP,
} from "../models/stats.js";

const IsoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD ISO date");

export const DateWindowSchema = z.object({
  start: IsoDateSchema.nullable(),
  end: IsoDateSchema.nullable(),
});
export type DateWindow = z.infer<typeof DateWindowSchema>;

export const ChampionsModIdSchema = z.enum(["champions", "championsregmb"]);
export type ChampionsModId = z.infer<typeof ChampionsModIdSchema>;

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

interface RegulationEntryBase {
  readonly id: string;
  readonly name: string;
  readonly showdownFormatId: string;
  readonly showdownFormatName?: string;
  readonly modId?: ChampionsModId;
  readonly pikalyticsFormatId: string;
  readonly smogonStatsFormatId: string;
  readonly limitlessFormatId?: string;
  readonly cbdSeason?: string;
  readonly munchstatsInGameFormat?: string;
  readonly dateWindow: DateWindow;
  readonly rules: RegulationRules;
  readonly roster?: readonly string[];
  readonly bannedSpecies?: readonly string[];
}

const CHAMPIONS_DEFAULT_RULES: RegulationRules = {
  level: CHAMPIONS_LEVEL,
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
 * Single declarative Champions regulation registry.
 * To add a future regulation (e.g. "m-e"), add a single entry here;
 * RegulationId, REGULATION_IDS, RegulationIdSchema, and CHAMPIONS_REGULATIONS
 * are all derived from this object.
 *
 * NOTE: `@pkmn/mods@0.11.3` ships `champions` (Reg M-C/M-D) and `championsregmb`
 * (Reg M-B), but no standalone `championsregma` mod yet, so `m-a` intentionally
 * omits `modId` rather than silently misreporting M-B legality as M-A.
 */
const RAW_REGULATION_REGISTRY = {
  "m-a": {
    id: "m-a",
    name: "Regulation M-A",
    showdownFormatId: "gen9championsvgc2026regma",
    pikalyticsFormatId: "gen9championsvgc2026regma",
    smogonStatsFormatId: "gen9championsvgc2026regma",
    limitlessFormatId: "M-A",
    cbdSeason: "M2",
    dateWindow: { start: null, end: null },
    rules: { ...CHAMPIONS_DEFAULT_RULES },
  },
  "m-b": {
    id: "m-b",
    name: "Regulation M-B",
    showdownFormatId: "gen9championsvgc2026regmb",
    showdownFormatName: "[Gen 9 Champions] VGC 2026 Reg M-B",
    modId: "championsregmb",
    pikalyticsFormatId: "gen9championsvgc2026regmb",
    smogonStatsFormatId: "gen9championsvgc2026regmb",
    limitlessFormatId: "M-B",
    cbdSeason: "M5",
    dateWindow: { start: null, end: null },
    rules: { ...CHAMPIONS_DEFAULT_RULES },
  },
  "m-c": {
    id: "m-c",
    name: "Regulation M-C",
    showdownFormatId: "gen9championsvgc2026regmc",
    showdownFormatName: "[Gen 9 Champions] VGC 2026 Reg M-C",
    modId: "champions",
    pikalyticsFormatId: "gen9championsvgc2026regmc",
    smogonStatsFormatId: "gen9championsvgc2026regmc",
    limitlessFormatId: "M-C",
    cbdSeason: "M8",
    dateWindow: { start: null, end: null },
    rules: { ...CHAMPIONS_DEFAULT_RULES },
  },
  "m-d": {
    id: "m-d",
    name: "Regulation M-D",
    showdownFormatId: "gen9championsvgc2026regmd",
    showdownFormatName: "[Gen 9 Champions] VGC 2026 Reg M-D",
    modId: "champions",
    pikalyticsFormatId: "gen9championsvgc2026regmd",
    smogonStatsFormatId: "gen9championsvgc2026regmd",
    limitlessFormatId: "M-D",
    cbdSeason: "M9",
    munchstatsInGameFormat: "championsdoubles",
    dateWindow: { start: "2026-12-02", end: "2027-03-03" },
    rules: { ...CHAMPIONS_DEFAULT_RULES },
  },
} as const satisfies Record<string, RegulationEntryBase>;

export type RegulationId = keyof typeof RAW_REGULATION_REGISTRY;

export const REGULATION_IDS: readonly [RegulationId, ...RegulationId[]] = Object.freeze(
  Object.keys(RAW_REGULATION_REGISTRY) as [RegulationId, ...RegulationId[]],
);

export const RegulationIdSchema = z.enum(REGULATION_IDS);

export const DEFAULT_REGULATION: RegulationId = "m-d";
/** @deprecated Prefer DEFAULT_REGULATION. Kept for server compatibility. */
export const DEFAULT_REGULATION_ID: RegulationId = DEFAULT_REGULATION;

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
  showdownFormatName: z.string().optional(),
  modId: ChampionsModIdSchema.optional(),
  pikalyticsFormatId: z.string(),
  smogonStatsFormatId: z.string(),
  limitlessFormatId: z.string().optional(),
  cbdSeason: z.string().optional(),
  munchstatsInGameFormat: z.string().optional(),
  dateWindow: DateWindowSchema,
  rules: RegulationRulesSchema,
  roster: z.array(z.string()).readonly().optional(),
  bannedSpecies: z.array(z.string()).readonly().optional(),
});
export type RegulationDefinition = z.infer<typeof RegulationDefinitionSchema>;

function cloneDefinition(entry: RegulationEntryBase): RegulationDefinition {
  return {
    id: entry.id as RegulationId,
    name: entry.name,
    showdownFormatId: entry.showdownFormatId,
    ...(entry.showdownFormatName ? { showdownFormatName: entry.showdownFormatName } : {}),
    ...(entry.modId ? { modId: entry.modId } : {}),
    pikalyticsFormatId: entry.pikalyticsFormatId,
    smogonStatsFormatId: entry.smogonStatsFormatId,
    ...(entry.limitlessFormatId ? { limitlessFormatId: entry.limitlessFormatId } : {}),
    ...(entry.cbdSeason ? { cbdSeason: entry.cbdSeason } : {}),
    ...(entry.munchstatsInGameFormat
      ? { munchstatsInGameFormat: entry.munchstatsInGameFormat }
      : {}),
    dateWindow: { ...entry.dateWindow },
    rules: { ...entry.rules },
    ...(entry.roster ? { roster: [...entry.roster] } : {}),
    ...(entry.bannedSpecies ? { bannedSpecies: [...entry.bannedSpecies] } : {}),
  };
}

function freezeDefinition(entry: RegulationEntryBase): RegulationDefinition {
  const cloned = cloneDefinition(entry);
  Object.freeze(cloned.dateWindow);
  Object.freeze(cloned.rules);
  if (cloned.roster) Object.freeze(cloned.roster);
  if (cloned.bannedSpecies) Object.freeze(cloned.bannedSpecies);
  return Object.freeze(cloned);
}

export const REGULATION_REGISTRY: Readonly<Record<RegulationId, RegulationDefinition>> =
  Object.freeze(
    Object.fromEntries(
      REGULATION_IDS.map((id) => [id, freezeDefinition(RAW_REGULATION_REGISTRY[id])]),
    ) as Record<RegulationId, RegulationDefinition>,
  );

export const CHAMPIONS_REGULATIONS: readonly RegulationDefinition[] = Object.freeze(
  REGULATION_IDS.map((id) => REGULATION_REGISTRY[id]),
);

export function getRegulation(id: RegulationId = DEFAULT_REGULATION): RegulationDefinition {
  return cloneDefinition(RAW_REGULATION_REGISTRY[id]);
}

export function listRegulationDefinitions(): RegulationDefinition[] {
  return REGULATION_IDS.map((id) => cloneDefinition(RAW_REGULATION_REGISTRY[id]));
}

export function listRegulations(
  activeRegulationId: RegulationId = DEFAULT_REGULATION,
): Regulation[] {
  return REGULATION_IDS.map((id) => {
    const reg = RAW_REGULATION_REGISTRY[id];
    return {
      id: reg.id as RegulationId,
      name: reg.name,
      showdownFormatId: reg.showdownFormatId,
      rules: { ...reg.rules },
      active: reg.id === activeRegulationId,
    };
  });
}
