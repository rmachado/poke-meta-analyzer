import * as championsMod from "@pkmn/mods/champions";
import * as championsRegMBMod from "@pkmn/mods/championsregmb";
import {
  Dex as SimDex,
  Teams as SimTeams,
  TeamValidator,
  type Format,
  type ModdedDex,
  type PokemonSet as SimPokemonSet,
  type Species,
  type StatsTable,
} from "@pkmn/sim";
import {
  CHAMPIONS_FIXED_IV,
  CHAMPIONS_LEVEL,
  DEFAULT_REGULATION,
  NATURE_NAMES,
  STAT_KEYS,
  cleanPokepasteHtml,
  createDexFacade,
  getRegulation,
  normalizeId,
  normalizeStatLinesForImport,
  toID,
  totalSp,
  type ChampionsModId,
  type DexFacade,
  type RegulationId,
  type StatKey,
  type ValidationCode,
  type ValidationField,
  type ValidationIssue,
  type ValidationPokemonInput,
  type ValidationResult,
  type ValidationTeamInput,
} from "@poke-meta-analyzer/shared";

interface ModFormatDef {
  readonly name: string;
  readonly mod?: string;
  readonly ruleset?: readonly string[];
  readonly banlist?: readonly string[];
}

interface CachedValidator {
  readonly regulationId: RegulationId;
  readonly formatId: string;
  readonly modDex: ModdedDex;
  readonly validator: TeamValidator;
}

export interface ValidateTeamOptions {
  regulationId?: RegulationId;
  allowIncomplete?: boolean;
}

const MOD_FORMATS: Readonly<Record<ChampionsModId, readonly ModFormatDef[]>> = {
  champions: (championsMod.Formats ?? []) as readonly ModFormatDef[],
  championsregmb: (championsRegMBMod.Formats ?? []) as readonly ModFormatDef[],
};

const STAT_LABELS: Readonly<Record<StatKey, string>> = {
  hp: "HP",
  atk: "Atk",
  def: "Def",
  spa: "SpA",
  spd: "SpD",
  spe: "Spe",
};

const VALID_NATURE_IDS = new Set(NATURE_NAMES.map((name) => normalizeId(name)));

const EXPLICIT_MEGA_PREFIX_RE = /^mega\s+\S/i;
const EXPLICIT_MEGA_SUFFIX_RE = /-mega(?:-[xyz])?$/i;

let cachedFacade: DexFacade | undefined;
const cachedValidators = new Map<RegulationId, CachedValidator>();

export class UnsupportedRegulationError extends Error {
  readonly regulationId: RegulationId;

  constructor(regulationId: RegulationId, message: string) {
    super(message);
    this.name = "UnsupportedRegulationError";
    this.regulationId = regulationId;
  }
}

function getSimFacade(): DexFacade {
  cachedFacade ??= createDexFacade(SimDex as unknown as Parameters<typeof createDexFacade>[0]);
  return cachedFacade;
}

function getCachedValidator(regulationId: RegulationId): CachedValidator {
  const existing = cachedValidators.get(regulationId);
  if (existing) return existing;

  const reg = getRegulation(regulationId);
  if (!reg.modId || !reg.showdownFormatName) {
    throw new UnsupportedRegulationError(
      regulationId,
      `Regulation "${reg.id}" (${reg.name}) does not have bundled Champions mod data in @pkmn/mods@0.11.3`,
    );
  }

  const rawFormat = MOD_FORMATS[reg.modId].find((entry) => entry.name === reg.showdownFormatName);
  if (!rawFormat) {
    throw new UnsupportedRegulationError(
      regulationId,
      `Format "${reg.showdownFormatName}" was not found in @pkmn/mods/${reg.modId}`,
    );
  }

  const facade = getSimFacade();
  const modDex = facade.getModDex(regulationId) as unknown as ModdedDex;
  const formatId = toID(reg.showdownFormatId);
  const format = {
    id: formatId,
    name: rawFormat.name,
    mod: rawFormat.mod ?? reg.modId,
    gameType: reg.rules.doubles ? "doubles" : "singles",
    ruleset: [...(rawFormat.ruleset ?? [])],
    banlist: [...(rawFormat.banlist ?? [])],
    unbanlist: [],
    restricted: [],
    effectType: "Format",
    exists: true,
  } as unknown as Format;

  const cached: CachedValidator = {
    regulationId,
    formatId,
    modDex,
    validator: new TeamValidator(format, modDex),
  };
  cachedValidators.set(regulationId, cached);
  return cached;
}

