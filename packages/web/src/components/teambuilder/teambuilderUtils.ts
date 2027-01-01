import {
  CHAMPIONS_FIXED_IV,
  CHAMPIONS_LEVEL,
  CHAMPIONS_MAX_STAT_SP,
  CHAMPIONS_MAX_TOTAL_SP,
  NATURE_MODIFIERS,
  STAT_KEYS,
  deriveIsMega,
  getLearnset,
  getLegalRoster,
  getMegaFormForStone,
  getModDex,
  getSpecies,
  isMegaSpecies,
  isMegaStone,
  normalizeId,
  renderPokepaste,
  totalSp,
  type NatureName,
  type PlaystyleDetectionResult,
  type PlaystyleTag,
  type RosterEntry,
  type StatKey,
  type StatLine,
} from "@poke-meta-analyzer/shared";
import type {
  AnalyzeResponse,
  CommonSpread,
  PokemonSet,
  RegulationId,
  Team,
  ValidationIssue,
  ValidationResult,
} from "../../types";

export const STAT_LABELS: Readonly<Record<StatKey, string>> = {
  hp: "HP",
  atk: "Atk",
  def: "Def",
  spa: "SpA",
  spd: "SpD",
  spe: "Spe",
};

export interface LegalItemEntry {
  id: string;
  name: string;
  isMegaStone: boolean;
  shortDesc: string;
}

export interface AbilityOption {
  name: string;
  slotLabel: string;
  shortDesc: string;
  isPreMega: boolean;
  isMegaAbility: boolean;
  isHidden: boolean;
}

export interface MoveOption {
  name: string;
  id: string;
  type: string;
  category: "Physical" | "Special" | "Status";
  basePower: number;
  accuracy: number | true;
  usagePercent: number;
}

export interface GenderFormPair {
  male: RosterEntry;
  female: RosterEntry;
}

export interface SpeciesMetaUsage {
  usagePercent: number;
  usageRank?: number;
  itemDistribution: Record<string, number>;
  abilityDistribution: Record<string, number>;
  natureDistribution: Record<string, number>;
  moveDistribution: Record<string, number>;
  commonSpreads: CommonSpread[];
}

export type SpreadPresetId = "max-offense-speed" | "bulky-offense" | "reset";

export const PLAYSTYLE_META: Readonly<
  Record<PlaystyleTag, { label: string; className: string }>
> = {
  rain: {
    label: "Rain",
    className: "border-sky-500/40 bg-sky-500/15 text-sky-200",
  },
  sun: {
    label: "Sun",
    className: "border-orange-500/40 bg-orange-500/15 text-orange-200",
  },
  sand: {
    label: "Sand",
    className: "border-amber-500/40 bg-amber-500/15 text-amber-200",
  },
  snow: {
    label: "Snow",
    className: "border-cyan-500/40 bg-cyan-500/15 text-cyan-200",
  },
  "trick-room": {
    label: "Trick Room",
    className: "border-fuchsia-500/40 bg-fuchsia-500/15 text-fuchsia-200",
  },
  tailwind: {
    label: "Tailwind",
    className: "border-indigo-400/40 bg-indigo-400/15 text-indigo-200",
  },
  screens: {
    label: "Screens",
    className: "border-violet-400/40 bg-violet-400/15 text-violet-200",
  },
  "hyper-offense": {
    label: "Hyper Offense",
    className: "border-rose-500/40 bg-rose-500/15 text-rose-200",
  },
  balance: {
    label: "Balance",
    className: "border-emerald-500/40 bg-emerald-500/15 text-emerald-200",
  },
};

const rosterCache = new Map<RegulationId, RosterEntry[]>();
const legalItemsCache = new Map<RegulationId, LegalItemEntry[]>();
const learnsetCache = new Map<string, Promise<string[]>>();
const resolvedLearnsetIdCache = new Map<string, Set<string>>();

/** Return the cached authoritative legal roster for a regulation, or null if unsupported. */
export function safeGetLegalRoster(regulationId: RegulationId): RosterEntry[] | null {
  const cached = rosterCache.get(regulationId);
  if (cached) return cached;
  try {
    const entries = getLegalRoster(regulationId).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    rosterCache.set(regulationId, entries);
    return entries;
  } catch {
    return null;
  }
}

