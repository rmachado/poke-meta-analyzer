import { toID } from "@pkmn/dex";

export { toID };

/** Normalize a Pokémon name, move, item, ability, or format string into a canonical Showdown ID. */
export function normalizeId(input: string): string {
  return toID(input);
}

const REGION_PREFIXES: Readonly<Record<string, string>> = {
  alola: "Alola",
  alolan: "Alola",
  galar: "Galar",
  galarian: "Galar",
  hisui: "Hisui",
  hisuian: "Hisui",
  paldea: "Paldea",
  paldean: "Paldea",
};

const ROTOM_APPLIANCES: Readonly<Record<string, string>> = {
  heat: "Heat",
  wash: "Wash",
  frost: "Frost",
  fan: "Fan",
  mow: "Mow",
};

/**
 * Generate safe, non-destructive lookup candidates for species names without
 * ever stripping substrings like "mega" or trailing "x"/"y".
 */
export function buildSpeciesLookupCandidates(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];

  const hasGenderMarker = /♀|♂|\([mf]\)\s*$/i.test(trimmed);
  const withGenderWords = trimmed
    .replace(/♀/g, " F")
    .replace(/♂/g, " M")
    .replace(/\s+/g, " ")
    .trim();

  const candidates: string[] = [];
  const push = (value: string) => {
    const clean = value.trim();
    if (clean && !candidates.includes(clean)) {
      candidates.push(clean);
    }
  };

  push(withGenderWords);

  // Leading whole-word "Mega " prefix:
  // e.g. "Mega Charizard Y" -> "Charizard-Mega-Y", "Mega Raichu X" -> "Raichu-Mega-X",
  // "Mega Garchomp Z" -> "Garchomp-Mega-Z", "Mega Floette" -> "Floette-Mega"
  const megaMatch = /^mega\s+(.+)$/i.exec(withGenderWords);
  if (megaMatch?.[1]) {
    const rest = megaMatch[1].trim();
    const variantMatch = /^(.+?)\s+([xyz])$/i.exec(rest);
    if (variantMatch?.[1] && variantMatch[2]) {
      push(`${variantMatch[1].trim()}-Mega-${variantMatch[2].toUpperCase()}`);
    }
    push(`${rest}-Mega`);
  }

  // Leading whole-word regional prefix:
  // e.g. "Alolan Ninetales" -> "Ninetales-Alola", "Hisuian Arcanine" -> "Arcanine-Hisui",
  // "Paldean Tauros Blaze" -> "Tauros-Paldea-Blaze"
  const regionMatch = /^([a-z]+)\s+(.+)$/i.exec(withGenderWords);
  if (regionMatch?.[1] && regionMatch[2]) {
    const region = REGION_PREFIXES[regionMatch[1].toLowerCase()];
    if (region) {
      const rest = regionMatch[2].trim();
      const parts = rest.split(/\s+/);
      if (parts.length === 1) {
        push(`${rest}-${region}`);
      } else {
        const [first, ...tail] = parts;
        push(`${first}-${region}-${tail.join("-")}`);
        push(`${rest}-${region}`);
      }
    }
  }

  // Leading whole-word Rotom appliance prefix: e.g. "Wash Rotom" -> "Rotom-Wash"
  const rotomMatch = /^([a-z]+)\s+rotom$/i.exec(withGenderWords);
  if (rotomMatch?.[1]) {
    const appliance = ROTOM_APPLIANCES[rotomMatch[1].toLowerCase()];
    if (appliance) {
      push(`Rotom-${appliance}`);
    }
  }

  // Only strip explicit gender markers as a fallback when no gender-specific form exists
  // (e.g. "Basculegion ♂" -> "Basculegion", "Gyarados (F)" -> "Gyarados").
  if (hasGenderMarker) {
    const stripped = trimmed
      .replace(/\s*(?:♀|♂|\([mf]\))\s*$/i, "")
      .replace(/\s+/g, " ")
      .trim();
    push(stripped);
  }

  return candidates;
}