function hasExplicitMegaSyntax(speciesName: string): boolean {
  const trimmed = speciesName.trim();
  return EXPLICIT_MEGA_PREFIX_RE.test(trimmed) || EXPLICIT_MEGA_SUFFIX_RE.test(trimmed);
}

function hasAnyMegaForm(baseSpecies: Species, modDex: ModdedDex): boolean {
  if (!baseSpecies.otherFormes) return false;
  for (const formName of baseSpecies.otherFormes) {
    const form = modDex.species.get(formName);
    if (form.exists && (form.isMega || (form.requiredItem && form.forme.startsWith("Mega")))) {
      return true;
    }
  }
  return false;
}

function isMegaSimSpecies(species: Species, facade: DexFacade): boolean {
  if (!species.exists) return false;
  if (species.isMega) return true;
  return Boolean(species.requiredItem && facade.isMegaStone(species.requiredItem));
}

function resolveSpeciesWithGender(
  rawSpecies: string,
  gender: "M" | "F" | "" | undefined,
  regulationId: RegulationId,
  facade: DexFacade,
): Species | null {
  const trimmed = rawSpecies.trim();
  if (!trimmed) return null;

  if (gender === "M" || gender === "F") {
    const withGender = facade.getSpecies(`${trimmed} (${gender})`, regulationId);
    if (withGender) return withGender as unknown as Species;
  }

  return facade.getSpecies(trimmed, regulationId) as unknown as Species | null;
}

function extractHeaderSpecies(headerLine: string): string {
  const beforeItem = headerLine.split("@")[0]?.trim() ?? "";
  // Strip trailing gender marker like "(F)" or "(M)".
  const withoutGender = beforeItem.replace(/\s*\([mf]\)\s*$/i, "").trim();
  // Handle "Nickname (Species)" format.
  const parenMatch = /\(([^()]+)\)\s*$/.exec(withoutGender);
  if (parenMatch?.[1]) {
    return parenMatch[1].trim();
  }
  return withoutGender;
}

function normalizeHeaderGenderSymbols(text: string): string {
  const blocks = text.split(/\n{2,}/);
  return blocks
    .map((block) => {
      const lines = block.split("\n");
      const header = lines[0];
      if (!header) return block;
      const updatedHeader = header
        .replace(/([^\s@])\s*♀(?=\s*(?:@|$))/g, "$1 (F)")
        .replace(/([^\s@])\s*♂(?=\s*(?:@|$))/g, "$1 (M)");
      lines[0] = updatedHeader;
      return lines.join("\n");
    })
    .join("\n\n");
}

const STAT_ABBR_TO_KEY: Readonly<Record<string, StatKey>> = {
  hp: "hp",
  atk: "atk",
  def: "def",
  spa: "spa",
  spd: "spd",
  spe: "spe",
};

function parseRawStatLineOverrides(block: string): Partial<Record<StatKey, number>> {
  const overrides: Partial<Record<StatKey, number>> = {};
  for (const line of block.split("\n")) {
    const match = /^[ \t]*EVs\s*:\s*(.+)$/i.exec(line);
    if (!match?.[1]) continue;
    for (const part of match[1].split("/")) {
      const statMatch = /^\s*(-?\d+(?:\.\d+)?)\s+(HP|Atk|Def|SpA|SpD|Spe)\s*$/i.exec(part);
      if (!statMatch?.[1] || !statMatch[2]) continue;
      const key = STAT_ABBR_TO_KEY[statMatch[2].toLowerCase()];
      const num = Number(statMatch[1]);
      if (key && Number.isFinite(num)) {
        overrides[key] = num;
      }
    }
  }
  return overrides;
}

