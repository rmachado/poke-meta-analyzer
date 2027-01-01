import {
  CHAMPIONS_LEVEL,
  CounterMatrixSchema,
  TeamEvaluationSchema,
  ThreatModelSchema,
  deriveIsMega,
  getSpecies,
  renderEvaluationMarkdown,
  type NatureName,
  type PokemonSet,
  type StatLine,
  type Team,
  type ThreatModel,
} from "@poke-meta-analyzer/shared";
import { describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { MemoryCacheStore } from "../providers/cache.js";
import { SMOGON_STATS_BASE, type SmogonChaosFile } from "../providers/smogon.js";

function makeSet(
  speciesName: string,
  overrides: Partial<PokemonSet> & { sps?: StatLine; nature?: NatureName | "" } = {},
): PokemonSet {
  const resolved = getSpecies(speciesName, "m-d")!;
  const item = overrides.item ?? "";
  return {
    species: resolved.name,
    speciesId: resolved.id,
    dexNum: resolved.num,
    item,
    ability: overrides.ability ?? (resolved.abilities[0] ?? ""),
    level: CHAMPIONS_LEVEL,
    nature: overrides.nature ?? "Adamant",
    sps: overrides.sps ?? { hp: 32, atk: 32, def: 0, spa: 0, spd: 2, spe: 0 },
    moves: overrides.moves ?? ["Protect", "Tackle"],
    isMega: deriveIsMega(resolved.name, item),
    types: [...resolved.types],
  };
}

function makeIceWeakTeam(): Team {
  return {
    id: "ice-weak",
    name: "Ice Weak Team",
    regulationId: "m-d",
    pokemon: [
      makeSet("Garchomp", {
        item: "Life Orb",
        ability: "Rough Skin",
        nature: "Jolly",
        sps: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 },
        moves: ["Earthquake", "Dragon Claw", "Rock Slide", "Protect"],
      }),
      makeSet("Dragonite", {
        item: "Choice Band",
        ability: "Multiscale",
        nature: "Adamant",
        sps: { hp: 32, atk: 32, def: 0, spa: 0, spd: 2, spe: 0 },
        moves: ["Extreme Speed", "Dragon Claw", "Earthquake", "Stomping Tantrum"],
      }),
      makeSet("Salamence", {
        item: "Focus Sash",
        ability: "Intimidate",
        nature: "Timid",
        sps: { hp: 2, atk: 0, def: 0, spa: 32, spd: 0, spe: 32 },
        moves: ["Draco Meteor", "Hurricane", "Tailwind", "Protect"],
      }),
      makeSet("Rillaboom", {
        item: "Assault Vest",
        ability: "Grassy Surge",
        nature: "Adamant",
        sps: { hp: 32, atk: 32, def: 0, spa: 0, spd: 2, spe: 0 },
        moves: ["Fake Out", "Wood Hammer", "Grassy Glide", "U-turn"],
      }),
      makeSet("Gliscor", {
        item: "Toxic Orb",
        ability: "Poison Heal",
        nature: "Jolly",
        sps: { hp: 32, atk: 0, def: 0, spa: 0, spd: 2, spe: 32 },
        moves: ["Earthquake", "Knock Off", "Substitute", "Protect"],
      }),
      makeSet("Hippowdon", {
        item: "Sitrus Berry",
        ability: "Sand Stream",
        nature: "Impish",
        sps: { hp: 32, atk: 0, def: 32, spa: 0, spd: 2, spe: 0 },
        moves: ["Earthquake", "Yawn", "Slack Off", "Protect"],
      }),
    ],
  };
}

function makeIceThreatModel(): ThreatModel {
  return {
    regulationId: "m-d",
    sourceSummary: "Ice Meta Fixture",
    totalTeams: 10,
    threats: [
      {
        pokemon: makeSet("Ninetales-Alola", {
          item: "Light Clay",
          ability: "Snow Warning",
          nature: "Timid",
          sps: { hp: 2, atk: 0, def: 0, spa: 32, spd: 0, spe: 32 },
          moves: ["Blizzard", "Moonblast", "Aurora Veil", "Protect"],
        }),
        teamsUsedOn: 6,
        usagePercent: 60,
        itemDistribution: { "Light Clay": 100 },
        abilityDistribution: { "Snow Warning": 100 },
        moveDistribution: { Blizzard: 100 },
        teammates: {},
        commonSpreads: [],
      },
      {
        pokemon: makeSet("Baxcalibur", {
          item: "Loaded Dice",
          ability: "Thermal Exchange",
          nature: "Adamant",
          sps: { hp: 20, atk: 32, def: 0, spa: 0, spd: 0, spe: 14 },
          moves: ["Icicle Spear", "Glaive Rush", "Ice Shard", "Protect"],
        }),
        teamsUsedOn: 4,
        usagePercent: 40,
        itemDistribution: { "Loaded Dice": 100 },
        abilityDistribution: { "Thermal Exchange": 100 },
        moveDistribution: { "Icicle Spear": 100 },
        teammates: {},
        commonSpreads: [],
      },
    ],
    cores: [],
    archetypes: [],
    speedLadder: [],
    generatedAt: "2026-12-31T00:00:00.000Z",
  };
}

