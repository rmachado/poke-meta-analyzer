import { z } from "zod";

export const STAT_KEYS = ["hp", "atk", "def", "spa", "spd", "spe"] as const;

export const StatKeySchema = z.enum(STAT_KEYS);
export type StatKey = z.infer<typeof StatKeySchema>;

export const CHAMPIONS_LEVEL = 50;
export const CHAMPIONS_MAX_STAT_SP = 32;
export const CHAMPIONS_MAX_TOTAL_SP = 66;
export const CHAMPIONS_FIXED_IV = 31;

export const StatLineSchema = z.object({
  hp: z.number().int().nonnegative(),
  atk: z.number().int().nonnegative(),
  def: z.number().int().nonnegative(),
  spa: z.number().int().nonnegative(),
  spd: z.number().int().nonnegative(),
  spe: z.number().int().nonnegative(),
});
export type StatLine = z.infer<typeof StatLineSchema>;

export const SpSpreadSchema = z
  .object({
    hp: z.number().int().min(0).max(CHAMPIONS_MAX_STAT_SP),
    atk: z.number().int().min(0).max(CHAMPIONS_MAX_STAT_SP),
    def: z.number().int().min(0).max(CHAMPIONS_MAX_STAT_SP),
    spa: z.number().int().min(0).max(CHAMPIONS_MAX_STAT_SP),
    spd: z.number().int().min(0).max(CHAMPIONS_MAX_STAT_SP),
    spe: z.number().int().min(0).max(CHAMPIONS_MAX_STAT_SP),
  })
  .superRefine((spread, ctx) => {
    const total = totalSp(spread);
    if (total > CHAMPIONS_MAX_TOTAL_SP) {
      ctx.addIssue({
        code: "custom",
        message: `Total SP (${total}) exceeds Champions maximum of ${CHAMPIONS_MAX_TOTAL_SP}`,
      });
    }
  });

export function totalSp(spread: StatLine): number {
  return spread.hp + spread.atk + spread.def + spread.spa + spread.spd + spread.spe;
}

export function remainingSp(spread: StatLine): number {
  return CHAMPIONS_MAX_TOTAL_SP - totalSp(spread);
}

export interface SpValidationResult {
  valid: boolean;
  total: number;
  remaining: number;
  errors: string[];
}

export function validateSpSpread(spread: StatLine): SpValidationResult {
  const errors: string[] = [];
  let total = 0;

  for (const key of STAT_KEYS) {
    const value = spread[key];
    if (!Number.isInteger(value)) {
      errors.push(`${key} SP must be an integer (got ${value})`);
      continue;
    }
    if (value < 0) {
      errors.push(`${key} SP cannot be negative (got ${value})`);
    } else if (value > CHAMPIONS_MAX_STAT_SP) {
      errors.push(`${key} SP (${value}) exceeds maximum of ${CHAMPIONS_MAX_STAT_SP}`);
    }
    total += value;
  }

  if (total > CHAMPIONS_MAX_TOTAL_SP) {
    errors.push(`Total SP (${total}) exceeds Champions maximum of ${CHAMPIONS_MAX_TOTAL_SP}`);
  }

  return {
    valid: errors.length === 0,
    total,
    remaining: CHAMPIONS_MAX_TOTAL_SP - total,
    errors,
  };
}

/** Convert legacy SV EV (0-252) to native Champions Stat Points (0-32). */
export function evToSp(ev: number): number {
  return ev <= 0 ? 0 : Math.min(CHAMPIONS_MAX_STAT_SP, Math.ceil((ev + 4) / 8));
}

/** Convert native Champions Stat Points (0-32) to equivalent SV EV (0-252). */
export function spToEquivalentEv(sp: number): number {
  return sp <= 0 ? 0 : Math.min(252, sp === 1 ? 4 : 4 + (sp - 1) * 8);
}

export const NATURE_NAMES = [
  "Adamant",
  "Bashful",
  "Bold",
  "Brave",
  "Calm",
  "Careful",
  "Docile",
  "Gentle",
  "Hardy",
  "Hasty",
  "Impish",
  "Jolly",
  "Lax",
  "Lonely",
  "Mild",
  "Modest",
  "Naive",
  "Naughty",
  "Quiet",
  "Quirky",
  "Rash",
  "Relaxed",
  "Sassy",
  "Serious",
  "Timid",
] as const;

export const NatureNameSchema = z.enum(NATURE_NAMES);
export type NatureName = z.infer<typeof NatureNameSchema>;

export interface NatureModifier {
  readonly plus?: Exclude<StatKey, "hp">;
  readonly minus?: Exclude<StatKey, "hp">;
}

export const NATURE_MODIFIERS: Readonly<Record<NatureName, NatureModifier>> = {
  Adamant: { plus: "atk", minus: "spa" },
  Bashful: {},
  Bold: { plus: "def", minus: "atk" },
  Brave: { plus: "atk", minus: "spe" },
  Calm: { plus: "spd", minus: "atk" },
  Careful: { plus: "spd", minus: "spa" },
  Docile: {},
  Gentle: { plus: "spd", minus: "def" },
  Hardy: {},
  Hasty: { plus: "spe", minus: "def" },
  Impish: { plus: "def", minus: "spa" },
  Jolly: { plus: "spe", minus: "spa" },
  Lax: { plus: "def", minus: "spd" },
  Lonely: { plus: "atk", minus: "def" },
  Mild: { plus: "spa", minus: "def" },
  Modest: { plus: "spa", minus: "atk" },
  Naive: { plus: "spe", minus: "spd" },
  Naughty: { plus: "atk", minus: "spd" },
  Quiet: { plus: "spa", minus: "spe" },
  Quirky: {},
  Rash: { plus: "spa", minus: "spd" },
  Relaxed: { plus: "def", minus: "spe" },
  Sassy: { plus: "spd", minus: "spe" },
  Serious: {},
  Timid: { plus: "spe", minus: "atk" },
};
