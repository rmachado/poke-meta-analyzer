import type {
  AnalyzeRequest,
  AnalyzeResponse,
  ApiErrorResponse,
  EvaluateRequest,
  EvaluateResponse,
  FetchPasteResponse,
  ParsePasteResponse,
  ProviderTeamsRequest,
  ProviderTeamsResponse,
  ProvidersResponse,
  Regulation,
  RegulationId,
  SpreadMode,
  UsageProfile,
  ValidateRequest,
  ValidationResult,
} from "./types";

const BASE = "/api";

async function parseErrorMessage(response: Response, path: string): Promise<string> {
  try {
    const text = await response.text();
    if (!text) return `${path} ${response.status}`;
    try {
      const json = JSON.parse(text) as Partial<ApiErrorResponse>;
      if (typeof json.error === "string" && json.error.trim()) {
        return json.error;
      }
    } catch {
      // fall through to raw text
    }
    return `${path} ${response.status}: ${text.slice(0, 300)}`;
  } catch {
    return `${path} ${response.status}`;
  }
}

async function jsonGet<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(BASE + path, { signal });
  if (!response.ok) {
    throw new Error(await parseErrorMessage(response, path));
  }
  return (await response.json()) as T;
}

async function jsonPost<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(BASE + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok) {
    throw new Error(await parseErrorMessage(response, path));
  }
  return (await response.json()) as T;
}

export async function fetchRegulations(signal?: AbortSignal): Promise<Regulation[]> {
  return jsonGet<Regulation[]>("/regulations", signal);
}

export async function fetchProviders(signal?: AbortSignal): Promise<ProvidersResponse> {
  return jsonGet<ProvidersResponse>("/providers", signal);
}

export async function fetchProviderTeams(
  req: ProviderTeamsRequest,
  signal?: AbortSignal,
): Promise<ProviderTeamsResponse> {
  return jsonPost<ProviderTeamsResponse>("/providers/teams", req, signal);
}

export async function fetchPasteDetails(
  url: string,
  regulationId?: RegulationId,
  signal?: AbortSignal,
): Promise<FetchPasteResponse> {
  return jsonPost<FetchPasteResponse>(
    "/providers/fetch-paste",
    {
      url,
      ...(regulationId ? { regulationId } : {}),
    },
    signal,
  );
}

export async function parsePaste(
  raw: string,
  options?: { regulationId?: RegulationId; spreadMode?: SpreadMode },
  signal?: AbortSignal,
): Promise<ParsePasteResponse> {
  return jsonPost<ParsePasteResponse>(
    "/paste/parse",
    {
      raw,
      ...(options?.regulationId ? { regulationId: options.regulationId } : {}),
      ...(options?.spreadMode ? { spreadMode: options.spreadMode } : {}),
    },
    signal,
  );
}

export async function analyzeMeta(
  req: AnalyzeRequest,
  signal?: AbortSignal,
): Promise<AnalyzeResponse> {
  return jsonPost<AnalyzeResponse>("/analyze", req, signal);
}

export async function validateTeamApi(
  req: ValidateRequest,
  signal?: AbortSignal,
): Promise<ValidationResult> {
  return jsonPost<ValidationResult>("/validate", req, signal);
}

export async function evaluateTeamApi(
  req: EvaluateRequest,
  signal?: AbortSignal,
): Promise<EvaluateResponse> {
  return jsonPost<EvaluateResponse>("/evaluate", req, signal);
}

export async function fetchSpeciesUsage(
  species: string,
  regulationId: RegulationId,
  provider: "smogon" | "pikalytics" = "smogon",
  signal?: AbortSignal,
): Promise<UsageProfile> {
  const params = new URLSearchParams({
    regulationId,
    provider,
    species,
  });
  return jsonGet<UsageProfile>(`/providers/usage?${params.toString()}`, signal);
}
