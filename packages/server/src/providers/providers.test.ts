import {
  getRegulation,
  parsePokepaste,
  renderPokepaste,
  type Team,
} from "@poke-meta-analyzer/shared";
import { describe, expect, it } from "vitest";
import {
  LabMausProvider,
  MemoryCacheStore,
  PasteUrlError,
  PikalyticsProvider,
  PokepasteProvider,
  SmogonProvider,
  UpstreamAuthError,
  UpstreamContractError,
  UpstreamDataUnavailableError,
  UpstreamError,
  buildCutoffFallbackChain,
  cachedJson,
  combineTeamSources,
  fetchValidatedPaste,
  mapWithConcurrency,
  parseEvOrSpSpread,
  parseLabMausPokemonDetails,
  parseLabMausRegulationCatalog,
  parseLabMausTopTeams,
  parseLatestSmogonMonth,
  parsePikalyticsDeclaredFormat,
  parsePikalyticsPokemonDoc,
  parsePikalyticsRecentTeams,
  parsePikalyticsSpreads,
  parsePikalyticsTopOnLadder,
  parseSmogonChaos,
  synthesizeMetaSampleTeams,
  toLabMausRegulationParam,
  toPikalyticsSlug,
  validatePasteUrl,
  type FetchLike,
  type SmogonChaosFile,
} from "./index.js";

function jsonResponse(data: unknown, status = 200, headers?: HeadersInit): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

function textResponse(body: string, status = 200, headers?: HeadersInit): Response {
  return new Response(body, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", ...headers },
  });
}

const SMOGON_INDEX_HTML = `
<html><body>
<a href="2026-09/">2026-09/</a>
<a href="2026-11/">2026-11/</a>
<a href="2026-10/">2026-10/</a>
</body></html>
`;

const SMOGON_CHAOS_FIXTURE: SmogonChaosFile = {
  info: {
    metagame: "gen9championsvgc2026regmd",
    cutoff: 1630,
    "number of battles": 12500,
  },
  data: {
    Garchomp: {
      "Raw count": 1000,
      usage: 0.425,
      Abilities: { "Rough Skin": 950, "Sand Veil": 50 },
      Items: { "Life Orb": 515, "Choice Scarf": 285, "Clear Amulet": 150, Nothing: 50 },
      Moves: {
        Earthquake: 900,
        Protect: 800,
        "Rock Slide": 700,
        "Dragon Claw": 600,
        "Swords Dance": 500,
        "Stomping Tantrum": 500,
      },
      Spreads: {
        "Jolly:252/4/0/0/0/252": 380, // converts to 32/1/0/0/0/32
        "Jolly:252/0/0/0/0/252": 200, // converts to 32/0/0/0/0/32
        "Adamant:2/32/0/0/0/32": 420, // already SP!
      },
      Teammates: {
        "Charizard-Mega-Y": 450,
        Incineroar: 320,
        "Ninetales-Alola": 180,
      },
      Leads: 0.214,
    },
    "Charizard-Mega-Y": {
      "Raw count": 800,
      usage: 0.312,
      Abilities: { Drought: 800 },
      Items: { "Charizardite Y": 800 },
      Moves: { "Heat Wave": 780, "Solar Beam": 720, Protect: 760, Overheat: 420 },
      Spreads: { "Timid:2/0/0/32/0/32": 800 },
      Teammates: { Garchomp: 450, Incineroar: 290 },
    },
    Incineroar: {
      "Raw count": 700,
      usage: 0.28,
      Abilities: { Intimidate: 700 },
      Items: { "Sitrus Berry": 700 },
      Moves: { "Fake Out": 690, "Flare Blitz": 650, "Parting Shot": 600, Protect: 500 },
      Spreads: { "Careful:32/2/16/0/16/0": 700 },
      Teammates: { Garchomp: 320, "Charizard-Mega-Y": 290 },
    },
    Meganium: {
      "Raw count": 100,
      usage: 0.04,
      Abilities: { Overgrow: 100 },
      Items: { Eviolite: 100 },
      Moves: { "Giga Drain": 90, Protect: 80 },
      Spreads: { "Bold:32/0/32/0/2/0": 100 },
      Teammates: {},
    },
    "Ninetales-Alola": {
      "Raw count": 250,
      usage: 0.1,
      Abilities: { "Snow Warning": 250 },
      Items: { "Light Clay": 250 },
      Moves: { Blizzard: 240, "Aurora Veil": 240, Protect: 220, "Icy Wind": 180 },
      Spreads: { "Timid:2/0/0/32/0/32": 250 },
      Teammates: { Garchomp: 180 },
    },
  },
};

const PIKALYTICS_GARCHOMP_MD = `
# Garchomp - Best Builds, Moves and Teams

| Property | Value |
|----------|-------|
| **Format** | gen9championsvgc2026regmb |
| **Usage** | 41% |

## Common Moves
- **Earthquake**: 90.794%
- **Protect**: 61.940%
- **Rock Slide**: 55.1%
- **Dragon Claw**: 42.3%
- **Other**: 11.052%

## Common Abilities
- **Rough Skin**: 97.838%
- **Sand Veil**: 2.162%

## Common Items
- **Life Orb**: 51.5%
- **Sitrus Berry**: 13.6%

## Common Teammates
- **Whimsicott**: 28.5%

## FAQ for Garchomp

### What is the most common EV Spread and Nature for Garchomp?
The top build for Garchomp features a **Jolly** nature with an EV spread of \`2/32/0/0/0/32\`. This configuration accounts for 32.7% of competitive builds.
`;

const PIKALYTICS_NO_NATURE_MD = `
# Farigiraf

| **Usage** | 25.4% |

## Common Moves
- **Trick Room**: 88.2%
- **Helping Hand**: 64.1%
- **Psychic**: 52.0%
- **Protect**: 70.0%

## Common Abilities
- **Armor Tail**: 99.1%

## Common Items
- **Throat Spray**: 44.5%

## FAQ
The top build for Farigiraf features a **** nature with an EV spread of \`252/0/140/0/116/0\`. This configuration accounts for 18.4% of competitive builds.
`;

const PIKALYTICS_RILLABOOM_MD_MARGINAL = `
# Rillaboom - Best Builds, Moves and Teams

| Property | Value |
|----------|-------|
| **Format** | gen9championsvgc2026regmd |
| **Usage** | 28.5% |

Top on ladder: Adamant nature (89.3%), 32 HP / 32 Atk / 2 Spe SP spread (7.2%)

## Common Moves
- **Fake Out**: 98.1%
- **Grassy Glide**: 97.4%
- **Wood Hammer**: 82.0%
- **U-turn**: 64.5%

## Common Abilities
- **Grassy Surge**: 100%

## Common Items
- **Assault Vest**: 62.3%
- **Miracle Seed**: 18.4%

## Common Teammates
- **Incineroar**: 45.2%

## FAQ for Rillaboom

### What is the most common EV Spread and Nature for Rillaboom?
The top build for Rillaboom features a **** nature with an EV spread of \`32/32/0/0/0/2\`. This configuration accounts for 7.2% of competitive builds.
`;

const PIKALYTICS_INDEX_MD = `
# Pokemon Champions VGC

## Recent Top Teams

| Rank | Author | Record | Tournament | Pokemon |
|------|--------|--------|------------|---------|
| 1 | shaikhvgc786 | 13-2 | Maddo's Cup #10 \\| 100€ for the Winner \\| Reg M-B | Raichu-Mega-Y, Farigiraf, Mawile-Mega, Garchomp, Vivillon, Torkoal |
| 2 | AyushXD | 12-3 | Plain Tourney | Charizard-Mega-Y, Garchomp, Incineroar, Rillaboom, Kingambit, Farigiraf |

## Best 50 Pokemon by Usage

| Rank | Pokemon | Usage % | Win Rate | Record | Web Page | AI Data |
|------|---------|---------|----------|--------|----------|----------|
| 1 | **Garchomp** | N/A% | 48.05% | 10833-11714-41 | [View](x) | [AI](y) |
| 2 | **Farigiraf** | N/A% | 49.10% | 8116-8590-29 | [View](x) | [AI](y) |
`;