/** Return strictly legal Champions items for a regulation from the official mod Dex. */
export function getLegalItems(regulationId: RegulationId): LegalItemEntry[] {
  const cached = legalItemsCache.get(regulationId);
  if (cached) return cached;
  try {
    const modDex = getModDex(regulationId);
    const items: LegalItemEntry[] = [];
    for (const item of modDex.items.all()) {
      if (!item.exists || item.isNonstandard !== null) continue;
      items.push({
        id: item.id,
        name: item.name,
        isMegaStone: isMegaStone(item.name),
        shortDesc: item.shortDesc || "",
      });
    }
    items.sort((a, b) => a.name.localeCompare(b.name));
    legalItemsCache.set(regulationId, items);
    return items;
  } catch {
    return [];
  }
}

/** Find the species' own legal Mega Stone(s), if any, using official Dex data. */
export function getOwnMegaStones(
  speciesName: string,
  regulationId: RegulationId,
): string[] {
  const resolved = getSpecies(speciesName, regulationId);
  if (!resolved) return [];

  const stones = new Set<string>();
  if (resolved.requiredItem && isMegaStone(resolved.requiredItem)) {
    stones.add(resolved.requiredItem);
  }

  const baseName = resolved.changesFrom || resolved.baseSpecies;
  const baseSpeciesId = normalizeId(baseName);
  const legalItems = getLegalItems(regulationId);
  for (const item of legalItems) {
    if (!item.isMegaStone) continue;
    const target = getMegaFormForStone(item.name, baseName);
    if (target) {
      stones.add(item.name);
      continue;
    }
    // Also match when checking the resolved form directly (e.g. Floette-Eternal -> Floettite).
    if (normalizeId(resolved.name) !== baseSpeciesId) {
      const formTarget = getMegaFormForStone(item.name, resolved.name);
      if (formTarget) {
        stones.add(item.name);
      }
    }
  }

  return [...stones].sort((a, b) => a.localeCompare(b));
}

/** Detect selectable `♂ / ♀` gender-distinct forms in the regulation roster. */
export function getGenderFormPair(
  speciesName: string,
  regulationId: RegulationId,
): GenderFormPair | null {
  const roster = safeGetLegalRoster(regulationId);
  if (!roster || !speciesName.trim()) return null;

  const entry = roster.find((r) => r.id === normalizeId(speciesName));
  if (!entry) return null;

  const sameBase = roster.filter((r) => r.baseSpecies === entry.baseSpecies);
  if (sameBase.length < 2) return null;

  // Match either base pair (e.g. Basculegion / Basculegion-F, Meowstic / Meowstic-F)
  // or Mega gender pair (e.g. Meowstic-M-Mega / Meowstic-F-Mega).
  if (entry.isMega) {
    const male = sameBase.find((r) => r.isMega && r.forme === "M-Mega");
    const female = sameBase.find((r) => r.isMega && r.forme === "F-Mega");
    return male && female ? { male, female } : null;
  }

  const male = sameBase.find((r) => !r.isMega && r.forme === "");
  const female = sameBase.find((r) => !r.isMega && r.forme === "F");
  return male && female ? { male, female } : null;
}

function collectAbilityEntries(
  abilities: Readonly<{ "0": string; "1"?: string; H?: string; S?: string }>,
  meta: { isPreMega: boolean; isMegaAbility: boolean },
  getDesc: (name: string) => string = () => "",
): AbilityOption[] {
  const options: AbilityOption[] = [];
  const slotOrder: readonly ("0" | "1" | "H" | "S")[] = ["0", "1", "H", "S"];
  for (const slot of slotOrder) {
    const name = abilities[slot]?.trim();
    if (!name) continue;
    const isHidden = slot === "H";
    let slotLabel = isHidden ? "Hidden" : slot === "S" ? "Special" : `Slot ${Number(slot) + 1}`;
    if (meta.isMegaAbility) {
      slotLabel = "Mega";
    } else if (meta.isPreMega) {
      slotLabel = isHidden ? "Pre-Mega (H)" : "Pre-Mega";
    }
    options.push({
      name,
      slotLabel,
      shortDesc: getDesc(name),
      isPreMega: meta.isPreMega,
      isMegaAbility: meta.isMegaAbility,
      isHidden,
    });
  }
  return options;
}

