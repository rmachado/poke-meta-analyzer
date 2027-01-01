// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import {
  listRegulations,
  parsePokepasteWithMeta,
  renderPokepaste,
} from "@poke-meta-analyzer/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../../App";
import { SNAPSHOT_STORAGE_KEY, TEAMBUILDER_STORAGE_KEY } from "../../state";
import type { AnalyzeResponse, Team, ValidationResult } from "../../types";
import * as teambuilderUtils from "./teambuilderUtils";

const MOCK_PROVIDERS = [
  { id: "smogon", name: "Smogon Usage Stats", supportsTeams: false, supportsUsage: true, authRequired: false, configured: true },
  { id: "labmaus", name: "LabMaus", supportsTeams: true, supportsUsage: false, authRequired: false, configured: true },
  { id: "pikalytics", name: "Pikalytics", supportsTeams: false, supportsUsage: true, authRequired: false, configured: true },
  { id: "pokepaste", name: "Pokepaste", supportsTeams: true, supportsUsage: false, authRequired: false, configured: true },
];

function mockStartup(url: string): Response | null {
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
  return null;
}

function makeSnapshotWithIncinUsage(): AnalyzeResponse {
  return {
    regulationId: "m-d",
    threatModel: {
      regulationId: "m-d",
      sourceSummary: "Smogon Usage Stats (Reg M-D)",
      totalTeams: 50,
      generatedAt: "2027-01-01T00:00:00.000Z",
      threats: [
        {
          pokemon: {
            species: "Incineroar",
            speciesId: "incineroar",
            dexNum: 727,
            item: "Sitrus Berry",
            ability: "Intimidate",
            level: 50,
            nature: "Careful",
            sps: { hp: 32, atk: 0, def: 16, spa: 0, spd: 18, spe: 0 },
            moves: ["Fake Out", "Protect", "Parting Shot", "Flare Blitz"],
            isMega: false,
            types: ["Fire", "Dark"],
          },
          teamsUsedOn: 24,
          usagePercent: 48.0,
          itemDistribution: { "Sitrus Berry": 64.0 },
          abilityDistribution: { Intimidate: 99.0 },
          moveDistribution: {
            "Fake Out": 96.4,
            Protect: 85.0,
            "Parting Shot": 72.1,
            "Flare Blitz": 68.0,
          },
          teammates: { Rillaboom: 54.0 },
          commonSpreads: [
            {
              nature: "Adamant",
              sps: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 },
              percent: 18.5,
            },
            {
              nature: "Careful",
              sps: { hp: 32, atk: 0, def: 16, spa: 0, spd: 18, spe: 0 },
              percent: 42.3,
            },
          ],
        },
      ],
      cores: [],
      archetypes: [],
      speedLadder: [],
    },
    counterMatrix: {
      regulationId: "m-d",
      poolSize: 10,
      generatedAt: "2027-01-01T00:00:00.000Z",
      threats: [],
    },
  };
}

