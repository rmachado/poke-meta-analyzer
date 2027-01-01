// Shared domain types re-exported directly from @poke-meta-analyzer/shared,
// plus web/API-envelope types not defined in shared.

export type {
  ApiErrorResponse,
  CalcFieldOptions,
  CalcStatus,
  CalcTerrain,
  CalcWeather,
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
  KoChance,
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
  StatBoosts,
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
  ValidateRequest,
  ValidationCode,
  ValidationField,
  ValidationIssue,
  ValidationPokemonInput,
  ValidationResult,
  ValidationSeverity,
  ValidationTeamInput,
} from "@poke-meta-analyzer/shared";

import type {
  CalcFieldOptions,
  CounterMatrix,
  NatureName,
  ParsePasteResponse,
  Regulation,
  RegulationId,
  SpreadMode,
  StatLine,
  Team,
  TeamEvaluation,
  ThreatModel,
  ValidationTeamInput,
} from "@poke-meta-analyzer/shared";

export type ProviderId =
  | "smogon"
  | "labmaus"
  | "pikalytics"
  | "pokepaste"
  | "munchstats"
  | "cbd"
  | "limitless";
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

export interface EvaluateRequest {
  regulationId?: RegulationId;
  team: ValidationTeamInput;
  threatModel: ThreatModel;
  field?: CalcFieldOptions;
  suggestedLeads?: string[][];
  pilotNotes?: string;
  keyInteractions?: string[];
}

export interface EvaluateResponse extends TeamEvaluation {
  markdown: string;
}

export interface UsageSpread {
  nature: NatureName | "";
  sps: StatLine;
  percent: number;
  naturePercent?: number;
  isMarginal?: boolean;
}

export interface UsageProfile {
  species: string;
  speciesId: string;
  usagePercent: number;
  usageRank?: number;
  abilities: Record<string, number>;
  items: Record<string, number>;
  moves: Record<string, number>;
  teammates: Record<string, number>;
  teammateRanks?: string[];
  spreads: UsageSpread[];
  natures?: Record<string, number>;
  leadsPercent?: number;
}

export type AppTab = "meta" | "teambuilder" | "evaluator";

export interface AnalysisSourceSelection {
  includeProviderTeams: boolean;
  includeCustomPastes: boolean;
  includeUsageProvider: boolean;
}
