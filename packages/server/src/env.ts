import {
  DEFAULT_REGULATION_ID,
  RegulationIdSchema,
  type RegulationId,
  type RuntimeName,
} from "@poke-meta-analyzer/shared";

export interface AppEnv {
  CORS_ORIGINS?: string;
  DEFAULT_REGULATION?: string;
  RUNTIME?: RuntimeName;
  LABMAUS_API_TOKEN?: string;
}

export const DEFAULT_CORS_ORIGIN = "http://localhost:5173";

export function parseCorsOrigins(raw?: string): string[] {
  const value = raw?.trim() ? raw : DEFAULT_CORS_ORIGIN;
  return value
    .split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
}

export function resolveDefaultRegulation(raw?: string): RegulationId {
  if (!raw) return DEFAULT_REGULATION_ID;
  const parsed = RegulationIdSchema.safeParse(raw.trim().toLowerCase());
  return parsed.success ? parsed.data : DEFAULT_REGULATION_ID;
}

export function detectRuntime(env?: AppEnv): RuntimeName {
  if (env?.RUNTIME) return env.RUNTIME;
  if (typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers") {
    return "cloudflare-workers";
  }
  return "node";
}
