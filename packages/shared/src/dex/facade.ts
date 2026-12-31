/// <reference path="./pkmn-mods.d.ts" />
import {
  Dex,
  toID,
  type Ability,
  type Item,
  type ModdedDex,
  type Move,
  type Species,
  type StatsTable,
  type TypeName,
} from "@pkmn/dex";
import * as championsMod from "@pkmn/mods/champions";
import * as championsRegMBMod from "@pkmn/mods/championsregmb";
import {
  DEFAULT_REGULATION,
  getRegulation,
  type ChampionsModId,
  type RegulationDefinition,
  type RegulationId,
} from "../formats/registry.js";
import { buildSpeciesLookupCandidates, normalizeId } from "./normalize.js";

const EXCLUDED_NONSTANDARD = new Set(["CAP", "Custom", "LGPE", "Unobtainable"]);
const EXCLUDED_TAGS = new Set(["True Past", "Past Unobtainable", "Pokestar"]);
const REGIONAL_FORME_RE = /^(?:alola|galar|hisui|paldea)(?:-|$)/i;

interface ModFormat {
  readonly name: string;
  readonly banlist?: readonly string[];
}

interface FormatBanlist {
  readonly bannedSpeciesIds: Set<string>;
  readonly bannedBaseSpeciesIds: Set<string>;
}

const MOD_FORMATS: Readonly<Record<ChampionsModId, readonly ModFormat[]>> = {
  champions: (championsMod.Formats ?? []) as readonly ModFormat[],
  championsregmb: (championsRegMBMod.Formats ?? []) as readonly ModFormat[],
};

export interface RosterEntry {
  id: string;
  name: string;
  baseSpecies: string;
  forme: string;
  num: number;
  types: readonly TypeName[];
  baseStats: Readonly<StatsTable>;
  abilities: Readonly<Record<string, string>>;
  isMega: boolean;
  megaStone?: string;
  requiredItem?: string;
}

export interface DexFacade {
  readonly dex: ModdedDex;
  getModDex(regulationId?: RegulationId): ModdedDex;
  getSpecies(nameOrId: string, regulationId?: RegulationId): Species | null;
  getMove(nameOrId: string): Move | null;
  getItem(nameOrId: string): Item | null;
  getAbility(nameOrId: string): Ability | null;
  isMegaStone(itemName: string): boolean;
  getMegaFormForStone(itemName: string, baseSpecies?: string): string | null;
  isMegaSpecies(species: Species): boolean;
  getSelectableForms(baseSpecies: string, regulationId?: RegulationId): Species[];
  /**
   * Return the authoritative legal roster for the regulation derived from
   * Pokémon Showdown's Champions mods (`@pkmn/mods/champions` for M-C/M-D and
   * `@pkmn/mods/championsregmb` for M-B), filtered strictly to
   * `species.isNonstandard === null`, non-battle-only forms (plus legal Megas),
   * and the regulation format's official banlist.
   *
   * Throws when a regulation has no bundled mod data (e.g. `m-a` in `@pkmn/mods@0.11.3`).
   */
  getLegalRoster(regulationId?: RegulationId): RosterEntry[];
  /**
   * Return canonical moves learnable by the species under the requested
   * regulation's Champions mod learnset (`@pkmn/mods/champions` or
   * `@pkmn/mods/championsregmb`), inheriting `prevo` and `changesFrom`
   * without leaking base Kanto/regional moves into regional forms.
   *
   * Throws when a regulation has no bundled mod data (e.g. `m-a` in `@pkmn/mods@0.11.3`).
   */
  getLearnset(speciesNameOrId: string, regulationId?: RegulationId): Promise<string[]>;
  getTypeEffectiveness(moveType: string, defenderTypes: readonly string[]): number;
}

function isExcludedNonstandard(nonstandard: string | null | undefined): boolean {
  return Boolean(nonstandard && EXCLUDED_NONSTANDARD.has(nonstandard));
}

function isTotemForm(species: Species): boolean {
  return species.forme === "Totem" || species.forme.endsWith("-Totem");
}

function isGmaxForm(species: Species): boolean {
  return species.forme === "Gmax" || species.forme.endsWith("-Gmax");
}

function hasExcludedTag(species: Species): boolean {
  return Boolean(species.tags?.some((tag) => EXCLUDED_TAGS.has(tag)));
}

function isIneligibleSpecies(species: Species): boolean {
  return (
    !species.exists ||
    species.num <= 0 ||
    isExcludedNonstandard(species.isNonstandard) ||
    hasExcludedTag(species) ||
    isTotemForm(species) ||
    Boolean(species.isPrimal)
  );
}

function isRegionalForm(species: Species): boolean {
  return REGIONAL_FORME_RE.test(species.forme);
}