/**
 * Parse a raw Showdown/Champions pokepaste (or `pokepast.es` HTML page) without
 * clamping SPs, converting EVs, truncating fractional SPs, deduplicating moves,
 * truncating move counts, or clearing invalid natures so `validateTeam` reports
 * every real error.
 */
export function parsePokepasteForValidation(
  raw: string,
  regulationId: RegulationId = DEFAULT_REGULATION,
): ValidationTeamInput {
  const cleaned = cleanPokepasteHtml(raw);
  if (!cleaned) {
    return { regulationId, pokemon: [] };
  }

  const normalized = normalizeHeaderGenderSymbols(normalizeStatLinesForImport(cleaned));
  const rawBlocks = normalized
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter((b) => b.length > 0);
  const rawHeaderSpeciesList = rawBlocks.map((block) =>
    extractHeaderSpecies(block.split("\n")[0] ?? ""),
  );

  // @pkmn/sim Teams.import returns null for single-line export pastes lacking a
  // newline (e.g. "Gyarados @ Focus Sash"). Append a blank line for non-packed
  // single-line input so incomplete sets are retained and validated instead of
  // silently producing zero Pokémon.
  const importInput =
    !normalized.includes("\n") && !normalized.includes("|") ? `${normalized}\n\n` : normalized;
  const imported = SimTeams.import(importInput) ?? [];
  const facade = getSimFacade();

  if (imported.length === 0 && rawBlocks.length > 0) {
    return {
      regulationId,
      pokemon: rawHeaderSpeciesList.map((species) => ({
        species,
        item: "",
        ability: "",
        level: CHAMPIONS_LEVEL,
        nature: "",
        sps: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
        moves: [],
      })),
    };
  }

  const pokemon: ValidationPokemonInput[] = imported.map((rawSet, idx) => {
    const rawBlock = rawBlocks[idx] ?? "";
    const rawHeaderSpecies = rawHeaderSpeciesList[idx] ?? "";
    const importedSpecies = rawSet.species?.trim() ?? "";
    const importedResolves = Boolean(importedSpecies && facade.getSpecies(importedSpecies, regulationId));

    // Preserve raw header text when @pkmn/sim Teams.import collapsed an unknown
    // species like "Mega Whimsicott" -> "megawhimsicott" or "Wash Rotom" -> "washrotom".
    let species = importedSpecies;
    if (!importedResolves && rawHeaderSpecies) {
      species = rawHeaderSpecies;
    }

    const gender: "M" | "F" | "" | undefined =
      rawSet.gender === "M" || rawSet.gender === "F" ? rawSet.gender : undefined;

    // Preserve fractional/negative SP tokens that SimTeams.import truncates with parseInt.
    const rawStatOverrides = parseRawStatLineOverrides(rawBlock);
    const sps = {
      hp: rawStatOverrides.hp ?? rawSet.evs?.hp ?? 0,
      atk: rawStatOverrides.atk ?? rawSet.evs?.atk ?? 0,
      def: rawStatOverrides.def ?? rawSet.evs?.def ?? 0,
      spa: rawStatOverrides.spa ?? rawSet.evs?.spa ?? 0,
      spd: rawStatOverrides.spd ?? rawSet.evs?.spd ?? 0,
      spe: rawStatOverrides.spe ?? rawSet.evs?.spe ?? 0,
    };

    const ivs = rawSet.ivs
      ? {
          hp: rawSet.ivs.hp,
          atk: rawSet.ivs.atk,
          def: rawSet.ivs.def,
          spa: rawSet.ivs.spa,
          spd: rawSet.ivs.spd,
          spe: rawSet.ivs.spe,
        }
      : undefined;

    return {
      species,
      ...(rawSet.name?.trim() ? { nickname: rawSet.name.trim() } : {}),
      ...(gender ? { gender } : {}),
      item: rawSet.item?.trim() ?? "",
      ability: rawSet.ability?.trim() ?? "",
      level: rawSet.level ?? CHAMPIONS_LEVEL,
      nature: rawSet.nature?.trim() ?? "",
      sps,
      ...(ivs ? { ivs } : {}),
      moves: (rawSet.moves ?? []).map((move) => move.trim()),
    };
  });

  return {
    regulationId,
    pokemon,
  };
}

