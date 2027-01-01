import { AppError } from "../errors.js";
import {
  PasteUrlError,
  UpstreamAuthError,
  UpstreamContractError,
  UpstreamDataUnavailableError,
  UpstreamError,
} from "../providers/index.js";

/**
 * Translate typed provider errors into structured HTTP `AppError` responses.
 * Never includes raw credentials in error messages or details.
 */
export function mapProviderError(err: unknown): AppError | null {
  if (err instanceof PasteUrlError) {
    return new AppError(400, err.message, { code: "INVALID_PASTE_URL" });
  }
  if (err instanceof UpstreamAuthError) {
    if (err.reason === "missing_credentials") {
      return new AppError(503, err.message, {
        code: "PROVIDER_AUTH_REQUIRED",
        details: {
          provider: err.provider,
          reason: err.reason,
          ...(err.envVar ? { envVar: err.envVar } : {}),
        },
      });
    }
    return new AppError(502, err.message, {
      code: "PROVIDER_AUTH_FAILED",
      details: {
        provider: err.provider,
        reason: err.reason,
        ...(err.status !== undefined ? { status: err.status } : {}),
        ...(err.envVar ? { envVar: err.envVar } : {}),
        url: err.url,
      },
    });
  }
  if (err instanceof UpstreamContractError) {
    return new AppError(502, err.message, {
      code: "UPSTREAM_CONTRACT_ERROR",
      details: {
        provider: err.provider,
        ...(err.status !== undefined ? { status: err.status } : {}),
        url: err.url,
      },
    });
  }
  if (err instanceof UpstreamDataUnavailableError) {
    return new AppError(404, err.message, {
      code: "DATA_UNAVAILABLE",
      details: {
        status: err.status ?? 404,
        url: err.url,
        ...err.details,
      },
    });
  }
  if (err instanceof UpstreamError) {
    return new AppError(502, err.message, {
      code: "UPSTREAM_ERROR",
      ...(err.status !== undefined ? { details: { status: err.status, url: err.url } } : {}),
    });
  }
  return null;
}

export function rethrowProviderError(err: unknown): never {
  const mapped = mapProviderError(err);
  if (mapped) {
    throw mapped;
  }
  throw err;
}
