import {
  CalcFieldOptionsSchema,
  RegulationIdSchema,
  TeamSchema,
  ThreatModelSchema,
  ValidationTeamInputSchema,
  getRegulation,
  renderEvaluationMarkdown,
  type RegulationId,
  type Team,
  type ThreatModelDataKind,
  type ThreatModelRequestedProvider,
  type ThreatModelSource,
  type ThreatModelSourceProvider,
} from "@poke-meta-analyzer/shared";
import type { Hono } from "hono";
import { z } from "zod";
import { buildCounterMatrix } from "../engine/counterMatrix.js";
import { evaluateTeam } from "../engine/evaluator.js";
import {
  buildThreatModelFromTeams,
  buildThreatModelFromUsage,
  buildUsageSnapshotFromTeams,
} from "../engine/threatModel.js";
import { UnsupportedRegulationError } from "../engine/validator.js";
import { resolveDefaultRegulation, type AppEnv } from "../env.js";
import { AppError } from "../errors.js";
import {
  DEFAULT_SMOGON_ELO,
  PROVIDER_IDS,
  UpstreamDataUnavailableError,
  combineTeamSources,
  getProvider,
  validatePasteUrl,
  type ProviderRegistry,
  type SmogonUsageMeta,
  type UsageProfile,
} from "../providers/index.js";
import { mapProviderError } from "./errors.js";

const ANALYZE_PROVIDER_IDS = ["auto", ...PROVIDER_IDS] as const;

