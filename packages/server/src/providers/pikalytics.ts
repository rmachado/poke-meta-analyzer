import {
  CHAMPIONS_LEVEL,
  deriveIsMega,
  getAbility as defaultGetAbility,
  getItem as defaultGetItem,
  getMove as defaultGetMove,
  getRegulation,
  getSpecies as defaultGetSpecies,
  normalizeId,
  type DexFacade,
  type NatureName,
  type PokemonSet,
  type RegulationId,
  type StatKey,
  type StatLine,
  type Team,
} from "@poke-meta-analyzer/shared";
import {
  PIKALYTICS_TTL_SECONDS,
  createDefaultCacheStore,
  type CacheStore,
} from "./cache.js";
import {
  DEFAULT_MAX_CONCURRENCY,
  UpstreamContractError,
  UpstreamError,
  fetchText,
  mapWithConcurrency,
  type FetchLike,
} from "./http.js";
import {
  canonicalizeNature,
  clampPercent,
  emptyStatLine,
  fnv1aHash,
  parseEvOrSpSpread,
  sortAndLimitRecord,
  spreadKey,
  type GetUsageOptions,
  type ListTopTeamsOptions,
  type MetaProvider,
  type ProviderDeps,
  type UsageProfile,
  type UsageSpread,
} from "./base.js";

export const PIKALYTICS_BASE = "https://www.pikalytics.com";
const PIKALYTICS_AI_POKEDEX = `${PIKALYTICS_BASE}/ai/pokedex`;

export interface PikalyticsRecentTeamRow {
  rank: number;
  author: string;
  record: string;
  tournament: string;
  pokemon: string[];
}

export interface PikalyticsTopPokemonRow {
  rank: number;
  name: string;
}

export interface PikalyticsTopOnLadder {
  nature: NatureName | "";
  naturePercent?: number;
  sps?: StatLine;
  spreadPercent?: number;
}

const STAT_LABEL_MAP: Readonly<Record<string, StatKey>> = {
  hp: "hp",
  atk: "atk",
  attack: "atk",
  def: "def",
  defense: "def",
  spa: "spa",
  spatk: "spa",
  specialattack: "spa",
  spd: "spd",
  spdef: "spd",
  specialdefense: "spd",
  spe: "spe",
  speed: "spe",
};

/**
 * Convert a Pokémon species name to its Pikalytics URL slug using `@pkmn/dex`
 * canonical species names (e.g. `"Mega Charizard Y"` -> `"Charizard-Mega-Y"`,
 * `"Rotom-Wash"` -> `"Rotom-Wash"`). Never uses regex stripping of `"mega"`.
 */
export function toPikalyticsSlug(name: string, regulationId?: RegulationId, dexFacade?: DexFacade): string {
  const cleaned = name.replace(/[♂♀]/g, "").trim();
  if (!cleaned) return "";
  const getSpecies = dexFacade ? dexFacade.getSpecies : defaultGetSpecies;
  const resolved = getSpecies(cleaned, regulationId);
  const canonical = resolved ? resolved.name : cleaned;
  return canonical.replace(/[^a-zA-Z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
}

function extractSection(doc: string, title: string): string {
  const lines: string[] = [];
  let active = false;
  for (const rawLine of doc.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.startsWith("## ")) {
      active = line.slice(3).trim() === title;
      continue;
    }
    if (active) {
      lines.push(line);
    }
  }
  return lines.join("\n");
}

function extractFaqSection(doc: string): string {
  const lines: string[] = [];
  let active = false;
  for (const rawLine of doc.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.startsWith("## ")) {
      const heading = line.slice(3).trim();
      active = heading === "FAQ" || heading.startsWith("FAQ ");
      continue;
    }
    if (active) {
      lines.push(line);
    }
  }
  return lines.join("\n");
}

/**
 * Parse a labeled spread such as `"32 HP / 32 Atk / 2 Spe"` or `"252 HP / 4 Atk / 252 Spe"`,
 * reusing `parseEvOrSpSpread` so native Champions SPs are preserved losslessly and genuine
 * EV spreads are converted with the shared `evToSp` helper.
 */
