import {
  CHAMPIONS_MAX_STAT_SP,
  CHAMPIONS_MAX_TOTAL_SP,
  NATURE_NAMES,
  STAT_KEYS,
  evToSp,
  getLegalRoster,
  normalizeId,
  totalSp,
  type DexFacade,
  type NatureName,
  type RegulationId,
  type StatLine,
  type Team,
} from "@poke-meta-analyzer/shared";
import type { CacheStore } from "./cache.js";
import type { FetchLike } from "./http.js";

export const PROVIDER_IDS = [
  "smogon",
  "labmaus",
  "pikalytics",
  "pokepaste",
  "munchstats",
  "cbd",
  "limitless",
] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];

export interface UsageSpread {
  nature: NatureName | "";
  sps: StatLine;
  percent: number;
  /** Marginal usage % (0..100) for `nature` when reported independently from `sps`. */
  naturePercent?: number;
  /** True when `nature` and `sps` were reported independently rather than as a joint spread. */
  isMarginal?: boolean;
}

export interface UsageProfile {
  species: string;
  speciesId: string;
  usagePercent: number;
  /** Official 1-based ladder rank when source omits overall usage %. */
  usageRank?: number;
  abilities: Record<string, number>; // ability -> % (0..100)
  items: Record<string, number>; // item -> % (0..100)
  moves: Record<string, number>; // move -> % (0..100)
  teammates: Record<string, number>; // species -> % (0..100)
  /** Ordered teammate species names (1..N) when source omits co-occurrence %. */
  teammateRanks?: string[];
  spreads: UsageSpread[];
  /** Independent marginal nature usage % (0..100), when reported separately from spreads. */
  natures?: Record<string, number>;
  leadsPercent?: number;
}

export interface ListTopTeamsOptions {
  regulationId: RegulationId;
  dateRange?: string;
  eloCutoff?: number;
  limit?: number;
  /** Optional per-request credential override (e.g. Cloudflare Workers binding). */
  authToken?: string;
}

export interface GetUsageOptions {
  regulationId: RegulationId;
  eloCutoff?: number;
  species?: string; // omit to fetch full meta usage table
  limit?: number; // optional cap on species profile fetches (e.g. Pikalytics fallback)
  /** Optional per-request credential override (e.g. Cloudflare Workers binding). */
  authToken?: string;
}

export interface MetaProvider {
  id: ProviderId;
  name: string;
  supportsTeams: boolean;
  supportsUsage: boolean;
  listTopTeams(opts: ListTopTeamsOptions): Promise<Team[]>;
  getUsage(opts: GetUsageOptions): Promise<Record<string, UsageProfile>>;
}

export interface ProviderMetadata {
  id: ProviderId;
  name: string;
  supportsTeams: boolean;
  supportsUsage: boolean;
  authRequired?: boolean;
  configured?: boolean;
  statusMessage?: string;
}

export interface ProviderDeps {
  cache?: CacheStore;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
  dexFacade?: DexFacade;
  labmausApiToken?: string;
}

const NATURE_BY_ID: Readonly<Map<string, NatureName>> = new Map(
  NATURE_NAMES.map((name) => [normalizeId(name), name]),
);

