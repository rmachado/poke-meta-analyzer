// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { listRegulations } from "@poke-meta-analyzer/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppStateProvider, TEAMBUILDER_STORAGE_KEY } from "../../state";
import type { AnalyzeResponse, EvaluateRequest, EvaluateResponse, MetaThreat, PokemonSet, Team } from "../../types";

const GARCHOMP: PokemonSet = {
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
};

const DRAGONITE: PokemonSet = {
  species: "Dragonite",
  speciesId: "dragonite",
  dexNum: 149,
  item: "Choice Band",
  ability: "Inner Focus",
  level: 50,
  nature: "Adamant",
  sps: { hp: 32, atk: 32, def: 0, spa: 0, spd: 2, spe: 0 },
  moves: ["Extreme Speed", "Outrage", "Stomping Tantrum", "Aerial Ace"],
  isMega: false,
  types: ["Dragon", "Flying"],
};

const SALAMENCE: PokemonSet = {
  species: "Salamence",
  speciesId: "salamence",
  dexNum: 373,
  item: "Clear Amulet",
  ability: "Intimidate",
  level: 50,
  nature: "Jolly",
  sps: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 },
  moves: ["Dual Wingbeat", "Dragon Claw", "Earthquake", "Protect"],
  isMega: false,
  types: ["Dragon", "Flying"],
};

const FLUTTER_THREAT: MetaThreat = {
  pokemon: {
    species: "Flutter Mane",
    speciesId: "fluttermane",
    dexNum: 987,
    item: "Choice Specs",
    ability: "Protosynthesis",
    level: 50,
    nature: "Modest",
    sps: { hp: 2, atk: 0, def: 0, spa: 32, spd: 0, spe: 32 },
    moves: ["Moonblast", "Shadow Ball", "Dazzling Gleam", "Icy Wind"],
    isMega: false,
    types: ["Ghost", "Fairy"],
  },
  teamsUsedOn: 14,
  usagePercent: 54.0,
  itemDistribution: { "Choice Specs": 60 },
  abilityDistribution: { Protosynthesis: 100 },
  moveDistribution: { Moonblast: 98, "Shadow Ball": 90 },
  teammates: {},
  commonSpreads: [{ nature: "Modest", sps: { hp: 2, atk: 0, def: 0, spa: 32, spd: 0, spe: 32 }, percent: 50 }],
};

const INCIN_THREAT: MetaThreat = {
  pokemon: {
    species: "Incineroar",
    speciesId: "incineroar",
    dexNum: 727,
    item: "Safety Goggles",
    ability: "Intimidate",
    level: 50,
    nature: "Careful",
    sps: { hp: 32, atk: 0, def: 12, spa: 0, spd: 20, spe: 2 },
    moves: ["Flare Blitz", "Knock Off", "Fake Out", "Parting Shot"],
    isMega: false,
    types: ["Fire", "Dark"],
  },
  teamsUsedOn: 12,
  usagePercent: 48.0,
  itemDistribution: { "Safety Goggles": 55 },
  abilityDistribution: { Intimidate: 100 },
  moveDistribution: { "Fake Out": 98, "Flare Blitz": 82 },
  teammates: {},
  commonSpreads: [{ nature: "Careful", sps: { hp: 32, atk: 0, def: 12, spa: 0, spd: 20, spe: 2 }, percent: 45 }],
};