function parseLabeledStatSpread(
  raw: string,
): { sps: StatLine; convertedFromEvs: boolean } | null {
  // Strip only a trailing unit/suffix so prefixes like "Sp. Atk" / "Sp. Def" stay intact.
  const cleaned = raw.replace(/\s+(?:SP|EV)(?:\s+spread)?\s*$/i, "").trim();
  if (!cleaned) return null;

  const line = emptyStatLine();
  const seen = new Set<StatKey>();
  const parts = cleaned.split("/");
  if (parts.length === 0) return null;

  for (const part of parts) {
    const match = /^\s*(\d+)\s+([A-Za-z. ]+?)\s*$/.exec(part);
    if (!match?.[1] || !match[2]) return null;
    const statKey = STAT_LABEL_MAP[normalizeId(match[2])];
    if (!statKey || seen.has(statKey)) return null;
    seen.add(statKey);
    line[statKey] = Number.parseInt(match[1], 10);
  }

  return parseEvOrSpSpread(
    `${line.hp}/${line.atk}/${line.def}/${line.spa}/${line.spd}/${line.spe}`,
  );
}

function parseSpreadValue(raw: string): { sps: StatLine; convertedFromEvs: boolean } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return parseEvOrSpSpread(trimmed) ?? parseLabeledStatSpread(trimmed);
}

/**
 * Parse the independent marginal nature and SP/EV spread summary line found on current
 * Pikalytics markdown pages, e.g.:
 * `Top on ladder: Adamant nature (89.3%), 32 HP / 32 Atk / 2 Spe SP spread (7.2%)`
 *
 * Placeholder natures such as `**** nature` resolve to `""` and are never inferred.
 */
export function parsePikalyticsTopOnLadder(doc: string): PikalyticsTopOnLadder | null {
  for (const rawLine of doc.split(/\r?\n/)) {
    const line = rawLine.trim();
    const match =
      /^(?:-\s*)?(?:\*\*top\s+on\s+ladder:\*\*|\*\*top\s+on\s+ladder\*\*\s*:|top\s+on\s+ladder\s*:)\s*(.+)$/i.exec(
        line,
      );
    if (!match?.[1]) continue;

    const body = match[1];
    let nature: NatureName | "" = "";
    let naturePercent: number | undefined;
    let sps: StatLine | undefined;
    let spreadPercent: number | undefined;

    const natureMatch = /\*{0,2}([A-Za-z]+)\*{0,2}\s+nature(?:\s*\(([\d.]+)%\))?/i.exec(body);
    if (natureMatch?.[1]) {
      const canonical = canonicalizeNature(natureMatch[1]);
      if (canonical) {
        nature = canonical;
        if (natureMatch[2]) {
          naturePercent = clampPercent(Number.parseFloat(natureMatch[2]));
        }
      }
    }

    const spreadMatch =
      /\*{0,2}(\d+\s*(?:HP|Attack|Atk|Defense|Def|Sp\.?\s*Atk|SpA|Sp\.?\s*Def|SpD|Speed|Spe)\b(?:\s*\/\s*\d+\s*(?:HP|Attack|Atk|Defense|Def|Sp\.?\s*Atk|SpA|Sp\.?\s*Def|SpD|Speed|Spe)\b)*|\d+(?:\s*\/\s*\d+){5})\*{0,2}(?:\s+(?:SP|EV)(?:\s+spread)?)?\*{0,2}(?:\s*\(([\d.]+)%\))?/i.exec(
        body,
      );
    if (spreadMatch?.[1]) {
      const parsed = parseSpreadValue(spreadMatch[1]);
      if (parsed) {
        sps = parsed.sps;
        if (spreadMatch[2]) {
          spreadPercent = clampPercent(Number.parseFloat(spreadMatch[2]));
        }
      }
    }

    if (!nature && !sps) continue;

    return {
      nature,
      ...(naturePercent !== undefined ? { naturePercent } : {}),
      ...(sps ? { sps } : {}),
      ...(spreadPercent !== undefined ? { spreadPercent } : {}),
    };
  }

  return null;
}

export function parsePikalyticsUsagePercent(doc: string): number {
  const match = /\*\*Usage\*\*\s*\|\s*([\d.]+)%/.exec(doc);
  if (!match?.[1]) return 0;
  return clampPercent(Number.parseFloat(match[1]));
}

export function parsePikalyticsPercentList(
  sectionText: string,
  canonicalize?: (name: string) => string,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const rawLine of sectionText.split(/\r?\n/)) {
    const match = /^-\s*\*\*(.+?)\*\*:\s*([\d.]+)%/.exec(rawLine.trim());
    if (!match?.[1] || !match[2]) continue;
    const rawName = match[1].trim();
    if (!rawName || rawName.toLowerCase() === "other") continue;
    const key = canonicalize ? canonicalize(rawName) : rawName;
    if (!key) continue;
    out[key] = clampPercent(Number.parseFloat(match[2]));
  }
  return sortAndLimitRecord(out);
}

