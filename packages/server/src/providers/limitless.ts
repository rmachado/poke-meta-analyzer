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
  type PokemonSet,
  type RegulationId,
  type Team,
} from "@poke-meta-analyzer/shared";
import {
  canonicalizeNature,
  emptyStatLine,
  getLegalSpeciesIdSet,
  isTeamLegalForSpeciesSet,
  stableTeamId,
  type GetUsageOptions,
  type ListTopTeamsOptions,
  type MetaProvider,
  type ProviderDeps,
  type UsageProfile,
} from "./base.js";
import {
  LIMITLESS_STANDINGS_TTL_SECONDS,
  LIMITLESS_TOURNAMENTS_TTL_SECONDS,
  cachedJson,
  createDefaultCacheStore,
  type CacheStore,
} from "./cache.js";
import {
  UpstreamContractError,
  UpstreamDataUnavailableError,
  UpstreamError,
  fetchJson,
  mapWithConcurrency,
  type FetchLike,
} from "./http.js";

export const LIMITLESS_API_BASE = "https://play.limitlesstcg.com/api";
const MAX_LIMITLESS_TOURNAMENTS_PER_FETCH = 8;
const LIMITLESS_CONCURRENCY = 4;
const DEFAULT_LIMITLESS_TEAM_LIMIT = 24;

export interface LimitlessTournament {
  id: string;
  game?: string;
  format?: string;
  name?: string;
  date?: string;
  players?: number;
}

export interface LimitlessDeckMon {
  id?: string;
  name?: string;
  item?: string | null;
  ability?: string | null;
  attacks?: string[];
  nature?: string | null;
}

export interface LimitlessStanding {
  name?: string;
  country?: string;
  placing?: number;
  record?: { wins?: number; losses?: number; ties?: number };
  decklist?: LimitlessDeckMon[] | null;
}

function parseDateBounds(dateRange: string | undefined): { startMs?: number; endMs?: number } {
  if (!dateRange?.trim()) return {};
  const parts = dateRange.split(/\s+to\s+|\s+\.\.\s+/i).map((p) => p.trim());
  const startRaw = parts[0];
  const endRaw = parts[1] ?? parts[0];
  const out: { startMs?: number; endMs?: number } = {};

  if (startRaw && /^\d{4}-\d{2}-\d{2}$/.test(startRaw)) {
    const ms = Date.parse(`${startRaw}T00:00:00.000Z`);
    if (Number.isFinite(ms)) out.startMs = ms;
  }
  if (endRaw && /^\d{4}-\d{2}-\d{2}$/.test(endRaw)) {
    const ms = Date.parse(`${endRaw}T23:59:59.999Z`);
    if (Number.isFinite(ms)) out.endMs = ms;
  }
  return out;
}

function formatRecord(record: LimitlessStanding["record"]): string | undefined {
  if (!record || typeof record !== "object") return undefined;
  const wins = typeof record.wins === "number" ? record.wins : undefined;
  const losses = typeof record.losses === "number" ? record.losses : undefined;
  if (wins === undefined || losses === undefined) return undefined;
  const ties = typeof record.ties === "number" && record.ties > 0 ? record.ties : 0;
  return ties > 0 ? `${wins}-${losses}-${ties}` : `${wins}-${losses}`;
}

export function parseLimitlessTournaments(
  payload: unknown,
  options?: { dateRange?: string; sourceUrl?: string },
): LimitlessTournament[] {
  const sourceUrl = options?.sourceUrl ?? `${LIMITLESS_API_BASE}/tournaments`;
  if (!Array.isArray(payload)) {
    throw new UpstreamContractError("Limitless tournaments response was not an array.", {
      provider: "limitless",
      url: sourceUrl,
    });
  }

  const bounds = parseDateBounds(options?.dateRange);
  const tournaments: LimitlessTournament[] = [];

  for (const row of payload) {
    if (!row || typeof row !== "object") continue;
    const item = row as Partial<LimitlessTournament>;
    if (typeof item.id !== "string" || !item.id.trim()) continue;
    const players = typeof item.players === "number" && Number.isFinite(item.players) ? item.players : 0;

    if (item.date && (bounds.startMs !== undefined || bounds.endMs !== undefined)) {
      const dateMs = Date.parse(item.date);
      if (Number.isFinite(dateMs)) {
        if (bounds.startMs !== undefined && dateMs < bounds.startMs) continue;
        if (bounds.endMs !== undefined && dateMs > bounds.endMs) continue;
      }
    }

    tournaments.push({
      id: item.id.trim(),
      ...(item.game ? { game: item.game } : {}),
      ...(item.format ? { format: item.format } : {}),
      ...(item.name ? { name: item.name } : {}),
      ...(item.date ? { date: item.date } : {}),
      players,
    });
  }

  // Prefer newest tournaments, breaking ties by larger player count.
  tournaments.sort((a, b) => {
    const aMs = a.date ? Date.parse(a.date) : 0;
    const bMs = b.date ? Date.parse(b.date) : 0;
    if (bMs !== aMs) return bMs - aMs;
    return (b.players ?? 0) - (a.players ?? 0);
  });

  return tournaments;
}

