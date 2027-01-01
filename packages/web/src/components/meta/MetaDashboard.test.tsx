// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { listRegulations } from "@poke-meta-analyzer/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../../App";
import { SNAPSHOT_STORAGE_KEY } from "../../state";
import type { AnalyzeResponse, ProviderMetadata, Team } from "../../types";

const MOCK_PROVIDERS: ProviderMetadata[] = [
  { id: "smogon", name: "Smogon Usage Stats", supportsTeams: false, supportsUsage: true, authRequired: false, configured: true },
  { id: "labmaus", name: "LabMaus", supportsTeams: true, supportsUsage: false, authRequired: false, configured: true },
  { id: "pikalytics", name: "Pikalytics", supportsTeams: false, supportsUsage: true, authRequired: false, configured: true },
  { id: "pokepaste", name: "Pokepaste", supportsTeams: true, supportsUsage: false, authRequired: false, configured: true },
];

const SAMPLE_LABMAUS_TEAM: Team = {
  id: "labmaus:team-1",
  name: "Regional Winner",
  regulationId: "m-d",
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

function makeRichSnapshot(): AnalyzeResponse {
  return {
    regulationId: "m-d",
    threatModel: {
      regulationId: "m-d",
      sourceSummary: "Smogon Usage Stats (Regulation M-D, 2026-12, 1630+)",
      source: {
        provider: "smogon",
        dataKind: "ladder-usage",
        requestedProvider: "smogon",
        requestedRegulationId: "m-d",
        actualRegulationId: "m-d",
        isFallback: false,
      },
      totalTeams: 100,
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
          teamsUsedOn: 48,
          usagePercent: 48.2,
          itemDistribution: { "Sitrus Berry": 64.5, "Safety Goggles": 25.0 },
          abilityDistribution: { Intimidate: 99.1 },
          moveDistribution: {
            Protect: 85.0,
            "Fake Out": 96.4,
            "Parting Shot": 72.1,
            "Flare Blitz": 68.0,
          },
          teammates: { Rillaboom: 54.0 },
          commonSpreads: [
            {
              nature: "Careful",
              sps: { hp: 32, atk: 0, def: 16, spa: 0, spd: 18, spe: 0 },
              percent: 42.3,
            },
          ],
        },
        {
          pokemon: {
            species: "Kingdra",
            speciesId: "kingdra",
            dexNum: 230,
            item: "Life Orb",
            ability: "Swift Swim",
            level: 50,
            nature: "Modest",
            sps: { hp: 2, atk: 0, def: 0, spa: 32, spd: 0, spe: 32 },
            moves: ["Muddy Water", "Draco Meteor", "Protect", "Hurricane"],
            isMega: false,
            types: ["Water", "Dragon"],
          },
          teamsUsedOn: 22,
          usagePercent: 22.0,
          itemDistribution: { "Life Orb": 71.0 },
          abilityDistribution: { "Swift Swim": 95.0 },
          moveDistribution: { "Muddy Water": 90.0, "Draco Meteor": 88.0, Protect: 80.0 },
          teammates: { Pelipper: 89.0 },
          commonSpreads: [
            {
              nature: "Modest",
              sps: { hp: 2, atk: 0, def: 0, spa: 32, spd: 0, spe: 32 },
              percent: 58.0,
            },
          ],
        },
      ],
      cores: [
        {
          species: ["Incineroar", "Rillaboom"],
          size: 2,
          teamCount: 24,
          usagePercent: 24.0,
        },
        {
          species: ["Incineroar", "Kingdra", "Pelipper"],
          size: 3,
          teamCount: 11,
          usagePercent: 11.0,
        },
      ],
      archetypes: [
        {
          name: "Rain Balance",
          species: ["Pelipper", "Kingdra", "Incineroar", "Rillaboom", "Garchomp", "Archaludon"],
          sampleTeam: SAMPLE_LABMAUS_TEAM,
          teamCount: 8,
          usagePercent: 8.0,
        },
      ],
      speedLadder: [
        {
          species: "Kingdra",
          speciesId: "kingdra",
          isMega: false,
          item: "Life Orb",
          ability: "Swift Swim",
          nature: "Modest",
          speSp: 32,
          baseSpeed: 85,
          effectiveSpeed: 137,
          tailwindSpeed: 274,
          notes: [],
        },
        {
          species: "Incineroar",
          speciesId: "incineroar",
          isMega: false,
          item: "Sitrus Berry",
          ability: "Intimidate",
          nature: "Careful",
          speSp: 0,
          baseSpeed: 60,
          effectiveSpeed: 80,
          tailwindSpeed: 160,
          notes: [],
        },
      ],
    },
    counterMatrix: {
      regulationId: "m-d",
      poolSize: 120,
      generatedAt: "2027-01-01T00:00:00.000Z",
      threats: [
        {
          threatSpecies: "Incineroar",
          threatSpeciesId: "incineroar",
          usagePercent: 48.2,
          threatPokemon: {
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
          counters: [
            {
              pokemon: {
                species: "Urshifu-Rapid-Strike",
                speciesId: "urshifurapidstrike",
                dexNum: 892,
                item: "Mystic Water",
                ability: "Unseen Fist",
                level: 50,
                nature: "Adamant",
                sps: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 },
                moves: ["Surging Strikes", "Close Combat", "Aqua Jet", "Detect"],
                isMega: false,
                types: ["Fighting", "Water"],
              },
              threatSpecies: "Incineroar",
              threatSpeciesId: "incineroar",
              bestAttack: {
                move: "Surging Strikes",
                moveType: "Water",
                category: "Physical",
                rolls: [200],
                minDamage: 200,
                maxDamage: 235,
                minPercent: 102.0,
                maxPercent: 120.0,
                defenderHp: 202,
                effectiveness: 2,
                koChance: { n: 1, chance: 1, text: "guaranteed OHKO" },
                desc: "Surging Strikes vs. Incineroar",
              },
              threatReturn: {
                move: "Flare Blitz",
                moveType: "Fire",
                category: "Physical",
                rolls: [40],
                minDamage: 40,
                maxDamage: 48,
                minPercent: 22.7,
                maxPercent: 27.3,
                defenderHp: 176,
                effectiveness: 0.5,
                koChance: { n: 4, chance: 1, text: "guaranteed 4HKO" },
                desc: "Flare Blitz vs. Urshifu-Rapid-Strike",
              },
              surviveVerdict: "always",
              survivesTwoHits: true,
              speedNormal: "outspeeds",
              speedTailwind: "outspeeds",
              speedTrickRoom: "slower",
              roles: ["ohko-check", "bulky-check"],
              matchupTier: 4,
              surviveTier: 3,
              speedTier: 2,
              usagePercent: 31.5,
              score: 98,
              isFromUsage: true,
            },
            {
              pokemon: {
                species: "Gastrodon",
                speciesId: "gastrodon",
                dexNum: 423,
                item: "Leftovers",
                ability: "Storm Drain",
                level: 50,
                nature: "Calm",
                sps: { hp: 32, atk: 0, def: 18, spa: 0, spd: 16, spe: 0 },
                moves: ["Earth Power", "Ice Beam", "Yawn", "Protect"],
                isMega: false,
                types: ["Water", "Ground"],
              },
              threatSpecies: "Incineroar",
              threatSpeciesId: "incineroar",
              bestAttack: {
                move: "Earth Power",
                moveType: "Ground",
                category: "Special",
                rolls: [100],
                minDamage: 100,
                maxDamage: 118,
                minPercent: 49.5,
                maxPercent: 58.4,
                defenderHp: 202,
                effectiveness: 2,
                koChance: { n: 2, chance: 0.98, text: "98% chance to 2HKO" },
                desc: "Earth Power vs. Incineroar",
              },
              threatReturn: {
                move: "Flare Blitz",
                moveType: "Fire",
                category: "Physical",
                rolls: [40],
                minDamage: 40,
                maxDamage: 48,
                minPercent: 18.0,
                maxPercent: 22.0,
                defenderHp: 218,
                effectiveness: 0.5,
                koChance: { n: 4, chance: 0.2, text: "5HKO" },
                desc: "Flare Blitz vs. Gastrodon",
              },
              surviveVerdict: "roll",
              survivesTwoHits: true,
              speedNormal: "slower",
              speedTailwind: "slower",
              speedTrickRoom: "outspeeds",
              roles: ["bulky-check"],
              matchupTier: 3,
              surviveTier: 2,
              speedTier: 0,
              usagePercent: 0,
              score: 64,
              isFromUsage: false,
            },
          ],
        },
      ],
    },
  };
}