function withMarginalNature(
  spread: UsageSpread,
  topOnLadder: PikalyticsTopOnLadder,
): UsageSpread {
  return {
    ...spread,
    nature: topOnLadder.nature,
    ...(topOnLadder.naturePercent !== undefined
      ? { naturePercent: topOnLadder.naturePercent }
      : {}),
    isMarginal: true,
  };
}

/**
 * Parse Pikalytics EV/SP spreads from `## Common Spreads` / `## Common EV Spreads`
 * / `## Common SP Spreads` (when present), the `Top on ladder:` marginal summary line,
 * and the `## FAQ` section.
 *
 * - Native Champions SPs are preserved exactly; genuine EV spreads are converted via
 *   the shared `parseEvOrSpSpread` helper.
 * - Explicit valid natures are never overwritten by empty/placeholder FAQ values.
 * - When an independently reported `Top on ladder` nature is combined with a spread
 *   for a representative entry, `isMarginal: true` (and `naturePercent`, when present)
 *   are recorded to distinguish it from a proven observed joint spread.
 * - Never infers a nature from species defaults when the source omits one.
 */
export function parsePikalyticsSpreads(doc: string): UsageSpread[] {
  const topOnLadder = parsePikalyticsTopOnLadder(doc);
  const spreads: UsageSpread[] = [];

  const spreadsSection =
    extractSection(doc, "Common Spreads") ||
    extractSection(doc, "Common EV Spreads") ||
    extractSection(doc, "Common SP Spreads");
  if (spreadsSection) {
    for (const rawLine of spreadsSection.split(/\r?\n/)) {
      // e.g. `- **Adamant 2/32/0/0/0/32**: 32.7%`, `- **2/32/0/0/0/32**: 32.7%`,
      // or `- **Adamant 32 HP / 32 Atk / 2 Spe**: 7.2%`
      const match = /^-\s*\*\*(.+?)\*\*:\s*([\d.]+)%/.exec(rawLine.trim());
      if (!match?.[1] || !match[2]) continue;
      const label = match[1].trim();
      if (!label || label.toLowerCase() === "other") continue;

      let nature: NatureName | "" = "";
      let spreadPart = label;
      const leadingToken = /^([A-Za-z]+)\s+(.+)$/.exec(label);
      if (leadingToken?.[1] && leadingToken[2]) {
        const maybeNature = canonicalizeNature(leadingToken[1]);
        if (maybeNature) {
          nature = maybeNature;
          spreadPart = leadingToken[2];
        }
      }

      const parsed = parseSpreadValue(spreadPart);
      if (!parsed) continue;
      spreads.push({
        nature,
        sps: parsed.sps,
        percent: clampPercent(Number.parseFloat(match[2])),
      });
    }
  }

  if (spreads.length > 0) {
    spreads.sort(
      (a, b) =>
        b.percent - a.percent ||
        spreadKey(a.nature, a.sps).localeCompare(spreadKey(b.nature, b.sps)),
    );
    if (!spreads[0]!.nature && topOnLadder?.nature) {
      spreads[0] = withMarginalNature(spreads[0]!, topOnLadder);
    }
    return spreads;
  }

  const faqText = extractFaqSection(doc) || doc;
  const spreadMatch =
    /(?:EV|SP)\s+spread\s+of\s+`([^`]+)`/i.exec(faqText) ??
    /(?:EV|SP)\s+spread\s+of\s+([^,.\n]+?)(?=\s*(?:\.|,|\)|$|\s+This\b))/i.exec(faqText);
  const faqParsed = spreadMatch?.[1] ? parseSpreadValue(spreadMatch[1]) : null;
  const pctMatch = /accounts\s+for\s+([\d.]+)%\s+of\s+competitive\s+builds/i.exec(faqText);
  const natureMatch = /features\s+an?\s+\*{0,2}([A-Za-z]*)\*{0,2}\s+nature/i.exec(faqText);
  const faqNature = canonicalizeNature(natureMatch?.[1]);

  if (faqParsed) {
    const percent = pctMatch?.[1]
      ? clampPercent(Number.parseFloat(pctMatch[1]))
      : (topOnLadder?.spreadPercent ?? 0);

    if (faqNature) {
      return [{ nature: faqNature, sps: faqParsed.sps, percent }];
    }

    const baseSpread: UsageSpread = {
      nature: "",
      sps: faqParsed.sps,
      percent,
    };
    return [topOnLadder?.nature ? withMarginalNature(baseSpread, topOnLadder) : baseSpread];
  }

  if (topOnLadder?.sps) {
    const baseSpread: UsageSpread = {
      nature: "",
      sps: topOnLadder.sps,
      percent: topOnLadder.spreadPercent ?? 0,
    };
    return [topOnLadder.nature ? withMarginalNature(baseSpread, topOnLadder) : baseSpread];
  }

  return spreads;
}

export function parsePikalyticsPokemonDoc(
  doc: string,
  speciesName: string,
  regulationId: RegulationId,
  dexFacade?: DexFacade,
): UsageProfile {
  const getSpecies = dexFacade ? dexFacade.getSpecies : defaultGetSpecies;
  const getAbility = dexFacade ? dexFacade.getAbility : defaultGetAbility;
  const getItem = dexFacade ? dexFacade.getItem : defaultGetItem;
  const getMove = dexFacade ? dexFacade.getMove : defaultGetMove;

  const resolved = getSpecies(speciesName, regulationId);
  const species = resolved ? resolved.name : speciesName.trim();
  const speciesId = resolved ? resolved.id : normalizeId(speciesName);
  const topOnLadder = parsePikalyticsTopOnLadder(doc);
  const natures =
    topOnLadder?.nature && topOnLadder.naturePercent !== undefined
      ? { [topOnLadder.nature]: topOnLadder.naturePercent }
      : undefined;

  return {
    species,
    speciesId,
    usagePercent: parsePikalyticsUsagePercent(doc),
    abilities: parsePikalyticsPercentList(
      extractSection(doc, "Common Abilities"),
      (name) => getAbility(name)?.name ?? name,
    ),
    items: parsePikalyticsPercentList(
      extractSection(doc, "Common Items"),
      (name) => getItem(name)?.name ?? name,
    ),
    moves: parsePikalyticsPercentList(
      extractSection(doc, "Common Moves"),
      (name) => getMove(name)?.name ?? name,
    ),
    teammates: parsePikalyticsPercentList(
      extractSection(doc, "Common Teammates"),
      (name) => getSpecies(name, regulationId)?.name ?? name,
    ),
    spreads: parsePikalyticsSpreads(doc),
    ...(natures ? { natures } : {}),
  };
}

/**
 * Parse the `## Recent Top Teams` markdown table, correctly preserving escaped
 * pipes (`\|`) inside tournament names.
 */
