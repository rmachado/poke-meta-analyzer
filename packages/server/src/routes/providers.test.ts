import { describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { MemoryCacheStore, type FetchLike } from "../providers/index.js";

const PASTE_FIXTURE = `Gyarados @ Gyaradosite
Ability: Intimidate
Level: 50
EVs: 32 HP / 32 Atk / 2 SpD
Adamant Nature
- Waterfall
- Protect

Incineroar @ Sitrus Berry
Ability: Intimidate
Level: 50
EVs: 32 HP / 2 Atk / 16 Def / 16 SpD
Careful Nature
- Fake Out
- Protect

Rillaboom @ Assault Vest
Ability: Grassy Surge
Level: 50
EVs: 32 HP / 32 Atk / 2 SpD
Adamant Nature
- Fake Out
- Grassy Glide

Kingambit @ Black Glasses
Ability: Defiant
Level: 50
EVs: 32 HP / 32 Atk / 2 SpD
Adamant Nature
- Kowtow Cleave
- Protect

Garchomp @ Life Orb
Ability: Rough Skin
Level: 50
EVs: 2 HP / 32 Atk / 32 Spe
Jolly Nature
- Earthquake
- Protect

Farigiraf @ Throat Spray
Ability: Armor Tail
Level: 50
EVs: 32 HP / 16 Def / 18 SpD
Quiet Nature
- Trick Room
- Protect`;

const SMOGON_INDEX = `<a href="2026-11/">2026-11/</a>`;
const SMOGON_CHAOS = {
  info: { metagame: "gen9championsvgc2026regmd", cutoff: 1630, "number of battles": 5000 },
  data: {
    Garchomp: {
      "Raw count": 500,
      usage: 0.35,
      Abilities: { "Rough Skin": 490, "Sand Veil": 10 },
      Items: { "Life Orb": 300, "Choice Scarf": 200 },
      Moves: { Earthquake: 450, Protect: 400, "Rock Slide": 350, "Dragon Claw": 300 },
      Spreads: { "Jolly:2/32/0/0/0/32": 500 },
      Teammates: { Incineroar: 200 },
    },
  },
};

const TEST_LABMAUS_TOKEN = "test-labmaus-token-placeholder";

function makeTestApp(fetchImpl: FetchLike, labmausApiToken?: string) {
  return createApp(
    {
      DEFAULT_REGULATION: "m-d",
      RUNTIME: "node",
      ...(labmausApiToken ? { LABMAUS_API_TOKEN: labmausApiToken } : {}),
    },
    { providerDeps: { fetchImpl, cache: new MemoryCacheStore() } },
  );
}

describe("provider API routes", () => {
  it("GET /api/providers returns provider metadata, defaultRegulation, and regulations", async () => {
    const app = makeTestApp(async () => new Response("unused"));
    const res = await app.request("/api/providers");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      providers: Array<{
        id: string;
        supportsTeams: boolean;
        supportsUsage: boolean;
        authRequired?: boolean;
        configured?: boolean;
        statusMessage?: string;
      }>;
      defaultRegulation: string;
      regulations: Array<{ id: string; active: boolean }>;
    };
    expect(body.defaultRegulation).toBe("m-d");
    expect(body.providers.map((p) => p.id)).toEqual([
      "munchstats",
      "cbd",
      "limitless",
      "smogon",
      "labmaus",
      "pikalytics",
      "pokepaste",
    ]);
    const labmausMeta = body.providers.find((p) => p.id === "labmaus");
    expect(labmausMeta).toMatchObject({
      authRequired: true,
      configured: false,
      statusMessage: "LABMAUS_API_TOKEN is not configured.",
    });
    expect(body.regulations.map((r) => r.id)).toEqual(["m-a", "m-b", "m-c", "m-d"]);

    const configuredRes = await app.request("/api/providers", undefined, {
      LABMAUS_API_TOKEN: TEST_LABMAUS_TOKEN,
    });
    const configuredBody = (await configuredRes.json()) as {
      providers: Array<{ id: string; configured?: boolean }>;
    };
    expect(configuredBody.providers.find((p) => p.id === "labmaus")?.configured).toBe(true);
    expect(JSON.stringify(configuredBody)).not.toContain(TEST_LABMAUS_TOKEN);
  });

  it("POST /api/providers/fetch-paste rejects non-allowlisted URLs with HTTP 400", async () => {
    let called = false;
    const app = makeTestApp(async () => {
      called = true;
      return new Response("never");
    });

    const badUrls = [
      "http://169.254.169.254/latest/meta-data/",
      "http://localhost:8145/api/health",
      "https://evil.example.com/paste",
      "https://pokepast.es.evil.com/abc",
      "https://pastebin.com/not-raw",
      "http://pokepast.es/insecure",
    ];

    for (const url of badUrls) {
      const res = await app.request("/api/providers/fetch-paste", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });
      expect(res.status, `expected 400 for ${url}`).toBe(400);
      const body = (await res.json()) as { code?: string };
      expect(body.code).toBe("INVALID_PASTE_URL");
    }
    expect(called).toBe(false);
  });

  it("POST /api/providers/fetch-paste fetches and parses allowlisted pokepaste URLs", async () => {
    const app = makeTestApp(async (input) => {
      expect(String(input)).toBe("https://pokepast.es/abc123");
      return new Response(PASTE_FIXTURE, { status: 200 });
    });

    const res = await app.request("/api/providers/fetch-paste", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: "https://pokepast.es/abc123", regulationId: "m-d" }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      sourceUrl: string;
      team: { sourceProvider: string; pokemon: Array<{ species: string; isMega: boolean }> };
    };
    expect(body.sourceUrl).toBe("https://pokepast.es/abc123");
    expect(body.team.sourceProvider).toBe("pokepaste");
    expect(body.team.pokemon.find((p) => p.species === "Gyarados")?.isMega).toBe(true);
  });

  it("POST /api/providers/fetch-paste maps redirect SSRF to 400 and upstream error to 502", async () => {
    const app = makeTestApp(async (input) => {
      const url = String(input);
      if (url.includes("evil-redirect")) {
        return new Response(null, {
          status: 302,
          headers: { Location: "http://127.0.0.1/secret" },
        });
      }
      return new Response("boom", { status: 500 });
    });

    const redirectRes = await app.request("/api/providers/fetch-paste", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: "https://pokepast.es/evil-redirect" }),
    });
    expect(redirectRes.status).toBe(400);

    const upstreamRes = await app.request("/api/providers/fetch-paste", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: "https://pokepast.es/broken" }),
    });
    expect(upstreamRes.status).toBe(502);
  });

  it("GET /api/providers/usage returns full table, single UsageProfile, or 404 when species missing", async () => {
    const app = makeTestApp(async (input) => {
      const url = String(input);
      if (url === "https://www.smogon.com/stats/") {
        return new Response(SMOGON_INDEX, { status: 200 });
      }
      if (url.includes("gen9championsvgc2026regmd-1630.json")) {
        return new Response(JSON.stringify(SMOGON_CHAOS), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("not found", { status: 404 });
    });

    const tableRes = await app.request("/api/providers/usage?regulationId=m-d&provider=smogon&elo=1630");
    expect(tableRes.status).toBe(200);
    const table = (await tableRes.json()) as Record<string, { usagePercent: number }>;
    expect(table["garchomp"]?.usagePercent).toBe(35);

    const singleRes = await app.request(
      "/api/providers/usage?regulationId=m-d&provider=smogon&species=Garchomp",
    );
    expect(singleRes.status).toBe(200);
    const single = (await singleRes.json()) as { species: string; speciesId: string };
    expect(single.species).toBe("Garchomp");
    expect(single.speciesId).toBe("garchomp");

    const missingRes = await app.request(
      "/api/providers/usage?regulationId=m-d&provider=smogon&species=Pikachu",
    );
    expect(missingRes.status).toBe(404);

    const badEloRes = await app.request("/api/providers/usage?elo=abc");
    expect(badEloRes.status).toBe(422);
  });

  it("GET /api/providers/usage returns 404 DATA_UNAVAILABLE when Smogon has no published chaos files for the regulation", async () => {
    const app = makeTestApp(async (input) => {
      const url = String(input);
      if (url === "https://www.smogon.com/stats/") {
        return new Response(`<a href="2026-11/">2026-11/</a>`, { status: 200 });
      }
      return new Response("not found", { status: 404 });
    });

    const res = await app.request("/api/providers/usage?regulationId=m-d&provider=smogon");
    expect(res.status).toBe(404);
    const body = (await res.json()) as { code?: string; error?: string };
    expect(body.code).toBe("DATA_UNAVAILABLE");
    expect(body.error).toContain("Regulation M-D");
  });

  it("POST /api/providers/teams combines provider teams, teamUrls, and pastes cleanly", async () => {
    const app = makeTestApp(async (input, init) => {
      const url = String(input);
      if (url.startsWith("https://labmaus.net/api/all_vgc_regulations")) {
        expect(new Headers(init?.headers).get("authorization")).toBe(
          `Bearer ${TEST_LABMAUS_TOKEN}`,
        );
        return new Response(JSON.stringify(["Regulation Set M-C", "Regulation Set M-D"]), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.startsWith("https://labmaus.net/api/top_teams")) {
        const parsedUrl = new URL(url);
        expect(parsedUrl.searchParams.get("regulation")).toBe("Regulation Set M-D");
        expect(new Headers(init?.headers).get("authorization")).toBe(
          `Bearer ${TEST_LABMAUS_TOKEN}`,
        );
        return new Response(
          JSON.stringify([
            {
              composition: 6,
              teams: [
                {
                  score: 100,
                  teams: [
                    {
                      team_url: "https://pokepast.es/labmaus-1",
                      name: "LabMaus Team",
                      record: "9-0",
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
      return new Response(PASTE_FIXTURE, { status: 200 });
    }, TEST_LABMAUS_TOKEN);

    const res = await app.request("/api/providers/teams", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        provider: "labmaus",
        regulationId: "m-d",
        teamUrls: ["https://pokepast.es/custom-url-1"],
        pastes: [PASTE_FIXTURE],
      }),
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      teams: Array<{ id: string; name: string; sourceProvider?: string; sourceUrl?: string }>;
      warnings: string[];
    };
    expect(body.teams).toHaveLength(3);
    expect(body.teams[0]?.sourceProvider).toBe("labmaus");
    expect(body.teams[0]?.name).toBe("LabMaus Team");
    expect(body.teams[1]?.sourceUrl).toBe("https://pokepast.es/custom-url-1");
    expect(body.teams[2]?.sourceProvider).toBe("pokepaste");
  });

  it("POST /api/providers/teams returns typed errors for missing auth, rejected auth, contract drift, and unsupported regulation", async () => {
    const missingAuthApp = makeTestApp(async () => new Response("never"));
    const missingRes = await missingAuthApp.request("/api/providers/teams", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider: "labmaus", regulationId: "m-d" }),
    });
    expect(missingRes.status).toBe(503);
    expect((await missingRes.json()) as { code?: string }).toMatchObject({
      code: "PROVIDER_AUTH_REQUIRED",
    });

    // Inline pastes still succeed without LabMaus credentials.
    const inlineRes = await missingAuthApp.request("/api/providers/teams", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ regulationId: "m-d", pastes: [PASTE_FIXTURE] }),
    });
    expect(inlineRes.status).toBe(200);

    const rejectedAuthApp = makeTestApp(
      async () => new Response(JSON.stringify({ error: "Forbidden" }), { status: 403 }),
      TEST_LABMAUS_TOKEN,
    );
    const rejectedRes = await rejectedAuthApp.request("/api/providers/teams", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider: "labmaus", regulationId: "m-d" }),
    });
    expect(rejectedRes.status).toBe(502);
    const rejectedBody = (await rejectedRes.json()) as { code?: string; error?: string };
    expect(rejectedBody.code).toBe("PROVIDER_AUTH_FAILED");
    expect(JSON.stringify(rejectedBody)).not.toContain(TEST_LABMAUS_TOKEN);

    const contractDriftApp = makeTestApp(async (input) => {
      const url = new URL(String(input));
      if (url.pathname === "/api/all_vgc_regulations") {
        return new Response(JSON.stringify(["Regulation Set M-D"]), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(
        JSON.stringify([
          { composition: 6, teams: [{ teams: [{ url: "https://pokepast.es/renamed" }] }] },
        ]),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      );
    }, TEST_LABMAUS_TOKEN);
    const driftRes = await contractDriftApp.request("/api/providers/teams", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider: "labmaus", regulationId: "m-d" }),
    });
    expect(driftRes.status).toBe(502);
    expect((await driftRes.json()) as { code?: string }).toMatchObject({
      code: "UPSTREAM_CONTRACT_ERROR",
    });

    const unsupportedApp = makeTestApp(async (input) => {
      const url = new URL(String(input));
      if (url.pathname === "/api/top_teams") {
        return new Response(
          JSON.stringify([
            {
              composition: 6,
              teams: [
                {
                  score: 100,
                  teams: [{ team_url: "https://pokepast.es/substituted", name: "Wrong Reg" }],
                },
              ],
            },
          ]),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify(["Regulation Set M-A", "Regulation Set M-B"]), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }, TEST_LABMAUS_TOKEN);
    const unsupportedRes = await unsupportedApp.request("/api/providers/teams", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider: "labmaus", regulationId: "m-d" }),
    });
    expect(unsupportedRes.status).toBe(404);
    expect((await unsupportedRes.json()) as { code?: string; details?: { reason?: string } }).toMatchObject({
      code: "DATA_UNAVAILABLE",
      details: { reason: "unsupported_regulation" },
    });
  });

  it("POST /api/providers/teams rejects disallowed teamUrls before calling upstream provider", async () => {
    let called = false;
    const app = makeTestApp(async () => {
      called = true;
      return new Response("never");
    });

    const res = await app.request("/api/providers/teams", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        provider: "labmaus",
        teamUrls: ["http://169.254.169.254/latest/meta-data/"],
        pastes: [PASTE_FIXTURE],
      }),
    });

    expect(res.status).toBe(400);
    expect(called).toBe(false);
  });
});
