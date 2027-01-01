// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { listRegulations } from "@poke-meta-analyzer/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import type { AnalyzeResponse, ProviderMetadata, Team } from "../types";

const MOCK_PROVIDERS: ProviderMetadata[] = [
  { id: "smogon", name: "Smogon Usage Stats", supportsTeams: false, supportsUsage: true, authRequired: false, configured: true },
  { id: "labmaus", name: "LabMaus", supportsTeams: true, supportsUsage: false, authRequired: false, configured: true },
  { id: "pikalytics", name: "Pikalytics", supportsTeams: false, supportsUsage: true, authRequired: false, configured: true },
  { id: "pokepaste", name: "Pokepaste", supportsTeams: true, supportsUsage: false, authRequired: false, configured: true },
];

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeTeam(id: string, name: string, regulationId: Team["regulationId"]): Team {
  return {
    id,
    name,
    regulationId,
    sourceProvider: "labmaus",
    pokemon: [
      {
        species: "Garchomp",
        speciesId: "garchomp",
        dexNum: 445,
        item: "Life Orb",
        ability: "Rough Skin",
        level: 50,
        nature: "Jolly",
        sps: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 },
        moves: ["Earthquake", "Dragon Claw", "Rock Slide", "Protect"],
        isMega: false,
        types: ["Dragon", "Ground"],
      },
    ],
  };
}

function makeSnapshot(regulationId: AnalyzeResponse["regulationId"], summary: string): AnalyzeResponse {
  return {
    regulationId,
    threatModel: {
      regulationId,
      sourceSummary: summary,
      totalTeams: 10,
      threats: [],
      cores: [],
      archetypes: [],
      speedLadder: [],
      generatedAt: "2027-01-01T00:00:00.000Z",
    },
    counterMatrix: {
      regulationId,
      poolSize: 0,
      threats: [],
      generatedAt: "2027-01-01T00:00:00.000Z",
    },
  };
}