export function parsePikalyticsRecentTeams(indexDoc: string): PikalyticsRecentTeamRow[] {
  const rows: PikalyticsRecentTeamRow[] = [];
  let inTable = false;

  for (const rawLine of indexDoc.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.startsWith("## ")) {
      inTable = line.slice(3).trim() === "Recent Top Teams";
      continue;
    }
    if (!inTable || !line.startsWith("|")) continue;

    const trimmedRow = line.replace(/^\|/, "").replace(/\|$/, "");
    const cells = trimmedRow.split(/(?<!\\)\|/).map((c) => c.trim());
    if (cells.length < 5 || !/^\d+$/.test(cells[0]!)) continue;

    const rank = Number.parseInt(cells[0]!, 10);
    const author = cells[1]!;
    const record = cells[2]!;
    const tournament = cells[3]!.replace(/\\\|/g, "|");
    const pokemon = cells[4]!
      .split(",")
      .map((p) => p.trim())
      .filter((p) => p.length > 0);

    if (rank > 0 && pokemon.length > 0) {
      rows.push({ rank, author, record, tournament, pokemon });
    }
  }

  return rows;
}

export function parsePikalyticsTopPokemon(indexDoc: string): PikalyticsTopPokemonRow[] {
  const rows: PikalyticsTopPokemonRow[] = [];
  let inTable = false;

  for (const rawLine of indexDoc.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.startsWith("## ")) {
      inTable = line.slice(3).trim() === "Best 50 Pokemon by Usage";
      continue;
    }
    if (!inTable || !line.startsWith("|")) continue;

    const trimmedRow = line.replace(/^\|/, "").replace(/\|$/, "");
    const cells = trimmedRow.split(/(?<!\\)\|/).map((c) => c.trim());
    if (cells.length < 2 || !/^\d+$/.test(cells[0]!)) continue;

    const rank = Number.parseInt(cells[0]!, 10);
    const name = cells[1]!.replace(/^\*\*|\*\*$/g, "").trim();
    if (rank > 0 && name && name.toLowerCase() !== "pokemon") {
      rows.push({ rank, name });
    }
  }

  return rows;
}