/** Return strictly legal abilities for a species, annotating pre-Mega & post-Mega abilities. */
export function getSpeciesAbilityOptions(
  speciesName: string,
  regulationId: RegulationId,
): AbilityOption[] {
  const resolved = getSpecies(speciesName, regulationId);
  if (!resolved) return [];

  let modDex;
  try {
    modDex = getModDex(regulationId);
  } catch {
    return collectAbilityEntries(resolved.abilities, {
      isPreMega: false,
      isMegaAbility: false,
    });
  }

  const dexSpecies = modDex.species.get(resolved.id);
  if (!dexSpecies.exists) return [];

  const isMega = isMegaSpecies(dexSpecies);
  const results: AbilityOption[] = [];
  const seen = new Set<string>();

  const pushUnique = (opts: AbilityOption[]) => {
    for (const opt of opts) {
      const id = normalizeId(opt.name);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      results.push(opt);
    }
  };

  const getAbilityDesc = (name: string): string => {
    const dexAbility = modDex.abilities.get(name);
    return dexAbility.exists ? dexAbility.shortDesc || "" : "";
  };

  if (isMega) {
    const preMegaName = dexSpecies.changesFrom || dexSpecies.baseSpecies;
    const preMegaSpecies = modDex.species.get(preMegaName);
    if (preMegaSpecies.exists) {
      pushUnique(
        collectAbilityEntries(
          preMegaSpecies.abilities,
          {
            isPreMega: true,
            isMegaAbility: false,
          },
          getAbilityDesc,
        ),
      );
    }
    pushUnique(
      collectAbilityEntries(
        dexSpecies.abilities,
        {
          isPreMega: false,
          isMegaAbility: true,
        },
        getAbilityDesc,
      ),
    );
  } else {
    pushUnique(
      collectAbilityEntries(
        dexSpecies.abilities,
        {
          isPreMega: false,
          isMegaAbility: false,
        },
        getAbilityDesc,
      ),
    );
  }

  return results;
}

/** Cached wrapper around `getLearnset` from `@poke-meta-analyzer/shared`. */
export function getCachedLearnset(
  speciesName: string,
  regulationId: RegulationId,
): Promise<string[]> {
  const id = normalizeId(speciesName);
  if (!id) return Promise.resolve([]);
  const cacheKey = `${regulationId}:${id}`;
  const cached = learnsetCache.get(cacheKey);
  if (cached) return cached;

  const promise = getLearnset(speciesName, regulationId)
    .then((moves) => {
      resolvedLearnsetIdCache.set(
        cacheKey,
        new Set(moves.map((m) => normalizeId(m)).filter(Boolean)),
      );
      return moves;
    })
    .catch((err) => {
      learnsetCache.delete(cacheKey);
      throw err;
    });
  learnsetCache.set(cacheKey, promise);
  return promise;
}

/** Return cached legal move IDs synchronously if already resolved for this form. */
export function getCachedLearnsetIdsSync(
  speciesName: string,
  regulationId: RegulationId,
): Set<string> | null {
  const id = normalizeId(speciesName);
  if (!id) return null;
  return resolvedLearnsetIdCache.get(`${regulationId}:${id}`) ?? null;
}

/** Filter moves strictly to those present in the provided legal learnset ID set. */
export function filterMovesByLearnsetIds(
  moves: readonly string[],
  legalMoveIds: ReadonlySet<string>,
): string[] {
  return moves.filter((move) => {
    const id = normalizeId(move);
    return Boolean(id && legalMoveIds.has(id));
  });
}

const SLOTS_LIST_RE = /\(slots\s+([0-9,\s]+)\)/i;

/**
 * Resolve the 0-indexed team slot(s) affected by a `ValidationIssue`.
 *
 * The authoritative server `validateTeam` reports `ITEM_CLAUSE` and `SPECIES_CLAUSE`
 * inside `teamIssues` without a `slot` field (formatted as `"(slots 1, 2)"`), so we
 * parse those slot numbers and fall back to inspecting the team directly.
 */
export function resolveIssueSlots(issue: ValidationIssue, team: Team): number[] {
  if (issue.slot !== undefined && issue.slot >= 0 && issue.slot < team.pokemon.length) {
    return [issue.slot];
  }

  if (issue.code === "ITEM_CLAUSE" || issue.code === "SPECIES_CLAUSE") {
    const match = SLOTS_LIST_RE.exec(issue.message);
    if (match?.[1]) {
      const parsed = match[1]
        .split(",")
        .map((part) => Number.parseInt(part.trim(), 10) - 1)
        .filter((idx) => Number.isInteger(idx) && idx >= 0 && idx < team.pokemon.length);
      if (parsed.length > 0) {
        return [...new Set(parsed)].sort((a, b) => a - b);
      }
    }

    // Fallback: locate duplicate item or base-species slots directly from team state.
    const groups = new Map<string, number[]>();
    for (let idx = 0; idx < team.pokemon.length; idx++) {
      const mon = team.pokemon[idx]!;
      let key = "";
      if (issue.code === "ITEM_CLAUSE") {
        key = normalizeId(mon.item);
      } else {
        const resolved = getSpecies(mon.species, team.regulationId);
        key = normalizeId(resolved?.baseSpecies ?? mon.species);
      }
      if (!key) continue;
      const list = groups.get(key) ?? [];
      list.push(idx);
      groups.set(key, list);
    }

    const dupes = new Set<number>();
    for (const slots of groups.values()) {
      if (slots.length > 1) {
        for (const s of slots) dupes.add(s);
      }
    }
    if (dupes.size > 0) {
      return [...dupes].sort((a, b) => a - b);
    }
  }

  return [];
}