function mockConfigResponse(url: string, providers: ProviderMetadata[] = MOCK_PROVIDERS) {
  if (url === "/api/regulations") {
    return new Response(JSON.stringify(listRegulations("m-d")), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }
  if (url === "/api/providers") {
    return new Response(
      JSON.stringify({
        providers,
        defaultRegulation: "m-d",
        regulations: listRegulations("m-d"),
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  }
  return null;
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("TeamPicker", () => {
  it("exposes parsed custom pokepastes with a TeamDetailsModal action showing full sets and SPs", async () => {
    const fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
      const cfg = mockConfigResponse(String(input));
      if (cfg) return cfg;
      return new Response(JSON.stringify({ error: "unexpected" }), { status: 404 });
    });
    vi.stubGlobal("fetch", fetchSpy);

    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole("option", { name: "Pokepaste" })).toBeTruthy();
    });

    fireEvent.change(screen.getByLabelText("Provider"), { target: { value: "pokepaste" } });

    const textarea = screen.getByLabelText("Pokepaste input") as HTMLTextAreaElement;
    expect(textarea.placeholder).toContain("SPs: 2 HP / 32 Atk / 32 Spe");

    fireEvent.change(textarea, {
      target: {
        value: [
          "Garchomp @ Life Orb",
          "Ability: Rough Skin",
          "Level: 50",
          "SPs: 2 HP / 32 Atk / 32 Spe",
          "Jolly Nature",
          "- Earthquake",
          "- Dragon Claw",
          "- Rock Slide",
          "- Protect",
        ].join("\n"),
      },
    });

    fireEvent.click(screen.getByRole("button", { name: "Import 1 paste" }));

    expect(screen.getByText("Imported pokepastes")).toBeTruthy();
    const callsBeforeModal = fetchSpy.mock.calls.length;

    fireEvent.click(screen.getByRole("button", { name: "View details for Custom paste 1" }));

    expect(screen.getByRole("dialog", { name: "Custom paste 1" })).toBeTruthy();
    expect(screen.getByText(/SPs: 2 HP \/ 32 Atk \/ 32 Spe · 66\/66 SP/)).toBeTruthy();
    expect(screen.getByText(/Stats: 185 HP \/ 182 Atk/)).toBeTruthy();
    expect(screen.getByText("Earthquake")).toBeTruthy();
    expect(fetchSpy.mock.calls.length).toBe(callsBeforeModal);
  });

  it("ignores late fetchProviderTeams responses after regulation changes", async () => {
    const mdTeams = deferred<Response>();
    let capturedSignal: AbortSignal | undefined;

    const fetchSpy = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const cfg = mockConfigResponse(url);
      if (cfg) return cfg;
      if (url === "/api/providers/teams") {
        capturedSignal = init?.signal ?? undefined;
        return mdTeams.promise;
      }
      return new Response(JSON.stringify({ error: "unexpected" }), { status: 404 });
    });
    vi.stubGlobal("fetch", fetchSpy);

    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole("option", { name: "LabMaus" })).toBeTruthy();
    });

    fireEvent.change(screen.getByLabelText("Provider"), { target: { value: "labmaus" } });
    fireEvent.click(screen.getByRole("button", { name: "Load teams" }));

    await waitFor(() => {
      expect(capturedSignal).toBeDefined();
    });

    // Switch regulation while M-D teams request is still in flight
    fireEvent.change(screen.getByLabelText("Regulation"), { target: { value: "m-c" } });
    expect(capturedSignal?.aborted).toBe(true);

    // Late M-D response resolves -> must NOT repopulate UI under M-C
    mdTeams.resolve(
      new Response(
        JSON.stringify({
          teams: [makeTeam("labmaus:stale-md", "Stale M-D Team", "m-d")],
          regulationId: "m-d",
          warnings: [],
          provider: "labmaus",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    await waitFor(() => {
      expect(screen.getByTestId("active-regulation-label").textContent).toBe("Regulation M-C");
    });
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText("Stale M-D Team")).toBeNull();
  });

  it("ignores late fetchProviderTeams responses after provider changes", async () => {
    const firstReq = deferred<Response>();
    let capturedSignal: AbortSignal | undefined;

    const fetchSpy = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const cfg = mockConfigResponse(url);
      if (cfg) return cfg;
      if (url === "/api/providers/teams") {
        capturedSignal = init?.signal ?? undefined;
        return firstReq.promise;
      }
      return new Response(JSON.stringify({ error: "unexpected" }), { status: 404 });
    });
    vi.stubGlobal("fetch", fetchSpy);

    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole("option", { name: "LabMaus" })).toBeTruthy();
    });

    fireEvent.change(screen.getByLabelText("Provider"), { target: { value: "labmaus" } });
    fireEvent.click(screen.getByRole("button", { name: "Load teams" }));

    await waitFor(() => {
      expect(capturedSignal).toBeDefined();
    });

    // Switch provider while LabMaus request is pending
    fireEvent.change(screen.getByLabelText("Provider"), { target: { value: "smogon" } });
    expect(capturedSignal?.aborted).toBe(true);

    firstReq.resolve(
      new Response(
        JSON.stringify({
          teams: [makeTeam("labmaus:late", "Late LabMaus Team", "m-d")],
          regulationId: "m-d",
          warnings: [],
          provider: "labmaus",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText("Late LabMaus Team")).toBeNull();
  });

  it("ignores late analyzeMeta responses after regulation changes", async () => {
    const mdAnalysis = deferred<Response>();
    let capturedSignal: AbortSignal | undefined;

    const fetchSpy = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const cfg = mockConfigResponse(url);
      if (cfg) return cfg;
      if (url === "/api/analyze") {
        capturedSignal = init?.signal ?? undefined;
        return mdAnalysis.promise;
      }
      return new Response(JSON.stringify({ error: "unexpected" }), { status: 404 });
    });
    vi.stubGlobal("fetch", fetchSpy);

    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole("option", { name: "Smogon Usage Stats" })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: "Analyze Meta" }));

    await waitFor(() => {
      expect(capturedSignal).toBeDefined();
    });

    // Switch from M-D to M-C while analysis is pending
    fireEvent.change(screen.getByLabelText("Regulation"), { target: { value: "m-c" } });
    expect(capturedSignal?.aborted).toBe(true);

    // Resolve stale M-D snapshot -> must NOT appear under M-C
    mdAnalysis.resolve(
      new Response(
        JSON.stringify(makeSnapshot("m-d", "Stale M-D Snapshot")),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByTestId("active-regulation-label").textContent).toBe("Regulation M-C");
    expect(screen.queryByText(/Stale M-D Snapshot/)).toBeNull();
    expect(screen.queryByLabelText("Active Meta Snapshot")).toBeNull();
  });

  it("disables Analyze Meta when the selected usage provider requires unconfigured auth", async () => {
    const authProviders: ProviderMetadata[] = [
      {
        id: "labmaus",
        name: "LabMaus",
        supportsTeams: true,
        supportsUsage: true,
        authRequired: true,
        configured: false,
        statusMessage: "LABMAUS_API_TOKEN is not configured.",
      },
    ];

    const fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
      const cfg = mockConfigResponse(String(input), authProviders);
      if (cfg) return cfg;
      return new Response(JSON.stringify({ error: "unexpected" }), { status: 404 });
    });
    vi.stubGlobal("fetch", fetchSpy);

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText("LABMAUS_API_TOKEN is not configured.")).toBeTruthy();
    });

    const analyzeButton = screen.getByRole("button", { name: "Analyze Meta" }) as HTMLButtonElement;
    expect(analyzeButton.disabled).toBe(true);
  });

  it("clears the active analysis snapshot when the user switches to another provider", async () => {
    const fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const cfg = mockConfigResponse(url);
      if (cfg) return cfg;
      if (url === "/api/analyze") {
        return new Response(JSON.stringify(makeSnapshot("m-d", "Smogon M-D Snapshot")), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ error: "unexpected" }), { status: 404 });
    });
    vi.stubGlobal("fetch", fetchSpy);

    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole("option", { name: "Smogon Usage Stats" })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: "Analyze Meta" }));

    await waitFor(() => {
      expect(screen.getByLabelText("Active Meta Snapshot")).toBeTruthy();
    });

    // Explicitly switching provider clears the previous provider's analysis
    fireEvent.change(screen.getByLabelText("Provider"), { target: { value: "labmaus" } });
    expect(screen.queryByLabelText("Active Meta Snapshot")).toBeNull();
  });
});