const SAMPLE_PASTE_WITH_MEGA = `Gyarados @ Gyaradosite
Ability: Intimidate
Level: 50
EVs: 32 HP / 32 Atk / 2 SpD
Adamant Nature
- Waterfall
- Crunch
- Ice Fang
- Protect

Pikachu @ Eviolite
Ability: Lightning Rod
Level: 50
EVs: 32 HP / 16 Def / 18 SpD
Calm Nature
- Fake Out
- Volt Switch
- Nuzzle
- Protect

Incineroar @ Sitrus Berry
Ability: Intimidate
Level: 50
EVs: 32 HP / 2 Atk / 16 Def / 16 SpD
Careful Nature
- Fake Out
- Flare Blitz
- Parting Shot
- Protect

Rillaboom @ Assault Vest
Ability: Grassy Surge
Level: 50
EVs: 32 HP / 32 Atk / 2 SpD
Adamant Nature
- Fake Out
- Grassy Glide
- Wood Hammer
- U-turn

Kingambit @ Black Glasses
Ability: Defiant
Level: 50
EVs: 32 HP / 32 Atk / 2 SpD
Adamant Nature
- Kowtow Cleave
- Sucker Punch
- Iron Head
- Protect

Garchomp @ Life Orb
Ability: Rough Skin
Level: 50
EVs: 2 HP / 32 Atk / 32 Spe
Jolly Nature
- Earthquake
- Dragon Claw
- Rock Slide
- Protect`;

const SAMPLE_PASTE_WITH_ILLEGAL_MON = `Koraidon @ Clear Amulet
Ability: Orichalcum Pulse
Level: 50
EVs: 2 HP / 32 Atk / 32 Spe
Jolly Nature
- Collision Course
- Flare Blitz
- Flame Charge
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

Gyarados @ Gyaradosite
Ability: Intimidate
Level: 50
EVs: 32 HP / 32 Atk / 2 SpD
Adamant Nature
- Waterfall
- Protect`;

describe("providers/cache", () => {
  it("supports TTL hits, expiration, and eviction in MemoryCacheStore", async () => {
    let now = 1000;
    const cache = new MemoryCacheStore({ maxEntries: 2, now: () => now });
    await cache.set("a", "1", 10);
    await cache.set("b", "2", 10);
    expect(await cache.get("a")).toBe("1");
    expect(cache.size).toBe(2);

    // Evicts oldest ("a") on 3rd key
    await cache.set("c", "3", 10);
    expect(await cache.get("a")).toBeNull();
    expect(await cache.get("b")).toBe("2");
    expect(await cache.get("c")).toBe("3");

    now += 10_001;
    expect(await cache.get("b")).toBeNull();
    expect(await cache.get("c")).toBeNull();
  });

  it("caches JSON loader results via cachedJson", async () => {
    const cache = new MemoryCacheStore();
    let calls = 0;
    const loader = async () => {
      calls++;
      return { ok: true, count: calls };
    };
    const first = await cachedJson(cache, "k", 60, loader);
    const second = await cachedJson(cache, "k", 60, loader);
    expect(first).toEqual({ ok: true, count: 1 });
    expect(second).toEqual({ ok: true, count: 1 });
    expect(calls).toBe(1);
  });
});

describe("providers/http", () => {
  it("allows only HTTPS allowlisted paste URLs and blocks SSRF targets", () => {
    expect(validatePasteUrl("https://pokepast.es/abc123").hostname).toBe("pokepast.es");
    expect(validatePasteUrl("https://pokepaste.es/abc123").hostname).toBe("pokepaste.es");
    expect(
      validatePasteUrl("https://gist.githubusercontent.com/user/id/raw/team.txt").hostname,
    ).toBe("gist.githubusercontent.com");
    expect(validatePasteUrl("https://pastebin.com/raw/AbCdEf").pathname).toBe("/raw/AbCdEf");

    const disallowed = [
      "",
      "not-a-url",
      "http://169.254.169.254/latest/meta-data/",
      "http://localhost:8145/api/health",
      "http://127.0.0.1/secret",
      "http://pokepast.es/abc123",
      "https://evil.example.com/abc",
      "https://pokepast.es.evil.com/abc",
      "https://user:pass@pokepast.es/abc",
      "https://pokepast.es:8443/abc",
      "https://pastebin.com/AbCdEf",
      "https://pastebin.com/raw/",
    ];
    for (const url of disallowed) {
      expect(() => validatePasteUrl(url), `expected rejection for ${url}`).toThrow(PasteUrlError);
    }
  });

  it("re-validates redirects manually to block open-redirect SSRF", async () => {
    const fetchImpl: FetchLike = async (input) => {
      const url = String(input);
      if (url === "https://pokepast.es/redirect-evil") {
        return new Response(null, {
          status: 302,
          headers: { Location: "http://169.254.169.254/latest/meta-data/" },
        });
      }
      if (url === "https://pokepast.es/redirect-ok") {
        return new Response(null, {
          status: 302,
          headers: { Location: "https://pokepaste.es/final" },
        });
      }
      return textResponse("Garchomp @ Life Orb");
    };

    await expect(
      fetchValidatedPaste("https://pokepast.es/redirect-evil", { fetchImpl }),
    ).rejects.toThrow(PasteUrlError);

    const ok = await fetchValidatedPaste("https://pokepast.es/redirect-ok", { fetchImpl });
    expect(ok.url).toBe("https://pokepaste.es/final");
    expect(ok.text).toBe("Garchomp @ Life Orb");
  });

  it("cancels streaming paste responses without Content-Length once maxBytes is exceeded", async () => {
    let cancelled = false;
    let chunksPulled = 0;
    const chunk = new Uint8Array(400).fill(65); // 'A'

    const fetchImpl: FetchLike = async () => {
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          chunksPulled++;
          if (chunksPulled >= 50) {
            controller.close();
            return;
          }
          controller.enqueue(chunk);
        },
        cancel() {
          cancelled = true;
        },
      });
      // Intentionally omit Content-Length
      return new Response(stream, {
        status: 200,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    };

    await expect(
      fetchValidatedPaste("https://pokepast.es/huge-stream", { fetchImpl, maxBytes: 1000 }),
    ).rejects.toThrow(UpstreamError);

    expect(cancelled).toBe(true);
    // Stops immediately once totalBytes (3 * 400 = 1200 > 1000) exceeds maxBytes
    // (ReadableStream's default HWM=1 may prefetch at most one extra chunk).
    expect(chunksPulled).toBeLessThanOrEqual(4);
  });

  it("streams multi-chunk UTF-8 paste responses without Content-Length within maxBytes", async () => {
    const encoder = new TextEncoder();
    const full = encoder.encode("Garchomp — ♀ @ Life Orb\nAbility: Rough Skin");
    const splitAt = full.indexOf(0xe2) + 1; // split inside multi-byte '—'
    const parts = [full.slice(0, splitAt), full.slice(splitAt)];

    const fetchImpl: FetchLike = async () => {
      let i = 0;
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          const next = parts[i++];
          if (next) controller.enqueue(next);
          else controller.close();
        },
      });
      return new Response(stream, { status: 200 });
    };

    const res = await fetchValidatedPaste("https://pokepast.es/utf8-stream", {
      fetchImpl,
      maxBytes: 1024,
    });
    expect(res.text).toBe("Garchomp — ♀ @ Life Orb\nAbility: Rough Skin");
  });

  it("aborts stalled paste body consumption once timeoutMs elapses", async () => {
    let cancelled = false;
    const fetchImpl: FetchLike = async () => {
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode("Garchomp @ "));
        },
        pull() {
          // Stall indefinitely after headers + first chunk.
          return new Promise<void>(() => {});
        },
        cancel() {
          cancelled = true;
        },
      });
      return new Response(stream, { status: 200 });
    };

    await expect(
      fetchValidatedPaste("https://pokepast.es/stalled", { fetchImpl, timeoutMs: 40 }),
    ).rejects.toThrow(/timed out/i);
    expect(cancelled).toBe(true);
  });

  it("caps concurrency at 6 and preserves output order", async () => {
    let active = 0;
    let maxActive = 0;
    const items = Array.from({ length: 18 }, (_, i) => i);

    const results = await mapWithConcurrency(items, 20, async (item) => {
      active++;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, item % 3));
      active--;
      return item * 2;
    });

    expect(maxActive).toBeLessThanOrEqual(6);
    expect(results).toEqual(items.map((i) => i * 2));
  });
});

describe("providers/base helpers", () => {
  it("preserves native SP spreads and auto-converts legacy EV spreads", () => {
    expect(parseEvOrSpSpread("2/32/0/0/0/32")).toEqual({
      sps: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 },
      convertedFromEvs: false,
    });
    expect(parseEvOrSpSpread("252/4/0/0/0/252")).toEqual({
      sps: { hp: 32, atk: 1, def: 0, spa: 0, spd: 0, spe: 32 },
      convertedFromEvs: true,
    });
    expect(parseEvOrSpSpread("invalid")).toBeNull();
  });
});

