import {
  Dex,
  type Ability,
  type Item,
  type ModdedDex,
  type Move,
  type Species,
  type StatsTable,
  type TypeName,
} from "@pkmn/dex";
import {
  DEFAULT_REGULATION,
  getRegulation,
  type RegulationId,
} from "../formats/registry.js";
import { buildSpeciesLookupCandidates, normalizeId } from "./normalize.js";

const EXCLUDED_NONSTANDARD = new Set(["CAP", "Custom", "LGPE", "Unobtainable"]);
const EXCLUDED_TAGS = new Set(["True Past", "Past Unobtainable", "Pokestar"]);
const REGIONAL_FORME_RE = /^(?:alola|galar|hisui|paldea)(?:-|$)/i;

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
  getSpecies(nameOrId: string, regulationId?: RegulationId): Species | null;
  getMove(nameOrId: string): Move | null;
  getItem(nameOrId: string): Item | null;
  getAbility(nameOrId: string): Ability | null;
  isMegaStone(itemName: string): boolean;
  getMegaFormForStone(itemName: string, baseSpecies?: string): string | null;
  isMegaSpecies(species: Species): boolean;
  getSelectableForms(baseSpecies: string, regulationId?: RegulationId): Species[];
  /**
   * Return the legal roster for a regulation.
   *
   * Applies explicit `reg.roster` / `reg.bannedSpecies` lists when present and
   * excludes non-Champions / unavailable Dex entries (`CAP`, `Custom`, `LGPE`,
   * `Unobtainable`, `True Past`, `Past Unobtainable`, `Pokestar`, Totem, Primal,
   * cosmetic, non-Mega battle-only, and disabled Gmax/Tera/Mega forms).
   *
   * NOTE: `@pkmn/dex@0.11.3` does not ship an official per-regulation Champions
   * allowlist yet; attach `roster` / `bannedSpecies` on a regulation entry to
   * enforce exact species allowlists when available.
   */
  getLegalRoster(regulationId?: RegulationId): RosterEntry[];
  /**
   * Return canonical moves learnable by the species in the Dex's active
   * generation (`dex.gen`, currently Gen 9), inheriting `prevo` and
   * `changesFrom` without leaking base Kanto/regional moves into regional forms.
   */
  getLearnset(speciesNameOrId: string, regulationId?: RegulationId): Promise<string[]>;
  getTypeEffectiveness(moveType: string, defenderTypes: readonly string[]): number;
}

function isExcludedNonstandard(nonstandard: string | null | undefined): boolean {
  return Boolean(nonstandard && EXCLUDED_NONSTANDARD.has(nonstandard));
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

function isTotemForm(species: Species): boolean {
  return species.forme === "Totem" || species.forme.endsWith("-Totem");
}

function isGmaxForm(species: Species): boolean {
  return species.forme === "Gmax" || species.forme.endsWith("-Gmax");
}

/**
 * Create a Champions-aware Dex facade backed by the given `ModdedDex` instance.
 *
 * NOTE: `@pkmn/dex@0.11.3` does not ship a dedicated `champions` mod or
 * `gen9championsvgc2026regm*` format definitions yet, so this facade layers
 * Champions regulation rules over the Gen 9 dex (which already includes all
 * Champions/Z-A Mega evolutions and Mega Stones flagged as `Future`/`Past`).
 *
 * Servers that already import `@pkmn/sim` can pass `@pkmn/sim`'s `Dex` here
 * to avoid duplicating dex data in the Cloudflare Worker bundle.
 */
export function createDexFacade(dex: ModdedDex = Dex): DexFacade {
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
    const resolved = getSpecies(baseSpecies, regulationId);
    if (!resolved) return [];

    const base = dex.species.get(resolved.baseSpecies);
    if (!base.exists || !base.otherFormes) return [];

    const forms: Species[] = [];
    for (const formName of base.otherFormes) {
      const form = dex.species.get(formName);
      if (isIneligibleSpecies(form)) continue;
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
    const allowlist = reg.roster ? new Set(reg.roster.map(normalizeId)) : null;
    const banlist = reg.bannedSpecies ? new Set(reg.bannedSpecies.map(normalizeId)) : null;
    const roster: RosterEntry[] = [];

    for (const species of dex.species.all()) {
      if (isIneligibleSpecies(species)) continue;
      if (species.isCosmeticForme) continue;
      if (isGmaxForm(species) && !reg.rules.dynamax) continue;
      if (species.forme.endsWith("-Tera") && !reg.rules.terastallization) continue;

      if (banlist?.has(species.id) || banlist?.has(normalizeId(species.baseSpecies))) continue;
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
    const start = getSpecies(speciesNameOrId, regulationId);
    if (!start) return [];

    const genPrefix = String(dex.gen);
    const visited = new Set<string>();
    const moveNames = new Set<string>();
    const queue: Species[] = [start];

    while (queue.length > 0) {
      const current = queue.shift();
      if (!current || !current.exists || visited.has(current.id)) continue;
      visited.add(current.id);

      const learnsetData = await dex.learnsets.get(current.id);
      const learnset = learnsetData?.learnset;
      if (learnset) {
        for (const [moveId, sources] of Object.entries(learnset)) {
          // Filter out historical-only learnset entries (e.g. Gen 4-7 Hidden Power / Return).
          if (!sources.some((source) => source.startsWith(genPrefix))) continue;
          const move = dex.moves.get(moveId);
          if (!move.exists || isExcludedNonstandard(move.isNonstandard)) continue;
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
        // omit duplicate learnset entries in @pkmn/dex.
        const base = dex.species.get(current.baseSpecies);
        if (base.exists) queue.push(base);
      }

      // Inherit from pre-evolutions (e.g. Kingambit <- Bisharp <- Pawniard).
      // Regional forms have regional prevos (e.g. Ninetales-Alola <- Vulpix-Alola),
      // so Kanto/base moves never leak into regional forms.
      if (current.prevo) {
        const prevo = dex.species.get(current.prevo);
        if (prevo.exists) queue.push(prevo);
      }

      // Inherit from form origin (e.g. Rotom-Wash <- Rotom, Floette-Mega <- Floette-Eternal).
      if (current.changesFrom) {
        const origin = dex.species.get(current.changesFrom);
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
