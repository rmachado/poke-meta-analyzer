// Shared domain types re-exported directly from @poke-meta-analyzer/shared,
// plus web/API-envelope types not defined in shared.

export type {
  ApiErrorResponse,
  CommonSpread,
  CounterCandidate,
  CounterMatrix,
  CounterRole,
  DamageCalcResult,
  DefensiveProfile,
  DefensiveRedFlag,
  DefensiveTypeEntry,
  EffectiveStatsResult,
  HealthResponse,
  InterleavedSpeedEntry,
  MatchupCell,
  MatchupMatrix,
  MatchupVerdict,
  MetaArchetype,
  MetaCore,
  MetaThreat,
  NatureName,
  OffensiveCoverage,
  OffensiveCoverageEntry,
  ParsePasteResponse,
  PlaystyleDetectionResult,
  PlaystyleTag,
  PokemonSet,
  Regulation,
  RegulationId,
  RegulationRules,
  RenderPasteResponse,
  SpeedLadderEntry,
  SpeedRelation,
  SpreadMode,
  SpreadSourceMetadata,
  StatKey,
  StatLine,
  SurviveVerdict,
  Team,
  TeamEvaluation,
  ThreatCounterReport,
  ThreatModel,
  ThreatModelDataKind,
  ThreatModelRequestedProvider,
  ThreatModelSource,
  ThreatModelSourceProvider,
  ValidationIssue,
  ValidationResult,
} from "@poke-meta-analyzer/shared";

import type {
  CounterMatrix,
  ParsePasteResponse,
  Regulation,
  RegulationId,
  SpreadMode,
  Team,
  TeamEvaluation,
  ThreatModel,
} from "@poke-meta-analyzer/shared";

export type ProviderId = "smogon" | "labmaus" | "pikalytics" | "pokepaste";
export type AnalyzeProviderId = "auto" | ProviderId;

export interface ProviderMetadata {
  id: ProviderId;
  name: string;
  supportsTeams: boolean;
  supportsUsage: boolean;
  authRequired?: boolean;
  configured?: boolean;
  statusMessage?: string;
}

export interface ProvidersResponse {
  providers: ProviderMetadata[];
  defaultRegulation: RegulationId;
  regulations: Regulation[];
}

export interface ProviderTeamsRequest {
  provider?: ProviderId;
  regulationId?: RegulationId;
  dateRange?: string;
  eloCutoff?: number;
  limit?: number;
  teams?: Team[];
  teamUrls?: string[];
  pastes?: string[];
}

export interface ProviderTeamsResponse {
  teams: Team[];
  regulationId: RegulationId;
  warnings: string[];
  provider?: ProviderId;
}

export interface FetchPasteRequest {
  url: string;
  regulationId?: RegulationId;
  spreadMode?: SpreadMode;
}

export type FetchPasteResponse = ParsePasteResponse;

export interface AnalyzeRequest {
  provider?: AnalyzeProviderId;
  regulationId?: RegulationId;
  dateRange?: string;
  eloCutoff?: number;
  limit?: number;
  teams?: Team[];
  teamUrls?: string[];
  pastes?: string[];
  topThreats?: number;
  topCountersPerThreat?: number;
  ensureCounterFilterCoverage?: boolean;
}

export interface AnalyzeResponse {
  regulationId: RegulationId;
  threatModel: ThreatModel;
  counterMatrix: CounterMatrix;
}

export interface EvaluateResponse extends TeamEvaluation {
  markdown: string;
}

export type AppTab = "meta" | "teambuilder" | "evaluator";

export interface AnalysisSourceSelection {
  includeProviderTeams: boolean;
  includeCustomPastes: boolean;
  includeUsageProvider: boolean;
}