export function emptyStatLine(): StatLine {
  return { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
}

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function clampPercent(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return round2(Math.min(100, value));
}

export function canonicalizeNature(raw: string | undefined): NatureName | "" {
  const trimmed = raw?.trim() ?? "";
  if (!trimmed) return "";
  return NATURE_BY_ID.get(normalizeId(trimmed)) ?? "";
}

/**
 * Deterministic, Cloudflare-Workers-safe 32-bit FNV-1a hash encoded as 8 hex chars.
 */
export function fnv1aHash(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export function stableTeamId(prefix: string, seed: string): string {
  return `${prefix}:${fnv1aHash(seed)}`;
}

export function spreadKey(nature: NatureName | "", sps: StatLine): string {
  return `${nature}:${sps.hp}/${sps.atk}/${sps.def}/${sps.spa}/${sps.spd}/${sps.spe}`;
}

/**
 * Trim/clamp any SP spread to Champions native bounds (`0..32` per stat, `<= 66` total).
 */
export function clampToChampionsSps(spread: StatLine): StatLine {
  const out: StatLine = {
    hp: Math.max(0, Math.min(CHAMPIONS_MAX_STAT_SP, Math.round(spread.hp))),
    atk: Math.max(0, Math.min(CHAMPIONS_MAX_STAT_SP, Math.round(spread.atk))),
    def: Math.max(0, Math.min(CHAMPIONS_MAX_STAT_SP, Math.round(spread.def))),
    spa: Math.max(0, Math.min(CHAMPIONS_MAX_STAT_SP, Math.round(spread.spa))),
    spd: Math.max(0, Math.min(CHAMPIONS_MAX_STAT_SP, Math.round(spread.spd))),
    spe: Math.max(0, Math.min(CHAMPIONS_MAX_STAT_SP, Math.round(spread.spe))),
  };
  let excess = totalSp(out) - CHAMPIONS_MAX_TOTAL_SP;
  for (let i = STAT_KEYS.length - 1; i >= 0 && excess > 0; i--) {
    const key = STAT_KEYS[i]!;
    const take = Math.min(out[key], excess);
    out[key] -= take;
    excess -= take;
  }
  return out;
}

/**
 * Parse a slash-separated 6-stat spread string (`"2/32/0/0/0/32"` or `"252/4/0/0/0/252"`).
 * Automatically converts legacy SV EV spreads to Champions SPs when any stat exceeds
 * 32 or the total exceeds 66.
 */
export function parseEvOrSpSpread(
  raw: string,
): { sps: StatLine; convertedFromEvs: boolean } | null {
  const parts = raw
    .trim()
    .split("/")
    .map((p) => p.trim());
  if (parts.length !== 6) return null;

  const nums: number[] = [];
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return null;
    nums.push(Number.parseInt(part, 10));
  }

  const rawLine: StatLine = {
    hp: nums[0]!,
    atk: nums[1]!,
    def: nums[2]!,
    spa: nums[3]!,
    spd: nums[4]!,
    spe: nums[5]!,
  };

  const anyOver32 = STAT_KEYS.some((key) => rawLine[key] > CHAMPIONS_MAX_STAT_SP);
  const rawTotal = totalSp(rawLine);
  const convertedFromEvs = anyOver32 || rawTotal > CHAMPIONS_MAX_TOTAL_SP;

  if (!convertedFromEvs) {
    return { sps: rawLine, convertedFromEvs: false };
  }

  const converted: StatLine = {
    hp: evToSp(rawLine.hp),
    atk: evToSp(rawLine.atk),
    def: evToSp(rawLine.def),
    spa: evToSp(rawLine.spa),
    spd: evToSp(rawLine.spd),
    spe: evToSp(rawLine.spe),
  };

  return {
    sps: clampToChampionsSps(converted),
    convertedFromEvs: true,
  };
}

export function sortAndLimitRecord(
  record: Record<string, number>,
  limit?: number,
): Record<string, number> {
  const entries = Object.entries(record).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const sliced = limit !== undefined ? entries.slice(0, limit) : entries;
  return Object.fromEntries(sliced);
}

/**
 * Return the set of legal species IDs for the regulation when bundled mod data
 * exists, or `null` when the regulation lacks bundled mod data (e.g. `m-a`).
 */
export function getLegalSpeciesIdSet(
  regulationId: RegulationId,
  dexFacade?: DexFacade,
): Set<string> | null {
  try {
    const roster = dexFacade
      ? dexFacade.getLegalRoster(regulationId)
      : getLegalRoster(regulationId);
    return new Set(roster.map((entry) => entry.id));
  } catch {
    return null;
  }
}

export function isTeamLegalForSpeciesSet(team: Team, legalIds: Set<string> | null): boolean {
  if (!legalIds) return true;
  return team.pokemon.every((mon) => legalIds.has(mon.speciesId));
}