/**
 * Create a Champions-aware Dex facade backed by the given `ModdedDex` instance.
 *
 * Uses Pokémon Showdown's official `@pkmn/mods/champions` (Reg M-C/M-D) and
 * `@pkmn/mods/championsregmb` (Reg M-B) mods for regulation-scoped rosters,
 * selectable forms, format banlists, and learnsets.
 *
 * Servers that already import `@pkmn/sim` can pass `@pkmn/sim`'s `Dex` here
 * to avoid duplicating base dex data in the Cloudflare Worker bundle.
 */
export function createDexFacade(dex: ModdedDex = Dex): DexFacade {
  let cachedChampDex: ModdedDex | undefined;
  let cachedRegMBDex: ModdedDex | undefined;
  let champLearnsetsWarmed = false;
  const cachedBanlists = new Map<string, FormatBanlist>();

  const getChampDex = (): ModdedDex => {
    cachedChampDex ??= dex.mod(toID("champions"), championsMod);
    return cachedChampDex;
  };

  const getRegMBDex = (): ModdedDex => {
    cachedRegMBDex ??= getChampDex().mod(toID("championsregmb"), championsRegMBMod);
    return cachedRegMBDex;
  };

  const getModDex = (regulationId: RegulationId = DEFAULT_REGULATION): ModdedDex => {
    const reg = getRegulation(regulationId);
    if (!reg.modId) {
      throw new Error(
        `Regulation "${reg.id}" (${reg.name}) does not have bundled Champions mod data in @pkmn/mods@0.11.3`,
      );
    }
    return reg.modId === "championsregmb" ? getRegMBDex() : getChampDex();
  };

  const getFormatBanlist = (reg: RegulationDefinition, modDex: ModdedDex): FormatBanlist => {
    const cached = cachedBanlists.get(reg.id);
    if (cached) return cached;

    const bannedSpeciesIds = new Set<string>();
    const bannedBaseSpeciesIds = new Set<string>();

    const format =
      reg.modId && reg.showdownFormatName
        ? MOD_FORMATS[reg.modId].find((f) => f.name === reg.showdownFormatName)
        : undefined;

    for (const entry of [...(format?.banlist ?? []), ...(reg.bannedSpecies ?? [])]) {
      const species = modDex.species.get(entry);
      if (!species.exists || species.num <= 0) continue;
      bannedSpeciesIds.add(species.id);
      // Whole-species bans (e.g. "Heatran", "Tatsugiri") also ban their alternate/Mega forms,
      // while form-specific bans (e.g. "Greninja-Bond") leave base "Greninja" / "Greninja-Mega" legal.
      if (species.name === species.baseSpecies) {
        bannedBaseSpeciesIds.add(normalizeId(species.baseSpecies));
      }
    }

    const result: FormatBanlist = { bannedSpeciesIds, bannedBaseSpeciesIds };
    cachedBanlists.set(reg.id, result);
    return result;
  };

  const isBannedByFormat = (species: Species, banlist: FormatBanlist): boolean => {
    return (
      banlist.bannedSpeciesIds.has(species.id) ||
      banlist.bannedBaseSpeciesIds.has(normalizeId(species.baseSpecies))
    );
  };

  const isMegaStone = (itemName: string): boolean => {
    const trimmed = itemName.trim();
    if (!trimmed) return false;
    const item = dex.items.get(trimmed);
    if (!item.exists || isExcludedNonstandard(item.isNonstandard)) return false;
    return Boolean(item.megaStone && Object.keys(item.megaStone).length > 0);
  };

  const isMegaSpecies = (species: Species): boolean => {
    if (!species.exists) return false;
    if (species.isMega) return true;
    return Boolean(species.requiredItem && isMegaStone(species.requiredItem));
  };

  const getMegaFormForStone = (itemName: string, baseSpecies?: string): string | null => {
    const trimmed = itemName.trim();
    if (!trimmed) return null;
    const item = dex.items.get(trimmed);
    if (!item.exists || isExcludedNonstandard(item.isNonstandard) || !item.megaStone) {
      return null;
    }
    const entries = Object.entries(item.megaStone);
    if (entries.length === 0) return null;

    if (baseSpecies === undefined || baseSpecies.trim() === "") {
      return entries[0]?.[1] ?? null;
    }

    const baseId = normalizeId(baseSpecies);
    for (const [baseName, megaName] of entries) {
      if (normalizeId(baseName) === baseId) {
        return megaName;
      }
    }

    const resolvedBase = getSpecies(baseSpecies);
    if (resolvedBase) {
      for (const [baseName, megaName] of entries) {
        if (normalizeId(baseName) === resolvedBase.id) {
          return megaName;
        }
      }
    }

    return null;
  };

  const getSpecies = (
    nameOrId: string,
    regulationId: RegulationId = DEFAULT_REGULATION,
  ): Species | null => {
    const reg = getRegulation(regulationId);
    const candidates = buildSpeciesLookupCandidates(nameOrId);

    for (const candidate of candidates) {
      const species = dex.species.get(candidate);
      if (isIneligibleSpecies(species)) {
        continue;
      }
      if (isMegaSpecies(species) && !reg.rules.megaEvolution) {
        return null;
      }
      return species;
    }

    return null;
  };

  const getMove = (nameOrId: string): Move | null => {
    const trimmed = nameOrId.trim();
    if (!trimmed) return null;
    const move = dex.moves.get(trimmed);
    if (!move.exists || isExcludedNonstandard(move.isNonstandard)) return null;
    return move;
  };

  const getItem = (nameOrId: string): Item | null => {
    const trimmed = nameOrId.trim();
    if (!trimmed) return null;
    const item = dex.items.get(trimmed);
    if (!item.exists || isExcludedNonstandard(item.isNonstandard)) return null;
    return item;
  };

  const getAbility = (nameOrId: string): Ability | null => {
    const trimmed = nameOrId.trim();
    if (!trimmed) return null;
    const ability = dex.abilities.get(trimmed);
    if (!ability.exists || isExcludedNonstandard(ability.isNonstandard)) return null;
    return ability;
  };

  const getSelectableForms = (
    baseSpecies: string,
    regulationId: RegulationId = DEFAULT_REGULATION,
  ): Species[] => {
    const reg = getRegulation(regulationId);
    const modDex = getModDex(regulationId);
    const banlist = getFormatBanlist(reg, modDex);
    const resolved = getSpecies(baseSpecies, regulationId);
    if (!resolved) return [];

    const base = modDex.species.get(resolved.baseSpecies);
    if (!base.exists || !base.otherFormes) return [];

    const forms: Species[] = [];
    for (const formName of base.otherFormes) {
      const form = modDex.species.get(formName);
      if (isIneligibleSpecies(form)) continue;
      if (form.isNonstandard !== null) continue;
      if (isBannedByFormat(form, banlist)) continue;
      if (form.isCosmeticForme) continue;
      if (form.battleOnly) continue;
      if (isGmaxForm(form) && !reg.rules.dynamax) continue;
      if (isMegaSpecies(form) && !reg.rules.megaEvolution) continue;
      if (form.forme.endsWith("-Tera") && !reg.rules.terastallization) continue;
      forms.push(form);
    }

    return forms;
  };

  const getLegalRoster = (regulationId: RegulationId = DEFAULT_REGULATION): RosterEntry[] => {
    const reg = getRegulation(regulationId);
    const modDex = getModDex(regulationId);
    const banlist = getFormatBanlist(reg, modDex);
    const allowlist = reg.roster ? new Set(reg.roster.map(normalizeId)) : null;
    const roster: RosterEntry[] = [];

    for (const species of modDex.species.all()) {
      if (isIneligibleSpecies(species)) continue;
      if (species.isNonstandard !== null) continue;
      if (species.isCosmeticForme) continue;
      if (isGmaxForm(species) && !reg.rules.dynamax) continue;
      if (species.forme.endsWith("-Tera") && !reg.rules.terastallization) continue;
      if (isBannedByFormat(species, banlist)) continue;

      if (
        allowlist &&
        !allowlist.has(species.id) &&
        !allowlist.has(normalizeId(species.baseSpecies))
      ) {
        continue;
      }

      const mega = isMegaSpecies(species);
      if (mega) {
        if (!reg.rules.megaEvolution) continue;
      } else if (species.battleOnly) {
        continue;
      }

      const megaStone =
        mega && species.requiredItem && isMegaStone(species.requiredItem)
          ? species.requiredItem
          : undefined;

      roster.push({
        id: species.id,
        name: species.name,
        baseSpecies: species.baseSpecies,
        forme: species.forme,
        num: species.num,
        types: [...species.types],
        baseStats: { ...species.baseStats },
        abilities: { ...species.abilities },
        isMega: mega,
        ...(megaStone ? { megaStone } : {}),
        ...(species.requiredItem ? { requiredItem: species.requiredItem } : {}),
      });
    }

    return roster;
  };

  const getLearnset = async (
    speciesNameOrId: string,
    regulationId: RegulationId = DEFAULT_REGULATION,
  ): Promise<string[]> => {
    const modDex = getModDex(regulationId);
    const resolved = getSpecies(speciesNameOrId, regulationId);
    if (!resolved) return [];

    const start = modDex.species.get(resolved.id);
    if (!start.exists) return [];

    if (!champLearnsetsWarmed) {
      // @pkmn/dex calls `parentDex.load("Learnsets")` without forwarding `modData`,
      // triggering `forGen(10)` if a child mod (championsregmb) loads learnsets before
      // its parent (champions). Warm the parent mod first.
      await getChampDex().learnsets.get(toID("bulbasaur"));
      champLearnsetsWarmed = true;
    }

    const visited = new Set<string>();
    const moveNames = new Set<string>();
    const queue: Species[] = [start];

    while (queue.length > 0) {
      const current = queue.shift();
      if (!current || !current.exists || visited.has(current.id)) continue;
      visited.add(current.id);

      const learnsetData = await modDex.learnsets.get(current.id);
      const learnset = learnsetData?.learnset;
      if (learnset) {
        for (const moveId of Object.keys(learnset)) {
          const move = modDex.moves.get(moveId);
          if (!move.exists || move.isNonstandard !== null) continue;
          if (move.isZ || move.isMax) continue;
          moveNames.add(move.name);
        }
      } else if (
        !current.prevo &&
        !current.changesFrom &&
        current.baseSpecies !== current.name &&
        !isRegionalForm(current)
      ) {
        // Non-regional alternate forms like Tatsugiri-Droopy or Squawkabilly-Blue
        // omit duplicate learnset entries in the Champions mod.
        const base = modDex.species.get(current.baseSpecies);
        if (base.exists) queue.push(base);
      }

      // Inherit from pre-evolutions (e.g. Kingambit <- Bisharp <- Pawniard).
      // Regional forms have regional prevos (e.g. Ninetales-Alola <- Vulpix-Alola),
      // so Kanto/base moves never leak into regional forms.
      if (current.prevo) {
        const prevo = modDex.species.get(current.prevo);
        if (prevo.exists) queue.push(prevo);
      }

      // Inherit from form origin (e.g. Rotom-Wash <- Rotom, Floette-Mega <- Floette-Eternal).
      if (current.changesFrom) {
        const origin = modDex.species.get(current.changesFrom);
        if (origin.exists) queue.push(origin);
      }
    }

    return [...moveNames].sort((a, b) => a.localeCompare(b));
  };

  const getTypeEffectiveness = (moveType: string, defenderTypes: readonly string[]): number => {
    const atkType = dex.types.get(moveType.trim());
    if (!atkType.exists) return 1;

    const validDefTypes: string[] = [];
    for (const defName of defenderTypes) {
      const defType = dex.types.get(defName.trim());
      if (defType.exists) validDefTypes.push(defType.name);
    }
    if (validDefTypes.length === 0) return 1;

    if (!dex.getImmunity(atkType.name, validDefTypes)) return 0;
    return 2 ** dex.getEffectiveness(atkType.name, validDefTypes);
  };

  return {
    dex,
    getModDex,
    getSpecies,
    getMove,
    getItem,
    getAbility,
    isMegaStone,
    getMegaFormForStone,
    isMegaSpecies,
    getSelectableForms,
    getLegalRoster,
    getLearnset,
    getTypeEffectiveness,
  };
}