function toSimPokemonSet(
  input: ValidationPokemonInput,
  resolvedSpecies: Species | null,
): SimPokemonSet {
  const ivs: StatsTable = {
    hp: input.ivs?.hp ?? CHAMPIONS_FIXED_IV,
    atk: input.ivs?.atk ?? CHAMPIONS_FIXED_IV,
    def: input.ivs?.def ?? CHAMPIONS_FIXED_IV,
    spa: input.ivs?.spa ?? CHAMPIONS_FIXED_IV,
    spd: input.ivs?.spd ?? CHAMPIONS_FIXED_IV,
    spe: input.ivs?.spe ?? CHAMPIONS_FIXED_IV,
  };

  return {
    name: input.nickname?.trim() ?? "",
    species: resolvedSpecies ? resolvedSpecies.name : input.species.trim(),
    item: input.item.trim(),
    ability: input.ability.trim(),
    moves: input.moves.map((m) => m.trim()).filter((m) => m.length > 0),
    nature: input.nature.trim(),
    gender: input.gender === "M" || input.gender === "F" ? input.gender : "",
    evs: {
      hp: input.sps.hp,
      atk: input.sps.atk,
      def: input.sps.def,
      spa: input.sps.spa,
      spd: input.sps.spd,
      spe: input.sps.spe,
    },
    ivs,
    level: input.level ?? CHAMPIONS_LEVEL,
  };
}

function pushPokemonIssue(
  pokemonIssues: Record<number, ValidationIssue[]>,
  slot: number,
  issue: ValidationIssue,
): void {
  let list = pokemonIssues[slot];
  if (!list) {
    list = [];
    pokemonIssues[slot] = list;
  }
  list.push(issue);
}

interface ClassifiedProblem {
  code: ValidationCode;
  field: ValidationField;
}

function classifySimProblem(
  problem: string,
  options: { isMegaSpeciesContext?: boolean; teamLevel?: boolean } = {},
): ClassifiedProblem {
  const lower = problem.toLowerCase();

  if (lower.includes("species clause")) {
    return { code: "SPECIES_CLAUSE", field: "species" };
  }
  if (lower.includes("item clause")) {
    return { code: "ITEM_CLAUSE", field: "item" };
  }
  if (
    lower.includes("you must bring at least") ||
    lower.includes("you may only bring up to")
  ) {
    return { code: "TEAM_SIZE", field: "team" };
  }
  if (lower.includes("stat points in")) {
    return { code: "SP_STAT_OVER_CAP", field: "sps" };
  }
  if (lower.includes("total stat points")) {
    return { code: "SP_TOTAL_OVER_BUDGET", field: "sps" };
  }
  if (lower.includes("multiple copies of")) {
    return { code: "DUPLICATE_MOVE", field: "moves" };
  }
  if (lower.includes("has no moves") || /has \d+ moves, which is more than/.test(lower)) {
    return { code: "MOVE_COUNT", field: "moves" };
  }
  if (lower.includes("is an invalid nature")) {
    return { code: "ILLEGAL_NATURE", field: "nature" };
  }
  if (lower.includes("transforms in-battle with")) {
    return { code: "ILLEGAL_ITEM", field: "item" };
  }
  if (lower.includes("'s item ") || lower.includes("is an invalid item")) {
    return { code: "ILLEGAL_ITEM", field: "item" };
  }
  if (
    lower.includes("can't have ") ||
    lower.includes("'s ability ") ||
    lower.includes("needs to have an ability") ||
    lower.includes("is an invalid ability")
  ) {
    return { code: "ILLEGAL_ABILITY", field: "ability" };
  }
  if (
    lower.includes("can't learn ") ||
    lower.includes("'s move ") ||
    lower.includes("is an invalid move")
  ) {
    return { code: "ILLEGAL_MOVE", field: "moves" };
  }
  if (
    lower.includes("ivs are not maxed") ||
    lower.includes("has exactly 508 evs") ||
    lower.includes("stat points")
  ) {
    return { code: "FORMAT_RULE", field: "sps" };
  }
  if (
    /^the pokemon ".+" does not exist\./i.test(problem) ||
    /does not exist in gen \d+/i.test(problem) ||
    lower.includes("is tagged restricted legendary") ||
    lower.includes("is tagged mythical") ||
    (!options.teamLevel && /is banned\.$/i.test(problem) && !lower.includes("'s "))
  ) {
    return {
      code: options.isMegaSpeciesContext ? "ILLEGAL_MEGA" : "ILLEGAL_SPECIES",
      field: "species",
    };
  }

  return {
    code: "FORMAT_RULE",
    field: options.teamLevel ? "team" : "species",
  };
}

