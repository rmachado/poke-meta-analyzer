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

export type UpstreamAuthFailureReason = "missing_credentials" | "rejected_credentials";

export class UpstreamAuthError extends UpstreamError {
  readonly provider: string;
  readonly reason: UpstreamAuthFailureReason;
  readonly envVar?: string;

  constructor(
    message: string,
    options: {
      provider: string;
      reason: UpstreamAuthFailureReason;
      url: string;
      status?: number;
      envVar?: string;
    },
  ) {
    super(message, { url: options.url, status: options.status });
    this.name = "UpstreamAuthError";
    this.provider = options.provider;
    this.reason = options.reason;
    this.envVar = options.envVar;
  }
}

export class UpstreamContractError extends UpstreamError {
  readonly provider: string;

  constructor(
    message: string,
    options: { provider: string; url: string; status?: number },
  ) {
    super(message, { url: options.url, status: options.status });
    this.name = "UpstreamContractError";
    this.provider = options.provider;
  }
}

export class UpstreamDataUnavailableError extends UpstreamError {
  readonly details?: Record<string, unknown>;

  constructor(
    message: string,
    options: { url: string; details?: Record<string, unknown> },
  ) {
    super(message, { url: options.url, status: 404 });
    this.name = "UpstreamDataUnavailableError";
    this.details = options.details;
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

async function withFetchTimeout<T>(
  url: string,
  init: RequestInit,
  options: HttpOptions | undefined,
  consume: (response: Response, signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const fetchImpl = options?.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options?.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(url, {
      ...init,
      signal: controller.signal,
    });
    return await consume(response, controller.signal);
  } catch (err) {
    if (err instanceof UpstreamError || err instanceof PasteUrlError) {
      throw err;
    }
    const isAbort =
      controller.signal.aborted || (err instanceof Error && err.name === "AbortError");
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

function createAbortPromise(signal: AbortSignal): {
  promise: Promise<never>;
  cleanup: () => void;
} {
  let onAbort: (() => void) | undefined;
  const promise = new Promise<never>((_resolve, reject) => {
    const rejectAbort = () => {
      const err = new Error("The operation was aborted.");
      err.name = "AbortError";
      reject(err);
    };
    if (signal.aborted) {
      rejectAbort();
      return;
    }
    onAbort = rejectAbort;
    signal.addEventListener("abort", onAbort, { once: true });
  });
  return {
    promise,
    cleanup: () => {
      if (onAbort) {
        signal.removeEventListener("abort", onAbort);
      }
    },
  };
}

async function cancelBodySafely(body: ReadableStream<Uint8Array> | null): Promise<void> {
  if (!body) return;
  try {
    await body.cancel();
  } catch {
    // Best-effort cancellation.
  }
}

async function readBoundedText(
  response: Response,
  url: string,
  maxBytes: number,
  signal: AbortSignal,
): Promise<string> {
  const contentLength = response.headers.get("content-length");
  if (contentLength) {
    const declared = Number.parseInt(contentLength, 10);
    if (Number.isFinite(declared) && declared > maxBytes) {
      await cancelBodySafely(response.body);
      throw new UpstreamError(`Response from ${url} exceeds ${maxBytes} bytes limit.`, {
        url,
        status: response.status,
      });
    }
  }

  if (!response.body) {
    return "";
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: false });
  let totalBytes = 0;
  let result = "";
  const abortWait = createAbortPromise(signal);

  try {
    while (true) {
      const { done, value } = await Promise.race([reader.read(), abortWait.promise]);
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new UpstreamError(`Response from ${url} exceeds ${maxBytes} bytes limit.`, {
          url,
          status: response.status,
        });
      }
      result += decoder.decode(value, { stream: true });
    }
    result += decoder.decode();
    return result;
  } catch (err) {
    if (signal.aborted) {
      await reader.cancel().catch(() => {});
    }
    throw err;
  } finally {
    abortWait.cleanup();
    try {
      reader.releaseLock();
    } catch {
      // Ignore if stream was already cancelled/errored.
    }
  }
}

export async function fetchText(
  url: string,
  options?: HttpOptions,
): Promise<
  | { ok: true; status: number; text: string; headers?: Headers }
  | { ok: false; status: number; text: string; headers?: Headers }
> {
  return withFetchTimeout(
    url,
    {
      method: "GET",
      headers: options?.headers,
    },
    options,
    async (response, signal) => {
      const abortWait = createAbortPromise(signal);
      try {
        const text = await Promise.race([response.text(), abortWait.promise]);
        if (!response.ok) {
          return { ok: false as const, status: response.status, text, headers: response.headers };
        }
        return { ok: true as const, status: response.status, text, headers: response.headers };
      } finally {
        abortWait.cleanup();
      }
    },
  );
}

export async function fetchJson<T>(
  url: string,
  options?: HttpOptions,
): Promise<{ ok: true; status: number; data: T } | { ok: false; status: number }> {
  return withFetchTimeout(
    url,
    {
      method: "GET",
      headers: {
        Accept: "application/json",
        ...options?.headers,
      },
    },
    options,
    async (response, signal) => {
      if (!response.ok) {
        await cancelBodySafely(response.body);
        return { ok: false as const, status: response.status };
      }
      const abortWait = createAbortPromise(signal);
      try {
        const data = (await Promise.race([response.json(), abortWait.promise])) as T;
        return { ok: true as const, status: response.status, data };
      } catch (err) {
        if (signal.aborted || (err instanceof Error && err.name === "AbortError")) {
          throw err;
        }
        throw new UpstreamError(`Invalid JSON returned by ${url}.`, {
          url,
          status: response.status,
        });
      } finally {
        abortWait.cleanup();
      }
    },
  );
}

const DEFAULT_MAX_GZIP_RAW_BYTES = 2 * 1024 * 1024; // 2 MB compressed
const DEFAULT_MAX_GZIP_DECOMPRESSED_BYTES = 8 * 1024 * 1024; // 8 MB uncompressed

async function readBoundedBytes(
  stream: ReadableStream<Uint8Array>,
  url: string,
  status: number,
  maxBytes: number,
  signal: AbortSignal,
): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  const abortWait = createAbortPromise(signal);

  try {
    while (true) {
      const { done, value } = await Promise.race([reader.read(), abortWait.promise]);
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new UpstreamError(`Response from ${url} exceeds ${maxBytes} bytes limit.`, {
          url,
          status,
        });
      }
      chunks.push(value);
    }
  } catch (err) {
    if (signal.aborted) {
      await reader.cancel().catch(() => {});
    }
    throw err;
  } finally {
    abortWait.cleanup();
    try {
      reader.releaseLock();
    } catch {
      // Ignore if already cancelled/errored.
    }
  }

