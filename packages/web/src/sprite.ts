import {
  getMegaFormForStone,
  getSpecies,
  isMegaSpecies,
  isMegaStone,
  normalizeId,
} from "@poke-meta-analyzer/shared";

const SEREBII_HOME_SMALL_BASE = "https://www.serebii.net/pokemonhome/pokemon/small";
const POKEAPI_ITEMS_BASE =
  "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/items";
const SAFE_ID_RE = /^[0-9a-z-]+$/;

/**
 * Minimal sprite descriptor compatible with both `PokemonSet` and lightweight
 * species/summary objects.
 */
export interface SpriteInfo {
  species?: string;
  speciesId?: string;
  name?: string;
  id?: string;
  dexNum?: number;
  gender?: string;
  item?: string;
  isMega?: boolean;
}

const FORME_SUFFIX_MAP: Readonly<Record<string, string>> = {
  "mega": "-m",
  "mega-x": "-mx",
  "mega-y": "-my",
  "mega-z": "-mz",
  "alola": "-a",
  "galar": "-g",
  "hisui": "-h",
  "paldea": "-p",
  "paldea-combat": "-p",
  "paldea-blaze": "-pb",
  "paldea-aqua": "-pa",
  "f": "-f",
  "wash": "-w",
  "heat": "-h",
  "frost": "-f",
  "fan": "-s",
  "mow": "-m",
  "therian": "-s",
  "origin": "-o",
  "sky": "-s",
  "rapid-strike": "-r",
  "bloodmoon": "-b",
  "wellspring": "-w",
  "hearthflame": "-h",
  "cornerstone": "-c",
  "eternal": "-e",
  "alolan": "-a",
  "galarian": "-g",
  "hisuian": "-h",
  "paldean": "-p",
  "black": "-b",
  "white": "-w",
  "shadow": "-s",
  "ice": "-i",
  "midnight": "-m",
  "dusk": "-d",
  "low-key": "-l",
  "roaming": "-r",
  "blade": "-b",
  "unbound": "-u",
  "complete": "-c",
  "crowned": "-c",
  "hisui-zen": "-hz",
  "zen": "-z",
  "galar-zen": "-gz",
  "sensu": "-s",
  "pom-pom": "-p",
  "pa'u": "-u",
  "single-strike": "",
  "incarnate": "",
  "midday": "",
  "amped": "",
  "shield": "",
  "teal": "",
  "altered": "",
  "land": "",
};

function formatDexNum(dexNum: number): string {
  return String(dexNum).padStart(3, "0");
}

function megaSuffixFromForme(forme: string | undefined): string {
  const normalized = forme?.trim().toLowerCase() ?? "";
  if (normalized === "mega-x") return "-mx";
  if (normalized === "mega-y") return "-my";
  if (normalized === "mega-z") return "-mz";
  return "-m";
}

function formeSuffixFromDex(forme: string | undefined): string {
  const normalized = forme?.trim().toLowerCase() ?? "";
  if (!normalized) return "";
  if (normalized in FORME_SUFFIX_MAP) {
    return FORME_SUFFIX_MAP[normalized]!;
  }
  if (normalized.startsWith("mega")) {
    return megaSuffixFromForme(normalized);
  }
  return "";
}

function idAlreadyHasMegaSuffix(id: string): boolean {
  return /-m[xyz]?$/.test(id);
}

/**
 * Build a Serebii Pokémon Home small-sprite URL using canonical Dex numbers,
 * species form metadata, and official Mega Stone checks from
 * `@poke-meta-analyzer/shared` (never `/ite$/` regexes).
 */
export function spriteUrl(p: SpriteInfo): string | undefined {
  const item = p.item?.trim() ?? "";
  const speciesLabel = p.species?.trim() || p.name?.trim() || p.speciesId?.trim() || "";
  const stoneIsMega = Boolean(item && isMegaStone(item));

  const megaFormName = stoneIsMega
    ? getMegaFormForStone(item, speciesLabel || undefined)
    : null;

  const baseSpecies = speciesLabel ? getSpecies(speciesLabel) : null;
  const megaSpecies = megaFormName ? getSpecies(megaFormName) : null;
  const resolvedSpecies = megaSpecies ?? baseSpecies;

  const isMega =
    Boolean(p.isMega) ||
    Boolean(baseSpecies && isMegaSpecies(baseSpecies)) ||
    stoneIsMega;

  // Path 1: Canonical Dex number from PokemonSet or @pkmn/dex lookup.
  const dexNum =
    resolvedSpecies?.num && resolvedSpecies.num > 0
      ? resolvedSpecies.num
      : p.dexNum && p.dexNum > 0
        ? p.dexNum
        : undefined;

  if (dexNum !== undefined) {
    const padded = formatDexNum(dexNum);
    let suffix = "";

    if (isMega) {
      suffix = megaSuffixFromForme(resolvedSpecies?.forme);
    } else if (resolvedSpecies?.forme) {
      suffix = formeSuffixFromDex(resolvedSpecies.forme);
    } else if (speciesLabel) {
      // Handle gender-form species ids that may not carry a separate dex forme string.
      const id = normalizeId(speciesLabel);
      if (id.endsWith("f") && p.gender === "F") {
        suffix = "-f";
      }
    }

    return `${SEREBII_HOME_SMALL_BASE}/${padded}${suffix}.png`;
  }

  // Path 2: Legacy/direct Serebii numeric id (e.g. "670", "059-h").
  const rawId = p.id?.trim().toLowerCase() ?? "";
  if (!rawId || !SAFE_ID_RE.test(rawId)) {
    return undefined;
  }

  if (isMega && !idAlreadyHasMegaSuffix(rawId)) {
    const suffix = megaSuffixFromForme(megaSpecies?.forme);
    return `${SEREBII_HOME_SMALL_BASE}/${rawId}${suffix}.png`;
  }

  return `${SEREBII_HOME_SMALL_BASE}/${rawId}.png`;
}

/**
 * Build a PokéAPI held-item sprite URL using a normalized lowercase kebab-case slug.
 * Returns `undefined` for empty or sentinel values like `"No item"`.
 */
export function itemSpriteUrl(itemName: string | undefined | null): string | undefined {
  const raw = itemName?.trim();
  if (!raw || raw.toLowerCase() === "no item") return undefined;
  const slug = raw
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!slug || !SAFE_ID_RE.test(slug)) return undefined;
  return `${POKEAPI_ITEMS_BASE}/${slug}.png`;
}
