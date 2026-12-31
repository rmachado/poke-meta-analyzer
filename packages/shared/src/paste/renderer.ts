import { z } from "zod";
import { getSpecies as defaultGetSpecies, normalizeId, type DexFacade } from "../dex/index.js";
import { getRegulation, type RegulationId } from "../formats/index.js";
import {
  CHAMPIONS_FIXED_IV,
  CHAMPIONS_LEVEL,
  STAT_KEYS,
  TeamSchema,
  type PokemonSet,
  type StatKey,
  type Team,
} from "../models/index.js";

export const RenderPasteRequestSchema = z.object({
  team: TeamSchema,
});
export type RenderPasteRequest = z.infer<typeof RenderPasteRequestSchema>;

export const RenderPasteResponseSchema = z.object({
  pokepaste: z.string(),
});
export type RenderPasteResponse = z.infer<typeof RenderPasteResponseSchema>;

export interface RenderOptions {
  /** Stat line label: `"EVs"` (default, Showdown-compatible) or `"SPs"` (display preview). */
  label?: "EVs" | "SPs";
  /** Optional regulation override (defaults to `team.regulationId`). */
  regulationId?: RegulationId;
  /** Optional Dex facade instance (defaults to shared Dex facade). */
  dexFacade?: DexFacade;
}

const STAT_LABELS: Readonly<Record<StatKey, string>> = {
  hp: "HP",
  atk: "Atk",
  def: "Def",
  spa: "SpA",
  spd: "SpD",
  spe: "Spe",
};

function speciesEncodesGender(
  speciesName: string,
  gender: "M" | "F",
  getSpecies: DexFacade["getSpecies"],
  regulationId: RegulationId,
): boolean {
  const lower = speciesName.toLowerCase();
  if (gender === "F" && (lower.endsWith("-f") || speciesName.includes("♀"))) return true;
  if (gender === "M" && (lower.endsWith("-m") || speciesName.includes("♂"))) return true;

  const resolved = getSpecies(speciesName, regulationId);
  return resolved?.gender === gender;
}

function renderHeader(
  set: PokemonSet,
  getSpecies: DexFacade["getSpecies"],
  regulationId: RegulationId,
): string {
  const speciesName = set.species.trim();
  const hasNickname =
    Boolean(set.nickname?.trim()) &&
    normalizeId(set.nickname ?? "") !== normalizeId(speciesName);

  const namePart = hasNickname ? `${set.nickname!.trim()} (${speciesName})` : speciesName;

  let genderPart = "";
  if (set.gender === "M" || set.gender === "F") {
    if (!speciesEncodesGender(speciesName, set.gender, getSpecies, regulationId)) {
      genderPart = ` (${set.gender})`;
    }
  }

  const itemPart = set.item.trim() ? ` @ ${set.item.trim()}` : "";
  return `${namePart}${genderPart}${itemPart}`;
}

/**
 * Render a native Champions `Team` into lossless, Showdown-importable pokepaste text.
 *
 * Uses exact SP values with zero scaling, canonical stat order (`HP / Atk / Def / SpA / SpD / Spe`),
 * omits `Tera Type:` when `regulation.rules.terastallization === false`, and omits `IVs:` when all are 31.
 */
export function renderPokepaste(team: Team, opts?: RenderOptions): string {
  const regulationId = opts?.regulationId ?? team.regulationId;
  // Look up regulation rules to enforce format conventions (e.g. omitting Tera Type in Champions).
  const regulation = getRegulation(regulationId);
  const label = opts?.label ?? "EVs";
  const getSpecies = opts?.dexFacade ? opts.dexFacade.getSpecies : defaultGetSpecies;

  const blocks: string[] = [];

  for (const set of team.pokemon) {
    const lines: string[] = [];
    lines.push(renderHeader(set, getSpecies, regulationId));

    if (set.ability.trim()) {
      lines.push(`Ability: ${set.ability.trim()}`);
    }

    lines.push(`Level: ${set.level || CHAMPIONS_LEVEL}`);

    // Never emit "Tera Type: None" when terastallization is disabled for the regulation.
    if (regulation.rules.terastallization) {
      // Champions Team/PokemonSet models do not carry teraType while Tera is disabled.
    }

    const spParts: string[] = [];
    for (const key of STAT_KEYS) {
      const value = set.sps[key];
      if (value > 0) {
        spParts.push(`${value} ${STAT_LABELS[key]}`);
      }
    }
    if (spParts.length > 0) {
      lines.push(`${label}: ${spParts.join(" / ")}`);
    }

    if (set.nature) {
      lines.push(`${set.nature} Nature`);
    }

    if (set.ivs) {
      const ivParts: string[] = [];
      for (const key of STAT_KEYS) {
        const value = set.ivs[key];
        if (value !== undefined && value !== CHAMPIONS_FIXED_IV) {
          ivParts.push(`${value} ${STAT_LABELS[key]}`);
        }
      }
      if (ivParts.length > 0) {
        lines.push(`IVs: ${ivParts.join(" / ")}`);
      }
    }

    for (const move of set.moves) {
      const trimmed = move.trim();
      if (trimmed) {
        lines.push(`- ${trimmed}`);
      }
    }

    blocks.push(lines.join("\n"));
  }

  return blocks.join("\n\n");
}