  const out = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/**
 * Fetch a potentially gzip-compressed JSON file (e.g. `.json.gz` served as
 * `application/octet-stream`) using Web-Standards `DecompressionStream("gzip")`.
 * Falls back to decoding raw UTF-8 JSON if the payload does not start with the
 * gzip magic header (`0x1f 0x8b`).
 */
export async function fetchGzipJson<T>(
  url: string,
  options?: HttpOptions & { maxCompressedBytes?: number; maxDecompressedBytes?: number },
): Promise<{ ok: true; status: number; data: T } | { ok: false; status: number }> {
  const maxCompressed = options?.maxCompressedBytes ?? DEFAULT_MAX_GZIP_RAW_BYTES;
  const maxDecompressed = options?.maxDecompressedBytes ?? DEFAULT_MAX_GZIP_DECOMPRESSED_BYTES;

  return withFetchTimeout(
    url,
    {
      method: "GET",
      headers: {
        Accept: "application/gzip, application/octet-stream, application/json",
        ...options?.headers,
      },
    },
    options,
    async (response, signal) => {
      if (!response.ok) {
        await cancelBodySafely(response.body);
        return { ok: false as const, status: response.status };
      }

      if (!response.body) {
        throw new UpstreamError(`Empty response body from ${url}.`, {
          url,
          status: response.status,
        });
      }

      const rawBytes = await readBoundedBytes(
        response.body,
        url,
        response.status,
        maxCompressed,
        signal,
      );

      let textBytes: Uint8Array;
      const isGzip = rawBytes.byteLength >= 2 && rawBytes[0] === 0x1f && rawBytes[1] === 0x8b;
      if (isGzip) {
        if (typeof DecompressionStream === "undefined") {
          throw new UpstreamError(
            `Runtime does not support DecompressionStream("gzip") for ${url}.`,
            { url, status: response.status },
          );
        }
        const byteCopy = new Uint8Array(rawBytes);
        const decompressedStream = new Blob([byteCopy])
          .stream()
          .pipeThrough(new DecompressionStream("gzip")) as ReadableStream<Uint8Array>;
        textBytes = await readBoundedBytes(
          decompressedStream,
          url,
          response.status,
          maxDecompressed,
          signal,
        );
      } else {
        textBytes = rawBytes;
      }

      try {
        const text = new TextDecoder("utf-8").decode(textBytes);
        const data = JSON.parse(text) as T;
        return { ok: true as const, status: response.status, data };
      } catch (err) {
        if (err instanceof UpstreamError) throw err;
        throw new UpstreamError(`Invalid JSON returned by ${url}.`, {
          url,
          status: response.status,
        });
      }
    },
  );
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
    const hopUrl = currentUrl.toString();
    const outcome = await withFetchTimeout(
      hopUrl,
      {
        method: "GET",
        redirect: "manual",
        headers: {
          Accept: "text/plain, text/html;q=0.9, */*;q=0.1",
          ...options?.headers,
        },
      },
      options,
      async (response, signal) => {
        if (isRedirectStatus(response.status)) {
          const location = response.headers.get("location");
          await cancelBodySafely(response.body);
          if (!location) {
            throw new UpstreamError(
              `Upstream redirect from ${hopUrl} had no Location header.`,
              { url: hopUrl, status: response.status },
            );
          }
          if (hop === MAX_REDIRECT_HOPS) {
            throw new UpstreamError(
              `Too many redirects fetching paste from ${rawUrl}.`,
              { url: hopUrl, status: response.status },
            );
          }
          let nextRaw: string;
          try {
            nextRaw = new URL(location, currentUrl).toString();
          } catch {
            throw new PasteUrlError(`Invalid redirect URL: "${location}".`);
          }
          return { redirectTo: validatePasteUrl(nextRaw) };
        }

        if (!response.ok) {
          await cancelBodySafely(response.body);
          throw new UpstreamError(
            `Failed to fetch paste from ${hopUrl} (HTTP ${response.status}).`,
            { url: hopUrl, status: response.status },
          );
        }

        const text = await readBoundedText(response, hopUrl, maxBytes, signal);
        return { text };
      },
    );

    if ("redirectTo" in outcome && outcome.redirectTo) {
      currentUrl = outcome.redirectTo;
      continue;
    }

    return { url: hopUrl, text: outcome.text ?? "" };
  }

  throw new UpstreamError(`Too many redirects fetching paste from ${rawUrl}.`, {
    url: currentUrl.toString(),
  });
}
