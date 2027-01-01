import {
  CalcDamageRequestSchema,
  CalcInputError,
  CalcSpeedRequestSchema,
  CalcStatsRequestSchema,
  ParsePasteRequestSchema,
  RenderPasteRequestSchema,
  ValidateRequestSchema,
  calcDamage,
  calcEffectiveStats,
  compareSpeed,
  listRegulations,
  parsePokepasteWithMeta,
  renderPokepaste,
  type ApiErrorResponse,
  type DamageCalcResult,
  type EffectiveStatsResult,
  type HealthResponse,
  type ParsePasteResponse,
  type RenderPasteResponse,
  type SpeedComparisonResult,
  type ValidationResult,
} from "@poke-meta-analyzer/shared";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { ZodError } from "zod";
import {
  UnsupportedRegulationError,
  parsePokepasteForValidation,
  validateTeam,
} from "./engine/validator.js";
import {
  detectRuntime,
  parseCorsOrigins,
  resolveDefaultRegulation,
  type AppEnv,
} from "./env.js";
import { AppError, type AppErrorStatus } from "./errors.js";
import { createProviders, type ProviderDeps } from "./providers/index.js";
import { registerAnalysisRoutes } from "./routes/analysis.js";
import { registerProviderRoutes } from "./routes/providers.js";

export { AppError, type AppErrorStatus };

export interface CreateAppOptions {
  providerDeps?: ProviderDeps;
}

function defaultCodeForStatus(status: number): string | undefined {
  switch (status) {
    case 400:
      return "BAD_REQUEST";
    case 404:
      return "NOT_FOUND";
    case 422:
      return "VALIDATION_ERROR";
    case 502:
      return "BAD_GATEWAY";
    case 503:
      return "SERVICE_UNAVAILABLE";
    case 500:
      return "INTERNAL_ERROR";
    default:
      return undefined;
  }
}

