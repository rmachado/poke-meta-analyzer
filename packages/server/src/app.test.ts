import { Dex, Teams as SimTeams, TeamValidator } from "@pkmn/sim";
import * as championsMod from "@pkmn/mods/champions";
import { HTTPException } from "hono/http-exception";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { AppError, createApp } from "./app.js";

describe("@poke-meta-analyzer/server", () => {
  it("GET /api/health returns healthy status, runtime, and default regulation", async () => {
    const app = createApp({ RUNTIME: "node" });
    const res = await app.request("/api/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      healthy: true,
      runtime: "node",
      defaultRegulation: "m-d",
    });
  });

  it("GET /api/health respects env overrides for runtime and defaultRegulation", async () => {
    const app = createApp({
      RUNTIME: "cloudflare-workers",
      DEFAULT_REGULATION: "m-b",
    });
    const res = await app.request("/api/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      healthy: true,
      runtime: "cloudflare-workers",
      defaultRegulation: "m-b",
    });
  });

  it("GET /api/health falls back to m-d when DEFAULT_REGULATION is invalid", async () => {
    const app = createApp({ DEFAULT_REGULATION: "invalid-reg" });
    const res = await app.request("/api/health");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { defaultRegulation: string };
    expect(body.defaultRegulation).toBe("m-d");
  });

  it("GET /api/regulations returns supported Champions regulations with active flag", async () => {
    const app = createApp({ DEFAULT_REGULATION: "m-d" });
    const res = await app.request("/api/regulations");
    expect(res.status).toBe(200);
    const regs = (await res.json()) as Array<{
      id: string;
      name: string;
      showdownFormatId: string;
      active: boolean;
      rules: Record<string, unknown>;
    }>;
    expect(regs.map((r) => r.id)).toEqual(["m-a", "m-b", "m-c", "m-d"]);
    expect(regs.filter((r) => r.active).map((r) => r.id)).toEqual(["m-d"]);
    expect(regs[3]).toEqual({
      id: "m-d",
      name: "Regulation M-D",
      showdownFormatId: "gen9championsvgc2026regmd",
      active: true,
      rules: {
        level: 50,
        teamSize: 6,
        doubles: true,
        megaEvolution: true,
        terastallization: false,
        dynamax: false,
        statSystem: "sp",
        maxTotalSp: 66,
        maxStatSp: 32,
        fixedIvs: 31,
      },
    });
  });

  it("applies CORS headers from CORS_ORIGINS env var", async () => {
    const app = createApp({
      CORS_ORIGINS: "http://localhost:5173, https://app.example.com",
    });

    const allowed = await app.request("/api/health", {
      headers: { Origin: "https://app.example.com" },
    });
    expect(allowed.headers.get("access-control-allow-origin")).toBe("https://app.example.com");
    expect(allowed.headers.get("access-control-allow-credentials")).toBe("true");

    const preflight = await app.request("/api/regulations", {
      method: "OPTIONS",
      headers: {
        Origin: "http://localhost:5173",
        "Access-Control-Request-Method": "GET",
      },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-origin")).toBe("http://localhost:5173");

    const disallowed = await app.request("/api/health", {
      headers: { Origin: "https://evil.example.com" },
    });
    expect(disallowed.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("returns structured JSON error for unknown routes (404)", async () => {
    const app = createApp();
    const res = await app.request("/api/does-not-exist");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      error: "Not found",
      code: "NOT_FOUND",
    });
  });

  it("returns structured JSON errors for AppError, ZodError, HTTPException, and unexpected errors", async () => {
    const app = createApp();
    app.get("/test/app-error", () => {
      throw new AppError(400, "Invalid input", {
        code: "BAD_INPUT",
        details: { field: "regulation" },
      });
    });
    app.get("/test/bad-gateway", () => {
      throw new AppError(502, "Upstream provider failed", { code: "UPSTREAM_ERROR" });
    });
    app.get("/test/zod-error", () => {
      z.object({ count: z.number() }).parse({ count: "nope" });
      return new Response("unreachable");
    });
    app.get("/test/http-exception", () => {
      throw new HTTPException(404, { message: "Resource missing" });
    });
    app.get("/test/unexpected", () => {
      throw new Error("secret internal detail");
    });

    const badReq = await app.request("/test/app-error");
    expect(badReq.status).toBe(400);
    expect(await badReq.json()).toEqual({
      error: "Invalid input",
      code: "BAD_INPUT",
      details: { field: "regulation" },
    });

    const badGw = await app.request("/test/bad-gateway");
    expect(badGw.status).toBe(502);
    expect(await badGw.json()).toEqual({
      error: "Upstream provider failed",
      code: "UPSTREAM_ERROR",
    });

    const zodRes = await app.request("/test/zod-error");
    expect(zodRes.status).toBe(422);
    const zodBody = (await zodRes.json()) as {
      error: string;
      code: string;
      details: unknown[];
    };
    expect(zodBody.error).toBe("Validation failed");
    expect(zodBody.code).toBe("VALIDATION_ERROR");
    expect(Array.isArray(zodBody.details)).toBe(true);
    expect(zodBody.details.length).toBeGreaterThan(0);

    const httpRes = await app.request("/test/http-exception");
    expect(httpRes.status).toBe(404);
    expect(await httpRes.json()).toEqual({
      error: "Resource missing",
      code: "NOT_FOUND",
    });

    const errRes = await app.request("/test/unexpected");
    expect(errRes.status).toBe(500);
    expect(await errRes.json()).toEqual({
      error: "Internal server error",
      code: "INTERNAL_ERROR",
    });
  });

  it("supports per-request Cloudflare Workers env bindings", async () => {
    const app = createApp({ RUNTIME: "cloudflare-workers" });
    const res = await app.request(
      "/api/health",
      {},
      { DEFAULT_REGULATION: "m-c", CORS_ORIGINS: "https://workers.example.com" },
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      healthy: true,
      runtime: "cloudflare-workers",
      defaultRegulation: "m-c",
    });
  });

  it("POST /api/paste/parse parses SP paste and detects legacy EV conversion", async () => {
    const app = createApp({ DEFAULT_REGULATION: "m-d" });

    const spRes = await app.request("/api/paste/parse", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        raw: `Gyarados @ Gyaradosite
Ability: Intimidate
Level: 50
EVs: 32 HP / 32 Atk / 2 SpD
Adamant Nature
- Waterfall
- Protect`,
      }),
    });
    expect(spRes.status).toBe(200);
    const spBody = (await spRes.json()) as {
      team: { regulationId: string; pokemon: Array<Record<string, unknown>> };
      warnings: string[];
      convertedFromEvs: boolean;
    };
    expect(spBody.convertedFromEvs).toBe(false);
    expect(spBody.warnings).toEqual([]);
    expect(spBody.team.regulationId).toBe("m-d");
    expect(spBody.team.pokemon[0]).toMatchObject({
      species: "Gyarados",
      item: "Gyaradosite",
      isMega: true,
      sps: { hp: 32, atk: 32, def: 0, spa: 0, spd: 2, spe: 0 },
    });

    const evRes = await app.request("/api/paste/parse", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        regulationId: "m-b",
        spreadMode: "auto",
        raw: `Dragonite @ Choice Band
Ability: Multiscale
Level: 50
EVs: 252 HP / 4 Atk / 252 Spe
Adamant Nature
- Extreme Speed
- Protect`,
      }),
    });
    expect(evRes.status).toBe(200);
    const evBody = (await evRes.json()) as {
      team: { regulationId: string; pokemon: Array<Record<string, unknown>> };
      warnings: string[];
      convertedFromEvs: boolean;
    };
    expect(evBody.convertedFromEvs).toBe(true);
    expect(evBody.warnings.length).toBeGreaterThan(0);
    expect(evBody.team.regulationId).toBe("m-b");
    expect(evBody.team.pokemon[0]?.sps).toEqual({
      hp: 32,
      atk: 1,
      def: 0,
      spa: 0,
      spd: 0,
      spe: 32,
    });
  });

  it("POST /api/paste/render exports valid Champions paste accepted by @pkmn/sim TeamValidator", async () => {
    const app = createApp();
    const rawPaste = `Charizard-Mega-Y @ Charizardite Y
Ability: Drought
Level: 50
EVs: 2 HP / 32 SpA / 32 Spe
Timid Nature
- Heat Wave
- Protect

Gyarados @ Gyaradosite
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

Basculegion-F @ Choice Scarf
Ability: Adaptability
Level: 50
EVs: 2 HP / 32 SpA / 32 Spe
Modest Nature
- Last Respects
- Protect`;

    const parseRes = await app.request("/api/paste/parse", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ raw: rawPaste, regulationId: "m-d" }),
    });
    expect(parseRes.status).toBe(200);
    const { team } = (await parseRes.json()) as { team: Record<string, unknown> };

    const renderRes = await app.request("/api/paste/render", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ team }),
    });
    expect(renderRes.status).toBe(200);
    const { pokepaste } = (await renderRes.json()) as { pokepaste: string };
    expect(pokepaste).not.toContain("Tera Type");
    expect(pokepaste).toContain("Charizard-Mega-Y @ Charizardite Y");
    expect(pokepaste).toContain("Gyarados @ Gyaradosite");
    expect(pokepaste).toContain("Basculegion-F @ Choice Scarf");
    expect(pokepaste).toContain("EVs: 32 HP / 32 Atk / 2 SpD");

    const champDex = Dex.mod("champions" as never, championsMod as never);
    const mdRaw = championsMod.Formats.find(
      (f) => f.name === "[Gen 9 Champions] VGC 2026 Reg M-D",
    )!;
    const validator = new TeamValidator(
      {
        banlist: [],
        unbanlist: [],
        restricted: [],
        ruleset: [...(mdRaw.ruleset ?? [])],
        gameType: "doubles",
        mod: "champions",
        name: mdRaw.name,
        id: "gen9championsvgc2026regmd",
        effectType: "Format",
        exists: true,
      } as never,
      champDex as never,
    );
    const simTeam = SimTeams.import(pokepaste);
    expect(simTeam).not.toBeNull();
    expect(validator.validateTeam(simTeam!)).toBeNull();
  });

  it("POST /api/paste/parse and /render return 400 for invalid JSON and 422 for schema errors", async () => {
    const app = createApp();

    const badJsonParse = await app.request("/api/paste/parse", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{not json",
    });
    expect(badJsonParse.status).toBe(400);

    const emptyRawParse = await app.request("/api/paste/parse", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ raw: "" }),
    });
    expect(emptyRawParse.status).toBe(422);

    const badJsonRender = await app.request("/api/paste/render", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{bad",
    });
    expect(badJsonRender.status).toBe(400);

    const invalidTeamRender = await app.request("/api/paste/render", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ team: { id: "" } }),
    });
    expect(invalidTeamRender.status).toBe(422);
  });
});