describe("SmogonProvider", () => {
  it("discovers latest month directory and builds Elo fallback chains", () => {
    expect(parseLatestSmogonMonth(SMOGON_INDEX_HTML)).toBe("2026-11");
    expect(parseLatestSmogonMonth("<html>no links</html>")).toBeNull();
    expect(buildCutoffFallbackChain(1760)).toEqual([1760, 1630, 1500, 0]);
    expect(buildCutoffFallbackChain(1630)).toEqual([1630, 1500, 0]);
  });

  it("parses chaos JSON into normalized UsageProfile entries with 0..100 percentages and SP spreads", () => {
    const table = parseSmogonChaos(SMOGON_CHAOS_FIXTURE, "m-d");
    const garchomp = table["garchomp"]!;
    expect(garchomp).toBeDefined();
    expect(garchomp.species).toBe("Garchomp");
    expect(garchomp.usagePercent).toBe(42.5);
    expect(garchomp.leadsPercent).toBe(21.4);
    expect(garchomp.abilities).toEqual({ "Rough Skin": 95, "Sand Veil": 5 });
    expect(garchomp.items["Life Orb"]).toBe(51.5);
    expect(garchomp.items["Nothing"]).toBeUndefined();
    // Move % uses per-set weight (1000), NOT sum(Moves) (4000)!
    expect(garchomp.moves["Earthquake"]).toBe(90);
    expect(garchomp.moves["Protect"]).toBe(80);
    expect(garchomp.moves["Rock Slide"]).toBe(70);
    expect(garchomp.spreads[0]).toEqual({
      nature: "Adamant",
      sps: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 },
      percent: 42,
    });
    expect(garchomp.spreads[1]).toEqual({
      nature: "Jolly",
      sps: { hp: 32, atk: 1, def: 0, spa: 0, spd: 0, spe: 32 },
      percent: 38,
    });

    // Safe ID normalization — never corrupts Meganium or Ninetales-Alola
    expect(table["meganium"]?.species).toBe("Meganium");
    expect(table["ninetalesalola"]?.species).toBe("Ninetales-Alola");
    expect(table["charizardmegay"]?.species).toBe("Charizard-Mega-Y");
  });

  it("falls back automatically from sparse/404 1760 cutoff to 1630 and caches index", async () => {
    const requestedUrls: string[] = [];
    const fetchImpl: FetchLike = async (input) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url === "https://www.smogon.com/stats/") {
        return textResponse(SMOGON_INDEX_HTML);
      }
      if (url.endsWith("-1760.json")) {
        return jsonResponse({ info: { "number of battles": 12 }, data: { Garchomp: { usage: 1 } } });
      }
      if (url.endsWith("-1630.json")) {
        return jsonResponse(SMOGON_CHAOS_FIXTURE);
      }
      return textResponse("not found", 404);
    };

    const smogon = new SmogonProvider({ fetchImpl, cache: new MemoryCacheStore() });
    const usage = await smogon.getUsage({ regulationId: "m-d", eloCutoff: 1760 });
    expect(usage["garchomp"]?.usagePercent).toBe(42.5);
    expect(requestedUrls).toEqual([
      "https://www.smogon.com/stats/",
      "https://www.smogon.com/stats/2026-11/chaos/gen9championsvgc2026regmd-1760.json",
      "https://www.smogon.com/stats/2026-11/chaos/gen9championsvgc2026regmd-1630.json",
    ]);

    // Repeat call hits cache without extra fetch
    const single = await smogon.getUsage({
      regulationId: "m-d",
      eloCutoff: 1760,
      species: "Garchomp",
    });
    expect(Object.keys(single)).toEqual(["garchomp"]);
    expect(requestedUrls.length).toBe(3);

    // Synthesizes representative meta sample teams
    const teams = await smogon.listTopTeams({ regulationId: "m-d", eloCutoff: 1760, limit: 2 });
    expect(teams.length).toBeGreaterThan(0);
    expect(teams[0]?.sourceProvider).toBe("smogon");
    expect(teams[0]?.pokemon.length).toBeGreaterThanOrEqual(4);
    const megaZard = teams[0]?.pokemon.find((p) => p.speciesId === "charizardmegay");
    expect(megaZard?.isMega).toBe(true);
  });

  it("throws UpstreamDataUnavailableError, negative-caches 404 probes, and does not cache empty results", async () => {
    let chaosAttempts = 0;
    const fetchImpl: FetchLike = async (input) => {
      const url = String(input);
      if (url === "https://www.smogon.com/stats/") {
        return textResponse(SMOGON_INDEX_HTML);
      }
      chaosAttempts++;
      return textResponse("not found", 404);
    };

    const cache = new MemoryCacheStore();
    const smogon = new SmogonProvider({ fetchImpl, cache });

    await expect(smogon.getUsage({ regulationId: "m-d" })).rejects.toThrow(
      UpstreamDataUnavailableError,
    );
    await expect(smogon.listTopTeams({ regulationId: "m-d" })).rejects.toThrow(
      UpstreamDataUnavailableError,
    );
    // 3 months (2026-11, 2026-10, 2026-09) x 3 cutoffs (1630, 1500, 0) = 9 requests;
    // the second call hits the negative cache for all 9 probes instead of re-firing 404s.
    expect(chaosAttempts).toBe(9);
    expect(await cache.get("smogon:parsed:2026-11:m-d:1630")).toBeNull();
  });

  it("tracks exact month, cutoff, formatId, battles, and downgrade notes in getUsageWithMeta() across cache hits", async () => {
    const requestedUrls: string[] = [];
    const chaos1500: SmogonChaosFile = {
      ...SMOGON_CHAOS_FIXTURE,
      info: {
        metagame: "gen9championsvgc2026regmd",
        cutoff: 1500,
        "number of battles": 4321,
      },
    };
    const fetchImpl: FetchLike = async (input) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url === "https://www.smogon.com/stats/") {
        return textResponse(SMOGON_INDEX_HTML);
      }
      if (url.includes("/2026-10/chaos/gen9championsvgc2026regmd-1500.json")) {
        return jsonResponse(chaos1500);
      }
      return textResponse("not found", 404);
    };

    const smogon = new SmogonProvider({ fetchImpl, cache: new MemoryCacheStore() });
    const first = await smogon.getUsageWithMeta({ regulationId: "m-d", eloCutoff: 1630 });
    expect(first.meta).toEqual({
      month: "2026-10",
      formatId: "gen9championsvgc2026regmd",
      requestedEloCutoff: 1630,
      actualEloCutoff: 1500,
      battles: 4321,
      notes: [
        "Latest Smogon stats month (2026-11) had no published Regulation M-D chaos data; using 2026-10.",
        "Requested Elo cutoff 1630+ was unavailable or sparse; using 1500+.",
      ],
    });
    expect(first.profiles["garchomp"]?.usagePercent).toBe(42.5);
    const fetchesAfterFirst = requestedUrls.length;

    // Warm cache hit preserves exact provenance metadata without extra fetches.
    const second = await smogon.getUsageWithMeta({ regulationId: "m-d", eloCutoff: 1630 });
    expect(second.meta).toEqual(first.meta);
    expect(second.profiles["garchomp"]?.usagePercent).toBe(42.5);
    expect(requestedUrls.length).toBe(fetchesAfterFirst);
  });

  it("supports labeling synthesized meta sample teams with Pikalytics instead of Smogon", () => {
    const usage = parseSmogonChaos(SMOGON_CHAOS_FIXTURE, "m-d");
    const teams = synthesizeMetaSampleTeams(usage, "m-d", {
      limit: 2,
      sourceProvider: "pikalytics",
    });
    expect(teams.length).toBeGreaterThan(0);
    for (const team of teams) {
      expect(team.sourceProvider).toBe("pikalytics");
      expect(team.name).toMatch(/^Pikalytics Meta #\d+/);
      expect(team.id).toMatch(/^pikalytics:m-d:usage:/);
    }
  });

  it("falls back to prior published month when latest month lacks the requested regulation", async () => {
    const requestedUrls: string[] = [];
    const fetchImpl: FetchLike = async (input) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url === "https://www.smogon.com/stats/") {
        return textResponse(SMOGON_INDEX_HTML);
      }
      if (url.includes("/2026-10/chaos/gen9championsvgc2026regmd-1630.json")) {
        return jsonResponse(SMOGON_CHAOS_FIXTURE);
      }
      return textResponse("not found", 404);
    };

    const smogon = new SmogonProvider({ fetchImpl, cache: new MemoryCacheStore() });
    const usage = await smogon.getUsage({ regulationId: "m-d" });
    expect(usage["garchomp"]?.usagePercent).toBe(42.5);
    expect(
      requestedUrls.some((u) => u.includes("/2026-10/chaos/gen9championsvgc2026regmd-1630.json")),
    ).toBe(true);
  });

  it("retains sparse higher-cutoff chaos data when all lower cutoffs return 404", async () => {
    const fetchImpl: FetchLike = async (input) => {
      const url = String(input);
      if (url === "https://www.smogon.com/stats/") {
        return textResponse(`<a href="2026-11/">2026-11/</a>`);
      }
      if (url.endsWith("-1760.json")) {
        return jsonResponse({
          info: { "number of battles": 12 },
          data: {
            Garchomp: {
              "Raw count": 10,
              usage: 0.5,
              Abilities: { "Rough Skin": 10 },
              Items: { "Life Orb": 10 },
              Moves: { Earthquake: 10 },
              Spreads: { "Jolly:2/32/0/0/0/32": 10 },
            },
          },
        });
      }
      return textResponse("not found", 404);
    };

    const smogon = new SmogonProvider({ fetchImpl, cache: new MemoryCacheStore() });
    const usage = await smogon.getUsage({ regulationId: "m-d", eloCutoff: 1760 });
    expect(usage["garchomp"]?.usagePercent).toBe(50);
  });
});

