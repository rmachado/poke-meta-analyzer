/**
 * Web-Standards-only HTTP helpers for metagame providers.
 *
 * Enforces:
 * - Standard TLS verification via Web `fetch()` (never disables TLS).
 * - Bounded concurrency (<= 6) to respect Cloudflare Workers subrequest limits.
 * - Explicit host allowlist + manual redirect re-validation for user paste URLs
 *   to prevent SSRF.
 */

export const DEFAULT_MAX_CONCURRENCY = 6;
export const DEFAULT_REQUEST_TIMEOUT_MS = 15_000;
export const MAX_PASTE_BYTES = 512 * 1024;
const MAX_REDIRECT_HOPS = 3;

export const ALLOWED_PASTE_HOSTS = [
  "pokepast.es",
  "pokepaste.es",
  "gist.githubusercontent.com",
  "pastebin.com",
] as const;

export type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export interface HttpOptions {
  fetchImpl?: FetchLike;
  timeoutMs?: number;
  headers?: HeadersInit;
}

export class PasteUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PasteUrlError";
  }
}

export class UpstreamError extends Error {
  readonly status?: number;
  readonly url: string;

  constructor(message: string, options: { url: string; status?: number }) {
    super(message);
    this.name = "UpstreamError";
    this.url = options.url;
    this.status = options.status;
  }
}

/**
 * Validate a remote paste URL against the explicit SSRF allowlist.
 *
 * Allowed:
 * - `https://pokepast.es/...`
 * - `https://pokepaste.es/...`
 * - `https://gist.githubusercontent.com/...`
 * - `https://pastebin.com/raw/<id>`
 */
export function validatePasteUrl(rawUrl: string): URL {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new PasteUrlError("Paste URL cannot be empty.");
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new PasteUrlError(`Invalid URL: "${trimmed}".`);
  }

  if (parsed.protocol !== "https:") {
    throw new PasteUrlError(
      `Only HTTPS paste URLs are allowed (got "${parsed.protocol}").`,
    );
  }

  if (parsed.username || parsed.password) {
    throw new PasteUrlError("Paste URLs must not contain embedded credentials.");
  }

  if (parsed.port !== "" && parsed.port !== "443") {
    throw new PasteUrlError(
      `Non-standard port "${parsed.port}" is not allowed for paste URLs.`,
    );
  }

  const host = parsed.hostname.toLowerCase();
  if (!(ALLOWED_PASTE_HOSTS as readonly string[]).includes(host)) {
    throw new PasteUrlError(
      `Host "${host}" is not in the allowed paste host list (${ALLOWED_PASTE_HOSTS.join(", ")}).`,
    );
  }

  if (host === "pastebin.com") {
    const rawMatch = /^\/raw\/[^/]+/.test(parsed.pathname);
    if (!rawMatch) {
      throw new PasteUrlError(
        "Pastebin URLs must use the raw endpoint (https://pastebin.com/raw/<id>).",
      );
    }
  }

  return parsed;
}

export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0) return [];
  const limit = Math.max(1, Math.min(DEFAULT_MAX_CONCURRENCY, Math.floor(concurrency)));
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  const runWorker = async (): Promise<void> => {
    while (true) {
      const current = nextIndex++;
      if (current >= items.length) return;
      results[current] = await worker(items[current]!, current);
    }
  };

  const runners = Array.from({ length: Math.min(limit, items.length) }, () => runWorker());
  await Promise.all(runners);
  return results;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  options?: HttpOptions,
): Promise<Response> {
  const fetchImpl = options?.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options?.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetchImpl(url, {
      ...init,
      signal: controller.signal,
    });
  } catch (err) {
    const isAbort = err instanceof Error && err.name === "AbortError";
    throw new UpstreamError(
      isAbort
        ? `Upstream request timed out after ${timeoutMs}ms: ${url}`
        : `Upstream request failed for ${url}: ${err instanceof Error ? err.message : String(err)}`,
      { url },
    );
  } finally {
    clearTimeout(timer);
  }
}