function buildPokemonSetFromUsage(
  rawName: string,
  profile: UsageProfile | undefined,
  regulationId: RegulationId,
  dexFacade?: DexFacade,
): PokemonSet {
  const getSpecies = dexFacade ? dexFacade.getSpecies : defaultGetSpecies;
  const resolved = getSpecies(rawName, regulationId);

  const species = resolved ? resolved.name : (profile?.species ?? rawName.trim());
  const speciesId = resolved ? resolved.id : (profile?.speciesId ?? normalizeId(rawName));
  const dexNum = resolved ? resolved.num : 0;
  const types = resolved ? [...resolved.types] : undefined;

  const ability = profile ? (Object.keys(profile.abilities)[0] ?? "") : "";
  const item = profile ? (Object.keys(profile.items)[0] ?? "") : "";
  const moves = profile ? Object.keys(profile.moves).slice(0, 4) : [];
  const topSpread = profile?.spreads[0];
  const topMarginalNature = profile?.natures
    ? canonicalizeNature(Object.keys(profile.natures)[0])
    : "";
  const nature = topSpread?.nature || topMarginalNature;
  const sps = topSpread ? { ...topSpread.sps } : emptyStatLine();
  const isMega = deriveIsMega(species, item);

  const isMarginal = Boolean(
    topSpread?.isMarginal || (!topSpread?.nature && topMarginalNature),
  );
  const marginalNaturePercent =
    topSpread?.naturePercent ??
    (topMarginalNature && profile?.natures ? profile.natures[topMarginalNature] : undefined);
  const spreadMeta = isMarginal
    ? {
        isMarginal: true,
        ...(marginalNaturePercent !== undefined ? { naturePercent: marginalNaturePercent } : {}),
        ...(topSpread ? { spreadPercent: topSpread.percent } : {}),
      }
    : undefined;

  return {
    species,
    speciesId,
    dexNum,
    item,
    ability,
    level: CHAMPIONS_LEVEL,
    nature,
    sps,
    moves,
    isMega,
    ...(types ? { types } : {}),
    ...(spreadMeta ? { spreadMeta } : {}),
  };
}

class PikalyticsChallengeError extends UpstreamError {
  constructor(message: string, options: { url: string; status?: number }) {
    super(message, options);
    this.name = "PikalyticsChallengeError";
  }
}

function hasCloudflareChallengeMarker(body: string, headers?: Headers): boolean {
  const cfMitigated = headers?.get("cf-mitigated")?.toLowerCase() ?? "";
  if (cfMitigated === "challenge") return true;
  return (
    /_cf_chl_opt/i.test(body) ||
    /<title[^>]*>\s*just a moment\b/i.test(body) ||
    /enable javascript and cookies to continue/i.test(body)
  );
}

function looksLikeHtmlDocument(body: string, headers?: Headers): boolean {
  const contentType = headers?.get("content-type")?.toLowerCase() ?? "";
  if (contentType.includes("text/html")) return true;
  const trimmed = body.trimStart();
  return /^(?:<!doctype\s+html\b|<html\b)/i.test(trimmed);
}

export function isCloudflareChallengePage(body: string, headers?: Headers): boolean {
  return hasCloudflareChallengeMarker(body, headers) || looksLikeHtmlDocument(body, headers);
}

/**
 * Extract the declared format identifier from a Pikalytics markdown table row
 * such as `| **Format** | gen9championsvgc2026regmb |`.
 */
export function parsePikalyticsDeclaredFormat(doc: string): string | null {
  const match = /^\|\s*\*\*Format\*\*\s*\|\s*([^|\r\n]+?)\s*\|/im.exec(doc);
  const raw = match?.[1]?.trim();
  if (!raw) return null;
  const cleaned = raw.replace(/^`|`$/g, "").trim();
  return cleaned || null;
}

export class PikalyticsProvider implements MetaProvider {
  readonly id = "pikalytics" as const;
  readonly name = "Pikalytics (usage stats + featured teams)";
  readonly supportsTeams = true;
  readonly supportsUsage = true;