export function parseLimitlessStandings(
  payload: unknown,
  tournament: LimitlessTournament,
  regulationId: RegulationId,
  options?: { dexFacade?: DexFacade; sourceUrl?: string },
): Team[] {
  const sourceUrl =
    options?.sourceUrl ?? `https://play.limitlesstcg.com/tournament/${tournament.id}/standings`;
  if (!Array.isArray(payload)) {
    throw new UpstreamContractError("Limitless standings response was not an array.", {
      provider: "limitless",
      url: sourceUrl,
    });
  }

  const getSpecies = options?.dexFacade?.getSpecies ?? defaultGetSpecies;
  const getItem = options?.dexFacade?.getItem ?? defaultGetItem;
  const getAbility = options?.dexFacade?.getAbility ?? defaultGetAbility;
  const getMove = options?.dexFacade?.getMove ?? defaultGetMove;

  const teams: Team[] = [];
  for (let i = 0; i < payload.length; i++) {
    const row = payload[i];
    if (!row || typeof row !== "object") continue;
    const standing = row as LimitlessStanding;
    if (!Array.isArray(standing.decklist) || standing.decklist.length === 0) continue;

    const pokemon: PokemonSet[] = [];
    for (const rawMon of standing.decklist.slice(0, 6)) {
      if (!rawMon || typeof rawMon !== "object") continue;
      const rawSpecies = (rawMon.name ?? rawMon.id ?? "").trim();
      if (!rawSpecies) continue;

      const resolved = getSpecies(rawSpecies, regulationId);
      const species = resolved?.name ?? rawSpecies;
      const speciesId = resolved?.id ?? normalizeId(rawMon.id ?? rawSpecies);
      if (!speciesId) continue;

      const rawItem = rawMon.item?.trim() ?? "";
      const item = rawItem ? (getItem(rawItem)?.name ?? rawItem) : "";
      const rawAbility = rawMon.ability?.trim() ?? "";
      const ability = rawAbility ? (getAbility(rawAbility)?.name ?? rawAbility) : "";
      const nature = canonicalizeNature(rawMon.nature ?? undefined);
      const moves = Array.isArray(rawMon.attacks)
        ? rawMon.attacks
            .filter((m): m is string => typeof m === "string" && m.trim().length > 0)
            .slice(0, 4)
            .map((m) => getMove(m.trim())?.name ?? m.trim())
        : [];

      // Limitless publishes Open Team Sheets (no SP spreads). Keep SPs empty so the
      // analysis engine can transparently enrich them from MunchStats/CBD without
      // fabricating fake spreads inside the provider.
      pokemon.push({
        species,
        speciesId,
        dexNum: resolved?.num ?? 0,
        item,
        ability,
        level: CHAMPIONS_LEVEL,
        nature,
        sps: emptyStatLine(),
        moves,
        isMega: deriveIsMega(species, item),
        ...(resolved ? { types: [...resolved.types] } : {}),
      });
    }

    if (pokemon.length === 0) continue;

    const playerName = standing.name?.trim() || `Player ${i + 1}`;
    const placement =
      typeof standing.placing === "number" && Number.isFinite(standing.placing)
        ? standing.placing
        : undefined;
    const record = formatRecord(standing.record);
    const tourName = tournament.name?.trim() || tournament.id;

    teams.push({
      id: stableTeamId("limitless", `${tournament.id}:${playerName}:${placement ?? i}`),
      name: `${playerName} (${tourName})`,
      regulationId,
      pokemon,
      sourceProvider: "limitless",
      sourceUrl,
      ...(record ? { record } : {}),
      ...(placement !== undefined ? { placement } : {}),
    });
  }

  return teams;
}