/** Enrich legal learnset move names with Dex metadata and sort by active meta usage % first. */
export function buildRankedMoveOptions(
  moveNames: readonly string[],
  moveDistribution: Readonly<Record<string, number>> | undefined,
  regulationId: RegulationId,
): MoveOption[] {
  let modDex;
  try {
    modDex = getModDex(regulationId);
  } catch {
    return moveNames.map((name) => ({
      name,
      id: normalizeId(name),
      type: "Normal",
      category: "Status" as const,
      basePower: 0,
      accuracy: true as const,
      usagePercent: 0,
    }));
  }

  const usageById = new Map<string, number>();
  if (moveDistribution) {
    for (const [moveName, pct] of Object.entries(moveDistribution)) {
      if (typeof pct === "number" && Number.isFinite(pct) && pct > 0) {
        usageById.set(normalizeId(moveName), pct);
      }
    }
  }

  const options: MoveOption[] = moveNames.map((name) => {
    const dexMove = modDex.moves.get(name);
    const id = dexMove.exists ? dexMove.id : normalizeId(name);
    return {
      name: dexMove.exists ? dexMove.name : name,
      id,
      type: dexMove.exists ? dexMove.type : "Normal",
      category: dexMove.exists ? dexMove.category : "Status",
      basePower: dexMove.exists ? dexMove.basePower : 0,
      accuracy: dexMove.exists ? dexMove.accuracy : true,
      usagePercent: usageById.get(id) ?? 0,
    };
  });

  options.sort((a, b) => {
    if (b.usagePercent !== a.usagePercent) {
      return b.usagePercent - a.usagePercent;
    }
    return a.name.localeCompare(b.name);
  });

  return options;
}

/** Look up a normalized usage % from a distribution record. */
export function buildUsageByIdMap(
  distribution: Readonly<Record<string, number>> | undefined,
): Map<string, number> {
  const map = new Map<string, number>();
  if (!distribution) return map;
  for (const [key, pct] of Object.entries(distribution)) {
    if (typeof pct === "number" && Number.isFinite(pct) && pct > 0) {
      map.set(normalizeId(key), pct);
    }
  }
  return map;
}

/** Look up meta usage metadata for a species from the active Meta Explorer snapshot. */
export function getSpeciesMetaUsageMap(
  snapshot: AnalyzeResponse | null,
): Map<string, SpeciesMetaUsage> {
  const map = new Map<string, SpeciesMetaUsage>();
  if (!snapshot) return map;

  for (const threat of snapshot.threatModel.threats) {
    const natureDistribution: Record<string, number> = {};
    const rawNatureDist = (threat as { natureDistribution?: Record<string, number> })
      .natureDistribution;
    if (rawNatureDist && Object.keys(rawNatureDist).length > 0) {
      Object.assign(natureDistribution, rawNatureDist);
    } else {
      for (const spread of threat.commonSpreads) {
        const nature = spread.nature?.trim();
        if (!nature || !Number.isFinite(spread.percent) || spread.percent <= 0) continue;
        natureDistribution[nature] = (natureDistribution[nature] ?? 0) + spread.percent;
      }
    }

    map.set(threat.pokemon.speciesId, {
      usagePercent: threat.usagePercent,
      ...(threat.usageRank !== undefined ? { usageRank: threat.usageRank } : {}),
      itemDistribution: threat.itemDistribution,
      abilityDistribution: threat.abilityDistribution,
      natureDistribution,
      moveDistribution: threat.moveDistribution,
      commonSpreads: threat.commonSpreads,
    });
  }
  return map;
}