  private readonly cache: CacheStore;
  private readonly fetchImpl?: FetchLike;
  private readonly timeoutMs?: number;
  private readonly dexFacade?: DexFacade;

  constructor(deps?: ProviderDeps) {
    this.cache = deps?.cache ?? createDefaultCacheStore();
    this.fetchImpl = deps?.fetchImpl;
    this.timeoutMs = deps?.timeoutMs;
    this.dexFacade = deps?.dexFacade;
  }

  private assertDeclaredFormat(
    doc: string,
    expectedFormatId: string | undefined,
    path: string,
    url: string,
    status?: number,
  ): void {
    if (!expectedFormatId) return;
    const declaredFormat = parsePikalyticsDeclaredFormat(doc);
    if (declaredFormat && normalizeId(declaredFormat) !== normalizeId(expectedFormatId)) {
      throw new UpstreamContractError(
        `Pikalytics returned format "${declaredFormat}" for requested format "${expectedFormatId}" (${path}). Refusing to substitute a mismatched regulation.`,
        { provider: this.id, url, status },
      );
    }
  }

  private async fetchMarkdown(
    path: string,
    options?: {
      allow404?: boolean;
      expectedFormatId?: string;
      validate?: (doc: string) => void;
    },
  ): Promise<string | null> {
    const allow404 = options?.allow404 ?? false;
    const url = `${PIKALYTICS_BASE}${path}`;
    const cacheKey = `pikalytics:md:${path}`;
    const cached = await this.cache.get(cacheKey);
    if (cached !== null) {
      this.assertDeclaredFormat(cached, options?.expectedFormatId, path, url);
      options?.validate?.(cached);
      return cached;
    }

    const res = await fetchText(url, {
      fetchImpl: this.fetchImpl,
      timeoutMs: this.timeoutMs,
      headers: { Accept: "text/markdown, text/plain;q=0.9, */*;q=0.1" },
    });
    if (!res.ok) {
      if (hasCloudflareChallengeMarker(res.text, res.headers)) {
        throw new PikalyticsChallengeError(
          `Pikalytics returned a Cloudflare challenge page for ${path} (HTTP ${res.status}). Retry later or use another provider.`,
          { url, status: res.status },
        );
      }
      if (allow404 && res.status === 404) return null;
      throw new UpstreamError(
        `Failed to fetch Pikalytics page ${path} (HTTP ${res.status}).`,
        { url, status: res.status },
      );
    }

    if (hasCloudflareChallengeMarker(res.text, res.headers)) {
      throw new PikalyticsChallengeError(
        `Pikalytics returned a Cloudflare challenge page for ${path}. Retry later or use another provider.`,
        { url, status: res.status },
      );
    }
    if (looksLikeHtmlDocument(res.text, res.headers)) {
      throw new PikalyticsChallengeError(
        `Pikalytics returned HTML instead of markdown for ${path} (likely a bot challenge or changed endpoint).`,
        { url, status: res.status },
      );
    }

    this.assertDeclaredFormat(res.text, options?.expectedFormatId, path, url, res.status);
    options?.validate?.(res.text);

    await this.cache.set(cacheKey, res.text, PIKALYTICS_TTL_SECONDS);
    return res.text;
  }

  private async fetchSpeciesProfile(
    speciesName: string,
    regulationId: RegulationId,
    formatId: string,
  ): Promise<UsageProfile | null> {
    const slug = toPikalyticsSlug(speciesName, regulationId, this.dexFacade);
    if (!slug) return null;
    const doc = await this.fetchMarkdown(`/ai/pokedex/${formatId}/${slug}`, {
      allow404: true,
      expectedFormatId: formatId,
    });
    if (!doc) return null;
    return parsePikalyticsPokemonDoc(doc, speciesName, regulationId, this.dexFacade);
  }

