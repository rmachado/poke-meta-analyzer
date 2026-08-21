import type {
  AnalyzeRequest,
  BuildRequest,
  RefineChatRequest,
  RefineChatResponse,
  Team,
  TeamSummary,
  ThreatModel,
  CounterMatrix,
  SSEEvent,
} from "./types";

const BASE = "/api";

async function jsonPost<T>(path: string, body: unknown): Promise<T> {
  const r = await fetch(BASE + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok) {
    const text = await r.text();
    throw new Error(`${path} ${r.status}: ${text.slice(0, 300)}`);
  }
  return r.json() as Promise<T>;
}

async function jsonGet<T>(path: string): Promise<T> {
  const r = await fetch(BASE + path);
  if (!r.ok) {
    const text = await r.text();
    throw new Error(`${path} ${r.status}: ${text.slice(0, 300)}`);
  }
  return r.json() as Promise<T>;
}

export async function fetchProviders() {
  return jsonGet<{ providers: { id: string; name: string }[]; builders: { id: string; name: string }[] }>("/providers");
}

export async function fetchTeamDetails(url: string): Promise<Team> {
  return jsonPost<Team>("/providers/fetch-paste", { raw: url });
}

export async function fetchTopTeams(req: AnalyzeRequest): Promise<TeamSummary[]> {
  const r = await jsonPost<{ teams: TeamSummary[] }>("/providers/teams", req);
  return r.teams;
}

export async function analyze(req: AnalyzeRequest): Promise<{
  regulation_id: string;
  threat_model: ThreatModel;
  counter_matrix: CounterMatrix;
}> {
  return jsonPost("/analyze", req);
}

export async function refineChat(req: RefineChatRequest): Promise<RefineChatResponse> {
  return jsonPost("/refine/chat", req);
}

export async function build(req: {
  analyze: AnalyzeRequest;
  build: BuildRequest;
}, onEvent: (e: SSEEvent) => void): Promise<void> {
  const r = await fetch(BASE + "/build", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(req),
  });
  if (!r.ok || !r.body) {
    throw new Error("build failed: " + (await r.text()));
  }
  const reader = r.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split("\n\n");
    buffer = parts.pop() ?? "";
    for (const part of parts) {
      if (!part.startsWith("data: ")) continue;
      const raw = part.slice(6).trim();
      try {
        const parsed: SSEEvent = JSON.parse(raw);
        onEvent(parsed);
      } catch {
        // non-JSON event lines are ignored
      }
    }
  }
}