export function createApp(
  defaults?: AppEnv,
  options?: CreateAppOptions,
): Hono<{ Bindings: AppEnv }> {
  const app = new Hono<{ Bindings: AppEnv }>();
  const providers = createProviders(options?.providerDeps);

  app.use("*", async (c, next) => {
    const allowedOrigins = parseCorsOrigins(c.env?.CORS_ORIGINS ?? defaults?.CORS_ORIGINS);
    const middleware = cors({
      origin: (origin) => {
        if (!origin) return "";
        return allowedOrigins.includes(origin) ? origin : "";
      },
      allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowHeaders: ["Content-Type", "Authorization"],
      credentials: true,
    });
    return middleware(c, next);
  });

  app.get("/api/health", (c) => {
    const env: AppEnv = {
      CORS_ORIGINS: c.env?.CORS_ORIGINS ?? defaults?.CORS_ORIGINS,
      DEFAULT_REGULATION: c.env?.DEFAULT_REGULATION ?? defaults?.DEFAULT_REGULATION,
      RUNTIME: c.env?.RUNTIME ?? defaults?.RUNTIME,
    };
    const body: HealthResponse = {
      healthy: true,
      runtime: detectRuntime(env),
      defaultRegulation: resolveDefaultRegulation(env.DEFAULT_REGULATION),
    };
    return c.json(body);
  });

  app.get("/api/regulations", (c) => {
    const defaultRegulation = resolveDefaultRegulation(
      c.env?.DEFAULT_REGULATION ?? defaults?.DEFAULT_REGULATION,
    );
    return c.json(listRegulations(defaultRegulation));
  });

  app.post("/api/paste/parse", async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      throw new AppError(400, "Invalid JSON body", { code: "BAD_REQUEST" });
    }
    const input = ParsePasteRequestSchema.parse(rawBody);
    const regulationId =
      input.regulationId ??
      resolveDefaultRegulation(c.env?.DEFAULT_REGULATION ?? defaults?.DEFAULT_REGULATION);
    const result = parsePokepasteWithMeta(input.raw, {
      regulationId,
      spreadMode: input.spreadMode ?? "auto",
    });
    const body: ParsePasteResponse = result;
    return c.json(body);
  });

  app.post("/api/paste/render", async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      throw new AppError(400, "Invalid JSON body", { code: "BAD_REQUEST" });
    }
    const input = RenderPasteRequestSchema.parse(rawBody);
    const body: RenderPasteResponse = {
      pokepaste: renderPokepaste(input.team),
    };
    return c.json(body);
  });

  app.post("/api/validate", async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      throw new AppError(400, "Invalid JSON body", { code: "BAD_REQUEST" });
    }
    const input = ValidateRequestSchema.parse(rawBody);
    const regulationId =
      input.regulationId ??
      input.team?.regulationId ??
      resolveDefaultRegulation(c.env?.DEFAULT_REGULATION ?? defaults?.DEFAULT_REGULATION);

    const teamInput =
      input.team ?? parsePokepasteForValidation(input.pokepaste ?? "", regulationId);

    try {
      const result: ValidationResult = validateTeam(teamInput, {
        regulationId,
        allowIncomplete: input.allowIncomplete ?? false,
      });
      return c.json(result);
    } catch (err) {
      if (err instanceof UnsupportedRegulationError) {
        throw new AppError(422, err.message, { code: "UNSUPPORTED_REGULATION" });
      }
      throw err;
    }
  });

  app.post("/api/calc/stats", async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      throw new AppError(400, "Invalid JSON body", { code: "BAD_REQUEST" });
    }
    const input = CalcStatsRequestSchema.parse(rawBody);
    const regulationId =
      input.regulationId ??
      resolveDefaultRegulation(c.env?.DEFAULT_REGULATION ?? defaults?.DEFAULT_REGULATION);
    try {
      const result: EffectiveStatsResult = calcEffectiveStats(input.set, regulationId);
      return c.json(result);
    } catch (err) {
      if (err instanceof CalcInputError) {
        throw new AppError(422, err.message, { code: "VALIDATION_ERROR" });
      }
      throw err;
    }
  });

  app.post("/api/calc/damage", async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      throw new AppError(400, "Invalid JSON body", { code: "BAD_REQUEST" });
    }
    const input = CalcDamageRequestSchema.parse(rawBody);
    const regulationId =
      input.regulationId ??
      resolveDefaultRegulation(c.env?.DEFAULT_REGULATION ?? defaults?.DEFAULT_REGULATION);
    try {
      const result: DamageCalcResult = calcDamage(
        input.attacker,
        input.defender,
        input.move,
        input.field,
        regulationId,
      );
      return c.json(result);
    } catch (err) {
      if (err instanceof CalcInputError) {
        throw new AppError(422, err.message, { code: "VALIDATION_ERROR" });
      }
      throw err;
    }
  });

  app.post("/api/calc/speed", async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      throw new AppError(400, "Invalid JSON body", { code: "BAD_REQUEST" });
    }
    const input = CalcSpeedRequestSchema.parse(rawBody);
    const regulationId =
      input.regulationId ??
      resolveDefaultRegulation(c.env?.DEFAULT_REGULATION ?? defaults?.DEFAULT_REGULATION);
    try {
      const result: SpeedComparisonResult = compareSpeed(
        input.subject,
        input.opponents,
        input.field,
        regulationId,
      );
      return c.json(result);
    } catch (err) {
      if (err instanceof CalcInputError) {
        throw new AppError(422, err.message, { code: "VALIDATION_ERROR" });
      }
      throw err;
    }
  });

  registerProviderRoutes(app, providers, defaults);
  registerAnalysisRoutes(app, providers, defaults);

  app.notFound((c) => {
    const body: ApiErrorResponse = {
      error: "Not found",
      code: "NOT_FOUND",
    };
    return c.json(body, 404);
  });

  app.onError((err, c) => {
    if (err instanceof AppError) {
      const body: ApiErrorResponse = {
        error: err.message,
        ...(err.code ? { code: err.code } : {}),
        ...(err.details !== undefined ? { details: err.details } : {}),
      };
      return c.json(body, err.status);
    }

    if (err instanceof ZodError) {
      const body: ApiErrorResponse = {
        error: "Validation failed",
        code: "VALIDATION_ERROR",
        details: err.issues,
      };
      return c.json(body, 422);
    }

    if (err instanceof HTTPException) {
      const status = err.status as ContentfulStatusCode;
      const code = defaultCodeForStatus(status);
      const body: ApiErrorResponse = {
        error: err.message || "Request failed",
        ...(code ? { code } : {}),
      };
      return c.json(body, status);
    }

    const body: ApiErrorResponse = {
      error: "Internal server error",
      code: "INTERNAL_ERROR",
    };
    return c.json(body, 500);
  });

  return app;
}

export const app = createApp();
export default app;
