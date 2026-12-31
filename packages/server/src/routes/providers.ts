import {
  RegulationIdSchema,
  SpreadModeSchema,
  TeamSchema,
  listRegulations,
  type Team,
} from "@poke-meta-analyzer/shared";
import type { Hono } from "hono";
import { z } from "zod";
import { resolveDefaultRegulation, type AppEnv } from "../env.js";
import { AppError } from "../errors.js";
import {
  DEFAULT_SMOGON_ELO,
  PROVIDER_IDS,
  PasteUrlError,
  UpstreamDataUnavailableError,
  UpstreamError,
  combineTeamSources,
  getProvider,
  listProviderMetadata,
  validatePasteUrl,
  type ProviderRegistry,
} from "../providers/index.js";

const ListTeamsRequestSchema = z.object({
  provider: z.enum(PROVIDER_IDS).optional(),
  regulationId: RegulationIdSchema.optional(),
  dateRange: z.string().trim().optional(),
  eloCutoff: z.number().int().min(0).max(3000).optional(),
  limit: z.number().int().min(1).max(100).optional(),
  teams: z.array(TeamSchema).optional(),
  teamUrls: z.array(z.string().min(1)).optional(),
  pastes: z.array(z.string()).optional(),
});

const UsageQuerySchema = z.object({
  regulationId: RegulationIdSchema.optional(),
  provider: z.enum(["smogon", "pikalytics"]).default("smogon"),
  elo: z
    .string()
    .optional()
    .transform((val, ctx) => {
      if (val === undefined || val.trim() === "") return DEFAULT_SMOGON_ELO;
      if (!/^\d+$/.test(val.trim())) {
        ctx.addIssue({
          code: "custom",
          message: `Invalid elo cutoff "${val}"`,
        });
        return z.NEVER;
      }
      return Number.parseInt(val.trim(), 10);
    }),
  species: z
    .string()
    .optional()
    .transform((val) => {
      const trimmed = val?.trim();
      return trimmed ? trimmed : undefined;
    }),
});

const FetchPasteRequestSchema = z.object({
  url: z.string().min(1, "Paste URL cannot be empty"),
  regulationId: RegulationIdSchema.optional(),
  spreadMode: SpreadModeSchema.optional(),
});

function rethrowProviderError(err: unknown): never {
  if (err instanceof PasteUrlError) {
    throw new AppError(400, err.message, { code: "INVALID_PASTE_URL" });
  }
  if (err instanceof UpstreamDataUnavailableError) {
    throw new AppError(404, err.message, {
      code: "DATA_UNAVAILABLE",
      details: { status: err.status ?? 404, url: err.url },
    });
  }
  if (err instanceof UpstreamError) {
    throw new AppError(502, err.message, {
      code: "UPSTREAM_ERROR",
      ...(err.status !== undefined ? { details: { status: err.status, url: err.url } } : {}),
    });
  }
  throw err;
}

export function registerProviderRoutes(
  app: Hono<{ Bindings: AppEnv }>,
  providers: ProviderRegistry,
  defaults?: AppEnv,
): void {
  app.get("/api/providers", (c) => {
    const defaultRegulation = resolveDefaultRegulation(
      c.env?.DEFAULT_REGULATION ?? defaults?.DEFAULT_REGULATION,
    );
    return c.json({
      providers: listProviderMetadata(providers),
      defaultRegulation,
      regulations: listRegulations(defaultRegulation),
    });
  });

  app.post("/api/providers/teams", async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      throw new AppError(400, "Invalid JSON body", { code: "BAD_REQUEST" });
    }

    const input = ListTeamsRequestSchema.parse(rawBody);
    const regulationId =
      input.regulationId ??
      resolveDefaultRegulation(c.env?.DEFAULT_REGULATION ?? defaults?.DEFAULT_REGULATION);

    try {
      // Fail fast on disallowed teamUrls before making any upstream provider calls.
      for (const url of input.teamUrls ?? []) {
        validatePasteUrl(url);
      }

      let providerTeams: Team[] = [];
      const hasInlineSources =
        (input.teams?.length ?? 0) > 0 ||
        (input.teamUrls?.length ?? 0) > 0 ||
        (input.pastes?.length ?? 0) > 0;

      if (input.teams && input.teams.length > 0) {
        providerTeams = [...input.teams];
      }

      const shouldFetchProvider =
        (input.provider && input.provider !== "pokepaste") ||
        (!input.provider && !hasInlineSources);

      if (shouldFetchProvider && (!input.teams || input.teams.length === 0)) {
        const providerId = input.provider ?? "labmaus";
        const provider = getProvider(providers, providerId);
        const fetched = await provider.listTopTeams({
          regulationId,
          ...(input.dateRange ? { dateRange: input.dateRange } : {}),
          ...(input.eloCutoff !== undefined ? { eloCutoff: input.eloCutoff } : {}),
          ...(input.limit !== undefined ? { limit: input.limit } : {}),
        });
        providerTeams = fetched;
      }

      const combined = await combineTeamSources({
        regulationId,
        providerTeams,
        teamUrls: input.teamUrls,
        pastes: input.pastes,
        pokepasteProvider: providers.pokepaste,
      });

      return c.json({
        teams: combined.teams,
        regulationId,
        warnings: combined.warnings,
        ...(input.provider ? { provider: input.provider } : {}),
      });
    } catch (err) {
      rethrowProviderError(err);
    }
  });

  app.get("/api/providers/usage", async (c) => {
    const query = UsageQuerySchema.parse({
      regulationId: c.req.query("regulationId"),
      provider: c.req.query("provider"),
      elo: c.req.query("elo"),
      species: c.req.query("species"),
    });

    const regulationId =
      query.regulationId ??
      resolveDefaultRegulation(c.env?.DEFAULT_REGULATION ?? defaults?.DEFAULT_REGULATION);

    const provider = getProvider(providers, query.provider);

    try {
      const table = await provider.getUsage({
        regulationId,
        eloCutoff: query.elo,
        ...(query.species ? { species: query.species } : {}),
      });

      if (query.species) {
        const profile = Object.values(table)[0];
        if (!profile) {
          throw new AppError(
            404,
            `No usage data found for "${query.species}" in ${regulationId} (${query.provider}).`,
            { code: "NOT_FOUND" },
          );
        }
        return c.json(profile);
      }

      return c.json(table);
    } catch (err) {
      if (err instanceof AppError) throw err;
      rethrowProviderError(err);
    }
  });

  app.post("/api/providers/fetch-paste", async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      throw new AppError(400, "Invalid JSON body", { code: "BAD_REQUEST" });
    }

    const input = FetchPasteRequestSchema.parse(rawBody);
    const regulationId =
      input.regulationId ??
      resolveDefaultRegulation(c.env?.DEFAULT_REGULATION ?? defaults?.DEFAULT_REGULATION);

    try {
      const result = await providers.pokepaste.fetchAndParseUrl(input.url, {
        regulationId,
        spreadMode: input.spreadMode ?? "auto",
      });
      return c.json(result);
    } catch (err) {
      rethrowProviderError(err);
    }
  });
}