export function buildDefaultPokemonSet(
  entry: RosterEntry,
  regulationId: RegulationId,
): PokemonSet {
  const species = getSpecies(entry.name, regulationId);
  const abilityOptions = getSpeciesAbilityOptions(entry.name, regulationId);
  const defaultAbility =
    abilityOptions.find((a) => a.isMegaAbility)?.name ?? abilityOptions[0]?.name ?? "";
  const item = entry.isMega ? entry.megaStone ?? "" : "";
  const fixedGender =
    species?.gender === "M" || species?.gender === "F" ? species.gender : undefined;

  return {
    species: entry.name,
    speciesId: entry.id,
    dexNum: entry.num,
    ...(fixedGender ? { gender: fixedGender } : {}),
    item,
    ability: defaultAbility,
    level: CHAMPIONS_LEVEL,
    nature: "Hardy",
    sps: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
    moves: [],
    isMega: deriveIsMega(entry.name, item),
    types: [...entry.types],
  };
}

export function applySpreadPreset(
  preset: SpreadPresetId,
  baseStats: StatLine,
): StatLine {
  if (preset === "reset") {
    return { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
  }
  const preferSpecial = baseStats.spa > baseStats.atk;
  if (preset === "max-offense-speed") {
    return {
      hp: 2,
      atk: preferSpecial ? 0 : 32,
      def: 0,
      spa: preferSpecial ? 32 : 0,
      spd: 0,
      spe: 32,
    };
  }
  // bulky-offense
  return {
    hp: 32,
    atk: preferSpecial ? 0 : 32,
    def: 0,
    spa: preferSpecial ? 32 : 0,
    spd: 2,
    spe: 0,
  };
}

export function formatNatureOption(nature: NatureName): string {
  const mod = NATURE_MODIFIERS[nature];
  if (!mod.plus || !mod.minus) {
    return `${nature} (Neutral)`;
  }
  return `${nature} (+${STAT_LABELS[mod.plus]} / -${STAT_LABELS[mod.minus]})`;
}

export function clampSpInput(raw: string | number): number {
  const parsed = typeof raw === "number" ? raw : Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, Math.min(CHAMPIONS_MAX_STAT_SP, Math.trunc(parsed)));
}

export function clampIvInput(raw: string | number): number {
  const parsed = typeof raw === "number" ? raw : Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return CHAMPIONS_FIXED_IV;
  return Math.max(0, Math.min(CHAMPIONS_FIXED_IV, Math.trunc(parsed)));
}

export function slugifyFilename(value: string): string {
  const cleaned = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || "champions-team";
}

export function buildFallbackTeamMarkdown(
  team: Team,
  regulationId: RegulationId,
  validation: ValidationResult | null,
  playstyle: PlaystyleDetectionResult | null,
): string {
  const lines: string[] = [
    `# ${team.name || "Champions Team"} — ${regulationId.toUpperCase()}`,
    "",
  ];

  if (validation) {
    const errorCount =
      validation.teamIssues.filter((i) => i.severity === "error").length +
      Object.values(validation.pokemonIssues)
        .flat()
        .filter((i) => i.severity === "error").length;
    lines.push(
      `**Legality:** ${validation.valid ? "✅ Legal" : `❌ Illegal (${errorCount} error${errorCount === 1 ? "" : "s"})`}`,
    );
  }

  if (playstyle) {
    lines.push(
      `**Playstyle:** ${playstyle.primary} (${playstyle.styles.join(", ")})`,
    );
  }

  lines.push(
    "",
    "> *Note: Load a Meta Snapshot in Meta Explorer before downloading to include matchup matrix, defensive red flags, and coverage gaps.*",
    "",
    "## Showdown Pokepaste",
    "",
    "```text",
    renderPokepaste(team, { regulationId }),
    "```",
    "",
    "## SP Summary",
    "",
    "| Pokémon | Item | Ability | Nature | SP Spread | Total |",
    "| --- | --- | --- | --- | --- | ---: |",
  );

  for (const mon of team.pokemon) {
    const parts = STAT_KEYS.filter((k) => mon.sps[k] > 0).map(
      (k) => `${mon.sps[k]} ${STAT_LABELS[k]}`,
    );
    const spread = parts.length > 0 ? parts.join(" / ") : "0 SP";
    lines.push(
      `| ${mon.species} | ${mon.item || "—"} | ${mon.ability || "—"} | ${mon.nature || "—"} | ${spread} | ${totalSp(mon.sps)}/${CHAMPIONS_MAX_TOTAL_SP} |`,
    );
  }

  lines.push("");
  return lines.join("\n");
}
