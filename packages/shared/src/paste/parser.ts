import { Teams } from "@pkmn/sets";
import { z } from "zod";
import {
  getAbility as defaultGetAbility,
  getItem as defaultGetItem,
  getMove as defaultGetMove,
  getSpecies as defaultGetSpecies,
  isMegaSpecies as defaultIsMegaSpecies,
  isMegaStone as defaultIsMegaStone,
  normalizeId,
  type DexFacade,
} from "../dex/index.js";
import {
  DEFAULT_REGULATION,
  RegulationIdSchema,
  type RegulationId,
} from "../formats/index.js";
import {
  CHAMPIONS_FIXED_IV,
  CHAMPIONS_LEVEL,
  CHAMPIONS_MAX_STAT_SP,
  CHAMPIONS_MAX_TOTAL_SP,
  NATURE_NAMES,
  STAT_KEYS,
  TeamSchema,
  evToSp,
  totalSp,
  type NatureName,
  type PokemonSet,
  type StatKey,
  type StatLine,
  type Team,
} from "../models/index.js";
import { cleanPokepasteHtml, normalizeStatLinesForImport } from "./html.js";

export const SpreadModeSchema = z.enum(["auto", "sp", "ev"]);
export type SpreadMode = z.infer<typeof SpreadModeSchema>;

export const ParsePasteRequestSchema = z.object({
  raw: z.string().min(1, "Pokepaste text cannot be empty"),
  regulationId: RegulationIdSchema.optional(),
  spreadMode: SpreadModeSchema.optional(),
});
export type ParsePasteRequest = z.infer<typeof ParsePasteRequestSchema>;

export const ParsePasteResponseSchema = z.object({
  team: TeamSchema,
  warnings: z.array(z.string()),
  convertedFromEvs: z.boolean(),
});
export type ParsePasteResponse = z.infer<typeof ParsePasteResponseSchema>;

export interface ParseOptions {
  regulationId?: RegulationId;
  spreadMode?: SpreadMode;
  teamId?: string;
  teamName?: string;
  sourceProvider?: string;
  sourceUrl?: string;
  /** Optional Dex facade instance (defaults to shared Dex facade). */
  dexFacade?: DexFacade;
}

export interface ParseResult {
  team: Team;
  warnings: string[];
  convertedFromEvs: boolean;
}

const STAT_LABELS: Readonly<Record<StatKey, string>> = {
  hp: "HP",
  atk: "Atk",
  def: "Def",
  spa: "SpA",
  spd: "SpD",
  spe: "Spe",
};

const NATURE_BY_ID: Readonly<Map<string, NatureName>> = new Map(
  NATURE_NAMES.map((name) => [normalizeId(name), name]),
);

const MAX_MOVES = 4;

function formatStatSummary(stats: StatLine): string {
  const parts: string[] = [];
  for (const key of STAT_KEYS) {
    const value = stats[key];
    if (value > 0) {
      parts.push(`${value} ${STAT_LABELS[key]}`);
    }
  }
  return parts.length > 0 ? parts.join(" / ") : "0";
}