let defaultFacade: DexFacade | undefined;

function getDefaultFacade(): DexFacade {
  defaultFacade ??= createDexFacade(Dex);
  return defaultFacade;
}

export const getModDex: DexFacade["getModDex"] = (regulationId) =>
  getDefaultFacade().getModDex(regulationId);
export const getSpecies: DexFacade["getSpecies"] = (nameOrId, regulationId) =>
  getDefaultFacade().getSpecies(nameOrId, regulationId);
export const getMove: DexFacade["getMove"] = (nameOrId) =>
  getDefaultFacade().getMove(nameOrId);
export const getItem: DexFacade["getItem"] = (nameOrId) =>
  getDefaultFacade().getItem(nameOrId);
export const getAbility: DexFacade["getAbility"] = (nameOrId) =>
  getDefaultFacade().getAbility(nameOrId);
export const isMegaStone: DexFacade["isMegaStone"] = (itemName) =>
  getDefaultFacade().isMegaStone(itemName);
export const getMegaFormForStone: DexFacade["getMegaFormForStone"] = (itemName, baseSpecies) =>
  getDefaultFacade().getMegaFormForStone(itemName, baseSpecies);
export const isMegaSpecies: DexFacade["isMegaSpecies"] = (species) =>
  getDefaultFacade().isMegaSpecies(species);
export const getSelectableForms: DexFacade["getSelectableForms"] = (baseSpecies, regulationId) =>
  getDefaultFacade().getSelectableForms(baseSpecies, regulationId);
export const getLegalRoster: DexFacade["getLegalRoster"] = (regulationId) =>
  getDefaultFacade().getLegalRoster(regulationId);
export const getLearnset: DexFacade["getLearnset"] = (speciesNameOrId, regulationId) =>
  getDefaultFacade().getLearnset(speciesNameOrId, regulationId);
export const getTypeEffectiveness: DexFacade["getTypeEffectiveness"] = (
  moveType,
  defenderTypes,
) => getDefaultFacade().getTypeEffectiveness(moveType, defenderTypes);