function mockConfig(url: string) {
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

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Meta Explorer Dashboard", () => {
  it("runs Smogon Ladder analysis and renders uncapped move bars + Threat Inspector Drawer", async () => {
    const analyzeCalls: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const cfg = mockConfig(url);
        if (cfg) return cfg;
        if (url === "/api/analyze") {
          analyzeCalls.push(JSON.parse(String(init?.body ?? "{}")));
          return new Response(JSON.stringify(makeRichSnapshot()), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(JSON.stringify({ error: "unexpected " + url }), { status: 404 });
      }),
    );

    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole("option", { name: "Smogon Usage Stats" })).toBeTruthy();
    });

    fireEvent.change(screen.getByLabelText("ELO cutoff"), { target: { value: "1760" } });
    fireEvent.click(screen.getByRole("button", { name: "Analyze Meta" }));

    await waitFor(() => {
      expect(screen.getByTestId("threat-card-incineroar")).toBeTruthy();
    });

    expect(analyzeCalls).toEqual([
      expect.objectContaining({
        provider: "smogon",
        regulationId: "m-d",
        eloCutoff: 1760,
        topThreats: 20,
        ensureCounterFilterCoverage: true,
      }),
    ]);

    // Verify snapshot persisted in sessionStorage
    expect(sessionStorage.getItem(SNAPSHOT_STORAGE_KEY)).toBeTruthy();

    // Verify accurate uncapped Protect usage bar (85.0%, never capped at 25%)
    const incinCard = screen.getByTestId("threat-card-incineroar");
    expect(within(incinCard).getByText("48.2%")).toBeTruthy();
    expect(within(incinCard).getByText("85.0%")).toBeTruthy();
    const protectBar = incinCard.querySelector('[style*="width: 85%"]');
    expect(protectBar).toBeTruthy();

    // Open Threat Inspector Drawer
    fireEvent.click(incinCard);
    const drawer = screen.getByRole("dialog", { name: "Incineroar Threat Inspector" });
    expect(within(drawer).getByText("Common SP Spreads")).toBeTruthy();
    expect(within(drawer).getByText("Sitrus Berry")).toBeTruthy();
    expect(within(drawer).getByText("Rillaboom")).toBeTruthy();
    expect(within(drawer).getByText("Urshifu-Rapid-Strike")).toBeTruthy();
  });

  it("supports combining selected LabMaus teams with fetched custom pokepastes", async () => {
    const analyzeCalls: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const cfg = mockConfig(url);
        if (cfg) return cfg;
        if (url === "/api/providers/teams") {
          return new Response(
            JSON.stringify({
              teams: [SAMPLE_LABMAUS_TEAM],
              regulationId: "m-d",
              warnings: [],
              provider: "labmaus",
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url === "/api/providers/fetch-paste") {
          return new Response(
            JSON.stringify({
              team: {
                id: "pokepaste:remote-1",
                name: "Remote Paste",
                regulationId: "m-d",
                pokemon: [SAMPLE_LABMAUS_TEAM.pokemon[0]!],
              },
              warnings: [],
              convertedFromEvs: false,
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url === "/api/analyze") {
          analyzeCalls.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
          return new Response(JSON.stringify(makeRichSnapshot()), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(JSON.stringify({ error: "unexpected " + url }), { status: 404 });
      }),
    );

    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole("option", { name: "LabMaus" })).toBeTruthy();
    });

    // Select a LabMaus team
    fireEvent.change(screen.getByLabelText("Provider"), { target: { value: "labmaus" } });
    fireEvent.click(screen.getByRole("button", { name: "Load teams" }));

    await waitFor(() => {
      expect(screen.getByText("Regional Winner")).toBeTruthy();
    });
    fireEvent.click(screen.getByText("Regional Winner"));

    // Switch to Pokepaste and fetch an allowlisted URL
    fireEvent.change(screen.getByLabelText("Provider"), { target: { value: "pokepaste" } });
    fireEvent.change(screen.getByLabelText("Pokepaste URL"), {
      target: { value: "https://pokepast.es/abc123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Fetch URL" }));

    await waitFor(() => {
      expect(screen.getByRole("checkbox", { name: "Custom pokepastes (1)" }).getAttribute("aria-checked")).toBe("true");
    });

    expect(screen.getByText("Ready: 1 team(s) + 1 paste(s)")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Analyze Meta" }));

    await waitFor(() => {
      expect(analyzeCalls.length).toBe(1);
    });

    expect(Array.isArray(analyzeCalls[0]?.teams)).toBe(true);
    expect((analyzeCalls[0]?.teams as unknown[]).length).toBe(1);
    expect(Array.isArray(analyzeCalls[0]?.pastes)).toBe(true);
    expect((analyzeCalls[0]?.pastes as unknown[]).length).toBe(1);
  });

  it("renders Cores & Archetypes, filters threats to core, and inspects 6-mon team", async () => {
    sessionStorage.setItem(SNAPSHOT_STORAGE_KEY, JSON.stringify(makeRichSnapshot()));
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const cfg = mockConfig(String(input));
        if (cfg) return cfg;
        return new Response(JSON.stringify({ error: "unexpected" }), { status: 404 });
      }),
    );

    render(<App />);

    fireEvent.click(screen.getByRole("tab", { name: "Cores & Archetypes" }));
    expect(screen.getByText("2-Mon Cores (1)")).toBeTruthy();
    expect(screen.getByText("3-Mon Cores (1)")).toBeTruthy();
    expect(screen.getByText("6-Mon Compositions (1)")).toBeTruthy();
    expect(screen.getByText("Rain Balance")).toBeTruthy();

    // Inspect 6-mon composition opens TeamDetailsModal
    fireEvent.click(screen.getByRole("button", { name: "Inspect Team" }));
    expect(screen.getByRole("dialog", { name: "Regional Winner" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close team details" }));

    // Filter threats to 2-mon core (Incineroar + Rillaboom)
    const filterButtons = screen.getAllByRole("button", { name: "Filter Threats to Core" });
    fireEvent.click(filterButtons[0]!);

    expect(screen.getByTestId("threat-card-incineroar")).toBeTruthy();
    expect(screen.queryByTestId("threat-card-kingdra")).toBeNull();
  });

  it("filters Counter Matrix instantaneously and adds counter to shared Teambuilder state", async () => {
    sessionStorage.setItem(SNAPSHOT_STORAGE_KEY, JSON.stringify(makeRichSnapshot()));
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const cfg = mockConfig(String(input));
        if (cfg) return cfg;
        return new Response(JSON.stringify({ error: "unexpected" }), { status: 404 });
      }),
    );

    render(<App />);

    fireEvent.click(screen.getByRole("tab", { name: "Counter Matrix" }));
    expect(screen.getByText("Urshifu-Rapid-Strike")).toBeTruthy();
    expect(screen.getByText("Gastrodon")).toBeTruthy();

    // Meta-relevant only hides Gastrodon (isFromUsage: false, usagePercent: 0)
    fireEvent.click(screen.getByRole("button", { name: "Meta-relevant only" }));
    expect(screen.getByText("Urshifu-Rapid-Strike")).toBeTruthy();
    expect(screen.queryByText("Gastrodon")).toBeNull();

    // Add Urshifu-Rapid-Strike to Teambuilder
    fireEvent.click(screen.getByRole("button", { name: "Add Urshifu-Rapid-Strike to team" }));
    expect(screen.getByRole("status").textContent).toContain("Added Urshifu-Rapid-Strike");

    // Verify it appears in Teambuilder tab
    fireEvent.click(screen.getByRole("button", { name: "Teambuilder" }));
    expect(screen.getByText("Team Slots (1/6)")).toBeTruthy();
    expect(screen.getAllByText("Urshifu-Rapid-Strike").length).toBeGreaterThan(0);
  });

  it("reverses Speed Ladder under Trick Room and applies Rain/Tailwind multipliers", async () => {
    sessionStorage.setItem(SNAPSHOT_STORAGE_KEY, JSON.stringify(makeRichSnapshot()));
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const cfg = mockConfig(String(input));
        if (cfg) return cfg;
        return new Response(JSON.stringify({ error: "unexpected" }), { status: 404 });
      }),
    );

    render(<App />);

    fireEvent.click(screen.getByRole("tab", { name: "Speed Ladder" }));

    const getRowOrder = () =>
      screen
        .getAllByTestId(/^speed-row-/)
        .map((el) => el.getAttribute("data-testid"));

    // Default: fastest first
    expect(getRowOrder()).toEqual(["speed-row-kingdra", "speed-row-incineroar"]);

    // Rain doubles Swift Swim Kingdra to 274
    fireEvent.click(screen.getByRole("button", { name: "Rain" }));
    expect(within(screen.getByTestId("speed-row-kingdra")).getByText("274")).toBeTruthy();

    // Toggle Rain off, turn Trick Room on -> reverses order and highlights Incineroar
    fireEvent.click(screen.getByRole("button", { name: "Rain" }));
    fireEvent.click(screen.getByRole("button", { name: "Trick Room" }));
    expect(getRowOrder()).toEqual(["speed-row-incineroar", "speed-row-kingdra"]);
    expect(
      within(screen.getByTestId("speed-row-incineroar")).getByText("Fastest in TR"),
    ).toBeTruthy();
  });

  it("reveals all matching counters ranked outside the default top 10 when filtering (including > 3 in same bucket)", async () => {
    const snapshot = makeRichSnapshot();
    const baseCounter = snapshot.counterMatrix.threats[0]!.counters[0]!;
    const fillers = Array.from({ length: 10 }, (_, idx) => ({
      ...baseCounter,
      pokemon: {
        ...baseCounter.pokemon,
        species: `FillerMon${idx + 1}`,
        speciesId: `fillermon${idx + 1}`,
      },
      roles: ["ohko-check" as const],
      surviveVerdict: "always" as const,
      isFromUsage: false,
      usagePercent: 0,
    }));
    const redirectorsOutsideTop10 = Array.from({ length: 5 }, (_, idx) => ({
      ...baseCounter,
      pokemon: {
        ...baseCounter.pokemon,
        species: `Redirector${idx + 1}`,
        speciesId: `redirector${idx + 1}`,
        dexNum: 591,
        item: "Rocky Helmet",
        ability: "Regenerator",
        moves: ["Spore", "Rage Powder", "Pollen Puff", "Protect"],
        types: ["Grass", "Poison"],
      },
      roles: ["redirector" as const],
      surviveVerdict: "never" as const,
      isFromUsage: false,
      usagePercent: 0,
    }));
    snapshot.counterMatrix.threats[0]!.counters = [...fillers, ...redirectorsOutsideTop10];
    sessionStorage.setItem(SNAPSHOT_STORAGE_KEY, JSON.stringify(snapshot));

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const cfg = mockConfig(String(input));
        if (cfg) return cfg;
        return new Response(JSON.stringify({ error: "unexpected" }), { status: 404 });
      }),
    );

    render(<App />);

    fireEvent.click(screen.getByRole("tab", { name: "Counter Matrix" }));
    // Default view shows top 10 only
    expect(screen.getByText("FillerMon1")).toBeTruthy();
    expect(screen.queryByText("Redirector1")).toBeNull();
    expect(screen.getByRole("button", { name: /Show all 15 counters/ })).toBeTruthy();

    // Filtering by Redirector finds ALL 5 redirectors ranked 11th..15th immediately
    fireEvent.click(screen.getByRole("button", { name: "Redirector" }));
    for (let i = 1; i <= 5; i++) {
      expect(screen.getByText(`Redirector${i}`)).toBeTruthy();
    }
    expect(screen.queryByText("FillerMon1")).toBeNull();
  });

  it("ignores malformed sessionStorage snapshots without crashing", async () => {
    sessionStorage.setItem(
      SNAPSHOT_STORAGE_KEY,
      JSON.stringify({
        regulationId: "m-d",
        threatModel: {},
        counterMatrix: {},
      }),
    );

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const cfg = mockConfig(String(input));
        if (cfg) return cfg;
        return new Response(JSON.stringify({ error: "unexpected" }), { status: 404 });
      }),
    );

    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId("active-regulation-label").textContent).toBe("Regulation M-D");
    });
    expect(screen.queryByLabelText("Active Meta Snapshot")).toBeNull();
  });

  it("clears sessionStorage instead of persisting a truncated snapshot when storage quota is exceeded", async () => {
    const staleSnapshot = makeRichSnapshot();
    sessionStorage.setItem(SNAPSHOT_STORAGE_KEY, JSON.stringify(staleSnapshot));

    const freshSnapshot = makeRichSnapshot();
    const baseCounter = freshSnapshot.counterMatrix.threats[0]!.counters[0]!;
    freshSnapshot.counterMatrix.threats[0]!.counters = [
      ...Array.from({ length: 12 }, (_, idx) => ({
        ...baseCounter,
        pokemon: {
          ...baseCounter.pokemon,
          species: `Counter${idx + 1}`,
          speciesId: `counter${idx + 1}`,
        },
        roles: ["redirector" as const],
        surviveVerdict: "never" as const,
        isFromUsage: false,
        usagePercent: 0,
      })),
    ];

    const originalSetItem = Storage.prototype.setItem;
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
      this: Storage,
      key: string,
      value: string,
    ) {
      if (this === sessionStorage && key === SNAPSHOT_STORAGE_KEY) {
        throw new DOMException("QuotaExceededError", "QuotaExceededError");
      }
      return originalSetItem.call(this, key, value);
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        const cfg = mockConfig(url);
        if (cfg) return cfg;
        if (url === "/api/analyze") {
          return new Response(JSON.stringify(freshSnapshot), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(JSON.stringify({ error: "unexpected " + url }), { status: 404 });
      }),
    );

    const view = render(<App />);

    await waitFor(() => {
      expect(screen.getByRole("option", { name: "Smogon Usage Stats" })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: "Analyze Meta" }));

    // In-session React state still retains ALL 12 counters
    await waitFor(() => {
      expect(screen.getByRole("tab", { name: "Counter Matrix" })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole("tab", { name: "Counter Matrix" }));
    fireEvent.click(screen.getByRole("button", { name: "Redirector" }));
    expect(screen.getByText("Counter12")).toBeTruthy();

    // No truncated or stale snapshot remains in sessionStorage
    expect(sessionStorage.getItem(SNAPSHOT_STORAGE_KEY)).toBeNull();

    // Simulated reload starts cleanly with no truncated snapshot restored
    setItemSpy.mockRestore();
    view.unmount();
    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId("active-regulation-label").textContent).toBe("Regulation M-D");
    });
    expect(screen.queryByLabelText("Active Meta Snapshot")).toBeNull();
  });
});