function emptyStatLine(): StatLine {
  return { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
}

function extractRawStats(evs: Partial<Record<StatKey, number>> | undefined): StatLine {
  const stats = emptyStatLine();
  if (!evs) return stats;
  for (const key of STAT_KEYS) {
    const val = evs[key];
    if (typeof val === "number" && Number.isFinite(val)) {
      stats[key] = Math.max(0, Math.round(val));
    }
  }
  return stats;
}

function clampSpreadToChampionsLimits(
  spread: StatLine,
  speciesLabel: string,
  warnings: string[],
): StatLine {
  const clamped: StatLine = { ...spread };
  let clampedStat = false;

  for (const key of STAT_KEYS) {
    const value = clamped[key];
    if (value < 0) {
      clamped[key] = 0;
      clampedStat = true;
    } else if (value > CHAMPIONS_MAX_STAT_SP) {
      clamped[key] = CHAMPIONS_MAX_STAT_SP;
      clampedStat = true;
    }
  }

  if (clampedStat) {
    warnings.push(
      `Clamped out-of-range SP value for ${speciesLabel} to [0, ${CHAMPIONS_MAX_STAT_SP}].`,
    );
  }

  let excess = totalSp(clamped) - CHAMPIONS_MAX_TOTAL_SP;
  if (excess > 0) {
    warnings.push(
      `Total SP (${totalSp(clamped)}) for ${speciesLabel} exceeds Champions max (${CHAMPIONS_MAX_TOTAL_SP}); trimmed excess ${excess} SP.`,
    );
    // Trim from the end of canonical stat order so deterministic output stays valid.
    for (let i = STAT_KEYS.length - 1; i >= 0 && excess > 0; i--) {
      const key = STAT_KEYS[i]!;
      const take = Math.min(clamped[key], excess);
      clamped[key] -= take;
      excess -= take;
    }
  }

  return clamped;
}

function normalizeIvs(
  rawIvs: Partial<Record<StatKey, number>> | undefined,
): Partial<StatLine> | undefined {
  if (!rawIvs) return undefined;
  const out: Partial<StatLine> = {};
  let hasNonDefault = false;

  for (const key of STAT_KEYS) {
    const value = rawIvs[key];
    if (typeof value !== "number" || !Number.isFinite(value)) continue;
    const clamped = Math.max(0, Math.min(CHAMPIONS_FIXED_IV, Math.round(value)));
    if (clamped !== CHAMPIONS_FIXED_IV) {
      out[key] = clamped;
      hasNonDefault = true;
    }
  }

  return hasNonDefault ? out : undefined;
}

function normalizeNature(
  rawNature: string | undefined,
  speciesLabel: string,
  warnings: string[],
): NatureName | "" {
  const trimmed = rawNature?.trim() ?? "";
  if (!trimmed) return "";
  const canonical = NATURE_BY_ID.get(normalizeId(trimmed));
  if (!canonical) {
    warnings.push(`Unknown nature "${trimmed}" for ${speciesLabel}.`);
    return "";
  }
  return canonical;
}

/**
 * Resolve species using `@pkmn/sets` parsed `species` and `gender`.
 *
 * `@pkmn/sets` strips `(F)` / `(M)` from headers like `Indeedee (F)` into
 * `species: "Indeedee", gender: "F"`, so we probe `${species} (${gender})`
 * first to resolve gender-distinct forms (e.g. `Indeedee-F`, `Basculegion-F`,
 * `Meowstic-F`, `Oinkologne-F`) without breaking normal species like `Gyarados (F)`.
 */
function resolveSpeciesWithGender(
  rawSpecies: string,
  rawGender: string | undefined,
  regulationId: RegulationId,
  getSpecies: DexFacade["getSpecies"],
) {
  const trimmed = rawSpecies.trim();
  const gender = rawGender === "M" || rawGender === "F" ? rawGender : "";

  if (gender) {
    const withGender = getSpecies(`${trimmed} (${gender})`, regulationId);
    if (withGender) return withGender;
  }

  return getSpecies(trimmed, regulationId);
}

/**
 * Parse a raw Showdown/Champions pokepaste or `pokepast.es` HTML document into
 * a native Champions `Team`, returning parse metadata (`warnings`, `convertedFromEvs`).
 */
export function parsePokepasteWithMeta(raw: string, opts?: ParseOptions): ParseResult {
  const regulationId: RegulationId = opts?.regulationId ?? DEFAULT_REGULATION;
  const spreadMode: SpreadMode = opts?.spreadMode ?? "auto";
  const warnings: string[] = [];
  let convertedFromEvs = false;

  const facade = opts?.dexFacade;
  const getSpecies = facade ? facade.getSpecies : defaultGetSpecies;
  const getItem = facade ? facade.getItem : defaultGetItem;
  const getAbility = facade ? facade.getAbility : defaultGetAbility;
  const getMove = facade ? facade.getMove : defaultGetMove;
  const isMegaSpecies = facade ? facade.isMegaSpecies : defaultIsMegaSpecies;
  const isMegaStone = facade ? facade.isMegaStone : defaultIsMegaStone;

  const cleaned = cleanPokepasteHtml(raw);
  const imported = cleaned ? Teams.importTeam(normalizeStatLinesForImport(cleaned)) : undefined;
  const pokemon: PokemonSet[] = [];

  for (const rawSet of imported?.team ?? []) {
    const rawSpecies = rawSet.species?.trim() ?? "";
    if (!rawSpecies) continue;

    const rawGender = rawSet.gender === "M" || rawSet.gender === "F" ? rawSet.gender : "";
    const resolvedSpecies = resolveSpeciesWithGender(rawSpecies, rawGender, regulationId, getSpecies);

    if (!resolvedSpecies) {
      warnings.push(`Unknown species "${rawSpecies}".`);
    }

    const species = resolvedSpecies ? resolvedSpecies.name : rawSpecies;
    const speciesId = resolvedSpecies ? resolvedSpecies.id : normalizeId(rawSpecies) || "unknown";
    const dexNum = resolvedSpecies ? resolvedSpecies.num : 0;
    const types = resolvedSpecies ? [...resolvedSpecies.types] : undefined;

    // Nickname: preserve any explicitly supplied nickname that differs from the species text.
    const rawName = rawSet.name?.trim() ?? "";
    const nickname = rawName && rawName !== species && rawName !== rawSpecies ? rawName : undefined;

    // Gender: preserve explicit marker or species-fixed gender (e.g. Basculegion ♀ -> F).
    const fixedGender =
      resolvedSpecies?.gender === "M" || resolvedSpecies?.gender === "F"
        ? resolvedSpecies.gender
        : "";
    const gender: "M" | "F" | "" | undefined = rawGender || fixedGender || undefined;

    // Item resolution.
    const rawItem = rawSet.item?.trim() ?? "";
    let item = "";
    if (rawItem) {
      const resolvedItem = getItem(rawItem);
      if (resolvedItem) {
        item = resolvedItem.name;
      } else {
        item = rawItem;
        warnings.push(`Unknown item "${rawItem}" for ${species}.`);
      }
    }

    // Ability resolution.
    const rawAbility = rawSet.ability?.trim() ?? "";
    let ability = "";
    if (rawAbility) {
      const resolvedAbility = getAbility(rawAbility);
      if (resolvedAbility) {
        ability = resolvedAbility.name;
      } else {
        ability = rawAbility;
        warnings.push(`Unknown ability "${rawAbility}" for ${species}.`);
      }
    }

    // Level: preserve explicit valid Showdown levels (1-100), defaulting to 50 when absent.
    let level = CHAMPIONS_LEVEL;
    if (rawSet.level !== undefined) {
      if (Number.isInteger(rawSet.level) && rawSet.level >= 1 && rawSet.level <= 100) {
        level = rawSet.level;
      } else {
        warnings.push(
          `Invalid level ${rawSet.level} defaulted to ${CHAMPIONS_LEVEL} for ${species}.`,
        );
      }
    }

    // Nature.
    const nature = normalizeNature(rawSet.nature, species, warnings);

    // SP vs legacy EV handling.
    const rawStats = extractRawStats(rawSet.evs);
    const rawTotal = totalSp(rawStats);
    const anyOver32 = STAT_KEYS.some((k) => rawStats[k] > CHAMPIONS_MAX_STAT_SP);
    const shouldConvert =
      spreadMode === "ev" || (spreadMode === "auto" && (anyOver32 || rawTotal > CHAMPIONS_MAX_TOTAL_SP));

    let sps: StatLine;
    if (shouldConvert) {
      sps = emptyStatLine();
      for (const key of STAT_KEYS) {
        sps[key] = evToSp(rawStats[key]);
      }
      if (rawTotal > 0) {
        convertedFromEvs = true;
        warnings.push(
          `Converted legacy EV spread for ${species} (${formatStatSummary(rawStats)}) to Champions SPs (${formatStatSummary(sps)}).`,
        );
      }
    } else {
      sps = rawStats;
    }

    sps = clampSpreadToChampionsLimits(sps, species, warnings);

    // IVs: omit when all are 31.
    const ivs = normalizeIvs(rawSet.ivs);

    // Moves: canonicalize, dedupe by ID, cap at 4.
    const moves: string[] = [];
    const seenMoveIds = new Set<string>();
    for (const rawMove of rawSet.moves ?? []) {
      const trimmedMove = rawMove.trim();
      if (!trimmedMove) continue;
      const resolvedMove = getMove(trimmedMove);
      if (!resolvedMove) {
        warnings.push(`Unknown move "${trimmedMove}" for ${species}.`);
      }
      const moveName = resolvedMove ? resolvedMove.name : trimmedMove;
      const moveId = resolvedMove ? resolvedMove.id : normalizeId(moveName);
      if (!moveId || seenMoveIds.has(moveId)) continue;
      if (moves.length >= MAX_MOVES) {
        warnings.push(`Ignored extra move "${moveName}" for ${species} (max ${MAX_MOVES}).`);
        continue;
      }
      seenMoveIds.add(moveId);
      moves.push(moveName);
    }

    const isMega = Boolean(
      (resolvedSpecies && isMegaSpecies(resolvedSpecies)) || (item && isMegaStone(item)),
    );

    const set: PokemonSet = {
      species,
      speciesId,
      dexNum,
      ...(nickname ? { nickname } : {}),
      ...(gender ? { gender } : {}),
      item,
      ability,
      level,
      nature,
      sps,
      ...(ivs ? { ivs } : {}),
      moves,
      isMega,
      ...(types ? { types } : {}),
    };

    pokemon.push(set);
  }

  const team: Team = {
    id: opts?.teamId ?? "parsed-team",
    name: opts?.teamName ?? imported?.name ?? "",
    regulationId,
    pokemon,
    ...(opts?.sourceProvider ? { sourceProvider: opts.sourceProvider } : {}),
    ...(opts?.sourceUrl ? { sourceUrl: opts.sourceUrl } : {}),
  };

  return {
    team,
    warnings,
    convertedFromEvs,
  };
}

/**
 * Parse a raw Showdown/Champions pokepaste or `pokepast.es` HTML document into
 * a native Champions `Team`.
 */
export function parsePokepaste(raw: string, opts?: ParseOptions): Team {
  return parsePokepasteWithMeta(raw, opts).team;
}
