// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { listRegulations } from "@poke-meta-analyzer/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { REGULATION_STORAGE_KEY } from "./state";

const MOCK_PROVIDERS = [
  { id: "smogon", name: "Smogon Usage Stats", supportsTeams: false, supportsUsage: true, authRequired: false, configured: true },
  { id: "labmaus", name: "LabMaus", supportsTeams: true, supportsUsage: false, authRequired: true, configured: false, statusMessage: "LABMAUS_API_TOKEN is not configured." },
  { id: "pikalytics", name: "Pikalytics", supportsTeams: false, supportsUsage: true, authRequired: false, configured: true },
  { id: "pokepaste", name: "Pokepaste", supportsTeams: true, supportsUsage: false, authRequired: false, configured: true },
];

function mockStartupFetch() {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === "/api/regulations") {
      return new Response(JSON.stringify(listRegulations("m-d")), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (url === "/api/providers") {
      return new Response(
        JSON.stringify({
          providers: MOCK_PROVIDERS,
          defaultRegulation: "m-d",
          regulations: listRegulations("m-d"),
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    return new Response(JSON.stringify({ error: "unexpected url " + url }), { status: 404 });
  });
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("App shell", () => {
  it("loads regulations & providers reactively and updates header immediately on regulation change", async () => {
    vi.stubGlobal("fetch", mockStartupFetch());

    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId("active-regulation-label").textContent).toBe("Regulation M-D");
    });

    // All 4 providers loaded dynamically into the selector
    const providerSelect = screen.getByLabelText("Provider") as HTMLSelectElement;
    const providerOptions = Array.from(providerSelect.options).map((o) => o.value);
    expect(providerOptions).toEqual(["smogon", "labmaus", "pikalytics", "pokepaste"]);

    // Top-level navigation has exactly Meta Explorer, Teambuilder, Team Evaluator (no AI tabs)
    expect(screen.getByRole("button", { name: "Meta Explorer" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Teambuilder" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Team Evaluator" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /refine|ai build/i })).toBeNull();

    // Change regulation dropdown -> updates header & localStorage immediately without reload
    const regSelect = screen.getByLabelText("Regulation") as HTMLSelectElement;
    fireEvent.change(regSelect, { target: { value: "m-b" } });

    expect(screen.getByTestId("active-regulation-label").textContent).toBe("Regulation M-B");
    expect(localStorage.getItem(REGULATION_STORAGE_KEY)).toBe("m-b");

    // Switching tabs reflects the updated regulation
    fireEvent.click(screen.getByRole("button", { name: "Teambuilder" }));
    expect(screen.getByText("gen9championsvgc2026regmb")).toBeTruthy();
  });

  it("keeps saved localStorage pastes disabled until explicitly checked", async () => {
    localStorage.setItem("pma.pastes.v2", JSON.stringify(["Garchomp @ Life Orb\n- Earthquake"]));
    vi.stubGlobal("fetch", mockStartupFetch());

    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole("checkbox", { name: "Custom pokepastes (1)" })).toBeTruthy();
    });

    const pasteToggle = screen.getByRole("checkbox", { name: "Custom pokepastes (1)" });
    expect(pasteToggle.getAttribute("aria-checked")).toBe("false");
  });
});