describe("LabMausProvider", () => {
  const TEST_TOKEN = "test-labmaus-token-placeholder";
  const SUPPORTED_REGULATIONS = [
    "Regulation Set M-A",
    "Regulation Set M-B",
    "Regulation Set M-C",
    "Regulation Set M-D",
  ];

  it("maps M-A through M-D to exact LabMaus Regulation Set identifiers", () => {
    expect(toLabMausRegulationParam("m-a")).toBe("Regulation Set M-A");
    expect(toLabMausRegulationParam("m-b")).toBe("Regulation Set M-B");
    expect(toLabMausRegulationParam("m-c")).toBe("Regulation Set M-C");
    expect(toLabMausRegulationParam("m-d")).toBe("Regulation Set M-D");
  });

  it("passes regulation, Bearer auth (only to LabMaus), date_range, marks Mega Stone holders, filters illegal mons, and bounds concurrency", async () => {
    const requestedUrls: string[] = [];
    const pasteAuthHeaders: Array<string | null> = [];
    const labmausAuthHeaders: Array<string | null> = [];
    let activePastes = 0;
    let maxActivePastes = 0;

    const apiResponse = [
      {
        composition: 4,
        teams: [
          {
            pokemon: ["006", "130", "445", "983"],
            pokemon_names: ["Charizard", "Gyarados", "Garchomp", "Kingambit"],
            wins: 120,
            losses: 60,
            score: 140,
            teams: [
              {
                team_url: "https://pokepast.es/core-4",
                name: "Four Core",
                record: "6-1",
                placement: 4,
                score: 50,
              },
            ],
          },
        ],
      },
      {
        composition: 6,
        teams: [
          {
            score: 100,
            wins: 80,
            losses: 10,
            teams: [
              {
                team_url: null,
                name: "Missing Paste Variant",
                record: "9-0",
                placement: 1,
                score: 99,
              },
              {
                team_url: "https://pokepast.es/legal-1",
                name: "Top Team",
                record: "8-1",
                placement: 1,
                score: 50,
              },
            ],
          },
          {
            score: 90,
            wins: 70,
            losses: 20,
            teams: [
              {
                team_url: "https://pokepast.es/illegal-1",
                name: "Illegal Team",
                record: "7-2",
                placement: 2,
                score: 40,
              },
            ],
          },
          ...Array.from({ length: 8 }, (_, idx) => ({
            score: 80 - idx,
            wins: 50 - idx,
            losses: 10,
            teams: [
              {
                team_url: `https://pokepast.es/extra-${idx}`,
                name: `Extra ${idx}`,
                record: "6-3",
                placement: idx + 3,
                score: 30 - idx,
              },
            ],
          })),
        ],
      },
    ];

    const fetchImpl: FetchLike = async (input, init) => {
      const url = String(input);
      requestedUrls.push(url);
      const headers = new Headers(init?.headers);
      if (url.startsWith("https://labmaus.net/api/all_vgc_regulations")) {
        labmausAuthHeaders.push(headers.get("authorization"));
        return jsonResponse(SUPPORTED_REGULATIONS);
      }
      if (url.startsWith("https://labmaus.net/api/top_teams")) {
        labmausAuthHeaders.push(headers.get("authorization"));
        return jsonResponse(apiResponse);
      }
      pasteAuthHeaders.push(headers.get("authorization"));
      if (url === "https://pokepast.es/illegal-1") {
        return textResponse(SAMPLE_PASTE_WITH_ILLEGAL_MON);
      }
      activePastes++;
      maxActivePastes = Math.max(maxActivePastes, activePastes);
      await new Promise((resolve) => setTimeout(resolve, 5));
      activePastes--;
      return textResponse(SAMPLE_PASTE_WITH_MEGA);
    };

    const provider = new LabMausProvider({
      fetchImpl,
      cache: new MemoryCacheStore(),
      apiToken: TEST_TOKEN,
    });
    const teams = await provider.listTopTeams({
      regulationId: "m-d",
      dateRange: "2026-12-02 to 2026-12-31",
      limit: 5,
    });

    const catalogUrl = new URL(requestedUrls[0]!);
    expect(catalogUrl.pathname).toBe("/api/all_vgc_regulations");
    const apiUrl = new URL(requestedUrls[1]!);
    expect(apiUrl.pathname).toBe("/api/top_teams");
    expect(apiUrl.searchParams.get("language")).toBe("en");
    expect(apiUrl.searchParams.get("regulation")).toBe("Regulation Set M-D");
    expect(apiUrl.searchParams.get("date_range")).toBe("2026-12-02 to 2026-12-31");
    expect(labmausAuthHeaders.every((h) => h === `Bearer ${TEST_TOKEN}`)).toBe(true);
    expect(pasteAuthHeaders.every((h) => h === null)).toBe(true);

    expect(maxActivePastes).toBeLessThanOrEqual(6);
    expect(teams).toHaveLength(5);
    expect(teams.some((t) => t.name === "Illegal Team")).toBe(false);
    expect(teams.some((t) => t.name === "Four Core")).toBe(false);

    const first = teams[0]!;
    expect(first.id).toMatch(/^labmaus:m-d:[0-9a-f]{8}$/);
    expect(first.sourceProvider).toBe("labmaus");
    expect(first.sourceUrl).toBe("https://pokepast.es/legal-1");
    expect(first.record).toBe("8-1");
    expect(first.placement).toBe(1);

    const gyarados = first.pokemon.find((p) => p.species === "Gyarados")!;
    const pikachu = first.pokemon.find((p) => p.species === "Pikachu")!;
    expect(gyarados.isMega).toBe(true);
    expect(pikachu.item).toBe("Eviolite");
    expect(pikachu.isMega).toBe(false);
  });

  it("throws UpstreamAuthError when credentials are missing without calling fetch", async () => {
    let called = false;
    const provider = new LabMausProvider({
      fetchImpl: async () => {
        called = true;
        return jsonResponse([]);
      },
      cache: new MemoryCacheStore(),
    });

    expect(provider.isConfigured()).toBe(false);
    await expect(provider.listTopTeams({ regulationId: "m-d" })).rejects.toSatisfy((err) => {
      return (
        err instanceof UpstreamAuthError &&
        err.reason === "missing_credentials" &&
        err.message.includes("LABMAUS_API_TOKEN")
      );
    });
    await expect(
      provider.getUsage({ regulationId: "m-d", species: "Garchomp" }),
    ).rejects.toBeInstanceOf(UpstreamAuthError);
    expect(called).toBe(false);
  });

  it("throws UpstreamAuthError on HTTP 401/403 without caching or leaking the token", async () => {
    for (const status of [401, 403] as const) {
      let calls = 0;
      const cache = new MemoryCacheStore();
      const provider = new LabMausProvider({
        fetchImpl: async () => {
          calls++;
          return jsonResponse({ error: "Forbidden" }, status);
        },
        cache,
        apiToken: TEST_TOKEN,
      });

      await expect(provider.listTopTeams({ regulationId: "m-d" })).rejects.toSatisfy((err) => {
        return (
          err instanceof UpstreamAuthError &&
          err.reason === "rejected_credentials" &&
          err.status === status &&
          !err.message.includes(TEST_TOKEN)
        );
      });
      await expect(provider.listTopTeams({ regulationId: "m-d" })).rejects.toBeInstanceOf(
        UpstreamAuthError,
      );
      expect(calls).toBe(2);
    }
  });

  it("rejects both empty and nonempty top_teams responses when regulation is absent from /api/all_vgc_regulations", async () => {
    let topTeamsCalls = 0;
    const cache = new MemoryCacheStore();
    const fetchImpl: FetchLike = async (input) => {
      const url = new URL(String(input));
      if (url.pathname === "/api/all_vgc_regulations") {
        return jsonResponse(["Regulation Set M-A", "Regulation Set M-B", "Regulation Set M-C"]);
      }
      if (url.pathname === "/api/top_teams") {
        topTeamsCalls++;
        return jsonResponse([
          {
            composition: 6,
            teams: [
              {
                score: 100,
                teams: [
                  {
                    team_url: "https://pokepast.es/wrong-reg",
                    name: "Substituted Team",
                    record: "8-0",
                    placement: 1,
                    score: 100,
                  },
                ],
              },
            ],
          },
        ]);
      }
      throw new Error(`Unexpected URL: ${url.toString()}`);
    };

    const provider = new LabMausProvider({ fetchImpl, cache, apiToken: TEST_TOKEN });
    await expect(provider.listTopTeams({ regulationId: "m-d" })).rejects.toSatisfy((err) => {
      return (
        err instanceof UpstreamDataUnavailableError &&
        err.message.includes("Regulation Set M-D") &&
        Array.isArray(err.details?.availableRegulations) &&
        !(err.details?.availableRegulations as string[]).includes("Regulation Set M-D")
      );
    });
    await expect(provider.listTopTeams({ regulationId: "m-d" })).rejects.toBeInstanceOf(
      UpstreamDataUnavailableError,
    );
    // Must reject strictly on catalog check without calling or accepting top_teams.
    expect(topTeamsCalls).toBe(0);
  });

  it("returns empty array when regulation is listed in /api/all_vgc_regulations but has no teams yet", async () => {
    const fetchImpl: FetchLike = async (input) => {
      const url = new URL(String(input));
      if (url.pathname === "/api/top_teams") return jsonResponse([]);
      if (url.pathname === "/api/all_vgc_regulations") {
        return jsonResponse({
          regulations: ["Regulation Set M-C", "Regulation Set M-D"],
        });
      }
      throw new Error(`Unexpected URL: ${url.toString()}`);
    };

    const provider = new LabMausProvider({
      fetchImpl,
      cache: new MemoryCacheStore(),
      apiToken: TEST_TOKEN,
    });
    const teams = await provider.listTopTeams({ regulationId: "m-d" });
    expect(teams).toEqual([]);
  });

  it("rejects changed top_teams, renamed/null team_url variants, regulation catalog, and pokemon_details shapes with UpstreamContractError", async () => {
    expect(() => parseLabMausTopTeams({ data: [] })).toThrow(UpstreamContractError);
    expect(() => parseLabMausTopTeams({ error: "bad regulation" })).toThrow(UpstreamContractError);
    expect(() => parseLabMausTopTeams([{ composition: 3, teams: [] }])).toThrow(
      UpstreamContractError,
    );
    expect(() =>
      parseLabMausTopTeams([
        { composition: 6, teams: [] },
        { composition: 6, teams: [] },
      ]),
    ).toThrow(UpstreamContractError);
    expect(() =>
      parseLabMausTopTeams([
        { composition: 6, teams: [{ teams: [{ team_url: 123 }] }] },
      ]),
    ).toThrow(UpstreamContractError);
    // Renamed field (`url` instead of `team_url`) must fail instead of returning empty success.
    expect(() =>
      parseLabMausTopTeams([
        { composition: 6, teams: [{ teams: [{ url: "https://pokepast.es/renamed" }] }] },
      ]),
    ).toThrow(UpstreamContractError);
    // All-null team_url variants must fail with UpstreamContractError instead of empty success.
    expect(() =>
      parseLabMausTopTeams([
        { composition: 6, teams: [{ teams: [{ team_url: null, name: "No URL" }] }] },
      ]),
    ).toThrow(UpstreamContractError);
    // Composition 6 with only null team_url must fail even if composition 4 has a URL.
    expect(() =>
      parseLabMausTopTeams([
        { composition: 4, teams: [{ teams: [{ team_url: "https://pokepast.es/comp4" }] }] },
        { composition: 6, teams: [{ teams: [{ team_url: null }] }] },
      ]),
    ).toThrow(UpstreamContractError);

    expect(() => parseLabMausRegulationCatalog({ unexpected: true })).toThrow(
      UpstreamContractError,
    );
    expect(() => parseLabMausRegulationCatalog([""])).toThrow(UpstreamContractError);
    expect(
      parseLabMausRegulationCatalog([{ regulation: "Regulation Set M-D" }, "Regulation Set M-C"]),
    ).toEqual(["Regulation Set M-D", "Regulation Set M-C"]);

    expect(() => parseLabMausPokemonDetails([])).toThrow(UpstreamContractError);
    expect(() => parseLabMausPokemonDetails({})).toThrow(UpstreamContractError);
    expect(() => parseLabMausPokemonDetails({ error: "not found" })).toThrow(UpstreamContractError);

    let topTeamsCalls = 0;
    const provider = new LabMausProvider({
      fetchImpl: async (input) => {
        const url = new URL(String(input));
        if (url.pathname === "/api/all_vgc_regulations") {
          return jsonResponse(SUPPORTED_REGULATIONS);
        }
        topTeamsCalls++;
        return jsonResponse([
          { composition: 6, teams: [{ teams: [{ url: "https://pokepast.es/renamed" }] }] },
        ]);
      },
      cache: new MemoryCacheStore(),
      apiToken: TEST_TOKEN,
    });
    await expect(provider.listTopTeams({ regulationId: "m-d" })).rejects.toBeInstanceOf(
      UpstreamContractError,
    );
    // Malformed responses must not be cached.
    await expect(provider.listTopTeams({ regulationId: "m-d" })).rejects.toBeInstanceOf(
      UpstreamContractError,
    );
    expect(topTeamsCalls).toBe(2);
  });

  it("throws UpstreamError when all attempted paste fetches fail instead of returning empty list", async () => {
    const fetchImpl: FetchLike = async (input) => {
      const url = String(input);
      if (url.startsWith("https://labmaus.net/api/all_vgc_regulations")) {
        return jsonResponse(SUPPORTED_REGULATIONS);
      }
      if (url.startsWith("https://labmaus.net/api/top_teams")) {
        return jsonResponse([
          {
            composition: 6,
            teams: [
              {
                score: 100,
                teams: [{ team_url: "https://pokepast.es/down-1", name: "Down Team" }],
              },
            ],
          },
        ]);
      }
      return new Response("upstream down", { status: 503 });
    };

    const provider = new LabMausProvider({
      fetchImpl,
      cache: new MemoryCacheStore(),
      apiToken: TEST_TOKEN,
    });
    await expect(provider.listTopTeams({ regulationId: "m-d" })).rejects.toBeInstanceOf(
      UpstreamError,
    );
  });

  it("parses LabMaus pokemon_details into UsageProfile with exact Regulation Set param", async () => {
    const fetchImpl: FetchLike = async (input, init) => {
      const url = new URL(String(input));
      const headers = new Headers(init?.headers);
      expect(headers.get("authorization")).toBe(`Bearer ${TEST_TOKEN}`);
      if (url.pathname === "/api/all_vgc_regulations") {
        return jsonResponse(SUPPORTED_REGULATIONS);
      }
      expect(url.pathname).toBe("/api/pokemon_details");
      expect(url.searchParams.get("regulation")).toBe("Regulation Set M-C");
      return jsonResponse({
        usage: [{ usage: 34.5 }, { usage: "36.5" }],
        abilities: { graph_data: [{ name: "Rough Skin", usage: 97.2 }] },
        items: { graph_data: [{ name: "Life Orb", usage: 55.0 }] },
        moves: { graph_data: [{ name: "Earthquake", usage: 91.2 }] },
        teammates: { graph_data: [{ name: "Incineroar", usage: 42.1 }] },
      });
    };

    const provider = new LabMausProvider({
      fetchImpl,
      cache: new MemoryCacheStore(),
      apiToken: TEST_TOKEN,
    });
    const result = await provider.getUsage({ regulationId: "m-c", species: "Garchomp" });
    expect(result["garchomp"]).toMatchObject({
      species: "Garchomp",
      speciesId: "garchomp",
      usagePercent: 35.5,
      abilities: { "Rough Skin": 97.2 },
      items: { "Life Orb": 55 },
      moves: { Earthquake: 91.2 },
      teammates: { Incineroar: 42.1 },
    });
  });
});

