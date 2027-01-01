/**
 * Runtime-agnostic TTL cache abstraction for metagame providers.
 *
 * Uses Cloudflare Workers' `caches.default` when available and falls back to
 * an in-memory TTL `Map` in Node / test environments.
 */

export interface CacheStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
}

interface MemoryEntry {
  value: string;
  expiresAt: number;
}

export const SMOGON_STATS_INDEX_TTL_SECONDS = 6 * 60 * 60; // 6 hours
export const SMOGON_CHAOS_TTL_SECONDS = 6 * 60 * 60; // 6 hours
export const LABMAUS_TEAMS_TTL_SECONDS = 15 * 60; // 15 minutes
export const LABMAUS_USAGE_TTL_SECONDS = 60 * 60; // 1 hour
export const LABMAUS_REGULATIONS_TTL_SECONDS = 6 * 60 * 60; // 6 hours
export const PIKALYTICS_TTL_SECONDS = 60 * 60; // 1 hour
export const PASTE_TTL_SECONDS = 60 * 60; // 1 hour
export const MUNCHSTATS_PACK_TTL_SECONDS = 60 * 60; // 1 hour
export const CBD_RANKINGS_TTL_SECONDS = 60 * 60; // 1 hour
export const CBD_SPECIES_TTL_SECONDS = 60 * 60; // 1 hour
export const LIMITLESS_TOURNAMENTS_TTL_SECONDS = 15 * 60; // 15 minutes
export const LIMITLESS_STANDINGS_TTL_SECONDS = 60 * 60; // 1 hour

const WORKER_CACHE_ORIGIN = "https://cache.poke-meta-analyzer.internal";
const DEFAULT_MAX_MEMORY_ENTRIES = 500;

export class MemoryCacheStore implements CacheStore {
  private readonly entries = new Map<string, MemoryEntry>();
  private readonly maxEntries: number;
  private readonly now: () => number;

  constructor(options?: { maxEntries?: number; now?: () => number }) {
    this.maxEntries = options?.maxEntries ?? DEFAULT_MAX_MEMORY_ENTRIES;
    this.now = options?.now ?? (() => Date.now());
  }

  async get(key: string): Promise<string | null> {
    const entry = this.entries.get(key);
    if (!entry) return null;
    if (this.now() >= entry.expiresAt) {
      this.entries.delete(key);
      return null;
    }
    return entry.value;
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    if (ttlSeconds <= 0) {
      this.entries.delete(key);
      return;
    }
    if (this.entries.size >= this.maxEntries && !this.entries.has(key)) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey !== undefined) {
        this.entries.delete(oldestKey);
      }
    }
    this.entries.set(key, {
      value,
      expiresAt: this.now() + ttlSeconds * 1000,
    });
  }

  get size(): number {
    return this.entries.size;
  }
}

interface WorkerDefaultCache {
  match(request: Request | string): Promise<Response | undefined>;
  put(request: Request | string, response: Response): Promise<void>;
}

function getWorkerDefaultCache(): WorkerDefaultCache | null {
  if (typeof caches !== "undefined" && "default" in caches) {
    const candidate = (caches as unknown as { default?: WorkerDefaultCache }).default;
    if (
      candidate &&
      typeof candidate.match === "function" &&
      typeof candidate.put === "function"
    ) {
      return candidate;
    }
  }
  return null;
}

function toCacheUrl(key: string): string {
  return `${WORKER_CACHE_ORIGIN}/${encodeURIComponent(key)}`;
}

export class WorkerCacheStore implements CacheStore {
  private readonly cache: WorkerDefaultCache;

  constructor(cache: WorkerDefaultCache) {
    this.cache = cache;
  }

  async get(key: string): Promise<string | null> {
    try {
      const match = await this.cache.match(toCacheUrl(key));
      if (!match) return null;
      return await match.text();
    } catch {
      return null;
    }
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    if (ttlSeconds <= 0) return;
    try {
      const response = new Response(value, {
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": `public, max-age=${Math.floor(ttlSeconds)}`,
        },
      });
      await this.cache.put(toCacheUrl(key), response);
    } catch {
      // Cache writes are best-effort; upstream data should still be returned.
    }
  }
}

export function createDefaultCacheStore(): CacheStore {
  const workerCache = getWorkerDefaultCache();
  if (workerCache) {
    return new WorkerCacheStore(workerCache);
  }
  return new MemoryCacheStore();
}

export async function cachedText(
  cache: CacheStore,
  key: string,
  ttlSeconds: number,
  loader: () => Promise<string>,
): Promise<string> {
  const hit = await cache.get(key);
  if (hit !== null) return hit;
  const fresh = await loader();
  await cache.set(key, fresh, ttlSeconds);
  return fresh;
}

export async function cachedJson<T>(
  cache: CacheStore,
  key: string,
  ttlSeconds: number,
  loader: () => Promise<T>,
): Promise<T> {
  const hit = await cache.get(key);
  if (hit !== null) {
    try {
      return JSON.parse(hit) as T;
    } catch {
      // Fall through to reload corrupted cache entries.
    }
  }
  const fresh = await loader();
  await cache.set(key, JSON.stringify(fresh), ttlSeconds);
  return fresh;
}