/**
 * Limitless VGC (play.limitlesstcg.com/api) public REST provider.
 *
 * Returns real Regulation M-A..M-D Open Team Sheet tournament rosters with no API key
 * required. Respects the upstream `50-in-5min` rate limit via caching and bounded concurrency.
 */
export class LimitlessProvider implements MetaProvider {
  readonly id = "limitless" as const;
  readonly name = "Limitless VGC";
  readonly supportsTeams = true;
  readonly supportsUsage = false;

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

  async getUsage(_opts: GetUsageOptions): Promise<Record<string, UsageProfile>> {
    return {};
  }

  async listTopTeams(opts: ListTopTeamsOptions): Promise<Team[]> {
    const reg = getRegulation(opts.regulationId);
    const formatId = reg.limitlessFormatId;
    if (!formatId) {
      throw new UpstreamDataUnavailableError(
        `No Limitless VGC format mapping for ${reg.name}.`,
        {
          url: `${LIMITLESS_API_BASE}/games`,
          details: { provider: this.id, regulationId: opts.regulationId },
        },
      );
    }

    const limit = Math.max(1, Math.min(100, opts.limit ?? DEFAULT_LIMITLESS_TEAM_LIMIT));
    const listUrl = `${LIMITLESS_API_BASE}/tournaments?game=VGC&format=${encodeURIComponent(formatId)}&limit=50`;

    const allTournaments = await cachedJson<LimitlessTournament[]>(
      this.cache,
      `limitless:tournaments:${formatId}`,
      LIMITLESS_TOURNAMENTS_TTL_SECONDS,
      async () => {
        const res = await fetchJson<unknown>(listUrl, {
          fetchImpl: this.fetchImpl,
          timeoutMs: this.timeoutMs,
        });
        if (!res.ok) {
          throw new UpstreamError(
            `Failed to fetch Limitless VGC tournaments from ${listUrl} (HTTP ${res.status}).`,
            { url: listUrl, status: res.status },
          );
        }
        return parseLimitlessTournaments(res.data, { sourceUrl: listUrl });
      },
    );

    const filtered = opts.dateRange
      ? parseLimitlessTournaments(allTournaments, {
          dateRange: opts.dateRange,
          sourceUrl: listUrl,
        })
      : allTournaments;

    const candidates = filtered.filter((t) => (t.players ?? 0) >= 8);
    const selectedTournaments = (candidates.length > 0 ? candidates : filtered).slice(
      0,
      MAX_LIMITLESS_TOURNAMENTS_PER_FETCH,
    );

    if (selectedTournaments.length === 0) {
      return [];
    }

    const standingBatches = await mapWithConcurrency(
      selectedTournaments,
      LIMITLESS_CONCURRENCY,
      async (tournament) => {
        const standingsUrl = `${LIMITLESS_API_BASE}/tournaments/${encodeURIComponent(tournament.id)}/standings`;
        try {
          return await cachedJson<Team[]>(
            this.cache,
            `limitless:standings:${opts.regulationId}:${tournament.id}`,
            LIMITLESS_STANDINGS_TTL_SECONDS,
            async () => {
              const res = await fetchJson<unknown>(standingsUrl, {
                fetchImpl: this.fetchImpl,
                timeoutMs: this.timeoutMs,
              });
              if (!res.ok) {
                if (res.status === 404) return [];
                throw new UpstreamError(
                  `Failed to fetch Limitless standings for ${tournament.id} (HTTP ${res.status}).`,
                  { url: standingsUrl, status: res.status },
                );
              }
              return parseLimitlessStandings(res.data, tournament, opts.regulationId, {
                dexFacade: this.dexFacade,
                sourceUrl: `https://play.limitlesstcg.com/tournament/${tournament.id}/standings`,
              });
            },
          );
        } catch {
          return [];
        }
      },
    );

    const legalIds = getLegalSpeciesIdSet(opts.regulationId, this.dexFacade);
    const seenIds = new Set<string>();
    const results: Team[] = [];

    for (const batch of standingBatches) {
      for (const team of batch) {
        if (seenIds.has(team.id)) continue;
        if (!isTeamLegalForSpeciesSet(team, legalIds)) continue;
        seenIds.add(team.id);
        results.push(team);
        if (results.length >= limit) {
          return results;
        }
      }
    }

    return results;
  }
}