describe("PikalyticsProvider", () => {
  it("supports m-a through m-d from the Format Registry", async () => {
    const seenFormatIds: string[] = [];
    const fetchImpl: FetchLike = async (input) => {
      const url = new URL(String(input));
      seenFormatIds.push(url.pathname);
      if (url.pathname.endsWith("/Garchomp")) {
        const formatSegment = url.pathname.split("/")[3] ?? "gen9championsvgc2026regmb";
        return textResponse(
          PIKALYTICS_GARCHOMP_MD.replace("gen9championsvgc2026regmb", formatSegment),
        );
      }
      if (url.pathname.endsWith("/Farigiraf")) {
        return textResponse(PIKALYTICS_NO_NATURE_MD);
      }
      return textResponse(PIKALYTICS_INDEX_MD);
    };

    const provider = new PikalyticsProvider({ fetchImpl, cache: new MemoryCacheStore() });
    for (const regId of ["m-a", "m-b", "m-c", "m-d"] as const) {
      await provider.getUsage({ regulationId: regId, species: "Garchomp" });
      expect(seenFormatIds).toContain(
        `/ai/pokedex/${getRegulation(regId).pikalyticsFormatId}/Garchomp`,
      );
    }
  });

  it("parses markdown usage profiles including SP and EV spreads", () => {
    expect(toPikalyticsSlug("Mega Charizard Y", "m-d")).toBe("Charizard-Mega-Y");
    expect(toPikalyticsSlug("Rotom-Wash", "m-d")).toBe("Rotom-Wash");

    const garchomp = parsePikalyticsPokemonDoc(PIKALYTICS_GARCHOMP_MD, "Garchomp", "m-b");
    expect(garchomp.usagePercent).toBe(41);
    expect(garchomp.moves["Earthquake"]).toBe(90.79);
    expect(garchomp.moves["Other"]).toBeUndefined();
    expect(garchomp.spreads).toEqual([
      {
        nature: "Jolly",
        sps: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 },
        percent: 32.7,
      },
    ]);

    const farigiraf = parsePikalyticsPokemonDoc(PIKALYTICS_NO_NATURE_MD, "Farigiraf", "m-b");
    expect(farigiraf.spreads).toEqual([
      {
        nature: "",
        sps: { hp: 32, atk: 0, def: 18, spa: 0, spd: 15, spe: 0 },
        percent: 18.4,
      },
    ]);

    const multiSpreads = parsePikalyticsSpreads(`
## Common EV Spreads
- **Adamant 32/32/0/0/2/0**: 40.5%
- **Jolly 2/32/0/0/0/32**: 51.2%
`);
    expect(multiSpreads[0]?.nature).toBe("Jolly");
    expect(multiSpreads[0]?.percent).toBe(51.2);
    expect(multiSpreads[0]?.isMarginal).toBeUndefined();
    expect(multiSpreads[0]?.naturePercent).toBeUndefined();
  });

  it("preserves Top on ladder nature and native SPs when FAQ nature is empty/placeholder and marks marginal metadata", () => {
    expect(parsePikalyticsTopOnLadder(PIKALYTICS_RILLABOOM_MD_MARGINAL)).toEqual({
      nature: "Adamant",
      naturePercent: 89.3,
      sps: { hp: 32, atk: 32, def: 0, spa: 0, spd: 0, spe: 2 },
      spreadPercent: 7.2,
    });

    const rillaboom = parsePikalyticsPokemonDoc(
      PIKALYTICS_RILLABOOM_MD_MARGINAL,
      "Rillaboom",
      "m-d",
    );
    expect(rillaboom.natures).toEqual({ Adamant: 89.3 });
    expect(rillaboom.spreads).toEqual([
      {
        nature: "Adamant",
        sps: { hp: 32, atk: 32, def: 0, spa: 0, spd: 0, spe: 2 },
        percent: 7.2,
        naturePercent: 89.3,
        isMarginal: true,
      },
    ]);

    // Native SP spread round-trips losslessly through renderPokepaste -> parsePokepaste
    const rendered = renderPokepaste(
      {
        id: "test-rillaboom",
        name: "Rillaboom SP Check",
        regulationId: "m-d",
        pokemon: [
          {
            species: "Rillaboom",
            speciesId: "rillaboom",
            dexNum: 812,
            item: "Assault Vest",
            ability: "Grassy Surge",
            level: 50,
            nature: rillaboom.spreads[0]!.nature,
            sps: rillaboom.spreads[0]!.sps,
            moves: ["Fake Out", "Grassy Glide", "Wood Hammer", "U-turn"],
            isMega: false,
          },
        ],
      },
      { label: "SPs" },
    );
    const reparsed = parsePokepaste(rendered, { regulationId: "m-d", spreadMode: "sp" });
    expect(reparsed.pokemon[0]?.nature).toBe("Adamant");
    expect(reparsed.pokemon[0]?.sps).toEqual({ hp: 32, atk: 32, def: 0, spa: 0, spd: 0, spe: 2 });

    // Bolded Top on ladder variant and missing FAQ percentage fallback
    expect(
      parsePikalyticsSpreads(`
**Top on ladder:** **Adamant** nature (89.3%), **32 HP / 32 Atk / 2 Spe SP spread** (7.2%)

## FAQ for Rillaboom
The top build for Rillaboom features a **** nature with an SP spread of \`32/32/0/0/0/2\`.
`),
    ).toEqual([
      {
        nature: "Adamant",
        sps: { hp: 32, atk: 32, def: 0, spa: 0, spd: 0, spe: 2 },
        percent: 7.2,
        naturePercent: 89.3,
        isMarginal: true,
      },
    ]);

    // Top on ladder-only (no FAQ, no Common Spreads)
    expect(
      parsePikalyticsSpreads(
        "Top on ladder: Jolly nature (62.5%), 252 HP / 4 Atk / 252 Spe EV spread (18.1%)",
      ),
    ).toEqual([
      {
        nature: "Jolly",
        sps: { hp: 32, atk: 1, def: 0, spa: 0, spd: 0, spe: 32 },
        percent: 18.1,
        naturePercent: 62.5,
        isMarginal: true,
      },
    ]);

    // Never infers nature from species defaults when both Top on ladder and FAQ omit it
    expect(
      parsePikalyticsSpreads(`
Top on ladder: **** nature (89.3%), 32 HP / 32 Atk / 2 Spe SP spread (7.2%)

## FAQ for Rillaboom
The top build for Rillaboom features a **** nature with an SP spread of \`32/32/0/0/0/2\`. This configuration accounts for 7.2% of competitive builds.
`),
    ).toEqual([
      {
        nature: "",
        sps: { hp: 32, atk: 32, def: 0, spa: 0, spd: 0, spe: 2 },
        percent: 7.2,
      },
    ]);

    // Explicit valid FAQ nature (including "an **Adamant**") is never overwritten by marginal Top on ladder nature
    expect(
      parsePikalyticsSpreads(`
Top on ladder: Jolly nature (60.0%), 32 HP / 32 Atk / 2 Spe SP spread (7.2%)

## Notes
Unrelated text mentioning features a **Bold** nature and EV spread of \`252/252/0/0/0/0\`.

## FAQ for Rillaboom
The top build for Rillaboom features an **Adamant** nature with an SP spread of 32 HP / 32 Atk / 2 Spe. This configuration accounts for 14.5% of competitive builds.
`),
    ).toEqual([
      {
        nature: "Adamant",
        sps: { hp: 32, atk: 32, def: 0, spa: 0, spd: 0, spe: 2 },
        percent: 14.5,
      },
    ]);

    // Explicit Common Spreads (labeled SP & EV formats) and marginal fill only on natureless top row
    expect(
      parsePikalyticsSpreads(`
Top on ladder: Adamant nature (89.3%)

## Common Spreads
- **Adamant 32 HP / 32 Atk / 2 Spe**: 19.4%
- **252/4/0/0/0/252**: 11.2%
`),
    ).toEqual([
      {
        nature: "Adamant",
        sps: { hp: 32, atk: 32, def: 0, spa: 0, spd: 0, spe: 2 },
        percent: 19.4,
      },
      {
        nature: "",
        sps: { hp: 32, atk: 1, def: 0, spa: 0, spd: 0, spe: 32 },
        percent: 11.2,
      },
    ]);

    expect(
      parsePikalyticsSpreads(`
Top on ladder: Adamant nature (89.3%)

## Common SP Spreads
- **32 HP / 32 Atk / 2 Spe**: 7.2%
- **2 HP / 32 Atk / 32 Spe**: 5.1%
`),
    ).toEqual([
      {
        nature: "Adamant",
        sps: { hp: 32, atk: 32, def: 0, spa: 0, spd: 0, spe: 2 },
        percent: 7.2,
        naturePercent: 89.3,
        isMarginal: true,
      },
      {
        nature: "",
        sps: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 },
        percent: 5.1,
      },
    ]);

    // Unrecognized/duplicate labeled stat tokens are rejected
    expect(
      parsePikalyticsTopOnLadder("Top on ladder: Adamant nature (89.3%), 32 Atk / 32 Atk SP spread (7.2%)"),
    ).toEqual({
      nature: "Adamant",
      naturePercent: 89.3,
    });
    expect(
      parsePikalyticsTopOnLadder("Top on ladder: NotANature nature (89.3%), 4 Defiant"),
    ).toBeNull();

    // Special-stat labels ("Sp. Atk", "Sp. Def", "Sp Atk", "Sp Def") must never be corrupted by trailing "SP spread" cleanup
    expect(
      parsePikalyticsTopOnLadder(
        "Top on ladder: Modest nature (70%), 32 HP / 32 Sp. Atk / 2 Spe SP spread (8%)",
      ),
    ).toEqual({
      nature: "Modest",
      naturePercent: 70,
      sps: { hp: 32, atk: 0, def: 0, spa: 32, spd: 0, spe: 2 },
      spreadPercent: 8,
    });
    expect(
      parsePikalyticsTopOnLadder(
        "Top on ladder: Calm nature (55.5%), 32 HP / 32 Sp. Def / 2 Sp. Atk SP spread (9.5%)",
      ),
    ).toEqual({
      nature: "Calm",
      naturePercent: 55.5,
      sps: { hp: 32, atk: 0, def: 0, spa: 2, spd: 32, spe: 0 },
      spreadPercent: 9.5,
    });
    expect(
      parsePikalyticsSpreads(`
## Common Spreads
- **Modest 32 HP / 32 Sp Atk / 2 Sp Def SP**: 12.4%
- **Calm 32 HP / 32 Special Defense / 2 Special Attack EV spread**: 6.1%
`),
    ).toEqual([
      {
        nature: "Modest",
        sps: { hp: 32, atk: 0, def: 0, spa: 32, spd: 2, spe: 0 },
        percent: 12.4,
      },
      {
        nature: "Calm",
        sps: { hp: 32, atk: 0, def: 0, spa: 2, spd: 32, spe: 0 },
        percent: 6.1,
      },
    ]);
  });

  it("propagates parsed Top on ladder nature and SP spread into listTopTeams() inline sets", async () => {
    const mdIndex = `
## Recent Top Teams

| Rank | Author | Record | Tournament | Pokemon |
|------|--------|--------|------------|---------|
| 1 | rillafan | 14-1 | Reg M-D Cup | Rillaboom, Incineroar, Garchomp, Farigiraf, Kingambit, Pelipper |
`;

    const incinNatureOnlyMd = `
# Incineroar
| **Usage** | 30.0% |
Top on ladder: Careful nature (74.2%)
## Common Abilities
- **Intimidate**: 100%
`;

    const fetchImpl: FetchLike = async (input) => {
      const path = new URL(String(input)).pathname;
      if (path.endsWith("/gen9championsvgc2026regmd")) return textResponse(mdIndex);
      if (path.endsWith("/Rillaboom")) return textResponse(PIKALYTICS_RILLABOOM_MD_MARGINAL);
      if (path.endsWith("/Incineroar")) return textResponse(incinNatureOnlyMd);
      return textResponse("not found", 404);
    };

    const provider = new PikalyticsProvider({ fetchImpl, cache: new MemoryCacheStore() });
    const teams = await provider.listTopTeams({ regulationId: "m-d", limit: 5 });

    expect(teams).toHaveLength(1);
    const rillaboom = teams[0]!.pokemon.find((p) => p.species === "Rillaboom")!;
    expect(rillaboom.nature).toBe("Adamant");
    expect(rillaboom.sps).toEqual({ hp: 32, atk: 32, def: 0, spa: 0, spd: 0, spe: 2 });
    expect(rillaboom.ability).toBe("Grassy Surge");
    expect(rillaboom.item).toBe("Assault Vest");
    expect(rillaboom.moves).toEqual(["Fake Out", "Grassy Glide", "Wood Hammer", "U-turn"]);
    expect(rillaboom.spreadMeta).toEqual({
      isMarginal: true,
      naturePercent: 89.3,
      spreadPercent: 7.2,
    });

    const incin = teams[0]!.pokemon.find((p) => p.species === "Incineroar")!;
    expect(incin.nature).toBe("Careful");
    expect(incin.sps).toEqual({ hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 });
    expect(incin.spreadMeta).toEqual({
      isMarginal: true,
      naturePercent: 74.2,
    });
  });

  it("unescapes tournament pipes, assigns unique team IDs, and populates inline spreads", async () => {
    const rows = parsePikalyticsRecentTeams(PIKALYTICS_INDEX_MD);
    expect(rows[0]?.tournament).toBe("Maddo's Cup #10 | 100€ for the Winner | Reg M-B");

    const fetchImpl: FetchLike = async (input) => {
      const path = new URL(String(input)).pathname;
      if (path.endsWith("/Garchomp")) return textResponse(PIKALYTICS_GARCHOMP_MD);
      if (path.endsWith("/Farigiraf")) return textResponse(PIKALYTICS_NO_NATURE_MD);
      if (path.endsWith("/gen9championsvgc2026regmb")) return textResponse(PIKALYTICS_INDEX_MD);
      return textResponse("not found", 404);
    };

    const provider = new PikalyticsProvider({ fetchImpl, cache: new MemoryCacheStore() });
    const teams = await provider.listTopTeams({ regulationId: "m-b", limit: 5 });

    expect(teams).toHaveLength(2);
    expect(teams[0]!.id).not.toBe(teams[1]!.id);
    expect(teams[0]!.id).toMatch(/^pikalytics:m-b:1:[0-9a-f]{8}$/);
    expect(teams[1]!.id).toMatch(/^pikalytics:m-b:2:[0-9a-f]{8}$/);
    // Does not assign shared webpage index URL
    expect(teams[0]!.sourceUrl).toBeUndefined();

    const garchomp = teams[0]!.pokemon.find((p) => p.species === "Garchomp")!;
    expect(garchomp.ability).toBe("Rough Skin");
    expect(garchomp.item).toBe("Life Orb");
    expect(garchomp.moves).toEqual(["Earthquake", "Protect", "Rock Slide", "Dragon Claw"]);
    expect(garchomp.nature).toBe("Jolly");
    expect(garchomp.sps).toEqual({ hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 });
    expect(garchomp.spreadMeta).toBeUndefined();

    const raichu = teams[0]!.pokemon.find((p) => p.speciesId === "raichumegay")!;
    expect(raichu.isMega).toBe(true);
  });

  it("retains distinct featured rows even when two authors share the same six species", async () => {
    const duplicateCompIndex = `
## Recent Top Teams

| Rank | Author | Record | Tournament | Pokemon |
|------|--------|--------|------------|---------|
| 1 | alice | 10-1 | Event A | Charizard-Mega-Y, Garchomp, Incineroar, Rillaboom, Kingambit, Farigiraf |
| 2 | bob | 9-2 | Event B | Charizard-Mega-Y, Garchomp, Incineroar, Rillaboom, Kingambit, Farigiraf |
`;

    const fetchImpl: FetchLike = async (input) => {
      const path = new URL(String(input)).pathname;
      if (path.endsWith("/gen9championsvgc2026regmb")) return textResponse(duplicateCompIndex);
      return textResponse("not found", 404);
    };

    const provider = new PikalyticsProvider({ fetchImpl, cache: new MemoryCacheStore() });
    const teams = await provider.listTopTeams({ regulationId: "m-b", limit: 5 });

    expect(teams).toHaveLength(2);
    expect(teams[0]!.name).toBe("alice");
    expect(teams[1]!.name).toBe("bob");
    expect(teams[0]!.id).not.toBe(teams[1]!.id);
  });

  it("caps Pikalytics species profile fetches when limit is provided", async () => {
    const requestedPaths: string[] = [];
    const manyIndex = `
## Best 50 Pokemon by Usage

| Rank | Pokemon | Usage % | Win Rate | Record | Web Page | AI Data |
|------|---------|---------|----------|--------|----------|----------|
| 1 | **Garchomp** | N/A% | 48.05% | 1-1-0 | [View](x) | [AI](y) |
| 2 | **Farigiraf** | N/A% | 49.10% | 1-1-0 | [View](x) | [AI](y) |
| 3 | **Rillaboom** | N/A% | 50.00% | 1-1-0 | [View](x) | [AI](y) |
| 4 | **Incineroar** | N/A% | 51.00% | 1-1-0 | [View](x) | [AI](y) |
`;
    const fetchImpl: FetchLike = async (input) => {
      const path = new URL(String(input)).pathname;
      requestedPaths.push(path);
      if (path.endsWith("/gen9championsvgc2026regmd")) return textResponse(manyIndex);
      if (path.endsWith("/Garchomp")) {
        return textResponse(
          PIKALYTICS_GARCHOMP_MD.replace("gen9championsvgc2026regmb", "gen9championsvgc2026regmd"),
        );
      }
      if (path.endsWith("/Farigiraf")) return textResponse(PIKALYTICS_NO_NATURE_MD);
      return textResponse(PIKALYTICS_RILLABOOM_MD_MARGINAL);
    };

    const provider = new PikalyticsProvider({ fetchImpl, cache: new MemoryCacheStore() });
    const usage = await provider.getUsage({ regulationId: "m-d", limit: 2 });
    expect(Object.keys(usage)).toEqual(["garchomp", "farigiraf"]);
    expect(requestedPaths).toEqual([
      "/ai/pokedex/gen9championsvgc2026regmd",
      "/ai/pokedex/gen9championsvgc2026regmd/Garchomp",
      "/ai/pokedex/gen9championsvgc2026regmd/Farigiraf",
    ]);
  });

  it("detects Cloudflare challenge and HTML responses on Pikalytics without caching them", async () => {
    const challengeHtml = `<!DOCTYPE html><html><head><title>Just a moment...</title></head><body><script>window._cf_chl_opt={};</script></body></html>`;

    const indexChallengeCache = new MemoryCacheStore();
    const indexChallengeProvider = new PikalyticsProvider({
      cache: indexChallengeCache,
      fetchImpl: async () =>
        new Response(challengeHtml, {
          status: 200,
          headers: { "Content-Type": "text/html; charset=utf-8" },
        }),
    });
    await expect(indexChallengeProvider.getUsage({ regulationId: "m-d" })).rejects.toThrow(
      UpstreamError,
    );
    expect(await indexChallengeCache.get("pikalytics:md:/ai/pokedex/gen9championsvgc2026regmd")).toBeNull();

    const forbiddenChallengeProvider = new PikalyticsProvider({
      cache: new MemoryCacheStore(),
      fetchImpl: async () =>
        new Response(challengeHtml, {
          status: 403,
          headers: { "Content-Type": "text/html; charset=utf-8" },
        }),
    });
    await expect(forbiddenChallengeProvider.getUsage({ regulationId: "m-d" })).rejects.toThrow(
      /Cloudflare challenge/i,
    );

    const htmlInsteadOfMarkdownProvider = new PikalyticsProvider({
      cache: new MemoryCacheStore(),
      fetchImpl: async () =>
        new Response("<!doctype html><html><body>Unexpected HTML</body></html>", {
          status: 200,
          headers: { "Content-Type": "text/html" },
        }),
    });
    await expect(
      htmlInsteadOfMarkdownProvider.getUsage({ regulationId: "m-d" }),
    ).rejects.toThrow(UpstreamError);

    const speciesChallengeCache = new MemoryCacheStore();
    const speciesChallengeProvider = new PikalyticsProvider({
      cache: speciesChallengeCache,
      fetchImpl: async (input) => {
        const path = new URL(String(input)).pathname;
        if (path.endsWith("/gen9championsvgc2026regmd")) {
          return textResponse(PIKALYTICS_INDEX_MD);
        }
        if (path.endsWith("/Garchomp")) {
          return new Response(challengeHtml, {
            status: 200,
            headers: { "Content-Type": "text/html" },
          });
        }
        return textResponse(PIKALYTICS_NO_NATURE_MD);
      },
    });
    await expect(speciesChallengeProvider.getUsage({ regulationId: "m-d" })).rejects.toThrow(
      UpstreamError,
    );
    expect(
      await speciesChallengeCache.get("pikalytics:md:/ai/pokedex/gen9championsvgc2026regmd/Garchomp"),
    ).toBeNull();
  });

  it("rejects mismatched declared format on Pikalytics documents without caching them", async () => {
    expect(parsePikalyticsDeclaredFormat(PIKALYTICS_GARCHOMP_MD)).toBe(
      "gen9championsvgc2026regmb",
    );
    expect(parsePikalyticsDeclaredFormat(PIKALYTICS_INDEX_MD)).toBeNull();

    const cache = new MemoryCacheStore();
    const provider = new PikalyticsProvider({
      cache,
      fetchImpl: async (input) => {
        const path = new URL(String(input)).pathname;
        if (path.endsWith("/gen9championsvgc2026regmd")) {
          return textResponse(PIKALYTICS_INDEX_MD);
        }
        // Serves stale Reg M-B body at the Reg M-D URL
        return textResponse(PIKALYTICS_GARCHOMP_MD);
      },
    });

    await expect(provider.getUsage({ regulationId: "m-d", species: "Garchomp" })).rejects.toThrow(
      UpstreamContractError,
    );
    expect(
      await cache.get("pikalytics:md:/ai/pokedex/gen9championsvgc2026regmd/Garchomp"),
    ).toBeNull();

    await expect(provider.getUsage({ regulationId: "m-d" })).rejects.toThrow(UpstreamContractError);
    expect(
      await cache.get("pikalytics:md:/ai/pokedex/gen9championsvgc2026regmd/Garchomp"),
    ).toBeNull();
  });

  it("rejects empty/unparseable Pikalytics index, zero usable profiles, and species upstream failures", async () => {
    const emptyIndexCache = new MemoryCacheStore();
    const emptyIndexProvider = new PikalyticsProvider({
      cache: emptyIndexCache,
      fetchImpl: async () => textResponse("# Empty Pikalytics Page\n\nNo usage table here.\n"),
    });
    await expect(emptyIndexProvider.getUsage({ regulationId: "m-d" })).rejects.toThrow(
      UpstreamContractError,
    );
    expect(
      await emptyIndexCache.get("pikalytics:md:/ai/pokedex/gen9championsvgc2026regmd"),
    ).toBeNull();

    const all404Provider = new PikalyticsProvider({
      cache: new MemoryCacheStore(),
      fetchImpl: async (input) => {
        const path = new URL(String(input)).pathname;
        if (path.endsWith("/gen9championsvgc2026regmd")) {
          return textResponse(PIKALYTICS_INDEX_MD);
        }
        return textResponse("not found", 404);
      },
    });
    await expect(all404Provider.getUsage({ regulationId: "m-d" })).rejects.toThrow(UpstreamError);

    const species500Provider = new PikalyticsProvider({
      cache: new MemoryCacheStore(),
      fetchImpl: async (input) => {
        const path = new URL(String(input)).pathname;
        if (path.endsWith("/gen9championsvgc2026regmd")) {
          return textResponse(PIKALYTICS_INDEX_MD);
        }
        if (path.endsWith("/Garchomp")) {
          return textResponse("server error", 500);
        }
        return textResponse(PIKALYTICS_NO_NATURE_MD);
      },
    });
    await expect(species500Provider.getUsage({ regulationId: "m-d" })).rejects.toThrow(
      UpstreamError,
    );
  });
});