  async getUsage(opts: GetUsageOptions): Promise<Record<string, UsageProfile>> {
    const reg = getRegulation(opts.regulationId);
    const formatId = reg.pikalyticsFormatId;

    if (opts.species?.trim()) {
      const profile = await this.fetchSpeciesProfile(
        opts.species.trim(),
        opts.regulationId,
        formatId,
      );
      return profile ? { [profile.speciesId]: profile } : {};
    }

    const indexPath = `/ai/pokedex/${formatId}`;
    const indexUrl = `${PIKALYTICS_AI_POKEDEX}/${formatId}`;
    let topRows: PikalyticsTopPokemonRow[] = [];
    const indexDoc = await this.fetchMarkdown(indexPath, {
      expectedFormatId: formatId,
      validate: (doc) => {
        topRows = parsePikalyticsTopPokemon(doc);
        if (topRows.length === 0) {
          throw new UpstreamContractError(
            `Pikalytics index for ${formatId} contained no parseable "Best 50 Pokemon by Usage" rows.`,
            { provider: this.id, url: indexUrl },
          );
        }
      },
    });
    if (indexDoc === null) {
      throw new UpstreamError(`Missing Pikalytics index for ${formatId}.`, {
        url: indexUrl,
        status: 404,
      });
    }

    const selectedRows =
      opts.limit !== undefined && Number.isFinite(opts.limit) && opts.limit > 0
        ? topRows.slice(0, Math.floor(opts.limit))
        : topRows;
    const profiles = await mapWithConcurrency(
      selectedRows,
      DEFAULT_MAX_CONCURRENCY,
      async (row) => this.fetchSpeciesProfile(row.name, opts.regulationId, formatId),
    );

    const table: Record<string, UsageProfile> = {};
    for (const profile of profiles) {
      if (profile) {
        table[profile.speciesId] = profile;
      }
    }
    if (Object.keys(table).length === 0) {
      throw new UpstreamError(
        `Pikalytics returned zero usable species profiles for ${formatId} (attempted ${selectedRows.length} species).`,
        { url: indexUrl },
      );
    }
    return table;
  }

  async listTopTeams(opts: ListTopTeamsOptions): Promise<Team[]> {
    const reg = getRegulation(opts.regulationId);
    const formatId = reg.pikalyticsFormatId;
    const limit = Math.max(1, Math.min(opts.limit ?? 30, 100));

    const indexDoc = await this.fetchMarkdown(`/ai/pokedex/${formatId}`, {
      expectedFormatId: formatId,
    });
    if (!indexDoc) return [];

    const rows = parsePikalyticsRecentTeams(indexDoc);
    const selectedRows = rows.slice(0, Math.max(limit, 30));

    // Fetch unique species profiles with bounded concurrency (<= 6).
    const getSpecies = this.dexFacade ? this.dexFacade.getSpecies : defaultGetSpecies;
    const uniqueSpecies = new Map<string, string>();
    for (const row of selectedRows) {
      for (const rawName of row.pokemon) {
        const resolved = getSpecies(rawName, opts.regulationId);
        const key = resolved ? resolved.id : normalizeId(rawName);
        if (key && !uniqueSpecies.has(key)) {
          uniqueSpecies.set(key, resolved ? resolved.name : rawName);
        }
      }
    }

    const usageById = new Map<string, UsageProfile>();
    await mapWithConcurrency(
      [...uniqueSpecies.entries()],
      DEFAULT_MAX_CONCURRENCY,
      async ([key, name]) => {
        const profile = await this.fetchSpeciesProfile(name, opts.regulationId, formatId);
        if (profile) {
          usageById.set(key, profile);
          usageById.set(profile.speciesId, profile);
        }
      },
    );

    const teams: Team[] = [];
    const seenIds = new Set<string>();

    for (const row of selectedRows) {
      if (teams.length >= limit) break;
      if (row.pokemon.length < 4) continue;

      const pokemon: PokemonSet[] = row.pokemon.map((rawName) => {
        const resolved = getSpecies(rawName, opts.regulationId);
        const key = resolved ? resolved.id : normalizeId(rawName);
        const profile = usageById.get(key);
        return buildPokemonSetFromUsage(rawName, profile, opts.regulationId, this.dexFacade);
      });

      const compKey = pokemon
        .map((p) => p.speciesId)
        .sort()
        .join(",");
      const idHash = fnv1aHash(`${row.author}|${row.record}|${row.tournament}|${compKey}`);
      const id = `pikalytics:${opts.regulationId}:${row.rank}:${idHash}`;
      if (seenIds.has(id)) continue;
      seenIds.add(id);

      teams.push({
        id,
        name: row.author,
        regulationId: opts.regulationId,
        pokemon,
        sourceProvider: this.id,
        ...(row.record ? { record: row.record } : {}),
        ...(row.rank > 0 ? { placement: row.rank } : {}),
      });
    }

    return teams;
  }
}