function makeItemClauseValidation(pokemon: Team["pokemon"]): ValidationResult {
  const focusSlots: number[] = [];
  pokemon.forEach((mon, idx) => {
    if (mon.item.toLowerCase() === "focus sash") focusSlots.push(idx);
  });

  // Match the real server validateTeam shape: duplicate Item Clause errors are emitted
  // in `teamIssues` WITHOUT `slot` and with NO matching entry in `pokemonIssues`.
  if (focusSlots.length > 1) {
    const slotList = focusSlots.map((s) => s + 1).join(", ");
    return {
      valid: false,
      regulationId: "m-d",
      formatId: "gen9championsvgc2026regmd",
      teamIssues: [
        {
          code: "ITEM_CLAUSE",
          severity: "error",
          field: "item",
          message: `Duplicate item "Focus Sash" (slots ${slotList}). Item Clause allows only one of each held item.`,
        },
      ],
      pokemonIssues: {},
      rawProblems: [`Duplicate item "Focus Sash" (slots ${slotList}).`],
    };
  }

  return {
    valid: true,
    regulationId: "m-d",
    formatId: "gen9championsvgc2026regmd",
    teamIssues: [],
    pokemonIssues: {},
    rawProblems: [],
  };
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Interactive Champions Teambuilder", () => {
  it("builds a Pokémon with legal pickers, Mega auto-fill, gender toggle, usage-ranked moves, and duplicate prevention", async () => {
    sessionStorage.setItem(SNAPSHOT_STORAGE_KEY, JSON.stringify(makeSnapshotWithIncinUsage()));
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const cfg = mockStartup(url);
        if (cfg) return cfg;
        if (url === "/api/validate") {
          const body = JSON.parse(String(init?.body ?? "{}")) as { team?: Team };
          return new Response(
            JSON.stringify(makeItemClauseValidation(body.team?.pokemon ?? [])),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(JSON.stringify({ error: "unexpected " + url }), { status: 404 });
      }),
    );

    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Teambuilder" }));

    // 1. Pick Incineroar via searchable Species picker
    const speciesInput = screen.getByTestId("species-picker");
    fireEvent.focus(speciesInput);
    fireEvent.change(speciesInput, { target: { value: "Incineroar" } });
    fireEvent.mouseDown(await screen.findByRole("option", { name: /Incineroar/ }));

    // 1b. Verify held items, abilities, and natures are sorted by usage % first
    const itemPicker = screen.getByTestId("item-picker");
    fireEvent.focus(itemPicker);
    const itemListbox = await screen.findByRole("listbox", { name: "Item options" });
    const firstItemOption = within(itemListbox).getAllByRole("option")[0];
    expect(firstItemOption?.textContent).toContain("Sitrus Berry");
    expect(firstItemOption?.textContent).toContain("64.0%");
    fireEvent.keyDown(itemPicker, { key: "Escape" });

    const incinAbilityPicker = screen.getByTestId("ability-picker");
    fireEvent.focus(incinAbilityPicker);
    const incinAbilityListbox = await screen.findByRole("listbox", { name: "Ability options" });
    const firstAbilityOpt = within(incinAbilityListbox).getAllByRole("option")[0];
    expect(firstAbilityOpt?.textContent).toContain("Intimidate");
    expect(firstAbilityOpt?.textContent).toContain("99.0%");
    expect(firstAbilityOpt?.textContent).toMatch(/attack/i);
    fireEvent.keyDown(incinAbilityPicker, { key: "Escape" });

    const incinNatureSelect = screen.getByLabelText("Nature") as HTMLSelectElement;
    expect(incinNatureSelect.options[1]?.textContent).toContain("Careful");
    expect(incinNatureSelect.options[1]?.textContent).toContain("42.3%");

    // 2. Verify ranked moves (Fake Out 96.4% first) & duplicate prevention
    const move0 = screen.getByTestId("move-picker-0");
    fireEvent.focus(move0);
    await waitFor(() => {
      const listbox = screen.getByRole("listbox", { name: "Move 1 options" });
      const options = within(listbox).getAllByRole("option");
      expect(options[0]?.textContent).toContain("Fake Out");
      expect(options[0]?.textContent).toContain("96.4%");
    });
    const move0Listbox = screen.getByRole("listbox", { name: "Move 1 options" });
    fireEvent.mouseDown(within(move0Listbox).getByRole("option", { name: /Fake Out/ }));

    const move1 = screen.getByTestId("move-picker-1");
    fireEvent.focus(move1);
    const move1Listbox = await screen.findByRole("listbox", { name: "Move 2 options" });
    const fakeOutInSlot2 = within(move1Listbox).getByRole("option", { name: /Fake Out/ });
    expect(fakeOutInSlot2.getAttribute("aria-disabled")).toBe("true");
    fireEvent.mouseDown(within(move1Listbox).getByRole("option", { name: /Protect/ }));

    // 3. Pick a Mega in Slot 2 -> auto-fills Mega Stone and annotates pre-Mega + post-Mega abilities
    fireEvent.click(screen.getByTestId("team-slot-1"));
    const slot2Species = screen.getByTestId("species-picker");
    fireEvent.focus(slot2Species);
    fireEvent.change(slot2Species, { target: { value: "Charizard-Mega-X" } });
    fireEvent.mouseDown(await screen.findByRole("option", { name: /Charizard-Mega-X/ }));

    expect((screen.getByTestId("item-picker") as HTMLInputElement).value).toBe("Charizardite X");
    const abilityPicker = screen.getByTestId("ability-picker");
    fireEvent.focus(abilityPicker);
    const abilityListbox = await screen.findByRole("listbox", { name: "Ability options" });
    const abilityLabels = within(abilityListbox)
      .getAllByRole("option")
      .map((o) => o.textContent);
    expect(abilityLabels.some((t) => t?.includes("Blaze") && t.includes("Pre-Mega"))).toBe(true);
    expect(abilityLabels.some((t) => t?.includes("Tough Claws") && t.includes("Mega"))).toBe(true);
    fireEvent.keyDown(abilityPicker, { key: "Escape" });

    // 4. Pick Basculegion in Slot 3 -> exposes ♂ / ♀ toggle
    fireEvent.click(screen.getByTestId("team-slot-2"));
    const slot3Species = screen.getByTestId("species-picker");
    fireEvent.focus(slot3Species);
    fireEvent.change(slot3Species, { target: { value: "Basculegion" } });
    const bascListbox = await screen.findByRole("listbox", { name: "Species options" });
    const bascOpt = within(bascListbox)
      .getAllByRole("option")
      .find((el) => within(el).queryByText("Basculegion") !== null)!;
    fireEvent.mouseDown(bascOpt);

    const femaleToggle = screen.getByRole("button", { name: "Female form" });
    fireEvent.click(femaleToggle);
    expect((screen.getByTestId("species-picker") as HTMLInputElement).value).toBe("Basculegion-F");
  });

  it("enforces SP bounds, updates Level-50 stats instantaneously, applies presets, and supports collapsible IVs", async () => {
    sessionStorage.setItem(SNAPSHOT_STORAGE_KEY, JSON.stringify(makeSnapshotWithIncinUsage()));
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        const cfg = mockStartup(url);
        if (cfg) return cfg;
        if (url === "/api/validate") {
          return new Response(JSON.stringify(makeItemClauseValidation([])), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(JSON.stringify({ error: "unexpected " + url }), { status: 404 });
      }),
    );

    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Teambuilder" }));

    // Add Incineroar (Base: 95 HP / 115 Atk / 90 Def / 80 SpA / 90 SpD / 60 Spe)
    const speciesInput = screen.getByTestId("species-picker");
    fireEvent.focus(speciesInput);
    fireEvent.change(speciesInput, { target: { value: "Incineroar" } });
    fireEvent.mouseDown(await screen.findByRole("option", { name: /Incineroar/ }));

    // Initially 0 / 66 SP (under)
    expect(screen.getByTestId("sp-budget-bar").getAttribute("data-state")).toBe("under");
    expect(screen.getByTestId("final-stat-hp").textContent).toBe("170"); // 95 + 0 + 75

    // Slider & numeric input clamp to 32 and update Lv.50 stat instantaneously
    fireEvent.change(screen.getByLabelText("HP SP"), { target: { value: "40" } });
    expect((screen.getByLabelText("HP SP") as HTMLInputElement).value).toBe("32");
    expect(screen.getByTestId("final-stat-hp").textContent).toBe("202"); // 95 + 32 + 75

    // Over-budget triggers red bar
    fireEvent.change(screen.getByLabelText("Atk SP"), { target: { value: "32" } });
    fireEvent.change(screen.getByLabelText("Spe SP"), { target: { value: "10" } });
    expect(screen.getByTestId("sp-budget-bar").getAttribute("data-state")).toBe("over");
    expect(screen.getByTestId("sp-budget-bar").textContent).toContain("74 / 66 SP");

    // Nature change immediately updates Atk final stat (Adamant: floor((115+32+20)*1.1) = 183)
    fireEvent.change(screen.getByLabelText("Nature"), { target: { value: "Adamant" } });
    expect(screen.getByTestId("final-stat-atk").textContent).toBe("183");

    // Meta SP spread selector is sorted by usage % descending and applies selected spread
    const spreadSelect = screen.getByLabelText("Meta SP spread") as HTMLSelectElement;
    expect(spreadSelect.options[1]?.textContent).toContain("Careful");
    expect(spreadSelect.options[1]?.textContent).toContain("42.3%");
    expect(spreadSelect.options[2]?.textContent).toContain("Adamant");
    expect(spreadSelect.options[2]?.textContent).toContain("18.5%");

    fireEvent.change(spreadSelect, { target: { value: "1" } });
    expect(screen.getByTestId("sp-budget-bar").getAttribute("data-state")).toBe("full");
    expect((screen.getByLabelText("HP SP") as HTMLInputElement).value).toBe("2");
    expect((screen.getByLabelText("Atk SP") as HTMLInputElement).value).toBe("32");
    expect((screen.getByLabelText("Spe SP") as HTMLInputElement).value).toBe("32");

    // Preset: Import Top Meta Spread (Careful 32 HP / 16 Def / 18 SpD from activeSnapshot)
    fireEvent.click(screen.getByRole("button", { name: "Import Top Meta Spread" }));
    expect((screen.getByLabelText("Nature") as HTMLSelectElement).value).toBe("Careful");
    expect((screen.getByLabelText("Def SP") as HTMLInputElement).value).toBe("16");
    expect((screen.getByLabelText("SpD SP") as HTMLInputElement).value).toBe("18");

    // Collapsible IVs section (hidden by default)
    expect(screen.queryByLabelText("Spe IV")).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: /IVs \(Optional — Champions fixes IVs at 31\)/ }),
    );
    const speBefore = Number(screen.getByTestId("final-stat-spe").textContent);
    fireEvent.click(screen.getByRole("button", { name: "0 Spe" }));
    const speAfter = Number(screen.getByTestId("final-stat-spe").textContent);
    expect(speAfter).toBeLessThan(speBefore);

    // Reset preset zeroes all SPs
    fireEvent.click(screen.getByRole("button", { name: "Reset (0 SP)" }));
    expect(screen.getByTestId("sp-budget-bar").textContent).toContain("0 / 66 SP");
  });

  it("flags Item Clause violation when two slots pick Focus Sash, jumps on click, and clears when changed", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const cfg = mockStartup(url);
        if (cfg) return cfg;
        if (url === "/api/validate") {
          const body = JSON.parse(String(init?.body ?? "{}")) as { team?: Team };
          return new Response(
            JSON.stringify(makeItemClauseValidation(body.team?.pokemon ?? [])),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(JSON.stringify({ error: "unexpected " + url }), { status: 404 });
      }),
    );

    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Teambuilder" }));

    // Slot 1: Incineroar @ Focus Sash
    const sp0 = screen.getByTestId("species-picker");
    fireEvent.focus(sp0);
    fireEvent.change(sp0, { target: { value: "Incineroar" } });
    fireEvent.mouseDown(await screen.findByRole("option", { name: /Incineroar/ }));

    const item0 = screen.getByTestId("item-picker");
    fireEvent.focus(item0);
    fireEvent.change(item0, { target: { value: "Focus Sash" } });
    fireEvent.mouseDown(await screen.findByRole("option", { name: /Focus Sash/ }));

    // Slot 2: Garchomp @ Focus Sash
    fireEvent.click(screen.getByTestId("team-slot-1"));
    const sp1 = screen.getByTestId("species-picker");
    fireEvent.focus(sp1);
    fireEvent.change(sp1, { target: { value: "Garchomp" } });
    const garchompListbox = await screen.findByRole("listbox", { name: "Species options" });
    const garchompOpt = within(garchompListbox)
      .getAllByRole("option")
      .find((el) => within(el).queryByText("Garchomp") !== null)!;
    fireEvent.mouseDown(garchompOpt);

    const item1 = screen.getByTestId("item-picker");
    fireEvent.focus(item1);
    fireEvent.change(item1, { target: { value: "Focus Sash" } });
    // Option warns it's already held by Slot 1
    const sashOption = await screen.findByRole("option", { name: /Focus Sash/ });
    expect(sashOption.textContent).toContain("Slot 1");
    fireEvent.mouseDown(sashOption);

    // Explicit Validate button runs POST /api/validate (no auto-validation while building)
    expect(screen.queryByTestId("slot-error-badge-0")).toBeNull();
    expect(screen.queryByTestId("slot-error-badge-1")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Validate" }));

    await waitFor(() => {
      const banner = screen.getByTestId("legality-banner");
      expect(banner.textContent).toContain('Duplicate item "Focus Sash" (slots 1, 2)');
    });
    expect(screen.getByTestId("slot-error-badge-0")).toBeTruthy();
    expect(screen.getByTestId("slot-error-badge-1")).toBeTruthy();

    // Switch back to Slot 1, then click the slotless Item Clause issue to jump to Slot 2
    fireEvent.click(screen.getByTestId("team-slot-0"));
    fireEvent.click(
      within(screen.getByTestId("legality-banner")).getByText(/Duplicate item "Focus Sash"/i),
    );
    expect((screen.getByTestId("species-picker") as HTMLInputElement).value).toBe("Garchomp");

    // Change Slot 2 item to Life Orb -> click Validate to clear Item Clause violation on both slots
    const item1Fix = screen.getByTestId("item-picker");
    fireEvent.focus(item1Fix);
    fireEvent.change(item1Fix, { target: { value: "Life Orb" } });
    fireEvent.mouseDown(await screen.findByRole("option", { name: /Life Orb/ }));
    fireEvent.click(screen.getByRole("button", { name: "Validate" }));

    await waitFor(() => {
      expect(screen.getByTestId("legality-banner").textContent).toContain(
        "Legal for Regulation M-D",
      );
    });
    expect(screen.queryByTestId("slot-error-badge-0")).toBeNull();
    expect(screen.queryByTestId("slot-error-badge-1")).toBeNull();
  });

  it("imports legacy EV paste with conversion notice, exports lossless paste via clipboard, and persists multi-team workspace independently of Meta Explorer", async () => {
    const legacyEvPaste = [
      "Pelipper @ Damp Rock",
      "Ability: Drizzle",
      "Level: 50",
      "EVs: 252 HP / 4 Def / 252 SpD",
      "Calm Nature",
      "- Hurricane",
      "- Weather Ball",
      "- Tailwind",
      "- Protect",
    ].join("\n");

    const parsedEvResult = parsePokepasteWithMeta(legacyEvPaste, {
      regulationId: "m-d",
      spreadMode: "auto",
    });

    const clipboardWrite = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: clipboardWrite },
      configurable: true,
    });

    // Seed Meta Explorer keys to assert Teambuilder never interferes with them
    localStorage.setItem("pma.selected_teams.v2", JSON.stringify([{ id: "meta-1" }]));
    localStorage.setItem("pma.pastes.v2", JSON.stringify(["saved meta paste"]));

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const cfg = mockStartup(url);
        if (cfg) return cfg;
        if (url === "/api/paste/parse") {
          return new Response(JSON.stringify(parsedEvResult), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        if (url === "/api/validate") {
          const body = JSON.parse(String(init?.body ?? "{}")) as { team?: Team };
          return new Response(
            JSON.stringify(makeItemClauseValidation(body.team?.pokemon ?? [])),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(JSON.stringify({ error: "unexpected " + url }), { status: 404 });
      }),
    );

    const view = render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Teambuilder" }));

    // Import EV paste via modal
    fireEvent.click(screen.getByRole("button", { name: "Import Paste" }));
    fireEvent.change(screen.getByLabelText("Pokepaste text"), {
      target: { value: legacyEvPaste },
    });
    fireEvent.click(screen.getByRole("button", { name: "Parse Paste" }));

    // Shows clear conversion notice
    await waitFor(() => {
      expect(screen.getByTestId("ev-conversion-notice")).toBeTruthy();
    });

    fireEvent.change(screen.getByLabelText("Imported team name"), {
      target: { value: "Rain Squad" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Import Into Team" }));

    // Deterministic playstyle badges detect Rain + Tailwind
    expect(screen.getByLabelText("Detected playstyles").textContent).toContain("Rain");
    expect(screen.getByLabelText("Detected playstyles").textContent).toContain("Tailwind");

    // Copy Showdown Paste produces exact lossless SP output (no Tera Type: None)
    fireEvent.click(screen.getByRole("button", { name: "Copy Showdown Paste" }));
    await waitFor(() => {
      expect(clipboardWrite).toHaveBeenCalledTimes(1);
    });
    const exportedText = String(clipboardWrite.mock.calls[0]?.[0] ?? "");
    expect(exportedText).not.toContain("Tera Type:");
    const reimported = parsePokepasteWithMeta(exportedText, {
      regulationId: "m-d",
      spreadMode: "auto",
    });
    expect(reimported.convertedFromEvs).toBe(false);
    expect(reimported.team.pokemon[0]?.sps).toEqual(parsedEvResult.team.pokemon[0]?.sps);

    // Multi-team workspace: duplicate, rename, create new
    fireEvent.click(screen.getByRole("button", { name: "Duplicate team" }));
    fireEvent.click(screen.getByRole("button", { name: "Rename team" }));
    fireEvent.change(screen.getByLabelText("Rename team input"), {
      target: { value: "Rain V2" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Confirm rename" }));

    // Persist across remount in localStorage
    expect(localStorage.getItem(TEAMBUILDER_STORAGE_KEY)).toBeTruthy();
    view.unmount();

    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Teambuilder" }));
    const teamSelect = screen.getByLabelText("Active team") as HTMLSelectElement;
    const optionTexts = Array.from(teamSelect.options).map((o) => o.textContent);
    expect(optionTexts.some((t) => t?.includes("Rain Squad"))).toBe(true);
    expect(optionTexts.some((t) => t?.includes("Rain V2"))).toBe(true);

    // Never interferes with Meta Explorer keys
    expect(localStorage.getItem("pma.selected_teams.v2")).toBe(
      JSON.stringify([{ id: "meta-1" }]),
    );
    expect(localStorage.getItem("pma.pastes.v2")).toBe(
      JSON.stringify(["saved meta paste"]),
    );

    // Verify exported text matches renderPokepaste directly
    expect(exportedText).toBe(
      renderPokepaste({
        id: "check",
        name: "Rain Squad",
        regulationId: "m-d",
        pokemon: parsedEvResult.team.pokemon,
      }),
    );
  });

  it("downloads an always-fresh Markdown report from POST /api/evaluate when a Meta Snapshot is active", async () => {
    const evaluateCalls: Array<{ team?: Team }> = [];
    sessionStorage.setItem(SNAPSHOT_STORAGE_KEY, JSON.stringify(makeSnapshotWithIncinUsage()));

    const prevCreateDescriptor = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
    const prevRevokeDescriptor = Object.getOwnPropertyDescriptor(URL, "revokeObjectURL");
    const createObjectURL = vi.fn().mockReturnValue("blob:mock-report");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { value: createObjectURL, configurable: true });
    Object.defineProperty(URL, "revokeObjectURL", { value: revokeObjectURL, configurable: true });
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});

    try {
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = String(input);
          const cfg = mockStartup(url);
          if (cfg) return cfg;
          if (url === "/api/validate") {
            return new Response(JSON.stringify(makeItemClauseValidation([])), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            });
          }
          if (url === "/api/evaluate") {
            evaluateCalls.push(JSON.parse(String(init?.body ?? "{}")) as { team?: Team });
            return new Response(JSON.stringify({ markdown: "# Fresh Evaluation Report\n" }), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            });
          }
          return new Response(JSON.stringify({ error: "unexpected " + url }), { status: 404 });
        }),
      );

      render(<App />);
      fireEvent.click(screen.getByRole("button", { name: "Teambuilder" }));

      const sp0 = screen.getByTestId("species-picker");
      fireEvent.focus(sp0);
      fireEvent.change(sp0, { target: { value: "Incineroar" } });
      fireEvent.mouseDown(await screen.findByRole("option", { name: /Incineroar/ }));

      // Tweak SP before downloading report
      fireEvent.change(screen.getByLabelText("HP SP"), { target: { value: "32" } });

      fireEvent.click(screen.getByRole("button", { name: "Download Markdown Report" }));

      await waitFor(() => {
        expect(evaluateCalls.length).toBe(1);
      });
      expect(evaluateCalls[0]?.team?.pokemon[0]?.sps.hp).toBe(32);
      expect(createObjectURL).toHaveBeenCalledTimes(1);
      expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock-report");
    } finally {
      clickSpy.mockRestore();
      if (prevCreateDescriptor) {
        Object.defineProperty(URL, "createObjectURL", prevCreateDescriptor);
      } else {
        delete (URL as unknown as Record<string, unknown>).createObjectURL;
      }
      if (prevRevokeDescriptor) {
        Object.defineProperty(URL, "revokeObjectURL", prevRevokeDescriptor);
      } else {
        delete (URL as unknown as Record<string, unknown>).revokeObjectURL;
      }
    }
  });

  it("drops regional-illegal moves when switching Ninetales to Ninetales-Alola", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const cfg = mockStartup(url);
        if (cfg) return cfg;
        if (url === "/api/validate") {
          const body = JSON.parse(String(init?.body ?? "{}")) as { team?: Team };
          return new Response(
            JSON.stringify(makeItemClauseValidation(body.team?.pokemon ?? [])),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(JSON.stringify({ error: "unexpected " + url }), { status: 404 });
      }),
    );

    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Teambuilder" }));

    // Select base Ninetales
    const sp0 = screen.getByTestId("species-picker");
    fireEvent.focus(sp0);
    fireEvent.change(sp0, { target: { value: "Ninetales" } });
    const ninetalesList = await screen.findByRole("listbox", { name: "Species options" });
    const ninetalesOpt = within(ninetalesList)
      .getAllByRole("option")
      .find((el) => within(el).queryByText("Ninetales") !== null)!;
    fireEvent.mouseDown(ninetalesOpt);

    // Pick Flamethrower (Kanto-only) and Protect (shared)
    const move0 = screen.getByTestId("move-picker-0");
    fireEvent.focus(move0);
    fireEvent.change(move0, { target: { value: "Flamethrower" } });
    const m0List = await screen.findByRole("listbox", { name: "Move 1 options" });
    fireEvent.mouseDown(within(m0List).getByRole("option", { name: /Flamethrower/ }));

    const move1 = screen.getByTestId("move-picker-1");
    fireEvent.focus(move1);
    fireEvent.change(move1, { target: { value: "Protect" } });
    const m1List = await screen.findByRole("listbox", { name: "Move 2 options" });
    fireEvent.mouseDown(within(m1List).getByRole("option", { name: /Protect/ }));

    // Switch to Ninetales-Alola -> Flamethrower MUST be dropped, Protect retained
    const spSwitch = screen.getByTestId("species-picker");
    fireEvent.focus(spSwitch);
    fireEvent.change(spSwitch, { target: { value: "Ninetales-Alola" } });
    const alolaList = await screen.findByRole("listbox", { name: "Species options" });
    fireEvent.mouseDown(within(alolaList).getByRole("option", { name: /Ninetales-Alola/ }));

    await waitFor(() => {
      expect((screen.getByTestId("move-picker-0") as HTMLInputElement).value).toBe("Protect");
    });
    expect((screen.getByTestId("move-picker-1") as HTMLInputElement).value).toBe("");
  });

  it("ignores delayed top meta spread responses after switching teams and fetches fresh validation for no-snapshot reports", async () => {
    let resolveSpread!: (res: Response) => void;
    const delayedSpreadPromise = new Promise<Response>((resolve) => {
      resolveSpread = resolve;
    });

    const teamA: Team = {
      id: "team-a",
      name: "Team A",
      regulationId: "m-d",
      pokemon: [
        {
          species: "Incineroar",
          speciesId: "incineroar",
          dexNum: 727,
          item: "Sitrus Berry",
          ability: "Intimidate",
          level: 50,
          nature: "Hardy",
          sps: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
          moves: ["Fake Out"],
          isMega: false,
          types: ["Fire", "Dark"],
        },
      ],
    };
    const teamB: Team = {
      id: "team-b",
      name: "Team B",
      regulationId: "m-d",
      pokemon: [
        {
          species: "Garchomp",
          speciesId: "garchomp",
          dexNum: 445,
          item: "Focus Sash",
          ability: "Rough Skin",
          level: 50,
          nature: "Jolly",
          sps: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 },
          moves: ["Earthquake"],
          isMega: false,
          types: ["Dragon", "Ground"],
        },
        {
          species: "Incineroar",
          speciesId: "incineroar",
          dexNum: 727,
          item: "Focus Sash",
          ability: "Intimidate",
          level: 50,
          nature: "Careful",
          sps: { hp: 32, atk: 0, def: 16, spa: 0, spd: 18, spe: 0 },
          moves: ["Fake Out"],
          isMega: false,
          types: ["Fire", "Dark"],
        },
      ],
    };

    localStorage.setItem(
      TEAMBUILDER_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        teams: [teamA, teamB],
        activeTeamIdByReg: { "m-d": "team-a" },
      }),
    );

    let capturedBlob: Blob | null = null;
    const prevCreateDescriptor = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
    const prevRevokeDescriptor = Object.getOwnPropertyDescriptor(URL, "revokeObjectURL");
    const createObjectURL = vi.fn((blob: Blob) => {
      capturedBlob = blob;
      return "blob:fallback-report";
    });
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { value: createObjectURL, configurable: true });
    Object.defineProperty(URL, "revokeObjectURL", { value: revokeObjectURL, configurable: true });
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});

    try {
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = String(input);
          const cfg = mockStartup(url);
          if (cfg) return cfg;
          if (url.startsWith("/api/providers/usage")) {
            return delayedSpreadPromise;
          }
          if (url === "/api/validate") {
            const body = JSON.parse(String(init?.body ?? "{}")) as { team?: Team };
            return new Response(
              JSON.stringify(makeItemClauseValidation(body.team?.pokemon ?? [])),
              { status: 200, headers: { "Content-Type": "application/json" } },
            );
          }
          return new Response(JSON.stringify({ error: "unexpected " + url }), { status: 404 });
        }),
      );

      render(<App />);
      fireEvent.click(screen.getByRole("button", { name: "Teambuilder" }));

      // Explicitly validate Team A as Legal
      fireEvent.click(screen.getByRole("button", { name: "Validate" }));
      await waitFor(() => {
        expect(screen.getByTestId("legality-banner").textContent).toContain(
          "Legal for Regulation M-D",
        );
      });

      // Start delayed spread fetch on Team A Slot 1 (Incineroar)
      fireEvent.click(screen.getByRole("button", { name: "Import Top Meta Spread" }));

      // Immediately switch to Team B (illegal due to double Focus Sash)
      fireEvent.change(screen.getByLabelText("Active team"), { target: { value: "team-b" } });
      expect((screen.getByTestId("species-picker") as HTMLInputElement).value).toBe("Garchomp");

      // Download report BEFORE debounced validation settles -> must fetch fresh validation for Team B
      fireEvent.click(screen.getByRole("button", { name: "Download Markdown Report" }));

      await waitFor(() => {
        expect(capturedBlob).not.toBeNull();
      });
      const capturedBlobText = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ""));
        reader.onerror = () => reject(reader.error ?? new Error("FileReader failed"));
        reader.readAsText(capturedBlob!);
      });
      expect(capturedBlobText).toContain("Illegal (1 error)");
      expect(capturedBlobText).not.toContain("✅ Legal");

      // Now resolve the delayed spread response from Team A -> Team B Slot 1 MUST remain Garchomp
      resolveSpread(
        new Response(
          JSON.stringify({
            species: "Incineroar",
            speciesId: "incineroar",
            usagePercent: 48,
            abilities: {},
            items: {},
            moves: {},
            teammates: {},
            spreads: [
              {
                nature: "Careful",
                sps: { hp: 32, atk: 0, def: 16, spa: 0, spd: 18, spe: 0 },
                percent: 42.3,
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

      await waitFor(() => {
        expect((screen.getByTestId("species-picker") as HTMLInputElement).value).toBe("Garchomp");
      });
      expect((screen.getByLabelText("Nature") as HTMLSelectElement).value).toBe("Jolly");
    } finally {
      clickSpy.mockRestore();
      if (prevCreateDescriptor) {
        Object.defineProperty(URL, "createObjectURL", prevCreateDescriptor);
      } else {
        delete (URL as unknown as Record<string, unknown>).createObjectURL;
      }
      if (prevRevokeDescriptor) {
        Object.defineProperty(URL, "revokeObjectURL", prevRevokeDescriptor);
      } else {
        delete (URL as unknown as Record<string, unknown>).revokeObjectURL;
      }
    }
  });

  it("preserves newer SP, item, and nature edits when a delayed form-switch learnset resolves", async () => {
    let resolveAlolaLearnset!: (moves: string[]) => void;
    const alolaLearnsetPromise = new Promise<string[]>((resolve) => {
      resolveAlolaLearnset = resolve;
    });

    const syncSpy = vi
      .spyOn(teambuilderUtils, "getCachedLearnsetIdsSync")
      .mockReturnValue(null);
    const asyncSpy = vi
      .spyOn(teambuilderUtils, "getCachedLearnset")
      .mockImplementation((speciesName) => {
        if (speciesName === "Ninetales-Alola") {
          return alolaLearnsetPromise;
        }
        return Promise.resolve(["Flamethrower", "Protect", "Will-O-Wisp"]);
      });

    const initialTeam: Team = {
      id: "team-form-race",
      name: "Form Race",
      regulationId: "m-d",
      pokemon: [
        {
          species: "Ninetales",
          speciesId: "ninetales",
          dexNum: 38,
          item: "Heat Rock",
          ability: "Drought",
          level: 50,
          nature: "Hardy",
          sps: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
          moves: ["Flamethrower", "Protect"],
          isMega: false,
          types: ["Fire"],
        },
      ],
    };
    localStorage.setItem(
      TEAMBUILDER_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        teams: [initialTeam],
        activeTeamIdByReg: { "m-d": "team-form-race" },
      }),
    );

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const cfg = mockStartup(url);
        if (cfg) return cfg;
        if (url === "/api/validate") {
          const body = JSON.parse(String(init?.body ?? "{}")) as { team?: Team };
          return new Response(
            JSON.stringify(makeItemClauseValidation(body.team?.pokemon ?? [])),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(JSON.stringify({ error: "unexpected " + url }), { status: 404 });
      }),
    );

    try {
      render(<App />);
      fireEvent.click(screen.getByRole("button", { name: "Teambuilder" }));

      // Switch to Ninetales-Alola while its learnset request stays pending
      const spSwitch = screen.getByTestId("species-picker");
      fireEvent.focus(spSwitch);
      fireEvent.change(spSwitch, { target: { value: "Ninetales-Alola" } });
      const alolaList = await screen.findByRole("listbox", { name: "Species options" });
      fireEvent.mouseDown(within(alolaList).getByRole("option", { name: /Ninetales-Alola/ }));

      // Make newer edits to item, nature, and HP SP before the learnset resolves
      const itemInput = screen.getByTestId("item-picker");
      fireEvent.focus(itemInput);
      fireEvent.change(itemInput, { target: { value: "Light Clay" } });
      const itemList = await screen.findByRole("listbox", { name: "Item options" });
      fireEvent.mouseDown(within(itemList).getByRole("option", { name: /Light Clay/ }));

      fireEvent.change(screen.getByLabelText("Nature"), { target: { value: "Timid" } });
      fireEvent.change(screen.getByLabelText("HP SP"), { target: { value: "32" } });

      // Now resolve the delayed Ninetales-Alola learnset
      resolveAlolaLearnset(["Aurora Veil", "Blizzard", "Protect"]);

      await waitFor(() => {
        expect((screen.getByTestId("move-picker-0") as HTMLInputElement).value).toBe("Protect");
      });
      expect((screen.getByTestId("move-picker-1") as HTMLInputElement).value).toBe("");
      expect((screen.getByTestId("item-picker") as HTMLInputElement).value).toBe("Light Clay");
      expect((screen.getByLabelText("Nature") as HTMLSelectElement).value).toBe("Timid");
      expect((screen.getByLabelText("HP SP") as HTMLInputElement).value).toBe("32");
    } finally {
      syncSpy.mockRestore();
      asyncSpy.mockRestore();
    }
  });

  it("preserves newer held item edits when a delayed top meta spread resolves in the same slot", async () => {
    let resolveSpread!: (res: Response) => void;
    const delayedSpreadPromise = new Promise<Response>((resolve) => {
      resolveSpread = resolve;
    });

    const team: Team = {
      id: "team-spread-merge",
      name: "Spread Merge",
      regulationId: "m-d",
      pokemon: [
        {
          species: "Incineroar",
          speciesId: "incineroar",
          dexNum: 727,
          item: "Sitrus Berry",
          ability: "Intimidate",
          level: 50,
          nature: "Hardy",
          sps: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
          moves: ["Fake Out"],
          isMega: false,
          types: ["Fire", "Dark"],
        },
      ],
    };
    localStorage.setItem(
      TEAMBUILDER_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        teams: [team],
        activeTeamIdByReg: { "m-d": "team-spread-merge" },
      }),
    );

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const cfg = mockStartup(url);
        if (cfg) return cfg;
        if (url.startsWith("/api/providers/usage")) {
          return delayedSpreadPromise;
        }
        if (url === "/api/validate") {
          const body = JSON.parse(String(init?.body ?? "{}")) as { team?: Team };
          return new Response(
            JSON.stringify(makeItemClauseValidation(body.team?.pokemon ?? [])),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(JSON.stringify({ error: "unexpected " + url }), { status: 404 });
      }),
    );

    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Teambuilder" }));

    // Start delayed spread fetch
    fireEvent.click(screen.getByRole("button", { name: "Import Top Meta Spread" }));

    // Edit held item while the spread request is in flight (use a legal Reg M-D item)
    const itemInput = screen.getByTestId("item-picker");
    fireEvent.focus(itemInput);
    fireEvent.change(itemInput, { target: { value: "Assault Vest" } });
    const itemList = await screen.findByRole("listbox", { name: "Item options" });
    fireEvent.mouseDown(within(itemList).getByRole("option", { name: /Assault Vest/ }));

    // Resolve the delayed spread response -> nature/SPs apply AND Assault Vest is preserved
    resolveSpread(
      new Response(
        JSON.stringify({
          species: "Incineroar",
          speciesId: "incineroar",
          usagePercent: 48,
          abilities: {},
          items: {},
          moves: {},
          teammates: {},
          spreads: [
            {
              nature: "Careful",
              sps: { hp: 32, atk: 0, def: 16, spa: 0, spd: 18, spe: 0 },
              percent: 42.3,
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    await waitFor(() => {
      expect((screen.getByLabelText("Nature") as HTMLSelectElement).value).toBe("Careful");
    });
    expect((screen.getByLabelText("HP SP") as HTMLInputElement).value).toBe("32");
    expect((screen.getByLabelText("Def SP") as HTMLInputElement).value).toBe("16");
    expect((screen.getByLabelText("SpD SP") as HTMLInputElement).value).toBe("18");
    expect((screen.getByTestId("item-picker") as HTMLInputElement).value).toBe("Assault Vest");
  });

  it("rejects stale spread and learnset patches after same-species Replace Active Team", async () => {
    let resolveSpread!: (res: Response) => void;
    const delayedSpreadPromise = new Promise<Response>((resolve) => {
      resolveSpread = resolve;
    });

    const replacementPaste = [
      "Incineroar @ Assault Vest",
      "Ability: Intimidate",
      "Level: 50",
      "EVs: 2 HP / 32 Atk / 32 Spe",
      "Adamant Nature",
      "- Fake Out",
      "- Flare Blitz",
      "- Knock Off",
      "- U-turn",
    ].join("\n");
    const parsedReplacement = parsePokepasteWithMeta(replacementPaste, {
      regulationId: "m-d",
      spreadMode: "auto",
    });

    const team: Team = {
      id: "team-replace-race",
      name: "Original Team",
      regulationId: "m-d",
      pokemon: [
        {
          species: "Incineroar",
          speciesId: "incineroar",
          dexNum: 727,
          item: "Sitrus Berry",
          ability: "Intimidate",
          level: 50,
          nature: "Hardy",
          sps: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
          moves: ["Fake Out"],
          isMega: false,
          types: ["Fire", "Dark"],
        },
      ],
    };
    localStorage.setItem(
      TEAMBUILDER_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        teams: [team],
        activeTeamIdByReg: { "m-d": "team-replace-race" },
      }),
    );

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const cfg = mockStartup(url);
        if (cfg) return cfg;
        if (url.startsWith("/api/providers/usage")) {
          return delayedSpreadPromise;
        }
        if (url === "/api/paste/parse") {
          return new Response(JSON.stringify(parsedReplacement), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        if (url === "/api/validate") {
          const body = JSON.parse(String(init?.body ?? "{}")) as { team?: Team };
          return new Response(
            JSON.stringify(makeItemClauseValidation(body.team?.pokemon ?? [])),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(JSON.stringify({ error: "unexpected " + url }), { status: 404 });
      }),
    );

    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Teambuilder" }));

    // Start delayed top meta spread fetch for original Incineroar
    fireEvent.click(screen.getByRole("button", { name: "Import Top Meta Spread" }));

    // Replace active team in place with a DIFFERENT Incineroar set in Slot 1
    fireEvent.click(screen.getByRole("button", { name: "Import Paste" }));
    fireEvent.change(screen.getByLabelText("Pokepaste text"), {
      target: { value: replacementPaste },
    });
    fireEvent.click(screen.getByRole("button", { name: "Parse Paste" }));
    await screen.findByRole("button", { name: "Replace Active Team" });
    fireEvent.click(screen.getByRole("button", { name: "Replace Active Team" }));

    expect((screen.getByLabelText("Nature") as HTMLSelectElement).value).toBe("Adamant");
    expect((screen.getByLabelText("Atk SP") as HTMLInputElement).value).toBe("32");

    // Resolve the stale spread response from BEFORE the replacement
    resolveSpread(
      new Response(
        JSON.stringify({
          species: "Incineroar",
          speciesId: "incineroar",
          usagePercent: 48,
          abilities: {},
          items: {},
          moves: {},
          teammates: {},
          spreads: [
            {
              nature: "Careful",
              sps: { hp: 32, atk: 0, def: 16, spa: 0, spd: 18, spe: 0 },
              percent: 42.3,
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    // Flush microtasks and confirm newly imported Incineroar is untouched
    await waitFor(() => {
      expect((screen.getByLabelText("Nature") as HTMLSelectElement).value).toBe("Adamant");
    });
    expect((screen.getByLabelText("HP SP") as HTMLInputElement).value).toBe("2");
    expect((screen.getByLabelText("Atk SP") as HTMLInputElement).value).toBe("32");
    expect((screen.getByLabelText("Spe SP") as HTMLInputElement).value).toBe("32");
    expect((screen.getByTestId("item-picker") as HTMLInputElement).value).toBe("Assault Vest");
  });

  it("rejects stale deferred learnset patches after same-species Replace Active Team", async () => {
    let resolveAlolaLearnset!: (moves: string[]) => void;
    const alolaLearnsetPromise = new Promise<string[]>((resolve) => {
      resolveAlolaLearnset = resolve;
    });

    const syncSpy = vi
      .spyOn(teambuilderUtils, "getCachedLearnsetIdsSync")
      .mockReturnValue(null);
    const asyncSpy = vi
      .spyOn(teambuilderUtils, "getCachedLearnset")
      .mockImplementation((speciesName) => {
        if (speciesName === "Ninetales-Alola") {
          return alolaLearnsetPromise;
        }
        return Promise.resolve(["Flamethrower", "Protect"]);
      });

    const replacementPaste = [
      "Ninetales-Alola @ Light Clay",
      "Ability: Snow Warning",
      "Level: 50",
      "EVs: 2 HP / 32 SpA / 32 Spe",
      "Timid Nature",
      "- Blizzard",
      "- Aurora Veil",
      "- Moonblast",
      "- Protect",
    ].join("\n");
    const parsedReplacement = parsePokepasteWithMeta(replacementPaste, {
      regulationId: "m-d",
      spreadMode: "auto",
    });

    const initialTeam: Team = {
      id: "team-learnset-replace-race",
      name: "Learnset Replace Race",
      regulationId: "m-d",
      pokemon: [
        {
          species: "Ninetales",
          speciesId: "ninetales",
          dexNum: 38,
          item: "Heat Rock",
          ability: "Drought",
          level: 50,
          nature: "Hardy",
          sps: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
          moves: ["Flamethrower", "Protect"],
          isMega: false,
          types: ["Fire"],
        },
      ],
    };
    localStorage.setItem(
      TEAMBUILDER_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        teams: [initialTeam],
        activeTeamIdByReg: { "m-d": "team-learnset-replace-race" },
      }),
    );

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const cfg = mockStartup(url);
        if (cfg) return cfg;
        if (url === "/api/paste/parse") {
          return new Response(JSON.stringify(parsedReplacement), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        if (url === "/api/validate") {
          const body = JSON.parse(String(init?.body ?? "{}")) as { team?: Team };
          return new Response(
            JSON.stringify(makeItemClauseValidation(body.team?.pokemon ?? [])),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(JSON.stringify({ error: "unexpected " + url }), { status: 404 });
      }),
    );

    try {
      render(<App />);
      fireEvent.click(screen.getByRole("button", { name: "Teambuilder" }));

      // Switch to Ninetales-Alola while its learnset request stays pending
      const spSwitch = screen.getByTestId("species-picker");
      fireEvent.focus(spSwitch);
      fireEvent.change(spSwitch, { target: { value: "Ninetales-Alola" } });
      const alolaList = await screen.findByRole("listbox", { name: "Species options" });
      fireEvent.mouseDown(within(alolaList).getByRole("option", { name: /Ninetales-Alola/ }));

      // Replace active team in place with a full Ninetales-Alola set in Slot 1
      fireEvent.click(screen.getByRole("button", { name: "Import Paste" }));
      fireEvent.change(screen.getByLabelText("Pokepaste text"), {
        target: { value: replacementPaste },
      });
      fireEvent.click(screen.getByRole("button", { name: "Parse Paste" }));
      await screen.findByRole("button", { name: "Replace Active Team" });
      fireEvent.click(screen.getByRole("button", { name: "Replace Active Team" }));

      expect((screen.getByTestId("move-picker-0") as HTMLInputElement).value).toBe("Blizzard");
      expect((screen.getByTestId("move-picker-1") as HTMLInputElement).value).toBe("Aurora Veil");

      // Resolve stale learnset promise -> replacement moves MUST stay untouched
      resolveAlolaLearnset(["Aurora Veil", "Blizzard", "Protect"]);

      await waitFor(() => {
        expect((screen.getByTestId("move-picker-0") as HTMLInputElement).value).toBe("Blizzard");
      });
      expect((screen.getByTestId("move-picker-1") as HTMLInputElement).value).toBe("Aurora Veil");
      expect((screen.getByTestId("move-picker-2") as HTMLInputElement).value).toBe("Moonblast");
      expect((screen.getByTestId("move-picker-3") as HTMLInputElement).value).toBe("Protect");
    } finally {
      syncSpy.mockRestore();
      asyncSpy.mockRestore();
    }
  });
});