describe("PokepasteProvider & combineTeamSources", () => {
  it("merges provider teams, teamUrls, and raw pastes without dropping any source", async () => {
    const fetchImpl: FetchLike = async () => textResponse(SAMPLE_PASTE_WITH_MEGA);
    const pokepasteProvider = new PokepasteProvider({
      fetchImpl,
      cache: new MemoryCacheStore(),
    });

    const existingTeam: Team = {
      id: "provider-team-1",
      name: "From Provider",
      regulationId: "m-d",
      sourceProvider: "smogon",
      pokemon: [],
    };

    const result = await combineTeamSources({
      regulationId: "m-d",
      providerTeams: [existingTeam],
      teamUrls: ["https://pokepast.es/team-url-1"],
      pastes: [SAMPLE_PASTE_WITH_MEGA],
      pokepasteProvider,
    });

    expect(result.teams).toHaveLength(3);
    expect(result.teams[0]!.id).toBe("provider-team-1");
    expect(result.teams[1]!.sourceUrl).toBe("https://pokepast.es/team-url-1");
    expect(result.teams[2]!.sourceProvider).toBe("pokepaste");
    expect(result.teams[1]!.id).not.toBe(result.teams[2]!.id);
  });

  it("rejects non-allowlisted teamUrls before fetching", async () => {
    let called = false;
    const fetchImpl: FetchLike = async () => {
      called = true;
      return textResponse("should not happen");
    };
    const pokepasteProvider = new PokepasteProvider({
      fetchImpl,
      cache: new MemoryCacheStore(),
    });

    await expect(
      combineTeamSources({
        regulationId: "m-d",
        teamUrls: ["http://169.254.169.254/latest/meta-data/"],
        pastes: [SAMPLE_PASTE_WITH_MEGA],
        pokepasteProvider,
      }),
    ).rejects.toThrow(PasteUrlError);
    expect(called).toBe(false);
  });
});