function makeSnapshot(generatedAt = "2027-01-01T00:00:00.000Z", summary = "Smogon M-D Test"): AnalyzeResponse {
  return {
    regulationId: "m-d",
    threatModel: {
      regulationId: "m-d",
      sourceSummary: summary,
      totalTeams: 20,
      threats: [FLUTTER_THREAT, INCIN_THREAT],
      cores: [],
      archetypes: [],
      speedLadder: [
        {
          species: "Flutter Mane",
          speciesId: "fluttermane",
          isMega: false,
          item: "Choice Specs",
          ability: "Protosynthesis",
          nature: "Modest",
          speSp: 32,
          baseSpeed: 135,
          effectiveSpeed: 187,
          tailwindSpeed: 374,
          notes: [],
        },
        {
          species: "Incineroar",
          speciesId: "incineroar",
          isMega: false,
          item: "Safety Goggles",
          ability: "Intimidate",
          nature: "Careful",
          speSp: 2,
          baseSpeed: 60,
          effectiveSpeed: 82,
          tailwindSpeed: 164,
          notes: [],
        },
      ],
      generatedAt,
    },
    counterMatrix: {
      regulationId: "m-d",
      poolSize: 10,
      threats: [
        {
          threatSpecies: "Flutter Mane",
          threatSpeciesId: "fluttermane",
          usagePercent: 54.0,
          threatPokemon: FLUTTER_THREAT.pokemon,
          counters: [],
        },
        {
          threatSpecies: "Incineroar",
          threatSpeciesId: "incineroar",
          usagePercent: 48.0,
          threatPokemon: INCIN_THREAT.pokemon,
          counters: [],
        },
      ],
      generatedAt,
    },
  };
}

function makeFakeEvaluation(req: EvaluateRequest): EvaluateResponse {
  const team: Team = {
    id: req.team.id ?? "team-1",
    name: req.team.name ?? "Team 1",
    regulationId: "m-d",
    pokemon: req.team.pokemon.map((p) => ({
      ...p,
      nature: p.nature as PokemonSet["nature"],
      speciesId: p.speciesId ?? p.species.toLowerCase().replace(/[^a-z0-9]/g, ""),
      dexNum: p.dexNum ?? 0,
      level: 50,
      isMega: Boolean(p.isMega),
    })),
  };

  return {
    regulationId: "m-d",
    team,
    validation: {
      valid: true,
      regulationId: "m-d",
      formatId: "gen9championsvgc2026regmd",
      teamIssues: [],
      pokemonIssues: {},
      rawProblems: [],
    },
    playstyle: {
      primary: "hyper-offense",
      styles: ["hyper-offense"],
      scores: { "hyper-offense": 4 },
      reasons: ["Fast attackers"],
      details: {
        weatherSetters: [],
        trickRoomSetters: [],
        slowPokemon: [],
        tailwindSetters: [],
        screenSetters: [],
        offensivePokemonCount: team.pokemon.length,
      },
    },
    defensiveProfile: {
      types: [
        {
          type: "Fairy",
          weakCount: 3,
          quadWeakCount: 0,
          resistCount: 0,
          immuneCount: 0,
          weakPokemon: ["Garchomp", "Dragonite", "Salamence"],
          resistPokemon: [],
          immunePokemon: [],
          metaThreatCount: 1,
          metaPrevalencePercent: 54,
          isRedFlag: true,
        },
        {
          type: "Fire",
          weakCount: 0,
          quadWeakCount: 0,
          resistCount: 3,
          immuneCount: 0,
          weakPokemon: [],
          resistPokemon: ["Garchomp", "Dragonite", "Salamence"],
          immunePokemon: [],
          metaThreatCount: 1,
          metaPrevalencePercent: 48,
          isRedFlag: false,
        },
      ],
      redFlags: [
        {
          type: "Fairy",
          weakCount: 3,
          metaThreatCount: 1,
          metaPrevalencePercent: 54,
          weakPokemon: ["Garchomp", "Dragonite", "Salamence"],
          reason: "3 team members weak to Fairy",
        },
      ],
    },
    offensiveCoverage: {
      threats: [],
      coverageGaps: [
        {
          threatSpecies: "Flutter Mane",
          threatSpeciesId: "fluttermane",
          usagePercent: 54,
          bestAttackerSlot: 0,
          bestAttackerSpecies: "Garchomp",
          bestMove: "Earthquake",
          maxEffectiveness: 1,
          bestCalc: {
            move: "Earthquake",
            moveType: "Ground",
            category: "Physical",
            rolls: Array.from({ length: 16 }, () => 70),
            minDamage: 65,
            maxDamage: 75,
            minPercent: 42.5,
            maxPercent: 49.0,
            defenderHp: 153,
            effectiveness: 1,
            koChance: { n: 3, chance: 1, text: "guaranteed 3HKO" },
            desc: "Garchomp Earthquake vs. Flutter Mane: 65-75 (42.5 - 49%)",
          },
          hasOhkoAnswer: false,
          has2hkoAnswer: false,
          hasSuperEffective: false,
          isCoverageGap: true,
        },
      ],
    },
    matchupMatrix: {
      teamSpecies: team.pokemon.map((p) => p.species),
      threatSpecies: req.threatModel.threats.map((t) => t.pokemon.species),
      cells: team.pokemon.map((mon, slot) =>
        req.threatModel.threats.map((t, tIdx) => ({
          teamSlot: slot,
          teamSpecies: mon.species,
          threatIndex: tIdx,
          threatSpecies: t.pokemon.species,
          threatSpeciesId: t.pokemon.speciesId,
          bestAttack: {
            move: "Earthquake",
            moveType: "Ground",
            category: "Physical",
            rolls: Array.from({ length: 16 }, () => 120),
            minDamage: 110,
            maxDamage: 130,
            minPercent: t.pokemon.speciesId === "incineroar" ? 80 : 45,
            maxPercent: t.pokemon.speciesId === "incineroar" ? 95 : 55,
            defenderHp: 202,
            effectiveness: t.pokemon.speciesId === "incineroar" ? 2 : 1,
            koChance:
              t.pokemon.speciesId === "incineroar"
                ? { n: 2, chance: 1, text: "guaranteed 2HKO" }
                : { n: 2, chance: 0.4, text: "2HKO" },
            desc: `${mon.species} Earthquake vs. ${t.pokemon.species}`,
          },
          threatReturn: {
            move: t.pokemon.speciesId === "fluttermane" ? "Moonblast" : "Flare Blitz",
            moveType: t.pokemon.speciesId === "fluttermane" ? "Fairy" : "Fire",
            category: t.pokemon.speciesId === "fluttermane" ? "Special" : "Physical",
            rolls: Array.from({ length: 16 }, () => 160),
            minDamage: t.pokemon.speciesId === "fluttermane" ? 180 : 40,
            maxDamage: t.pokemon.speciesId === "fluttermane" ? 210 : 52,
            minPercent: t.pokemon.speciesId === "fluttermane" ? 98 : 22,
            maxPercent: t.pokemon.speciesId === "fluttermane" ? 114 : 28,
            defenderHp: 184,
            effectiveness: t.pokemon.speciesId === "fluttermane" ? 2 : 0.5,
            koChance:
              t.pokemon.speciesId === "fluttermane"
                ? { n: 1, chance: 1, text: "guaranteed OHKO" }
                : { n: 4, chance: 0.5, text: "4HKO" },
            desc: `${t.pokemon.species} return fire`,
          },
          surviveVerdict: t.pokemon.speciesId === "fluttermane" ? "never" : "always",
          speedNormal: t.pokemon.speciesId === "fluttermane" ? "slower" : "outspeeds",
          speedTailwind: "outspeeds",
          speedTrickRoom: t.pokemon.speciesId === "fluttermane" ? "outspeeds" : "slower",
          verdict: t.pokemon.speciesId === "fluttermane" ? "unfavored" : "favored",
        })),
      ),
    },
    interleavedSpeedLadder: [],
    generatedAt: "2027-01-01T00:00:00.000Z",
    markdown: "# Evaluation",
  };
}