const AnalyzeRequestSchema = z.object({
  provider: z.enum(ANALYZE_PROVIDER_IDS).optional(),
  regulationId: RegulationIdSchema.optional(),
  dateRange: z.string().trim().optional(),
  eloCutoff: z.number().int().min(0).max(3000).optional(),
  limit: z.number().int().min(1).max(100).optional(),
  teams: z.array(TeamSchema).optional(),
  teamUrls: z.array(z.string().min(1)).optional(),
  pastes: z.array(z.string()).optional(),
  topThreats: z.number().int().min(1).max(50).optional(),
  topCountersPerThreat: z.number().int().min(1).max(30).optional(),
  ensureCounterFilterCoverage: z.boolean().optional(),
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

function formatIntWithCommas(value: number): string {
  return String(Math.floor(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

function formatSmogonSourceSummary(regName: string, meta: SmogonUsageMeta): string {
  const parts: string[] = [regName, meta.month];
  if (meta.actualEloCutoff !== meta.requestedEloCutoff) {
    parts.push(`${meta.actualEloCutoff}+ (requested ${meta.requestedEloCutoff}+)`);
  } else {
    parts.push(`${meta.actualEloCutoff}+`);
  }
  if (meta.battles !== undefined) {
    parts.push(`${formatIntWithCommas(meta.battles)} battles`);
  }
  return `Smogon Usage Stats (${parts.join(", ")})`;
}

function buildSmogonSource(
  regulationId: RegulationId,
  requestedProvider: ThreatModelRequestedProvider,
  meta: SmogonUsageMeta,
): ThreatModelSource {
  return {
    provider: "smogon",
    dataKind: "ladder-usage",
    requestedProvider,
    requestedRegulationId: regulationId,
    actualRegulationId: regulationId,
    formatId: meta.formatId,
    month: meta.month,
    requestedEloCutoff: meta.requestedEloCutoff,
    actualEloCutoff: meta.actualEloCutoff,
    ...(meta.battles !== undefined ? { battles: meta.battles } : {}),
    isFallback: false,
    ...(meta.notes.length > 0 ? { notes: meta.notes } : {}),
  };
}

function buildTeamSourceMetadata(params: {
  regulationId: RegulationId;
  regName: string;
  teamCount: number;
  requestedProvider?: ThreatModelRequestedProvider;
  fetchedProvider?: Exclude<ThreatModelRequestedProvider, "auto">;
  hasInlineTeams: boolean;
  hasPasteSources: boolean;
}): { source: ThreatModelSource; sourceSummary: string } {
  const sources: ThreatModelSourceProvider[] = [];
  if (params.fetchedProvider) {
    sources.push(params.fetchedProvider);
  }
  if (params.hasInlineTeams) {
    sources.push("inline");
  }
  if (params.hasPasteSources) {
    sources.push("pokepaste");
  }

  const provider: ThreatModelSourceProvider =
    sources.length === 1 ? sources[0]! : sources.length > 1 ? "mixed" : "inline";

  let dataKind: ThreatModelDataKind;
  if (provider === "labmaus") {
    dataKind = "tournament-teams";
  } else if (provider === "smogon" || provider === "pikalytics") {
    dataKind = "ladder-usage";
  } else if (provider === "mixed") {
    dataKind = "mixed";
  } else {
    dataKind = "custom-teams";
  }

  const teamWord = params.teamCount === 1 ? "team" : "teams";
  const sourceLabel = provider === "mixed" ? `mixed: ${sources.join(" + ")}` : provider;
  const sourceSummary = `${params.teamCount} ${teamWord} (${sourceLabel}, ${params.regName})`;

  return {
    source: {
      provider,
      dataKind,
      ...(params.requestedProvider ? { requestedProvider: params.requestedProvider } : {}),
      requestedRegulationId: params.regulationId,
      actualRegulationId: params.regulationId,
      isFallback: false,
    },
    sourceSummary,
  };
}

function rethrowAnalysisError(err: unknown): never {
  if (err instanceof UnsupportedRegulationError) {
    throw new AppError(422, err.message, { code: "UNSUPPORTED_REGULATION" });
  }
  const mapped = mapProviderError(err);
  if (mapped) {
    throw mapped;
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
      const hasPasteSources =
        (input.teamUrls?.length ?? 0) > 0 || (input.pastes?.length ?? 0) > 0;
      const hasInlineSources = hasInlineTeams || hasPasteSources;
      const topThreats = input.topThreats ?? 20;
      const requestedEloCutoff = input.eloCutoff ?? DEFAULT_SMOGON_ELO;
      // Cap Pikalytics species profile fetches to stay safely under Workers Free's 50-subrequest limit.
      const pikalyticsSpeciesLimit = Math.min(Math.max(topThreats, 25), 35);

      let usageSnapshot: Record<string, UsageProfile> | undefined;
      let threatModel;

      const isAutoUsageMode =
        !hasInlineSources && (input.provider === undefined || input.provider === "auto");
      const isExplicitSmogonUsage = !hasInlineSources && input.provider === "smogon";
      const isExplicitPikalyticsUsage = !hasInlineSources && input.provider === "pikalytics";

      if (isAutoUsageMode) {
        try {
          const result = await providers.smogon.getUsageWithMeta({
            regulationId,
            eloCutoff: requestedEloCutoff,
          });
          usageSnapshot = result.profiles;
          const source = buildSmogonSource(regulationId, "auto", result.meta);
          threatModel = buildThreatModelFromUsage(usageSnapshot, {
            regulationId,
            sourceProvider: "smogon",
            source,
            sourceSummary: formatSmogonSourceSummary(reg.name, result.meta),
            topN: topThreats,
            eloCutoff: result.meta.actualEloCutoff,
          });
        } catch (err) {
          if (!(err instanceof UpstreamDataUnavailableError)) {
            throw err;
          }
          usageSnapshot = await providers.pikalytics.getUsage({
            regulationId,
            limit: pikalyticsSpeciesLimit,
          });
          const fallbackReason = err.message;
          const source: ThreatModelSource = {
            provider: "pikalytics",
            dataKind: "ladder-usage",
            requestedProvider: "auto",
            requestedRegulationId: regulationId,
            actualRegulationId: regulationId,
            formatId: reg.pikalyticsFormatId,
            requestedEloCutoff,
            isFallback: true,
            fallbackReason,
          };
          threatModel = buildThreatModelFromUsage(usageSnapshot, {
            regulationId,
            sourceProvider: "pikalytics",
            source,
            sourceSummary: `Pikalytics Usage Stats (${reg.name}) — fallback: Smogon chaos stats unavailable`,
            topN: topThreats,
          });
        }
      } else if (isExplicitSmogonUsage) {
        const result = await providers.smogon.getUsageWithMeta({
          regulationId,
          eloCutoff: requestedEloCutoff,
        });
        usageSnapshot = result.profiles;
        const source = buildSmogonSource(regulationId, "smogon", result.meta);
        threatModel = buildThreatModelFromUsage(usageSnapshot, {
          regulationId,
          sourceProvider: "smogon",
          source,
          sourceSummary: formatSmogonSourceSummary(reg.name, result.meta),
          topN: topThreats,
          eloCutoff: result.meta.actualEloCutoff,
        });
      } else if (isExplicitPikalyticsUsage) {
        usageSnapshot = await providers.pikalytics.getUsage({
          regulationId,
          limit: pikalyticsSpeciesLimit,
        });
        const source: ThreatModelSource = {
          provider: "pikalytics",
          dataKind: "ladder-usage",
          requestedProvider: "pikalytics",
          requestedRegulationId: regulationId,
          actualRegulationId: regulationId,
          formatId: reg.pikalyticsFormatId,
          isFallback: false,
        };
        threatModel = buildThreatModelFromUsage(usageSnapshot, {
          regulationId,
          sourceProvider: "pikalytics",
          source,
          sourceSummary: `Pikalytics Usage Stats (${reg.name})`,
          topN: topThreats,
        });
      } else {
        let providerTeams: Team[] = hasInlineTeams ? [...(input.teams ?? [])] : [];
        const fetchedProvider =
          !hasInlineTeams &&
          input.provider !== undefined &&
          input.provider !== "auto" &&
          input.provider !== "pokepaste"
            ? input.provider
            : undefined;

        if (fetchedProvider) {
          const provider = getProvider(providers, fetchedProvider);
          const rawLabMausToken = (c.env?.LABMAUS_API_TOKEN ?? defaults?.LABMAUS_API_TOKEN)?.trim();
          const authToken =
            fetchedProvider === "labmaus" && rawLabMausToken ? rawLabMausToken : undefined;
          providerTeams = await provider.listTopTeams({
            regulationId,
            ...(input.dateRange ? { dateRange: input.dateRange } : {}),
            ...(input.eloCutoff !== undefined ? { eloCutoff: input.eloCutoff } : {}),
            ...(input.limit !== undefined ? { limit: input.limit } : {}),
            ...(authToken ? { authToken } : {}),
          });
        }

        const combined = await combineTeamSources({
          regulationId,
          providerTeams,
          teamUrls: input.teamUrls,
          pastes: input.pastes,
          pokepasteProvider: providers.pokepaste,
        });

        const { source, sourceSummary } = buildTeamSourceMetadata({
          regulationId,
          regName: reg.name,
          teamCount: combined.teams.length,
          requestedProvider: input.provider,
          fetchedProvider,
          hasInlineTeams,
          hasPasteSources,
        });

        threatModel = buildThreatModelFromTeams(combined.teams, {
          regulationId,
          topN: topThreats,
          sourceSummary,
          source,
        });

        usageSnapshot = buildUsageSnapshotFromTeams(combined.teams, {
          regulationId,
        });
      }

      const counterMatrix = await buildCounterMatrix(threatModel, {
        usageSnapshot,
        field: input.field,
        topPerThreat: input.topCountersPerThreat ?? 10,
        ensureFilterCoverage: input.ensureCounterFilterCoverage ?? false,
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