/**
 * Validate a Champions team (structured JSON or parsed pokepaste) using both
 * deterministic structural checks (for precise slot-indexed diagnostics) and
 * `@pkmn/sim`'s authoritative `TeamValidator` for the active regulation.
 */
export function validateTeam(
  team: ValidationTeamInput,
  opts: ValidateTeamOptions = {},
): ValidationResult {
  const regulationId = opts.regulationId ?? team.regulationId ?? DEFAULT_REGULATION;
  const allowIncomplete = opts.allowIncomplete ?? false;

  const { formatId, modDex, validator } = getCachedValidator(regulationId);
  const reg = getRegulation(regulationId);
  const facade = getSimFacade();

  const teamIssues: ValidationIssue[] = [];
  const pokemonIssues: Record<number, ValidationIssue[]> = {};
  const rawProblems: string[] = [];

  const pokemon = team.pokemon;
  const expectedTeamSize = reg.rules.teamSize;
  const maxStatSp = reg.rules.maxStatSp;
  const maxTotalSp = reg.rules.maxTotalSp;

  // Deterministic coverage trackers prevent duplicate entries in teamIssues/pokemonIssues
  // while rawProblems always keeps @pkmn/sim's exact unmodified strings.
  let handledTeamSize = false;
  let handledSpeciesClause = false;
  let handledItemClause = false;
  const handledEmptySpecies = new Set<number>();
  const handledMegaSpecies = new Set<number>();
  const handledMegaItem = new Set<number>();
  const handledMoveCount = new Set<number>();
  const handledDuplicateMove = new Set<number>();
  const handledNature = new Set<number>();
  const handledSpStat = new Set<number>();
  const handledSpTotal = new Set<number>();

  // 1. Team size check.
  if (!allowIncomplete && pokemon.length !== expectedTeamSize) {
    handledTeamSize = true;
    teamIssues.push({
      code: "TEAM_SIZE",
      severity: "error",
      field: "team",
      message: `Team has ${pokemon.length} Pokémon; ${reg.name} requires exactly ${expectedTeamSize}.`,
    });
  } else if (allowIncomplete && pokemon.length > expectedTeamSize) {
    handledTeamSize = true;
    teamIssues.push({
      code: "TEAM_SIZE",
      severity: "error",
      field: "team",
      message: `Team has ${pokemon.length} Pokémon; ${reg.name} allows at most ${expectedTeamSize}.`,
    });
  }

  const resolvedSpeciesList: Array<Species | null> = [];
  const displayNames: string[] = [];
  const isMegaContextList: boolean[] = [];

  const speciesSlots = new Map<string, { label: string; slots: number[] }>();
  const itemSlots = new Map<string, { label: string; slots: number[] }>();

  // 2. Per-Pokémon deterministic structural checks.
  for (let slot = 0; slot < pokemon.length; slot++) {
    const input = pokemon[slot]!;
    const rawSpecies = input.species.trim();
    const item = input.item.trim();
    const resolved = resolveSpeciesWithGender(rawSpecies, input.gender, regulationId, facade);
    resolvedSpeciesList.push(resolved);

    const displayName = resolved?.name ?? (rawSpecies || `Slot ${slot + 1}`);
    displayNames.push(displayName);

    const explicitMega = hasExplicitMegaSyntax(rawSpecies);
    const isMegaContext =
      Boolean(input.isMega) || explicitMega || Boolean(resolved && isMegaSimSpecies(resolved, facade));
    isMegaContextList.push(isMegaContext);

    if (!rawSpecies) {
      handledEmptySpecies.add(slot);
      pushPokemonIssue(pokemonIssues, slot, {
        code: "ILLEGAL_SPECIES",
        severity: "error",
        slot,
        pokemon: displayName,
        field: "species",
        message: `Slot ${slot + 1} is missing a Pokémon species.`,
      });
    } else if (!resolved && explicitMega) {
      handledMegaSpecies.add(slot);
      pushPokemonIssue(pokemonIssues, slot, {
        code: "ILLEGAL_MEGA",
        severity: "error",
        slot,
        pokemon: displayName,
        field: "species",
        message: `"${rawSpecies}" is not a valid Mega Evolution.`,
      });
    }

    // Mega Stone & Mega flag consistency.
    const holdingMegaStone = Boolean(item && facade.isMegaStone(item));
    const emitWrongMegaStone = (targetName: string): void => {
      const defaultTarget = facade.getMegaFormForStone(item);
      const targetSpecies = defaultTarget ? facade.getSpecies(defaultTarget, regulationId) : null;
      const ownerLabel = targetSpecies?.baseSpecies ?? defaultTarget ?? "another Pokémon";
      handledMegaItem.add(slot);
      pushPokemonIssue(pokemonIssues, slot, {
        code: "ILLEGAL_ITEM",
        severity: "error",
        slot,
        pokemon: displayName,
        field: "item",
        message: `Mega Stone "${item}" belongs to ${ownerLabel} and cannot be held by ${targetName}.`,
      });
    };

    if (resolved) {
      const baseSpecies = modDex.species.get(resolved.baseSpecies);
      const stoneTarget = holdingMegaStone
        ? facade.getMegaFormForStone(item, resolved.baseSpecies)
        : null;

      if (holdingMegaStone && !stoneTarget) {
        emitWrongMegaStone(displayName);
      } else if (isMegaSimSpecies(resolved, facade) && resolved.requiredItem) {
        if (normalizeId(item) !== normalizeId(resolved.requiredItem)) {
          handledMegaItem.add(slot);
          pushPokemonIssue(pokemonIssues, slot, {
            code: "ILLEGAL_ITEM",
            severity: "error",
            slot,
            pokemon: displayName,
            field: "item",
            message: `${resolved.name} must hold ${resolved.requiredItem} (got "${item || "no item"}").`,
          });
        }
      }

      if (input.isMega === true && !isMegaSimSpecies(resolved, facade) && !stoneTarget) {
        handledMegaSpecies.add(slot);
        const canMega = baseSpecies.exists && hasAnyMegaForm(baseSpecies, modDex);
        pushPokemonIssue(pokemonIssues, slot, {
          code: "ILLEGAL_MEGA",
          severity: "error",
          slot,
          pokemon: displayName,
          field: "species",
          message: canMega
            ? `${resolved.name} cannot be marked as Mega without holding its Mega Stone.`
            : `${resolved.name} does not have a Mega Evolution.`,
        });
      }
    } else if (holdingMegaStone && rawSpecies) {
      emitWrongMegaStone(displayName);
    }

    // Track Species Clause by base species ID (e.g. Gyarados + Mega Gyarados -> "gyarados").
    if (rawSpecies) {
      const speciesKey = resolved
        ? normalizeId(resolved.baseSpecies)
        : normalizeId(rawSpecies);
      if (speciesKey) {
        const entry = speciesSlots.get(speciesKey) ?? {
          label: resolved ? resolved.baseSpecies : rawSpecies,
          slots: [],
        };
        entry.slots.push(slot);
        speciesSlots.set(speciesKey, entry);
      }
    }

    // Track Item Clause (ignore empty held items).
    if (item) {
      const resolvedItem = facade.getItem(item);
      const itemKey = resolvedItem ? resolvedItem.id : normalizeId(item);
      if (itemKey) {
        const entry = itemSlots.get(itemKey) ?? {
          label: resolvedItem ? resolvedItem.name : item,
          slots: [],
        };
        entry.slots.push(slot);
        itemSlots.set(itemKey, entry);
      }
    }

    // Moves: count (1..4) and duplicates.
    const nonEmptyMoves = input.moves.map((m) => m.trim()).filter((m) => m.length > 0);
    if (nonEmptyMoves.length < 1 || nonEmptyMoves.length > 4) {
      handledMoveCount.add(slot);
      pushPokemonIssue(pokemonIssues, slot, {
        code: "MOVE_COUNT",
        severity: "error",
        slot,
        pokemon: displayName,
        field: "moves",
        message:
          nonEmptyMoves.length === 0
            ? `${displayName} must know between 1 and 4 moves (has 0).`
            : `${displayName} has ${nonEmptyMoves.length} moves; maximum allowed is 4.`,
      });
    }

    const seenMoves = new Map<string, string>();
    for (const move of nonEmptyMoves) {
      const resolvedMove = facade.getMove(move);
      const moveId = resolvedMove ? resolvedMove.id : normalizeId(move);
      const moveLabel = resolvedMove ? resolvedMove.name : move;
      if (!moveId) continue;
      if (seenMoves.has(moveId)) {
        handledDuplicateMove.add(slot);
        pushPokemonIssue(pokemonIssues, slot, {
          code: "DUPLICATE_MOVE",
          severity: "error",
          slot,
          pokemon: displayName,
          field: "moves",
          message: `${displayName} has duplicate move "${moveLabel}".`,
        });
      } else {
        seenMoves.set(moveId, moveLabel);
      }
    }

    // Nature.
    const nature = input.nature.trim();
    if (nature && !VALID_NATURE_IDS.has(normalizeId(nature))) {
      handledNature.add(slot);
      pushPokemonIssue(pokemonIssues, slot, {
        code: "ILLEGAL_NATURE",
        severity: "error",
        slot,
        pokemon: displayName,
        field: "nature",
        message: `"${nature}" is not a valid nature for ${displayName}.`,
      });
    }

    // SP bounds (0..32 integer per stat, <= 66 total, warn if < 66).
    let allStatsValid = true;
    for (const statKey of STAT_KEYS) {
      const value = input.sps[statKey];
      if (!Number.isInteger(value) || value < 0 || value > maxStatSp) {
        allStatsValid = false;
        handledSpStat.add(slot);
        const reason = !Number.isInteger(value)
          ? `must be an integer (got ${value})`
          : value < 0
            ? `cannot be negative (got ${value})`
            : `(${value}) exceeds the Champions per-stat cap of ${maxStatSp}`;
        pushPokemonIssue(pokemonIssues, slot, {
          code: "SP_STAT_OVER_CAP",
          severity: "error",
          slot,
          pokemon: displayName,
          field: "sps",
          message: `${displayName}'s ${STAT_LABELS[statKey]} SP ${reason}.`,
        });
      }
    }

    const total = totalSp(input.sps);
    if (total > maxTotalSp) {
      handledSpTotal.add(slot);
      pushPokemonIssue(pokemonIssues, slot, {
        code: "SP_TOTAL_OVER_BUDGET",
        severity: "error",
        slot,
        pokemon: displayName,
        field: "sps",
        message: `${displayName} has ${total} total SP, exceeding the Champions budget of ${maxTotalSp}.`,
      });
    } else if (total < maxTotalSp && allStatsValid) {
      pushPokemonIssue(pokemonIssues, slot, {
        code: "SP_TOTAL_OVER_BUDGET",
        severity: "warning",
        slot,
        pokemon: displayName,
        field: "sps",
        message: `${displayName} has ${total}/${maxTotalSp} SP allocated (${maxTotalSp - total} SP unspent).`,
      });
    }
  }

  // Species Clause team check.
  for (const { label, slots } of speciesSlots.values()) {
    if (slots.length > 1) {
      handledSpeciesClause = true;
      const slotList = slots.map((s) => s + 1).join(", ");
      teamIssues.push({
        code: "SPECIES_CLAUSE",
        severity: "error",
        field: "species",
        message: `Duplicate species "${label}" (slots ${slotList}). Species Clause allows only one of each species.`,
      });
    }
  }

  // Item Clause team check.
  for (const { label, slots } of itemSlots.values()) {
    if (slots.length > 1) {
      handledItemClause = true;
      const slotList = slots.map((s) => s + 1).join(", ");
      teamIssues.push({
        code: "ITEM_CLAUSE",
        severity: "error",
        field: "item",
        message: `Duplicate item "${label}" (slots ${slotList}). Item Clause allows only one of each held item.`,
      });
    }
  }

  // 3. Authoritative @pkmn/sim TeamValidator check.
  const simSets = pokemon.map((input, slot) => toSimPokemonSet(input, resolvedSpeciesList[slot] ?? null));

  const recordPerSlotProblem = (slot: number, problem: string): void => {
    const classified = classifySimProblem(problem, {
      isMegaSpeciesContext: isMegaContextList[slot],
      teamLevel: false,
    });

    if (classified.code === "ILLEGAL_SPECIES" && handledEmptySpecies.has(slot)) return;
    if (classified.code === "ILLEGAL_MEGA" && handledMegaSpecies.has(slot)) return;
    if (
      classified.code === "ILLEGAL_ITEM" &&
      problem.toLowerCase().includes("transforms in-battle with") &&
      handledMegaItem.has(slot)
    ) {
      return;
    }
    if (classified.code === "MOVE_COUNT" && handledMoveCount.has(slot)) return;
    if (classified.code === "DUPLICATE_MOVE" && handledDuplicateMove.has(slot)) return;
    if (classified.code === "ILLEGAL_NATURE" && handledNature.has(slot)) return;
    if (classified.code === "SP_STAT_OVER_CAP" && handledSpStat.has(slot)) return;
    if (classified.code === "SP_TOTAL_OVER_BUDGET" && handledSpTotal.has(slot)) return;

    pushPokemonIssue(pokemonIssues, slot, {
      code: classified.code,
      severity: "error",
      slot,
      pokemon: displayNames[slot],
      field: classified.field,
      message: problem,
    });
  };

  if (allowIncomplete) {
    for (let slot = 0; slot < simSets.length; slot++) {
      const setProblems = validator.validateSet(simSets[slot]!, {});
      if (!setProblems) continue;
      for (const problem of setProblems) {
        rawProblems.push(problem);
        recordPerSlotProblem(slot, problem);
      }
    }
  } else {
    const teamProblems = validator.validateTeam(simSets);
    if (teamProblems && teamProblems.length > 0) {
      rawProblems.push(...teamProblems);

      // Run validateSet per slot so every per-Pokémon problem gets an exact slot index.
      const consumedCounts = new Map<string, number>();
      for (let slot = 0; slot < simSets.length; slot++) {
        const setProblems = validator.validateSet(simSets[slot]!, {});
        if (!setProblems) continue;
        for (const problem of setProblems) {
          consumedCounts.set(problem, (consumedCounts.get(problem) ?? 0) + 1);
          recordPerSlotProblem(slot, problem);
        }
      }

      // Classify remaining team-level messages from validateTeam.
      let skipNextClauseDetail = false;
      for (const problem of teamProblems) {
        const remaining = consumedCounts.get(problem) ?? 0;
        if (remaining > 0) {
          consumedCounts.set(problem, remaining - 1);
          skipNextClauseDetail = false;
          continue;
        }

        if (skipNextClauseDetail && /^\(You have more than /i.test(problem)) {
          skipNextClauseDetail = false;
          continue;
        }
        skipNextClauseDetail = false;

        const classified = classifySimProblem(problem, { teamLevel: true });
        if (classified.code === "TEAM_SIZE" && handledTeamSize) continue;
        if (classified.code === "SPECIES_CLAUSE" && handledSpeciesClause) {
          skipNextClauseDetail = true;
          continue;
        }
        if (classified.code === "ITEM_CLAUSE" && handledItemClause) {
          skipNextClauseDetail = true;
          continue;
        }

        teamIssues.push({
          code: classified.code,
          severity: "error",
          field: classified.field,
          message: problem,
        });
      }
    }
  }

  const hasTeamError = teamIssues.some((issue) => issue.severity === "error");
  const hasPokemonError = Object.values(pokemonIssues).some((issues) =>
    issues.some((issue) => issue.severity === "error"),
  );

  return {
    valid: !hasTeamError && !hasPokemonError,
    regulationId,
    formatId,
    teamIssues,
    pokemonIssues,
    rawProblems,
  };
}