describe("POST /api/analyze & POST /api/evaluate", () => {
  it("POST /api/analyze returns threatModel and counterMatrix from inline teams", async () => {
    const app = createApp();
    const res = await app.request("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        regulationId: "m-d",
        topThreats: 2,
        topCountersPerThreat: 5,
        teams: [
          {
            id: "t1",
            name: "Sample 1",
            regulationId: "m-d",
            pokemon: [
              makeSet("Garchomp", {
                item: "Life Orb",
                ability: "Rough Skin",
                nature: "Jolly",
                sps: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 },
                moves: ["Earthquake", "Dragon Claw", "Rock Slide", "Protect"],
              }),
              makeSet("Baxcalibur", {
                item: "Loaded Dice",
                ability: "Thermal Exchange",
                nature: "Adamant",
                sps: { hp: 20, atk: 32, def: 0, spa: 0, spd: 0, spe: 14 },
                moves: ["Icicle Spear", "Glaive Rush", "Ice Shard", "Protect"],
              }),
            ],
          },
        ],
      }),
    });

    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      regulationId: string;
      threatModel: unknown;
      counterMatrix: unknown;
    };
    expect(data.regulationId).toBe("m-d");
    const threatModel = ThreatModelSchema.parse(data.threatModel);
    const counterMatrix = CounterMatrixSchema.parse(data.counterMatrix);
    expect(threatModel.threats).toHaveLength(2);
    expect(counterMatrix.regulationId).toBe("m-d");
    expect(counterMatrix.threats).toHaveLength(2);
    expect(counterMatrix.threats[0]!.counters.length).toBeGreaterThan(0);
    expect(counterMatrix.threats[0]!.counters.length).toBeLessThanOrEqual(5);
  });

  it("POST /api/analyze supports mocked Smogon usage provider offline", async () => {
    const chaosFixture: SmogonChaosFile = {
      info: { metagame: "gen9championsvgc2026regmd", cutoff: 1760, "number of battles": 1000 },
      data: {
        Garchomp: {
          usage: 0.45,
          "Raw count": 900,
          Abilities: { "Rough Skin": 800 },
          Items: { "Life Orb": 600 },
          Moves: { earthquake: 850, dragonclaw: 700, rockslide: 600, protect: 880 },
          Spreads: { "Jolly:2/32/0/0/0/32": 500 },
          Teammates: { "Ninetales-Alola": 300 },
        },
        "Ninetales-Alola": {
          usage: 0.3,
          "Raw count": 600,
          Abilities: { "Snow Warning": 600 },
          Items: { "Light Clay": 550 },
          Moves: { blizzard: 590, moonblast: 500, auroraveil: 570, protect: 550 },
          Spreads: { "Timid:2/0/0/32/0/32": 400 },
          Teammates: { Garchomp: 300 },
        },
      },
    };

    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url === `${SMOGON_STATS_BASE}/`) {
        return new Response('<a href="2026-11/">2026-11/</a>', { status: 200 });
      }
      if (url.includes("/chaos/gen9championsvgc2026regmd-1760.json")) {
        return new Response(JSON.stringify(chaosFixture), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("Not found", { status: 404 });
    };

    const app = createApp(undefined, {
      providerDeps: { fetchImpl: mockFetch, cache: new MemoryCacheStore() },
    });

    const res = await app.request("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        provider: "smogon",
        regulationId: "m-d",
        eloCutoff: 1760,
        topThreats: 2,
        topCountersPerThreat: 4,
      }),
    });

    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      regulationId: string;
      threatModel: { threats: Array<{ pokemon: { species: string } }> };
      counterMatrix: { threats: Array<{ threatSpecies: string; counters: Array<{ isFromUsage: boolean }> }> };
    };
    expect(data.regulationId).toBe("m-d");
    expect(data.threatModel.threats.map((t) => t.pokemon.species)).toEqual([
      "Garchomp",
      "Ninetales-Alola",
    ]);
    expect(data.counterMatrix.threats).toHaveLength(2);
  });

  it("POST /api/analyze rejects disallowed paste URLs (SSRF guard)", async () => {
    const app = createApp();
    const res = await app.request("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        regulationId: "m-d",
        teamUrls: ["http://127.0.0.1:8080/secret"],
      }),
    });

    expect(res.status).toBe(400);
  });

  it("POST /api/evaluate returns 6xN matchup cells, Ice red flag, validation, and safe markdown", async () => {
    const app = createApp();
    const res = await app.request("/api/evaluate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        regulationId: "m-d",
        team: makeIceWeakTeam(),
        threatModel: makeIceThreatModel(),
        suggestedLeads: [["Garchomp"]],
        pilotNotes: "Play around Blizzard.",
      }),
    });

    expect(res.status).toBe(200);
    const data = (await res.json()) as Record<string, unknown> & { markdown: string };
    expect(typeof data.markdown).toBe("string");
    expect(data.markdown).toContain("EVs: 2 HP / 32 Atk / 32 Spe");
    expect(data.markdown).toContain("- Garchomp");
    expect(data.markdown).not.toContain("undefined");
    expect(data.markdown).toContain("Play around Blizzard.");

    const evaluation = TeamEvaluationSchema.parse(data);
    expect(evaluation.matchupMatrix.cells).toHaveLength(6);
    expect(evaluation.matchupMatrix.cells[0]).toHaveLength(2);
    expect(evaluation.defensiveProfile.redFlags.some((f) => f.type === "Ice")).toBe(true);
    expect(evaluation.validation.regulationId).toBe("m-d");
  });

  it("POST /api/analyze returns 422 for unsupported regulation m-a", async () => {
    const app = createApp();
    const res = await app.request("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        regulationId: "m-a",
        teams: [
          {
            id: "t1",
            name: "Sample 1",
            regulationId: "m-a",
            pokemon: [makeSet("Garchomp", { moves: ["Earthquake", "Protect"] })],
          },
        ],
      }),
    });

    // m-a lacks bundled Champions mod data in @pkmn/mods@0.11.3
    expect(res.status).toBe(422);
  });

  it("POST /api/analyze supports LabMaus M-D via per-request Worker env token and surfaces typed errors", async () => {
    const testToken = "test-labmaus-token-placeholder";
    const pasteFixture = `Garchomp @ Life Orb
Ability: Rough Skin
Level: 50
EVs: 2 HP / 32 Atk / 32 Spe
Jolly Nature
- Earthquake
- Dragon Claw
- Rock Slide
- Protect

Incineroar @ Sitrus Berry
Ability: Intimidate
Level: 50
EVs: 32 HP / 2 Atk / 16 Def / 16 SpD
Careful Nature
- Fake Out
- Flare Blitz
- Knock Off
- Protect

Rillaboom @ Assault Vest
Ability: Grassy Surge
Level: 50
EVs: 32 HP / 32 Atk / 2 SpD
Adamant Nature
- Fake Out
- Wood Hammer
- Grassy Glide
- U-turn

Kingambit @ Black Glasses
Ability: Defiant
Level: 50
EVs: 32 HP / 32 Atk / 2 SpD
Adamant Nature
- Kowtow Cleave
- Sucker Punch
- Iron Head
- Protect`;

    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.startsWith("https://labmaus.net/api/all_vgc_regulations")) {
        expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${testToken}`);
        return new Response(JSON.stringify(["Regulation Set M-C", "Regulation Set M-D"]), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.startsWith("https://labmaus.net/api/top_teams")) {
        expect(new URL(url).searchParams.get("regulation")).toBe("Regulation Set M-D");
        expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${testToken}`);
        return new Response(
          JSON.stringify([
            {
              composition: 6,
              teams: [
                {
                  score: 100,
                  teams: [
                    {
                      team_url: "https://pokepast.es/md-team-1",
                      name: "M-D Top Team",
                      record: "8-0",
                      placement: 1,
                      score: 100,
                    },
                  ],
                },
              ],
            },
          ]),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      expect(new Headers(init?.headers).get("authorization")).toBeNull();
      return new Response(pasteFixture, { status: 200 });
    };

    const app = createApp(undefined, {
      providerDeps: { fetchImpl: mockFetch, cache: new MemoryCacheStore() },
    });

    // Missing token -> 503 PROVIDER_AUTH_REQUIRED
    const missingRes = await app.request("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider: "labmaus", regulationId: "m-d", topThreats: 2 }),
    });
    expect(missingRes.status).toBe(503);
    expect((await missingRes.json()) as { code?: string }).toMatchObject({
      code: "PROVIDER_AUTH_REQUIRED",
    });

    // Per-request Worker env binding -> 200 with regulation-correct LabMaus data
    const okRes = await app.request(
      "/api/analyze",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: "labmaus", regulationId: "m-d", topThreats: 2 }),
      },
      { LABMAUS_API_TOKEN: testToken },
    );
    expect(okRes.status).toBe(200);
    const okBody = (await okRes.json()) as {
      regulationId: string;
      threatModel: { sourceSummary: string; threats: unknown[] };
    };
    expect(okBody.regulationId).toBe("m-d");
    expect(okBody.threatModel.sourceSummary).toContain("labmaus");
    expect(okBody.threatModel.threats.length).toBeGreaterThan(0);

    // Unsupported regulation (nonempty top_teams while catalog lacks M-D) -> 404 DATA_UNAVAILABLE
    const unsupportedApp = createApp(
      { LABMAUS_API_TOKEN: testToken },
      {
        providerDeps: {
          cache: new MemoryCacheStore(),
          fetchImpl: async (input) => {
            const url = new URL(String(input));
            if (url.pathname === "/api/top_teams") {
              return new Response(
                JSON.stringify([
                  {
                    composition: 6,
                    teams: [
                      {
                        score: 100,
                        teams: [{ team_url: "https://pokepast.es/wrong-reg", name: "Wrong Reg" }],
                      },
                    ],
                  },
                ]),
                { status: 200, headers: { "Content-Type": "application/json" } },
              );
            }
            return new Response(JSON.stringify(["Regulation Set M-C"]), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            });
          },
        },
      },
    );
    const unsupportedRes = await unsupportedApp.request("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider: "labmaus", regulationId: "m-d" }),
    });
    expect(unsupportedRes.status).toBe(404);
    expect((await unsupportedRes.json()) as { code?: string }).toMatchObject({
      code: "DATA_UNAVAILABLE",
    });

    // Changed response shape -> 502 UPSTREAM_CONTRACT_ERROR
    const driftApp = createApp(
      { LABMAUS_API_TOKEN: testToken },
      {
        providerDeps: {
          cache: new MemoryCacheStore(),
          fetchImpl: async (input) => {
            const url = new URL(String(input));
            if (url.pathname === "/api/all_vgc_regulations") {
              return new Response(JSON.stringify(["Regulation Set M-D"]), {
                status: 200,
                headers: { "Content-Type": "application/json" },
              });
            }
            return new Response(JSON.stringify({ items: [] }), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            });
          },
        },
      },
    );
    const driftRes = await driftApp.request("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider: "labmaus", regulationId: "m-d" }),
    });
    expect(driftRes.status).toBe(502);
    expect((await driftRes.json()) as { code?: string }).toMatchObject({
      code: "UPSTREAM_CONTRACT_ERROR",
    });
  });

  it("POST /api/analyze defaults to auto (Smogon -> Pikalytics fallback) when Reg M-D chaos is unpublished", async () => {
    const requestedUrls: string[] = [];
    const topSpeciesRows = Array.from({ length: 50 }, (_, idx) => {
      const seeded = ["Garchomp", "Rillaboom", "Incineroar"];
      const name = seeded[idx] ?? `TestMon${idx + 1}`;
      return `| ${idx + 1} | **${name}** | N/A% | 50.00% | 10-10-0 | [View](x) | [AI](y) |`;
    }).join("\n");
    const pikalyticsIndex = `
## Best 50 Pokemon by Usage

| Rank | Pokemon | Usage % | Win Rate | Record | Web Page | AI Data |
|------|---------|---------|----------|--------|----------|----------|
${topSpeciesRows}
`;
    const pikalyticsMonMd = (name: string, usage: number, ability: string, item: string, moves: string[], mate: string) => `
# ${name}
| **Usage** | ${usage}% |
Top on ladder: Adamant nature (80%), 32 HP / 32 Atk / 2 Spe SP spread (12%)
## Common Abilities
- **${ability}**: 100%
## Common Items
- **${item}**: 70%
## Common Moves
${moves.map((m) => `- **${m}**: 90%`).join("\n")}
## Common Teammates
- **${mate}**: 45%
`;

    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url === `${SMOGON_STATS_BASE}/`) {
        return new Response('<a href="2026-11/">2026-11/</a><a href="2026-10/">2026-10/</a><a href="2026-09/">2026-09/</a>', {
          status: 200,
        });
      }
      // Reg M-C exists, but M-D is unpublished — M-C must NEVER be substituted!
      if (url.includes("gen9championsvgc2026regmc-1630.json")) {
        return new Response(
          JSON.stringify({
            info: { metagame: "gen9championsvgc2026regmc", cutoff: 1630, "number of battles": 10000 },
            data: { Garchomp: { usage: 0.99, "Raw count": 100, Abilities: { "Rough Skin": 100 }, Items: { "Life Orb": 100 }, Moves: { Earthquake: 100 }, Spreads: { "Jolly:2/32/0/0/0/32": 100 } } },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("smogon.com/stats/")) {
        return new Response("not found", { status: 404 });
      }
      if (url.endsWith("/ai/pokedex/gen9championsvgc2026regmd")) {
        return new Response(pikalyticsIndex, {
          status: 200,
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        });
      }
      if (url.endsWith("/Garchomp")) {
        return new Response(
          pikalyticsMonMd("Garchomp", 40, "Rough Skin", "Life Orb", ["Earthquake", "Dragon Claw", "Rock Slide", "Protect"], "Incineroar"),
          { status: 200, headers: { "Content-Type": "text/plain; charset=utf-8" } },
        );
      }
      if (url.endsWith("/Incineroar")) {
        return new Response(
          pikalyticsMonMd("Incineroar", 35, "Intimidate", "Sitrus Berry", ["Fake Out", "Flare Blitz", "Parting Shot", "Protect"], "Garchomp"),
          { status: 200, headers: { "Content-Type": "text/plain; charset=utf-8" } },
        );
      }
      if (url.endsWith("/Rillaboom")) {
        return new Response(
          pikalyticsMonMd("Rillaboom", 30, "Grassy Surge", "Assault Vest", ["Fake Out", "Grassy Glide", "Wood Hammer", "U-turn"], "Incineroar"),
          { status: 200, headers: { "Content-Type": "text/plain; charset=utf-8" } },
        );
      }
      return new Response("not found", { status: 404 });
    };

    const app = createApp(undefined, {
      providerDeps: { fetchImpl: mockFetch, cache: new MemoryCacheStore() },
    });

    // Omitted provider -> auto fallback to Pikalytics for M-D
    const autoRes = await app.request("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        regulationId: "m-d",
        topThreats: 2,
        topCountersPerThreat: 3,
      }),
    });
    expect(autoRes.status).toBe(200);
    const autoBody = (await autoRes.json()) as {
      regulationId: string;
      threatModel: unknown;
      counterMatrix: unknown;
    };
    expect(autoBody.regulationId).toBe("m-d");
    const threatModel = ThreatModelSchema.parse(autoBody.threatModel);
    const counterMatrix = CounterMatrixSchema.parse(autoBody.counterMatrix);
    expect(threatModel.threats.length).toBeGreaterThan(0);
    expect(counterMatrix.threats.length).toBeGreaterThan(0);
    expect(threatModel.source).toMatchObject({
      provider: "pikalytics",
      dataKind: "ladder-usage",
      requestedProvider: "auto",
      requestedRegulationId: "m-d",
      actualRegulationId: "m-d",
      formatId: "gen9championsvgc2026regmd",
      isFallback: true,
    });
    expect(threatModel.source?.fallbackReason).toBeTruthy();
    expect(threatModel.sourceSummary).toContain("Pikalytics");
    expect(threatModel.sourceSummary).toContain("fallback");
    expect(threatModel.sourceSummary).not.toContain("Smogon Usage Stats");
    expect(threatModel.archetypes.length).toBeGreaterThan(0);
    for (const arch of threatModel.archetypes) {
      expect(arch.sampleTeam.sourceProvider).toBe("pikalytics");
      expect(arch.sampleTeam.name).toMatch(/^Pikalytics Meta #\d+/);
    }

    // Never probed Reg M-C chaos
    expect(requestedUrls.some((u) => u.includes("regmc"))).toBe(false);
    // Bounded Pikalytics species fetch count (default topThreats=2 -> clamped to 25) and total subrequests <= 50
    const pikalyticsSpeciesFetches = requestedUrls.filter((u) =>
      u.includes("/ai/pokedex/gen9championsvgc2026regmd/"),
    );
    expect(pikalyticsSpeciesFetches).toHaveLength(25);
    expect(requestedUrls.length).toBeLessThanOrEqual(50);

    // Truthful sourceSummary flows into renderEvaluationMarkdown()
    const evalRes = await app.request("/api/evaluate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        regulationId: "m-d",
        team: makeIceWeakTeam(),
        threatModel,
      }),
    });
    expect(evalRes.status).toBe(200);
    const evalBody = (await evalRes.json()) as { markdown: string };
    expect(evalBody.markdown).toContain(`**Source:** ${threatModel.sourceSummary}`);

    // Explicit provider: "auto" also works and hits Smogon negative cache (no re-fired 404 probes)
    const smogonCallsBefore = requestedUrls.filter((u) => u.includes("smogon.com/stats/")).length;
    const explicitAutoRes = await app.request("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider: "auto", regulationId: "m-d", topThreats: 2 }),
    });
    expect(explicitAutoRes.status).toBe(200);
    const smogonCallsAfter = requestedUrls.filter((u) => u.includes("smogon.com/stats/")).length;
    expect(smogonCallsAfter).toBe(smogonCallsBefore);

    // Explicit provider: "smogon" NEVER substitutes Pikalytics -> 404 DATA_UNAVAILABLE
    const pikalyticsCallsBefore = requestedUrls.filter((u) => u.includes("pikalytics.com")).length;
    const explicitSmogonRes = await app.request("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider: "smogon", regulationId: "m-d", topThreats: 2 }),
    });
    expect(explicitSmogonRes.status).toBe(404);
    expect((await explicitSmogonRes.json()) as { code?: string }).toMatchObject({
      code: "DATA_UNAVAILABLE",
    });
    expect(requestedUrls.filter((u) => u.includes("pikalytics.com")).length).toBe(
      pikalyticsCallsBefore,
    );

    // Explicit provider: "pikalytics" sets isFallback: false and truthful Pikalytics labels
    const explicitPikRes = await app.request("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider: "pikalytics", regulationId: "m-d", topThreats: 2 }),
    });
    expect(explicitPikRes.status).toBe(200);
    const explicitPikModel = ThreatModelSchema.parse(
      ((await explicitPikRes.json()) as { threatModel: unknown }).threatModel,
    );
    expect(explicitPikModel.source).toMatchObject({
      provider: "pikalytics",
      dataKind: "ladder-usage",
      requestedProvider: "pikalytics",
      actualRegulationId: "m-d",
      isFallback: false,
    });
    expect(explicitPikModel.sourceSummary).toBe("Pikalytics Usage Stats (Regulation M-D)");
    expect(explicitPikModel.archetypes[0]?.sampleTeam.sourceProvider).toBe("pikalytics");

    // Verify helper still handles threat models with source metadata directly
    expect(renderEvaluationMarkdown(TeamEvaluationSchema.parse(evalBody), { threatModel })).toContain(
      threatModel.sourceSummary,
    );
  });

  it("POST /api/analyze auto prefers published Smogon chaos stats and preserves exact provenance across warm cache hits", async () => {
    const chaosFixture: SmogonChaosFile = {
      info: { metagame: "gen9championsvgc2026regmd", cutoff: 1630, "number of battles": 12500 },
      data: {
        Garchomp: {
          usage: 0.45,
          "Raw count": 900,
          Abilities: { "Rough Skin": 800 },
          Items: { "Life Orb": 600 },
          Moves: { earthquake: 850, dragonclaw: 700, rockslide: 600, protect: 880 },
          Spreads: { "Jolly:2/32/0/0/0/32": 500 },
          Teammates: { Incineroar: 300 },
        },
        Incineroar: {
          usage: 0.35,
          "Raw count": 700,
          Abilities: { Intimidate: 700 },
          Items: { "Sitrus Berry": 600 },
          Moves: { fakeout: 680, flareblitz: 600, partingshot: 590, protect: 500 },
          Spreads: { "Careful:32/2/16/0/16/0": 500 },
          Teammates: { Garchomp: 300 },
        },
      },
    };
    let fetchCount = 0;
    const mockFetch: typeof fetch = async (input) => {
      fetchCount++;
      const url = String(input);
      if (url === `${SMOGON_STATS_BASE}/`) {
        return new Response('<a href="2026-12/">2026-12/</a>', { status: 200 });
      }
      if (url.includes("/2026-12/chaos/gen9championsvgc2026regmd-1630.json")) {
        return new Response(JSON.stringify(chaosFixture), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    };

    const app = createApp(undefined, {
      providerDeps: { fetchImpl: mockFetch, cache: new MemoryCacheStore() },
    });

    const firstRes = await app.request("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ regulationId: "m-d", topThreats: 2 }),
    });
    expect(firstRes.status).toBe(200);
    const firstModel = ThreatModelSchema.parse(
      ((await firstRes.json()) as { threatModel: unknown }).threatModel,
    );
    expect(firstModel.source).toEqual({
      provider: "smogon",
      dataKind: "ladder-usage",
      requestedProvider: "auto",
      requestedRegulationId: "m-d",
      actualRegulationId: "m-d",
      formatId: "gen9championsvgc2026regmd",
      month: "2026-12",
      requestedEloCutoff: 1630,
      actualEloCutoff: 1630,
      battles: 12500,
      isFallback: false,
    });
    expect(firstModel.sourceSummary).toBe(
      "Smogon Usage Stats (Regulation M-D, 2026-12, 1630+, 12,500 battles)",
    );
    expect(fetchCount).toBe(2);

    // Warm cache hit returns identical provenance metadata with zero extra fetches
    const secondRes = await app.request("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider: "auto", regulationId: "m-d", topThreats: 2 }),
    });
    expect(secondRes.status).toBe(200);
    const secondModel = ThreatModelSchema.parse(
      ((await secondRes.json()) as { threatModel: unknown }).threatModel,
    );
    expect(secondModel.source).toEqual(firstModel.source);
    expect(secondModel.sourceSummary).toBe(firstModel.sourceSummary);
    expect(fetchCount).toBe(2);
  });

  it("POST /api/analyze maps Pikalytics Cloudflare challenge HTML to 502 UPSTREAM_ERROR during auto fallback", async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url === `${SMOGON_STATS_BASE}/`) {
        return new Response('<a href="2026-11/">2026-11/</a>', { status: 200 });
      }
      if (url.includes("smogon.com/stats/")) {
        return new Response("not found", { status: 404 });
      }
      return new Response(
        '<!DOCTYPE html><html><head><title>Just a moment...</title></head><body>_cf_chl_opt</body></html>',
        { status: 403, headers: { "Content-Type": "text/html; charset=utf-8" } },
      );
    };

    const app = createApp(undefined, {
      providerDeps: { fetchImpl: mockFetch, cache: new MemoryCacheStore() },
    });

    const res = await app.request("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ regulationId: "m-d" }),
    });
    expect(res.status).toBe(502);
    const body = (await res.json()) as { code?: string; error?: string };
    expect(body.code).toBe("UPSTREAM_ERROR");
    expect(body.error).toMatch(/Cloudflare challenge/i);
  });

  it("POST /api/analyze rejects mismatched Pikalytics format during auto fallback instead of substituting older regulation", async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url === `${SMOGON_STATS_BASE}/`) {
        return new Response('<a href="2026-11/">2026-11/</a>', { status: 200 });
      }
      if (url.includes("smogon.com/stats/")) {
        return new Response("not found", { status: 404 });
      }
      if (url.endsWith("/ai/pokedex/gen9championsvgc2026regmd")) {
        return new Response(
          `## Best 50 Pokemon by Usage\n| Rank | Pokemon |\n| --- | --- |\n| 1 | **Garchomp** |\n`,
          { status: 200, headers: { "Content-Type": "text/plain; charset=utf-8" } },
        );
      }
      // Stale Reg M-B body served at the Reg M-D URL
      return new Response(
        `# Garchomp\n| Property | Value |\n| --- | --- |\n| **Format** | gen9championsvgc2026regmb |\n| **Usage** | 41% |\n## Common Moves\n- **Earthquake**: 90%\n`,
        { status: 200, headers: { "Content-Type": "text/plain; charset=utf-8" } },
      );
    };

    const app = createApp(undefined, {
      providerDeps: { fetchImpl: mockFetch, cache: new MemoryCacheStore() },
    });

    const res = await app.request("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ regulationId: "m-d" }),
    });
    expect(res.status).toBe(502);
    const body = (await res.json()) as { code?: string; error?: string };
    expect(body.code).toBe("UPSTREAM_CONTRACT_ERROR");
    expect(body.error).toContain("gen9championsvgc2026regmb");
    expect(body.error).toContain("gen9championsvgc2026regmd");
  });

  it("POST /api/analyze fails with 502 instead of returning an empty M-D threat model when Pikalytics index is unparseable or species fail", async () => {
    const smogon404 = (url: string): Response | null => {
      if (url === `${SMOGON_STATS_BASE}/`) {
        return new Response('<a href="2026-11/">2026-11/</a>', { status: 200 });
      }
      if (url.includes("smogon.com/stats/")) {
        return new Response("not found", { status: 404 });
      }
      return null;
    };

    const unparseableApp = createApp(undefined, {
      providerDeps: {
        cache: new MemoryCacheStore(),
        fetchImpl: async (input) => {
          const url = String(input);
          return (
            smogon404(url) ??
            new Response("# Unrecognized index\n", {
              status: 200,
              headers: { "Content-Type": "text/plain; charset=utf-8" },
            })
          );
        },
      },
    });
    const unparseableRes = await unparseableApp.request("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ regulationId: "m-d" }),
    });
    expect(unparseableRes.status).toBe(502);
    expect((await unparseableRes.json()) as { code?: string }).toMatchObject({
      code: "UPSTREAM_CONTRACT_ERROR",
    });

    const speciesFailApp = createApp(undefined, {
      providerDeps: {
        cache: new MemoryCacheStore(),
        fetchImpl: async (input) => {
          const url = String(input);
          const sm = smogon404(url);
          if (sm) return sm;
          if (url.endsWith("/ai/pokedex/gen9championsvgc2026regmd")) {
            return new Response(
              `## Best 50 Pokemon by Usage\n| Rank | Pokemon |\n| --- | --- |\n| 1 | **Garchomp** |\n`,
              { status: 200, headers: { "Content-Type": "text/plain; charset=utf-8" } },
            );
          }
          return new Response("upstream failure", { status: 500 });
        },
      },
    });
    const speciesFailRes = await speciesFailApp.request("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ regulationId: "m-d" }),
    });
    expect(speciesFailRes.status).toBe(502);
    expect((await speciesFailRes.json()) as { code?: string }).toMatchObject({
      code: "UPSTREAM_ERROR",
    });

    const all404App = createApp(undefined, {
      providerDeps: {
        cache: new MemoryCacheStore(),
        fetchImpl: async (input) => {
          const url = String(input);
          const sm = smogon404(url);
          if (sm) return sm;
          if (url.endsWith("/ai/pokedex/gen9championsvgc2026regmd")) {
            return new Response(
              `## Best 50 Pokemon by Usage\n| Rank | Pokemon |\n| --- | --- |\n| 1 | **Garchomp** |\n`,
              { status: 200, headers: { "Content-Type": "text/plain; charset=utf-8" } },
            );
          }
          return new Response("not found", { status: 404 });
        },
      },
    });
    const all404Res = await all404App.request("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ regulationId: "m-d" }),
    });
    expect(all404Res.status).toBe(502);
    expect((await all404Res.json()) as { code?: string }).toMatchObject({
      code: "UPSTREAM_ERROR",
    });
  });

  it("POST /api/analyze in team/paste mode populates field-derived usage metadata and counter filter coverage", async () => {
    const app = createApp();
    const team = makeIceWeakTeam();
    const res = await app.request("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        regulationId: "m-d",
        topThreats: 2,
        topCountersPerThreat: 10,
        ensureCounterFilterCoverage: true,
        teams: [team],
      }),
    });

    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      counterMatrix: {
        threats: Array<{
          threatSpeciesId: string;
          counters: Array<{
            pokemon: { speciesId: string };
            isFromUsage: boolean;
            usagePercent: number;
          }>;
        }>;
      };
    };

    const firstThreatCounters = data.counterMatrix.threats[0]?.counters ?? [];
    const fieldDerivedCounters = firstThreatCounters.filter(
      (c) => c.isFromUsage && c.usagePercent > 0,
    );
    expect(fieldDerivedCounters.length).toBeGreaterThan(0);
    // Species present on the analyzed team (e.g. Rillaboom / Dragonite) retain 100% usage even outside topThreats=2
    expect(
      fieldDerivedCounters.some((c) => c.pokemon.speciesId === "rillaboom" && c.usagePercent === 100),
    ).toBe(true);
  });
});
