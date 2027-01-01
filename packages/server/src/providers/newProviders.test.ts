import { describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { MemoryCacheStore } from "./cache.js";
import {
  CBD_API_BASE,
  CBD_ATTRIBUTION,
  CBD_ATTRIBUTION_URL,
  ChampionsBattleDataProvider,
  LIMITLESS_API_BASE,
  LimitlessProvider,
  MUNCHSTATS_PACKS_BASE,
  MunchStatsProvider,
  UpstreamContractError,
  UpstreamDataUnavailableError,
  type FetchLike,
} from "./index.js";

async function gzipJson(data: unknown): Promise<Uint8Array> {
  const encoded = new TextEncoder().encode(JSON.stringify(data));
  const stream = new Blob([encoded])
    .stream()
    .pipeThrough(new CompressionStream("gzip")) as ReadableStream<Uint8Array>;
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
}

function makeMunchStatsPackFixture() {
  return {
    api_version: 1,
    format: "championsdoubles",
    format_name: "[Champions] In-Game Doubles",
    category: "in_game",
    value_kind: "rank",
    updated: "December 31, 2026 at 14:06 UTC",
    attribution: "Battle data captured in-game by MunchStats",
    species_count: 3,
    pokemon: {
      Rillaboom: {
        name: "Rillaboom",
        rank: "1",
        usage: "",
        abilities_list: [
          ["Grassy Surge", "99.9", "Summons Grassy Terrain."],
          ["Overgrow", "0.1", "Boosts Grass moves."],
        ],
        items_list: [
          ["Assault Vest", "77.7", "Boosts SpD.", [36, 5]],
          ["Miracle Seed", "8.2", "Boosts Grass.", [18, 4]],
        ],
        moves_list: [
          ["Grassy Glide", "97.6", ""],
          ["Fake Out", "96.6", ""],
          ["Wood Hammer", "87.6", ""],
          ["High Horsepower", "71.4", ""],
        ],
        teammates_list: [
          ["Sneasler", "#1", [75, 3]],
          ["Heatran", "#2", [40, 5]],
        ],
        spreads_list: [
          ["32/32/0/0/0/2", "8.5"],
          ["32/15/0/0/6/13", "4.2"],
        ],
        natures_list: [
          ["Adamant", "88.0", "+Atk / -SpA"],
          ["Brave", "4.6", "+Atk / -Spe"],
        ],
      },
      Sneasler: {
        name: "Sneasler",
        rank: "2",
        usage: "",
        abilities_list: [["Unburden", "92.0", ""]],
        items_list: [["White Herb", "50.0", ""]],
        moves_list: [
          ["Close Combat", "99.0", ""],
          ["Dire Claw", "70.0", ""],
          ["Fake Out", "60.0", ""],
          ["Protect", "85.0", ""],
        ],
        teammates_list: [["Rillaboom", "#1", [67, 8]]],
        spreads_list: [["2/32/0/0/0/32", "20.1"]],
        natures_list: [["Jolly", "60.0", ""]],
      },
      Heatran: {
        name: "Heatran",
        rank: "3",
        usage: "",
        abilities_list: [["Flash Fire", "100.0", ""]],
        items_list: [
          ["Shuca Berry", "56.2", ""],
          ["Heatranite", "18.5", ""],
        ],
        moves_list: [
          ["Earth Power", "96.2", ""],
          ["Protect", "91.6", ""],
          ["Heat Wave", "88.1", ""],
          ["Flash Cannon", "70.6", ""],
        ],
        teammates_list: [
          ["Rillaboom", "#1", [67, 8]],
          ["Sneasler", "#2", [75, 3]],
        ],
        spreads_list: [["32/0/0/32/0/2", "13.5"]],
        natures_list: [["Modest", "84.7", ""]],
      },
    },
  };
}

function makeCbdRankingsFixture() {
  return {
    generatedAt: "2027-01-01T15:42:44.683Z",
    season: "M9",
    format: "Doubles",
    total: 2,
    rankings: [
      { position: 1, name: "Rillaboom", showdownId: "rillaboom" },
      { position: 2, name: "Heatran", showdownId: "heatran" },
    ],
  };
}

function makeCbdBattleFixture(pokemon: string, position: number, extraItem?: string) {
  return {
    pokemon,
    showdownId: pokemon.toLowerCase(),
    format: "Doubles",
    season: "M9",
    rows: [
      {
        pokemon,
        column_position: position,
        category: "move",
        rank: 1,
        name: pokemon === "Rillaboom" ? "Grassy Glide" : "Earth Power",
        percentage: "96.2%",
        percentage_value: 96.2,
      },
      {
        pokemon,
        column_position: position,
        category: "move",
        rank: 2,
        name: "Protect",
        percentage: "91.6%",
        percentage_value: 91.6,
      },
      {
        pokemon,
        column_position: position,
        category: "held_item",
        rank: 1,
        name: extraItem ?? "Assault Vest",
        percentage: "77.7%",
        percentage_value: 77.7,
      },
      {
        pokemon,
        column_position: position,
        category: "ability",
        rank: 1,
        name: pokemon === "Rillaboom" ? "Grassy Surge" : "Flash Fire",
        percentage: "99.9%",
        percentage_value: 99.9,
      },
      {
        pokemon,
        column_position: position,
        category: "stat_alignment",
        rank: 1,
        name: pokemon === "Rillaboom" ? "Adamant" : "Modest",
        percentage: "87.9%",
        percentage_value: 87.9,
      },
      {
        pokemon,
        column_position: position,
        category: "stat_points",
        rank: 1,
        name: "",
        percentage: "8.5%",
        percentage_value: 8.5,
        hp_points: 32,
        attack_points: pokemon === "Rillaboom" ? 32 : 0,
        defense_points: 0,
        sp_atk_points: pokemon === "Rillaboom" ? 0 : 32,
        sp_def_points: 0,
        speed_points: 2,
      },
      {
        pokemon,
        column_position: position,
        category: "teammate",
        rank: 1,
        name: pokemon === "Rillaboom" ? "Heatran" : "Rillaboom",
      },
    ],
  };
}

function makeLimitlessTournamentsFixture() {
  return [
    {
      id: "tour-old",
      game: "VGC",
      format: "M-D",
      name: "Old Tour",
      date: "2026-12-01T18:00:00.000Z",
      players: 40,
    },
    {
      id: "tour-recent",
      game: "VGC",
      format: "M-D",
      name: "London Weekly",
      date: "2026-12-31T18:30:00.000Z",
      players: 31,
    },
  ];
}

function makeLimitlessStandingsFixture() {
  return [
    {
      name: "Alice",
      placing: 1,
      record: { wins: 6, losses: 1, ties: 0 },
      decklist: [
        {
          id: "rillaboom",
          name: "Rillaboom",
          item: "Assault Vest",
          ability: "Grassy Surge",
          attacks: ["Grassy Glide", "Fake Out", "Wood Hammer", "High Horsepower"],
          nature: "Adamant",
        },
        {
          id: "heatran",
          name: "Heatran",
          item: "Heatranite",
          ability: "Flash Fire",
          attacks: ["Earth Power", "Heat Wave", "Flash Cannon", "Protect"],
          nature: "Modest",
        },
      ],
    },
    {
      name: "Bob",
      placing: 2,
      record: { wins: 5, losses: 2 },
      decklist: [
        {
          id: "rillaboom",
          name: "Rillaboom",
          item: "Miracle Seed",
          ability: "Grassy Surge",
          attacks: ["Grassy Glide", "Fake Out", "Wood Hammer", "Protect"],
          nature: "Adamant",
        },
        {
          id: "sneasler",
          name: "Sneasler",
          item: "White Herb",
          ability: "Unburden",
          attacks: ["Close Combat", "Dire Claw", "Fake Out", "Protect"],
          nature: "Jolly",
        },
      ],
    },
    {
      name: "NoList",
      placing: 3,
      record: { wins: 4, losses: 3 },
      decklist: null,
    },
  ];
}

describe("MunchStatsProvider", () => {
  it("decompresses gzipped pack, preserves native SPs, ranks, and caches result", async () => {
    const gz = await gzipJson(makeMunchStatsPackFixture());
    let calls = 0;
    const fetchImpl: FetchLike = async (input) => {
      calls += 1;
      expect(String(input)).toBe(`${MUNCHSTATS_PACKS_BASE}/championsdoubles.json.gz`);
      return new Response(new Uint8Array(gz), {
        status: 200,
        headers: { "Content-Type": "application/octet-stream" },
      });
    };

    const provider = new MunchStatsProvider({ cache: new MemoryCacheStore(), fetchImpl });
    const first = await provider.getUsageWithMeta({ regulationId: "m-d" });
    const second = await provider.getUsageWithMeta({ regulationId: "m-d" });

    expect(calls).toBe(1);
    expect(second.meta.speciesCount).toBe(3);
    expect(first.meta.updatedAt).toBe("December 31, 2026 at 14:06 UTC");

    const rilla = first.profiles.rillaboom!;
    expect(rilla.usageRank).toBe(1);
    expect(rilla.usagePercent).toBe(0);
    expect(rilla.items["Assault Vest"]).toBe(77.7);
    expect(rilla.moves["Grassy Glide"]).toBe(97.6);
    expect(rilla.teammateRanks).toEqual(["Sneasler", "Heatran"]);
    expect(rilla.natures?.Adamant).toBe(88);
    expect(rilla.spreads[0]).toEqual({
      nature: "Adamant",
      naturePercent: 88,
      sps: { hp: 32, atk: 32, def: 0, spa: 0, spd: 0, spe: 2 },
      percent: 8.5,
      isMarginal: true,
    });
    expect(rilla.spreads[1]).toEqual({
      nature: "",
      sps: { hp: 32, atk: 15, def: 0, spa: 0, spd: 6, spe: 13 },
      percent: 4.2,
      isMarginal: true,
    });
  });

  it("throws UpstreamDataUnavailableError for non-live regulations (m-c)", async () => {
    const provider = new MunchStatsProvider({
      cache: new MemoryCacheStore(),
      fetchImpl: async () => {
        throw new Error("should not fetch");
      },
    });

    await expect(provider.getUsage({ regulationId: "m-c" })).rejects.toThrow(
      UpstreamDataUnavailableError,
    );
  });

  it("throws UpstreamContractError when pack lacks pokemon map", async () => {
    const provider = new MunchStatsProvider({
      cache: new MemoryCacheStore(),
      fetchImpl: async () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
    });

    await expect(provider.getUsage({ regulationId: "m-d" })).rejects.toThrow(
      UpstreamContractError,
    );
  });
});

describe("ChampionsBattleDataProvider", () => {
  it("uses lightweight rankings + per-species routes and never hits root /api", async () => {
    const requested: string[] = [];
    const fetchImpl: FetchLike = async (input) => {
      const url = String(input);
      requested.push(url);
      if (url === CBD_API_BASE) {
        throw new Error("Must never fetch 24.8 MB root /api index!");
      }
      if (url.includes("/rankings?")) {
        return new Response(JSON.stringify(makeCbdRankingsFixture()), { status: 200 });
      }
      if (url.includes("/battle/Doubles/rillaboom")) {
        return new Response(JSON.stringify(makeCbdBattleFixture("Rillaboom", 1)), { status: 200 });
      }
      if (url.includes("/battle/Doubles/heatran")) {
        return new Response(JSON.stringify(makeCbdBattleFixture("Heatran", 2, "Shuca Berry")), {
          status: 200,
        });
      }
      return new Response("not found", { status: 404 });
    };

    const provider = new ChampionsBattleDataProvider({ cache: new MemoryCacheStore(), fetchImpl });
    const result = await provider.getUsageWithMeta({ regulationId: "m-d", limit: 10 });

    expect(requested.some((u) => u === CBD_API_BASE)).toBe(false);
    expect(requested.some((u) => u.includes("season=M9"))).toBe(true);
    expect(result.meta.attribution).toBe(CBD_ATTRIBUTION);
    expect(result.meta.attributionUrl).toBe(CBD_ATTRIBUTION_URL);
    expect(result.profiles.rillaboom?.usageRank).toBe(1);
    expect(result.profiles.heatran?.usageRank).toBe(2);
    expect(result.profiles.heatran?.items["Shuca Berry"]).toBe(77.7);
    expect(result.profiles.heatran?.spreads[0]?.isMarginal).toBe(true);
    expect(result.profiles.rillaboom?.teammateRanks).toEqual(["Heatran"]);
  });
});

describe("LimitlessProvider", () => {
  it("fetches OTS teams, filters dateRange, marks Mega stones, and leaves SPs empty", async () => {
    const requested: string[] = [];
    const fetchImpl: FetchLike = async (input) => {
      const url = String(input);
      requested.push(url);
      if (url.startsWith(`${LIMITLESS_API_BASE}/tournaments?`)) {
        return new Response(JSON.stringify(makeLimitlessTournamentsFixture()), { status: 200 });
      }
      if (url.endsWith("/tour-recent/standings")) {
        return new Response(JSON.stringify(makeLimitlessStandingsFixture()), { status: 200 });
      }
      return new Response("[]", { status: 200 });
    };

    const provider = new LimitlessProvider({ cache: new MemoryCacheStore(), fetchImpl });
    const teams = await provider.listTopTeams({
      regulationId: "m-d",
      dateRange: "2026-12-20 to 2027-01-01",
      limit: 10,
    });

    expect(requested.some((u) => u.includes("tour-old"))).toBe(false);
    expect(teams).toHaveLength(2);
    expect(teams[0]?.sourceProvider).toBe("limitless");
    expect(teams[0]?.record).toBe("6-1");
    expect(teams[0]?.placement).toBe(1);

    const heatran = teams[0]?.pokemon.find((m) => m.speciesId === "heatran");
    expect(heatran?.item).toBe("Heatranite");
    expect(heatran?.isMega).toBe(true);
    expect(heatran?.sps).toEqual({ hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 });
  });
});

describe("analysis & provider routes with new providers", () => {
  it("falls back Smogon -> MunchStats in auto mode and ranks by usageRank (not alphabetically)", async () => {
    const gz = await gzipJson(makeMunchStatsPackFixture());
    const fetchImpl: FetchLike = async (input) => {
      const url = String(input);
      if (url === "https://www.smogon.com/stats/") {
        return new Response('<a href="2026-11/">2026-11/</a>', {
          status: 200,
          headers: { "Content-Type": "text/html" },
        });
      }
      if (url.includes("smogon.com/stats/")) {
        return new Response("not found", { status: 404 });
      }
      if (url.includes("championsdoubles.json.gz")) {
        return new Response(new Uint8Array(gz), { status: 200 });
      }
      return new Response("not found", { status: 404 });
    };

    const app = createApp(undefined, {
      providerDeps: { cache: new MemoryCacheStore(), fetchImpl },
    });

    const provRes = await app.request("/api/providers");
    expect(provRes.status).toBe(200);
    const provBody = (await provRes.json()) as { providers: Array<{ id: string }> };
    const ids = provBody.providers.map((p) => p.id);
    expect(ids).toContain("munchstats");
    expect(ids).toContain("cbd");
    expect(ids).toContain("limitless");

    const res = await app.request("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider: "auto", regulationId: "m-d", topThreats: 3 }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      threatModel: {
        source: { provider: string; isFallback: boolean; attribution?: string };
        cores: Array<{ species: string[]; size: 2 | 3; rank?: number; usagePercent: number }>;
        threats: Array<{
          pokemon: { species: string; nature: string; spreadMeta?: { isMarginal?: boolean } };
          usageRank?: number;
          usagePercent: number;
          natureDistribution?: Record<string, number>;
          teammateRanks?: string[];
        }>;
      };
    };

    expect(body.threatModel.source.provider).toBe("munchstats");
    expect(body.threatModel.source.isFallback).toBe(true);
    expect(body.threatModel.source.attribution).toBe("Battle data captured in-game by MunchStats");
    expect(body.threatModel.threats.map((t) => t.pokemon.species)).toEqual([
      "Rillaboom",
      "Sneasler",
      "Heatran",
    ]);
    expect(body.threatModel.threats[0]?.usageRank).toBe(1);
    expect(body.threatModel.threats[0]?.usagePercent).toBe(0);
    expect(body.threatModel.threats[0]?.pokemon.nature).toBe("Adamant");
    expect(body.threatModel.threats[0]?.natureDistribution?.Adamant).toBe(88);
    expect(body.threatModel.threats[0]?.pokemon.spreadMeta?.isMarginal).toBe(true);
    expect(body.threatModel.threats[0]?.teammateRanks).toEqual(["Sneasler", "Heatran"]);
    const cores2 = body.threatModel.cores.filter((c) => c.size === 2);
    const cores3 = body.threatModel.cores.filter((c) => c.size === 3);
    expect(cores2.length).toBeGreaterThan(0);
    expect(cores2[0]?.rank).toBe(1);
    expect(cores2[0]?.usagePercent).toBe(0);
    expect(cores2[0]?.species).toEqual(["Rillaboom", "Sneasler"]);
    expect(cores3.length).toBeGreaterThan(0);
    expect(cores3[0]?.rank).toBe(1);
    expect(cores3[0]?.species).toEqual(["Heatran", "Rillaboom", "Sneasler"]);
  });

  it("falls back Smogon -> MunchStats -> CBD with attribution when MunchStats fails", async () => {
    const fetchImpl: FetchLike = async (input) => {
      const url = String(input);
      if (url === "https://www.smogon.com/stats/") {
        return new Response('<a href="2026-11/">2026-11/</a>', {
          status: 200,
          headers: { "Content-Type": "text/html" },
        });
      }
      if (url.includes("smogon.com/stats/")) return new Response("missing", { status: 404 });
      if (url.includes("championsdoubles.json.gz")) return new Response("boom", { status: 502 });
      if (url.includes("/rankings?")) {
        return new Response(JSON.stringify(makeCbdRankingsFixture()), { status: 200 });
      }
      if (url.includes("/battle/Doubles/rillaboom")) {
        return new Response(JSON.stringify(makeCbdBattleFixture("Rillaboom", 1)), { status: 200 });
      }
      if (url.includes("/battle/Doubles/heatran")) {
        return new Response(JSON.stringify(makeCbdBattleFixture("Heatran", 2, "Shuca Berry")), {
          status: 200,
        });
      }
      return new Response("missing", { status: 404 });
    };

    const app = createApp(undefined, {
      providerDeps: { cache: new MemoryCacheStore(), fetchImpl },
    });

    const res = await app.request("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider: "auto", regulationId: "m-d", topThreats: 2 }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      threatModel: {
        source: { provider: string; isFallback: boolean; attribution?: string; attributionUrl?: string };
        threats: Array<{ pokemon: { species: string }; usageRank?: number }>;
      };
    };

    expect(body.threatModel.source.provider).toBe("cbd");
    expect(body.threatModel.source.isFallback).toBe(true);
    expect(body.threatModel.source.attribution).toBe(CBD_ATTRIBUTION);
    expect(body.threatModel.source.attributionUrl).toBe(CBD_ATTRIBUTION_URL);
    expect(body.threatModel.threats.map((t) => t.pokemon.species)).toEqual([
      "Rillaboom",
      "Heatran",
    ]);
  });

  it("enriches Limitless OTS teams with MunchStats marginal SP spreads", async () => {
    const gz = await gzipJson(makeMunchStatsPackFixture());
    const fetchImpl: FetchLike = async (input) => {
      const url = String(input);
      if (url.startsWith(`${LIMITLESS_API_BASE}/tournaments?`)) {
        return new Response(JSON.stringify(makeLimitlessTournamentsFixture()), { status: 200 });
      }
      if (url.endsWith("/tour-recent/standings")) {
        return new Response(JSON.stringify(makeLimitlessStandingsFixture()), { status: 200 });
      }
      if (url.includes("championsdoubles.json.gz")) {
        return new Response(new Uint8Array(gz), { status: 200 });
      }
      return new Response("missing", { status: 404 });
    };

    const app = createApp(undefined, {
      providerDeps: { cache: new MemoryCacheStore(), fetchImpl },
    });

    const res = await app.request("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider: "limitless", regulationId: "m-d", limit: 10, topThreats: 5 }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      threatModel: {
        source: { provider: string; dataKind: string };
        threats: Array<{
          pokemon: {
            species: string;
            sps: { hp: number; atk: number; spa: number; spe: number };
            spreadMeta?: { isMarginal?: boolean };
          };
          usagePercent: number;
          teamsUsedOn: number;
        }>;
      };
    };

    expect(body.threatModel.source.provider).toBe("limitless");
    expect(body.threatModel.source.dataKind).toBe("tournament-teams");
    const rilla = body.threatModel.threats.find((t) => t.pokemon.species === "Rillaboom");
    expect(rilla?.usagePercent).toBe(100);
    expect(rilla?.teamsUsedOn).toBe(2);
    expect(rilla?.pokemon.sps).toEqual({ hp: 32, atk: 32, def: 0, spa: 0, spd: 0, spe: 2 });
    expect(rilla?.pokemon.spreadMeta?.isMarginal).toBe(true);
  });
});
