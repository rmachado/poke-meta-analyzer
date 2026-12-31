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
});