function seedTeam(pokemon: PokemonSet[]) {
  const team: Team = {
    id: "team-1",
    name: "Dragons Test",
    regulationId: "m-d",
    pokemon,
  };
  localStorage.setItem(
    TEAMBUILDER_STORAGE_KEY,
    JSON.stringify({
      version: 1,
      teams: [team],
      activeTeamIdByReg: { "m-d": "team-1" },
    }),
  );
}

function mockFetch(onEvaluate?: (req: EvaluateRequest) => void) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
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
          providers: [
            { id: "smogon", name: "Smogon Usage Stats", supportsTeams: false, supportsUsage: true, configured: true },
          ],
          defaultRegulation: "m-d",
          regulations: listRegulations("m-d"),
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (url === "/api/evaluate") {
      const req = JSON.parse(String(init?.body ?? "{}")) as EvaluateRequest;
      onEvaluate?.(req);
      return new Response(JSON.stringify(makeFakeEvaluation(req)), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    return new Response(JSON.stringify({ error: "unexpected " + url }), { status: 404 });
  });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("TeamEvaluator", () => {
  it("renders defensive red flags, coverage gaps with Meta Explorer link, 6×N heatmap, and interleaved speed ladder", async () => {
    seedTeam([GARCHOMP, DRAGONITE, SALAMENCE]);
    const evalCalls: EvaluateRequest[] = [];
    vi.stubGlobal("fetch", mockFetch((req) => evalCalls.push(req)));

    const snapshot = makeSnapshot();
    const { AppShell } = await import("../../App");
    render(
      <AppStateProvider initialTab="evaluator" initialRegulationId="m-d" initialSnapshot={snapshot}>
        <AppShell />
      </AppStateProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("red-flag-fairy")).toBeTruthy();
    });

    // Red flag lists weak members and top threat carrying Fairy STAB
    const redFlag = screen.getByTestId("red-flag-fairy");
    expect(redFlag.textContent).toContain("Garchomp, Dragonite, Salamence");
    expect(redFlag.textContent).toContain("Flutter Mane");

    // Offensive coverage gap renders with button to jump to Meta Explorer counters
    const gapCard = screen.getByTestId("coverage-gap-fluttermane");
    expect(gapCard.textContent).toContain("Flutter Mane");
    expect(evalCalls.length).toBe(1);

    // Heatmap cells render with inverted axes (meta threats as rows, team members as columns)
    const heatmapSection = screen.getByLabelText("Team vs Meta Matchup Heatmap");
    const heatmapTable = within(heatmapSection).getByRole("table");
    const headerRow = within(heatmapTable).getAllByRole("row")[0]!;
    const headerCells = within(headerRow).getAllByRole("columnheader");
    expect(headerCells.map((th) => th.textContent)).toEqual(
      expect.arrayContaining([
        expect.stringContaining("Meta Threat"),
        expect.stringContaining("Garchomp"),
        expect.stringContaining("Dragonite"),
        expect.stringContaining("Salamence"),
      ]),
    );
    const bodyRows = within(heatmapTable).getAllByRole("row").slice(1);
    expect(bodyRows.length).toBe(2);
    expect(within(bodyRows[0]!).getByRole("rowheader").textContent).toContain("Flutter Mane");
    expect(within(bodyRows[1]!).getByRole("rowheader").textContent).toContain("Incineroar");

    const flutterCell = within(heatmapSection).getByTestId("heatmap-cell-0-fluttermane");
    expect(flutterCell.textContent).toContain("▼");

    fireEvent.click(within(heatmapSection).getByRole("button", { name: "Tailwind (ours)" }));
    expect(within(heatmapSection).getByTestId("heatmap-cell-0-fluttermane").textContent).toContain("▲");
    fireEvent.click(within(heatmapSection).getByRole("button", { name: "Trick Room" }));
    fireEvent.click(within(heatmapSection).getByRole("button", { name: "Trick Room" }));
    // Wait past the 180ms evaluate debounce to prove speed-only toggles do not trigger /api/evaluate
    await new Promise((resolve) => setTimeout(resolve, 260));
    expect(evalCalls.length).toBe(1);

    // Damage toggle (Reflect) triggers a new /api/evaluate call with field.isReflect = true
    fireEvent.click(within(heatmapSection).getByRole("button", { name: "Reflect" }));
    await waitFor(() => {
      expect(evalCalls.length).toBe(2);
    });
    expect(evalCalls[1]!.field?.isReflect).toBe(true);

    // Interleaved speed ladder highlights team rows and reverses under Trick Room
    const ladderSection = screen.getByLabelText("Interleaved Team vs Meta Speed Ladder");
    const initialRows = within(ladderSection).getAllByRole("row").slice(1);
    expect(initialRows[0]!.getAttribute("data-source")).toBe("meta"); // Flutter Mane 187
    expect(initialRows.some((r) => r.getAttribute("data-source") === "team")).toBe(true);

    fireEvent.click(within(ladderSection).getByRole("button", { name: "Trick Room" }));
    const trRows = within(ladderSection).getAllByRole("row").slice(1);
    expect(trRows[0]!.textContent).toContain("Incineroar"); // 82 slowest moves first

    // Clicking coverage gap button navigates straight to Meta Explorer -> Counter Matrix focused to exact ID
    fireEvent.click(within(gapCard).getByRole("button", { name: /view counters in meta explorer/i }));
    await waitFor(() => {
      expect(screen.getByTestId("focused-threat-chip")).toBeTruthy();
    });
    expect(screen.getByTestId("focused-threat-chip").textContent).toContain("Flutter Mane");
    expect(
      (screen.getByLabelText("Filter threats in counter matrix") as HTMLInputElement).value,
    ).toBe("");
    expect(screen.getByLabelText("Counters for Flutter Mane")).toBeTruthy();
    expect(screen.queryByLabelText("Counters for Incineroar")).toBeNull();
  });

  it("focuses exact normalized threat ID for Mew without showing Mewtwo counters", async () => {
    seedTeam([GARCHOMP]);

    const mewSet: PokemonSet = {
      species: "Mew",
      speciesId: "mew",
      dexNum: 151,
      item: "Leftovers",
      ability: "Synchronize",
      level: 50,
      nature: "Timid",
      sps: { hp: 32, atk: 0, def: 0, spa: 2, spd: 0, spe: 32 },
      moves: ["Psychic", "Protect"],
      isMega: false,
      types: ["Psychic"],
    };
    const mewtwoSet: PokemonSet = {
      species: "Mewtwo",
      speciesId: "mewtwo",
      dexNum: 150,
      item: "Life Orb",
      ability: "Pressure",
      level: 50,
      nature: "Timid",
      sps: { hp: 2, atk: 0, def: 0, spa: 32, spd: 0, spe: 32 },
      moves: ["Psystrike", "Protect"],
      isMega: false,
      types: ["Psychic"],
    };

    const mewThreat: MetaThreat = {
      pokemon: mewSet,
      teamsUsedOn: 10,
      usagePercent: 30,
      itemDistribution: { Leftovers: 100 },
      abilityDistribution: { Synchronize: 100 },
      moveDistribution: { Psychic: 100 },
      teammates: {},
      commonSpreads: [{ nature: "Timid", sps: mewSet.sps, percent: 100 }],
    };
    const mewtwoThreat: MetaThreat = {
      pokemon: mewtwoSet,
      teamsUsedOn: 8,
      usagePercent: 25,
      itemDistribution: { "Life Orb": 100 },
      abilityDistribution: { Pressure: 100 },
      moveDistribution: { Psystrike: 100 },
      teammates: {},
      commonSpreads: [{ nature: "Timid", sps: mewtwoSet.sps, percent: 100 }],
    };

    const snapshot: AnalyzeResponse = {
      regulationId: "m-d",
      threatModel: {
        regulationId: "m-d",
        sourceSummary: "Mew vs Mewtwo Test",
        totalTeams: 20,
        threats: [mewThreat, mewtwoThreat],
        cores: [],
        archetypes: [],
        speedLadder: [],
        generatedAt: "2027-01-01T00:00:00.000Z",
      },
      counterMatrix: {
        regulationId: "m-d",
        poolSize: 10,
        threats: [
          {
            threatSpecies: "Mew",
            threatSpeciesId: "mew",
            usagePercent: 30,
            threatPokemon: mewSet,
            counters: [],
          },
          {
            threatSpecies: "Mewtwo",
            threatSpeciesId: "mewtwo",
            usagePercent: 25,
            threatPokemon: mewtwoSet,
            counters: [],
          },
        ],
        generatedAt: "2027-01-01T00:00:00.000Z",
      },
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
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
              providers: [
                { id: "smogon", name: "Smogon Usage Stats", supportsTeams: false, supportsUsage: true, configured: true },
              ],
              defaultRegulation: "m-d",
              regulations: listRegulations("m-d"),
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url === "/api/evaluate") {
          const req = JSON.parse(String(init?.body ?? "{}")) as EvaluateRequest;
          const base = makeFakeEvaluation(req);
          base.offensiveCoverage.coverageGaps = [
            {
              ...base.offensiveCoverage.coverageGaps[0]!,
              threatSpecies: "Mew",
              threatSpeciesId: "mew",
              usagePercent: 30,
            },
          ];
          return new Response(JSON.stringify(base), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(JSON.stringify({ error: "unexpected " + url }), { status: 404 });
      }),
    );

    const { AppShell } = await import("../../App");
    render(
      <AppStateProvider initialTab="evaluator" initialRegulationId="m-d" initialSnapshot={snapshot}>
        <AppShell />
      </AppStateProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("coverage-gap-mew")).toBeTruthy();
    });

    fireEvent.click(
      within(screen.getByTestId("coverage-gap-mew")).getByRole("button", {
        name: /view counters in meta explorer/i,
      }),
    );

    await waitFor(() => {
      expect(screen.getByTestId("focused-threat-chip")).toBeTruthy();
    });
    expect(screen.getByLabelText("Counters for Mew")).toBeTruthy();
    expect(screen.queryByLabelText("Counters for Mewtwo")).toBeNull();

    // Clearing focus restores both Mew and Mewtwo
    fireEvent.click(screen.getByRole("button", { name: "Clear focused threat" }));
    expect(screen.getByLabelText("Counters for Mew")).toBeTruthy();
    expect(screen.getByLabelText("Counters for Mewtwo")).toBeTruthy();
  });

  it("blocks Apply SP to Team in Inline Calc Drawer while spread exceeds 66 SP cap", async () => {
    const overBudgetMon: PokemonSet = {
      ...GARCHOMP,
      sps: { hp: 32, atk: 32, def: 10, spa: 0, spd: 0, spe: 0 }, // 74/66 SP
    };
    seedTeam([overBudgetMon]);
    vi.stubGlobal("fetch", mockFetch());

    const { AppShell } = await import("../../App");
    render(
      <AppStateProvider
        initialTab="evaluator"
        initialRegulationId="m-d"
        initialSnapshot={makeSnapshot()}
      >
        <AppShell />
      </AppStateProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("heatmap-cell-0-incineroar")).toBeTruthy();
    });

    fireEvent.click(screen.getByTestId("heatmap-cell-0-incineroar"));
    const dialog = screen.getByRole("dialog", { name: /Garchomp vs Incineroar Inline Calculator/i });

    const defInput = within(dialog).getByLabelText("Def SP") as HTMLInputElement;
    const applyBtn = within(dialog).getByRole("button", {
      name: "Apply SP to Team",
    }) as HTMLButtonElement;

    // Reduce from 74 -> 73 SP: dirty, but still illegal above 66 cap -> Apply MUST remain disabled
    fireEvent.change(defInput, { target: { value: "9" } });
    expect(within(dialog).getByTestId("drawer-sp-budget").textContent).toContain("73/66 SP");
    expect(within(dialog).getByTestId("drawer-sp-invalid-warning")).toBeTruthy();
    expect(applyBtn.disabled).toBe(true);

    // Reduce down to 66 SP -> warning clears and Apply becomes enabled
    fireEvent.change(defInput, { target: { value: "2" } });
    expect(within(dialog).getByTestId("drawer-sp-budget").textContent).toContain("66/66 SP");
    expect(within(dialog).queryByTestId("drawer-sp-invalid-warning")).toBeNull();
    expect(applyBtn.disabled).toBe(false);

    fireEvent.click(applyBtn);
    const stored = JSON.parse(localStorage.getItem(TEAMBUILDER_STORAGE_KEY)!) as {
      teams: Team[];
    };
    expect(stored.teams[0]!.pokemon[0]!.sps).toEqual({
      hp: 32,
      atk: 32,
      def: 2,
      spa: 0,
      spd: 0,
      spe: 0,
    });
  });

  it("opens Inline Calc Drawer on cell click, updates calcs live on SP tweak, and applies SP to Team", async () => {
    seedTeam([GARCHOMP]);
    const evalCalls: EvaluateRequest[] = [];
    vi.stubGlobal("fetch", mockFetch((req) => evalCalls.push(req)));

    const snapshot = makeSnapshot();
    const { AppShell } = await import("../../App");
    render(
      <AppStateProvider initialTab="evaluator" initialRegulationId="m-d" initialSnapshot={snapshot}>
        <AppShell />
      </AppStateProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("heatmap-cell-0-incineroar")).toBeTruthy();
    });

    // Open drawer for Garchomp vs Incineroar
    fireEvent.click(screen.getByTestId("heatmap-cell-0-incineroar"));
    const dialog = screen.getByRole("dialog", { name: /Garchomp vs Incineroar Inline Calculator/i });
    expect(dialog).toBeTruthy();

    const userMovesBefore = within(dialog).getByTestId("user-moves-breakdown").textContent!;
    expect(userMovesBefore).toContain("Earthquake");
    expect(userMovesBefore).toContain("16 rolls:");

    // Lower Atk SP from 32 to 0 -> damage percentage drops instantaneously
    const atkInput = within(dialog).getByLabelText("Atk SP") as HTMLInputElement;
    fireEvent.change(atkInput, { target: { value: "0" } });

    const userMovesAfter = within(dialog).getByTestId("user-moves-breakdown").textContent!;
    expect(userMovesAfter).not.toBe(userMovesBefore);

    // Increase HP SP using the freed budget (from 2 to 32)
    const hpInput = within(dialog).getByLabelText("HP SP") as HTMLInputElement;
    fireEvent.change(hpInput, { target: { value: "32" } });
    expect(within(dialog).getByTestId("drawer-sp-budget").textContent).toContain("64/66 SP");

    // Apply SP to Team persists to localStorage & re-evaluates automatically
    const applyBtn = within(dialog).getByRole("button", { name: "Apply SP to Team" });
    fireEvent.click(applyBtn);

    const stored = JSON.parse(localStorage.getItem(TEAMBUILDER_STORAGE_KEY)!) as {
      teams: Team[];
    };
    expect(stored.teams[0]!.pokemon[0]!.sps.atk).toBe(0);
    expect(stored.teams[0]!.pokemon[0]!.sps.hp).toBe(32);

    await waitFor(() => {
      expect(evalCalls.length).toBeGreaterThanOrEqual(2);
    });
    expect(evalCalls[evalCalls.length - 1]!.team.pokemon[0]!.sps.atk).toBe(0);
  });

  it("re-evaluates automatically when switching the active Meta Snapshot", async () => {
    seedTeam([GARCHOMP]);
    const evalCalls: EvaluateRequest[] = [];
    vi.stubGlobal("fetch", mockFetch((req) => evalCalls.push(req)));

    const { useAppState } = await import("../../state");
    const { AppShell } = await import("../../App");

    function SnapshotSwitcher() {
      const { setActiveSnapshot } = useAppState();
      return (
        <button
          type="button"
          onClick={() =>
            setActiveSnapshot(
              makeSnapshot("2027-02-01T00:00:00.000Z", "Updated LabMaus Snapshot"),
            )
          }
        >
          Switch Snapshot
        </button>
      );
    }

    render(
      <AppStateProvider
        initialTab="evaluator"
        initialRegulationId="m-d"
        initialSnapshot={makeSnapshot("2027-01-01T00:00:00.000Z", "Initial Snapshot")}
      >
        <SnapshotSwitcher />
        <AppShell />
      </AppStateProvider>,
    );

    await waitFor(() => {
      expect(evalCalls.length).toBe(1);
    });
    expect(evalCalls[0]!.threatModel.sourceSummary).toBe("Initial Snapshot");

    fireEvent.click(screen.getByRole("button", { name: "Switch Snapshot" }));

    await waitFor(() => {
      expect(evalCalls.length).toBe(2);
    });
    expect(evalCalls[1]!.threatModel.sourceSummary).toBe("Updated LabMaus Snapshot");
  });

  it("shows helpful empty states when no snapshot or no team is loaded", async () => {
    vi.stubGlobal("fetch", mockFetch());

    const { AppShell } = await import("../../App");
    render(
      <AppStateProvider initialTab="evaluator" initialRegulationId="m-d" initialSnapshot={null}>
        <AppShell />
      </AppStateProvider>,
    );

    expect(screen.getByText(/No Meta Snapshot loaded/i)).toBeTruthy();
    expect(screen.getByText(/has no Pokémon yet/i)).toBeTruthy();
  });

  it("renders Defensive Coverage Gaps suggestions sorted by coverage and usage, filters by gap type, and adds to team", async () => {
    seedTeam([GARCHOMP, DRAGONITE, SALAMENCE]);
    vi.stubGlobal("fetch", mockFetch());

    const baseSnapshot = makeSnapshot();
    const gholdengoThreat: MetaThreat = {
      pokemon: {
        species: "Gholdengo",
        speciesId: "gholdengo",
        dexNum: 1000,
        item: "Life Orb",
        ability: "Good as Gold",
        level: 50,
        nature: "Modest",
        sps: { hp: 2, atk: 0, def: 0, spa: 32, spd: 0, spe: 32 },
        moves: ["Make It Rain", "Shadow Ball", "Nasty Plot", "Protect"],
        isMega: false,
        types: ["Steel", "Ghost"],
      },
      teamsUsedOn: 11,
      usagePercent: 42.5,
      itemDistribution: { "Life Orb": 60 },
      abilityDistribution: { "Good as Gold": 100 },
      moveDistribution: { "Make It Rain": 99 },
      teammates: {},
      commonSpreads: [],
    };
    const amoongussThreat: MetaThreat = {
      pokemon: {
        species: "Amoonguss",
        speciesId: "amoonguss",
        dexNum: 591,
        item: "Rocky Helmet",
        ability: "Regenerator",
        level: 50,
        nature: "Calm",
        sps: { hp: 32, atk: 0, def: 18, spa: 0, spd: 16, spe: 0 },
        moves: ["Spore", "Rage Powder", "Pollen Puff", "Protect"],
        isMega: false,
        types: ["Grass", "Poison"],
      },
      teamsUsedOn: 9,
      usagePercent: 31.0,
      itemDistribution: { "Rocky Helmet": 70 },
      abilityDistribution: { Regenerator: 100 },
      moveDistribution: { Spore: 99 },
      teammates: {},
      commonSpreads: [],
    };
    baseSnapshot.threatModel.threats.push(gholdengoThreat, amoongussThreat);

    const { AppShell } = await import("../../App");
    render(
      <AppStateProvider
        initialTab="evaluator"
        initialRegulationId="m-d"
        initialSnapshot={baseSnapshot}
      >
        <AppShell />
      </AppStateProvider>,
    );

    const defGapsCard = await screen.findByLabelText("Defensive Coverage Gaps");
    expect(within(defGapsCard).getByTestId("def-gap-pill-fairy")).toBeTruthy();

    // Sorted by meta usage: Gholdengo (42.5%) before Amoonguss (31.0%); Incineroar/Flutter don't resist Fairy
    const gholdengoCard = within(defGapsCard).getByTestId("def-gap-suggestion-gholdengo");
    const amoongussCard = within(defGapsCard).getByTestId("def-gap-suggestion-amoonguss");
    expect(within(defGapsCard).queryByTestId("def-gap-suggestion-incineroar")).toBeNull();
    expect(gholdengoCard.textContent).toContain("42.5%");
    expect(gholdengoCard.textContent).toContain("½× Fairy");
    expect(amoongussCard.textContent).toContain("31.0%");

    expect(
      gholdengoCard.compareDocumentPosition(amoongussCard) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // Add Gholdengo to team via suggestion button -> persisted to localStorage and removed from suggestions
    fireEvent.click(within(gholdengoCard).getByRole("button", { name: "Add Gholdengo to team" }));
    const stored = JSON.parse(localStorage.getItem(TEAMBUILDER_STORAGE_KEY)!) as {
      teams: Team[];
    };
    expect(stored.teams[0]!.pokemon.map((p) => p.speciesId)).toContain("gholdengo");

    await waitFor(() => {
      const refreshedCard = screen.getByLabelText("Defensive Coverage Gaps");
      expect(within(refreshedCard).queryByTestId("def-gap-suggestion-gholdengo")).toBeNull();
      expect(within(refreshedCard).getByTestId("def-gap-suggestion-amoonguss")).toBeTruthy();
    });
  });
});
