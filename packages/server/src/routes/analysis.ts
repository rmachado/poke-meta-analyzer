import {
  CalcFieldOptionsSchema,
  RegulationIdSchema,
  TeamSchema,
  ThreatModelSchema,
  ValidationTeamInputSchema,
  getRegulation,
  renderEvaluationMarkdown,
  type Team,
} from "@poke-meta-analyzer/shared";
import type { Hono } from "hono";
import { z } from "zod";
import { buildCounterMatrix } from "../engine/counterMatrix.js";
import { evaluateTeam } from "../engine/evaluator.js";
import {
  buildThreatModelFromTeams,
  buildThreatModelFromUsage,
} from "../engine/threatModel.js";
import { UnsupportedRegulationError } from "../engine/validator.js";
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
  validatePasteUrl,
  type ProviderRegistry,
  type UsageProfile,
} from "../providers/index.js";

const AnalyzeRequestSchema = z.object({
  provider: z.enum(PROVIDER_IDS).optional(),
  regulationId: RegulationIdSchema.optional(),
  dateRange: z.string().trim().optional(),
  eloCutoff: z.number().int().min(0).max(3000).optional(),
  limit: z.number().int().min(1).max(100).optional(),
  teams: z.array(TeamSchema).optional(),
  teamUrls: z.array(z.string().min(1)).optional(),
  pastes: z.array(z.string()).optional(),
  topThreats: z.number().int().min(1).max(50).optional(),
  topCountersPerThreat: z.number().int().min(1).max(30).optional(),
  field: CalcFieldOptionsSchema.optional(),
});

const EvaluateRequestSchema = z.object({
  regulationId: RegulationIdSchema.optional(),
  team: ValidationTeamInputSchema,
  threatModel: ThreatModelSchema,
  field: CalcFieldOptionsSchema.optional(),
  suggestedLeads: z.array(z.array(z.string())).optional(),
  pilotNotes: z.string().optional(),
  keyInteractions: z.array(z.string()).optional(),
});

function rethrowAnalysisError(err: unknown): never {
  if (err instanceof UnsupportedRegulationError) {
    throw new AppError(422, err.message, { code: "UNSUPPORTED_REGULATION" });
  }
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

export function registerAnalysisRoutes(
  app: Hono<{ Bindings: AppEnv }>,
  providers: ProviderRegistry,
  defaults?: AppEnv,
): void {
  app.post("/api/analyze", async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      throw new AppError(400, "Invalid JSON body", { code: "BAD_REQUEST" });
    }

    const input = AnalyzeRequestSchema.parse(rawBody);
    const regulationId =
      input.regulationId ??
      resolveDefaultRegulation(c.env?.DEFAULT_REGULATION ?? defaults?.DEFAULT_REGULATION);

    try {
      const reg = getRegulation(regulationId);
      if (!reg.modId) {
        throw new UnsupportedRegulationError(
          regulationId,
          `Regulation "${reg.id}" (${reg.name}) does not have bundled Champions mod data in @pkmn/mods@0.11.3`,
        );
      }

      for (const url of input.teamUrls ?? []) {
        validatePasteUrl(url);
      }

      const hasInlineTeams = (input.teams?.length ?? 0) > 0;
      const hasInlineSources =
        hasInlineTeams ||
        (input.teamUrls?.length ?? 0) > 0 ||
        (input.pastes?.length ?? 0) > 0;

      let usageSnapshot: Record<string, UsageProfile> | undefined;
      let threatModel;

      const useUsageProvider =
        !hasInlineSources &&
        (input.provider === "smogon" || input.provider === "pikalytics");

      if (useUsageProvider && input.provider) {
        const provider = getProvider(providers, input.provider);
        usageSnapshot = await provider.getUsage({
          regulationId,
          eloCutoff: input.eloCutoff ?? DEFAULT_SMOGON_ELO,
        });
        threatModel = buildThreatModelFromUsage(usageSnapshot, {
          regulationId,
          topN: input.topThreats ?? 20,
          eloCutoff: input.eloCutoff ?? DEFAULT_SMOGON_ELO,
        });
      } else {
        let providerTeams: Team[] = hasInlineTeams ? [...(input.teams ?? [])] : [];
        const shouldFetchProvider =
          !hasInlineTeams &&
          ((input.provider && input.provider !== "pokepaste") || !hasInlineSources);

        if (shouldFetchProvider) {
          const providerId = input.provider ?? "labmaus";
          const provider = getProvider(providers, providerId);
          providerTeams = await provider.listTopTeams({
            regulationId,
            ...(input.dateRange ? { dateRange: input.dateRange } : {}),
            ...(input.eloCutoff !== undefined ? { eloCutoff: input.eloCutoff } : {}),
            ...(input.limit !== undefined ? { limit: input.limit } : {}),
          });
        }

        const combined = await combineTeamSources({
          regulationId,
          providerTeams,
          teamUrls: input.teamUrls,
          pastes: input.pastes,
          pokepasteProvider: providers.pokepaste,
        });

        threatModel = buildThreatModelFromTeams(combined.teams, {
          regulationId,
          topN: input.topThreats ?? 20,
          sourceSummary: input.provider
            ? `${combined.teams.length} teams (${input.provider}, ${regulationId})`
            : undefined,
        });
      }

      const counterMatrix = await buildCounterMatrix(threatModel, {
        usageSnapshot,
        field: input.field,
        topPerThreat: input.topCountersPerThreat ?? 10,
      });

      return c.json({
        regulationId,
        threatModel,
        counterMatrix,
      });
    } catch (err) {
      rethrowAnalysisError(err);
    }
  });

  app.post("/api/evaluate", async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      throw new AppError(400, "Invalid JSON body", { code: "BAD_REQUEST" });
    }

    const input = EvaluateRequestSchema.parse(rawBody);
    const regulationId =
      input.regulationId ??
      input.team.regulationId ??
      input.threatModel.regulationId ??
      resolveDefaultRegulation(c.env?.DEFAULT_REGULATION ?? defaults?.DEFAULT_REGULATION);

    try {
      const evaluation = evaluateTeam({
        team: input.team,
        threatModel: input.threatModel,
        field: input.field,
        regulationId,
      });

      const markdown = renderEvaluationMarkdown(evaluation, {
        threatModel: input.threatModel,
        suggestedLeads: input.suggestedLeads,
        pilotNotes: input.pilotNotes,
        keyInteractions: input.keyInteractions,
      });

      return c.json({
        ...evaluation,
        markdown,
      });
    } catch (err) {
      rethrowAnalysisError(err);
    }
  });
}