async function readBoundedText(response: Response, url: string, maxBytes: number): Promise<string> {
  const contentLength = response.headers.get("content-length");
  if (contentLength) {
    const declared = Number.parseInt(contentLength, 10);
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new UpstreamError(`Response from ${url} exceeds ${maxBytes} bytes limit.`, {
        url,
        status: response.status,
      });
    }
  }

  const text = await response.text();
  if (new TextEncoder().encode(text).byteLength > maxBytes) {
    throw new UpstreamError(`Response from ${url} exceeds ${maxBytes} bytes limit.`, {
      url,
      status: response.status,
    });
  }
  return text;
}

export async function fetchText(
  url: string,
  options?: HttpOptions,
): Promise<{ ok: true; status: number; text: string } | { ok: false; status: number; text: string }> {
  const response = await fetchWithTimeout(
    url,
    {
      method: "GET",
      headers: options?.headers,
    },
    options,
  );
  const text = await response.text();
  if (!response.ok) {
    return { ok: false, status: response.status, text };
  }
  return { ok: true, status: response.status, text };
}

export async function fetchJson<T>(
  url: string,
  options?: HttpOptions,
): Promise<{ ok: true; status: number; data: T } | { ok: false; status: number }> {
  const response = await fetchWithTimeout(
    url,
    {
      method: "GET",
      headers: {
        Accept: "application/json",
        ...options?.headers,
      },
    },
    options,
  );
  if (!response.ok) {
    return { ok: false, status: response.status };
  }
  try {
    const data = (await response.json()) as T;
    return { ok: true, status: response.status, data };
  } catch {
    throw new UpstreamError(`Invalid JSON returned by ${url}.`, {
      url,
      status: response.status,
    });
  }
}

function isRedirectStatus(status: number): boolean {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
}

/**
 * Validate and fetch a remote pokepaste with manual redirect re-validation so
 * an allowlisted host cannot redirect to an internal/disallowed endpoint.
 */
export async function fetchValidatedPaste(
  rawUrl: string,
  options?: HttpOptions & { maxBytes?: number },
): Promise<{ url: string; text: string }> {
  const maxBytes = options?.maxBytes ?? MAX_PASTE_BYTES;
  let currentUrl = validatePasteUrl(rawUrl);

  for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop++) {
    const response = await fetchWithTimeout(
      currentUrl.toString(),
      {
        method: "GET",
        redirect: "manual",
        headers: {
          Accept: "text/plain, text/html;q=0.9, */*;q=0.1",
          ...options?.headers,
        },
      },
      options,
    );

    if (isRedirectStatus(response.status)) {
      const location = response.headers.get("location");
      if (!location) {
        throw new UpstreamError(
          `Upstream redirect from ${currentUrl.toString()} had no Location header.`,
          { url: currentUrl.toString(), status: response.status },
        );
      }
      if (hop === MAX_REDIRECT_HOPS) {
        throw new UpstreamError(
          `Too many redirects fetching paste from ${rawUrl}.`,
          { url: currentUrl.toString(), status: response.status },
        );
      }
      let nextRaw: string;
      try {
        nextRaw = new URL(location, currentUrl).toString();
      } catch {
        throw new PasteUrlError(`Invalid redirect URL: "${location}".`);
      }
      currentUrl = validatePasteUrl(nextRaw);
      continue;
    }

    if (!response.ok) {
      throw new UpstreamError(
        `Failed to fetch paste from ${currentUrl.toString()} (HTTP ${response.status}).`,
        { url: currentUrl.toString(), status: response.status },
      );
    }

    const text = await readBoundedText(response, currentUrl.toString(), maxBytes);
    return { url: currentUrl.toString(), text };
  }

  throw new UpstreamError(`Too many redirects fetching paste from ${rawUrl}.`, {
    url: currentUrl.toString(),
  });
}
