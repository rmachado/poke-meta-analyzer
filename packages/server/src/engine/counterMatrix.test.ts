import {
  CHAMPIONS_LEVEL,
  CounterMatrixSchema,
  deriveIsMega,
  getSpecies,
  totalSp,
  type NatureName,
  type PokemonSet,
  type StatLine,
  type ThreatModel,
} from "@poke-meta-analyzer/shared";
import { describe, expect, it } from "vitest";
import type { UsageProfile } from "../providers/base.js";
import { buildCounterMatrix, selectCounterCandidates } from "./counterMatrix.js";
import { buildPoolBenchmarkSpread, buildRosterPool, type RosterPoolCandidate } from "./rosterPool.js";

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
    nature: overrides.nature ?? "Serious",
    sps: overrides.sps ?? { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
    ...(overrides.ivs ? { ivs: overrides.ivs } : {}),
    moves: overrides.moves ?? ["Protect", "Tackle"],
    isMega: deriveIsMega(resolved.name, item),
    types: [...resolved.types],
  };
}

function makeThreatModel(threatSet: PokemonSet, usagePercent = 40): ThreatModel {
  return {
    regulationId: "m-d",
    sourceSummary: "test fixture",
    totalTeams: 10,
    threats: [
      {
        pokemon: threatSet,
        teamsUsedOn: 4,
        usagePercent,
        itemDistribution: threatSet.item ? { [threatSet.item]: 100 } : {},
        abilityDistribution: threatSet.ability ? { [threatSet.ability]: 100 } : {},
        moveDistribution: Object.fromEntries(threatSet.moves.map((m) => [m, 100])),
        teammates: {},
        commonSpreads: [{ nature: threatSet.nature, sps: threatSet.sps, percent: 100 }],
      },
    ],
    cores: [],
    archetypes: [],
    speedLadder: [],
    generatedAt: "2026-12-31T00:00:00.000Z",
  };
}

describe("rosterPool", () => {
  it("assigns Jolly to fast physical attackers (baseSpe >= 95) with valid <= 66 SP spreads", async () => {
    const pool = await buildRosterPool({
      regulationId: "m-d",
      includeSpeciesIds: ["garchomp", "tyranitar", "gengar", "chandelure", "charizardmegay"],
    });

    const byId = new Map(pool.map((c) => [c.set.speciesId, c]));
    const garchomp = byId.get("garchomp");
    expect(garchomp).toBeDefined();
    expect(garchomp!.set.nature).toBe("Jolly");
    expect(totalSp(garchomp!.set.sps)).toBeLessThanOrEqual(66);
    expect(garchomp!.set.sps.atk).toBe(32);
    expect(garchomp!.set.sps.spe).toBe(32);

    // Slow physical -> Adamant
    const tyranitar = byId.get("tyranitar");
    expect(tyranitar?.set.nature).toBe("Adamant");
    expect(totalSp(tyranitar!.set.sps)).toBeLessThanOrEqual(66);

    // Fast special -> Timid
    const gengar = byId.get("gengar");
    expect(gengar?.set.nature).toBe("Timid");

    // Slow special -> Modest (base Atk 55, SpA 145, Spe 80)
    const chandelure = byId.get("chandelure");
    expect(chandelure?.set.nature).toBe("Modest");

    // Verify fast physical spread helper on Barraskewda-like & Chien-Pao-like stats
    expect(buildPoolBenchmarkSpread({ hp: 61, atk: 123, def: 60, spa: 60, spd: 50, spe: 136 }).nature).toBe("Jolly");
    expect(buildPoolBenchmarkSpread({ hp: 80, atk: 120, def: 80, spa: 90, spd: 65, spe: 135 }).nature).toBe("Jolly");

    // Mega form holds its proper Mega Stone if legal in Reg M-D
    const megaZardY = byId.get("charizardmegay");
    if (megaZardY) {
      expect(megaZardY.set.isMega).toBe(true);
      expect(megaZardY.set.item).toBe("Charizardite Y");
    }
  });

  it("uses observed usage item, ability, moves, and SP spread when usageSnapshot is provided", async () => {
    const usageSnapshot: Record<string, UsageProfile> = {
      garchomp: {
        species: "Garchomp",
        speciesId: "garchomp",
        usagePercent: 32.5,
        abilities: { "Rough Skin": 100 },
        items: { "Choice Scarf": 85 },
        moves: { Earthquake: 95, "Dragon Claw": 80, "Rock Slide": 70, Stomping: 10 },
        teammates: {},
        spreads: [
          {
            nature: "Adamant",
            sps: { hp: 4, atk: 30, def: 0, spa: 0, spd: 0, spe: 32 },
            percent: 60,
          },
        ],
      },
    };

    const pool = await buildRosterPool({
      regulationId: "m-d",
      usageSnapshot,
      includeSpeciesIds: ["garchomp"],
    });

    expect(pool).toHaveLength(1);
    const cand = pool[0]!;
    expect(cand.isFromUsage).toBe(true);
    expect(cand.usagePercent).toBe(32.5);
    expect(cand.set.item).toBe("Choice Scarf");
    expect(cand.set.ability).toBe("Rough Skin");
    expect(cand.set.nature).toBe("Adamant");
    expect(cand.set.sps).toEqual({ hp: 4, atk: 30, def: 0, spa: 0, spd: 0, spe: 32 });
    expect(cand.set.moves).toContain("Earthquake");
  });
});

describe("counterMatrix", () => {
  it("ranks an OHKO+survive/outspeed counter strictly above a frail OHKO'd mon despite higher usage", async () => {
    // Threat: Weavile (weak to Fighting 4x) with exact observed spread/item/ability.
    const weavileThreat = makeSet("Weavile", {
      item: "Focus Sash",
      ability: "Pressure",
      nature: "Jolly",
      sps: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 },
      moves: ["Triple Axel", "Knock Off", "Ice Shard", "Protect"],
    });
    const weavileModel = makeThreatModel(weavileThreat, 35);

    // True fast offensive counter (0% usage)
    const trueCounter: RosterPoolCandidate = {
      set: makeSet("Infernape", {
        item: "Life Orb",
        ability: "Blaze",
        nature: "Jolly",
        sps: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 },
        moves: ["Close Combat", "Flare Blitz", "Fake Out", "Protect"],
      }),
      baseStats: { hp: 76, atk: 104, def: 71, spa: 104, spd: 71, spe: 108 },
      usagePercent: 0,
      isFromUsage: false,
    };

    // Bulky counter (0% usage): survives Weavile AND guarantees OHKO back
    const bulkyCounter: RosterPoolCandidate = {
      set: makeSet("Hitmontop", {
        item: "Sitrus Berry",
        ability: "Intimidate",
        nature: "Adamant",
        sps: { hp: 32, atk: 32, def: 2, spa: 0, spd: 0, spe: 0 },
        moves: ["Close Combat", "Fake Out", "Wide Guard", "Protect"],
      }),
      baseStats: { hp: 50, atk: 95, def: 95, spa: 35, spd: 110, spe: 70 },
      usagePercent: 0,
      isFromUsage: false,
    };

    // Frail high-usage mon (90% usage!) that gets OHKO'd by Weavile's Knock Off/Triple Axel and is slower
    const frailHighUsage: RosterPoolCandidate = {
      set: makeSet("Chandelure", {
        item: "Choice Specs",
        ability: "Flash Fire",
        nature: "Modest",
        sps: { hp: 32, atk: 0, def: 0, spa: 32, spd: 2, spe: 0 },
        moves: ["Shadow Ball", "Flamethrower", "Trick Room", "Protect"],
      }),
      baseStats: { hp: 60, atk: 55, def: 90, spa: 145, spd: 90, spe: 80 },
      usagePercent: 90,
      isFromUsage: true,
    };

    const matrix = await buildCounterMatrix(weavileModel, {
      pool: [frailHighUsage, bulkyCounter, trueCounter],
      topPerThreat: 10,
      generatedAt: "2026-12-31T00:00:00.000Z",
    });

    expect(() => CounterMatrixSchema.parse(matrix)).not.toThrow();
    expect(matrix.regulationId).toBe("m-d");
    expect(matrix.threats).toHaveLength(1);

    const counters = matrix.threats[0]!.counters;
    expect(counters.length).toBe(3);

    const hitmontopEntry = counters.find((c) => c.pokemon.species === "Hitmontop")!;
    const chandelureEntry = counters.find((c) => c.pokemon.species === "Chandelure")!;

    expect(hitmontopEntry.roles).toContain("ohko-check");
    expect(hitmontopEntry.roles).toContain("fake-out-pivot");
    expect(hitmontopEntry.surviveVerdict).toBe("always");
    expect(chandelureEntry.surviveVerdict).toBe("never");
    expect(chandelureEntry.roles).toContain("speed-control");

    expect(counters.indexOf(hitmontopEntry)).toBeLessThan(counters.indexOf(chandelureEntry));
    expect(hitmontopEntry.score).toBeGreaterThan(chandelureEntry.score);

    // Ensure threat's real observed spread/item/ability was preserved intact.
    expect(matrix.threats[0]!.threatPokemon.item).toBe("Focus Sash");
    expect(matrix.threats[0]!.threatPokemon.nature).toBe("Jolly");
    expect(matrix.threats[0]!.threatPokemon.sps).toEqual({
      hp: 2,
      atk: 32,
      def: 0,
      spa: 0,
      spd: 0,
      spe: 32,
    });
  });

  it("assigns weather-setter and redirector roles accurately", async () => {
    const pelipper: RosterPoolCandidate = {
      set: makeSet("Pelipper", {
        ability: "Drizzle",
        moves: ["Hurricane", "Weather Ball", "Tailwind", "Protect"],
      }),
      baseStats: { hp: 60, atk: 50, def: 100, spa: 95, spd: 70, spe: 65 },
      usagePercent: 10,
      isFromUsage: true,
    };
    const amoonguss: RosterPoolCandidate = {
      set: makeSet("Amoonguss", {
        ability: "Regenerator",
        moves: ["Spore", "Rage Powder", "Pollen Puff", "Protect"],
      }),
      baseStats: { hp: 114, atk: 85, def: 70, spa: 85, spd: 80, spe: 30 },
      usagePercent: 10,
      isFromUsage: true,
    };
    const threatModel = makeThreatModel(
      makeSet("Garchomp", {
        ability: "Rough Skin",
        nature: "Jolly",
        sps: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 },
        moves: ["Earthquake", "Dragon Claw", "Rock Slide", "Protect"],
      }),
    );

    const matrix = await buildCounterMatrix(threatModel, { pool: [pelipper, amoonguss] });
    const counters = matrix.threats[0]!.counters;
    expect(counters.find((c) => c.pokemon.species === "Pelipper")?.roles).toContain("weather-setter");
    expect(counters.find((c) => c.pokemon.species === "Pelipper")?.roles).toContain("speed-control");
    expect(counters.find((c) => c.pokemon.species === "Amoonguss")?.roles).toContain("redirector");
  });

  it("inverts directional field options when computing threatReturn in counterMatrix", async () => {
    const garchomp: RosterPoolCandidate = {
      set: makeSet("Garchomp", {
        item: "",
        ability: "Rough Skin",
        nature: "Jolly",
        sps: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 },
        moves: ["Earthquake", "Protect"],
      }),
      baseStats: { hp: 108, atk: 130, def: 95, spa: 80, spd: 85, spe: 102 },
      usagePercent: 25,
      isFromUsage: true,
    };
    const tyranitarModel = makeThreatModel(
      makeSet("Tyranitar", {
        item: "",
        ability: "Sand Stream",
        nature: "Adamant",
        sps: { hp: 32, atk: 32, def: 0, spa: 0, spd: 2, spe: 0 },
        moves: ["Stone Edge", "Protect"],
      }),
    );

    const baseline = (await buildCounterMatrix(tyranitarModel, { pool: [garchomp] })).threats[0]!
      .counters[0]!;
    const boosted = (
      await buildCounterMatrix(tyranitarModel, {
        pool: [garchomp],
        field: { attackerBoosts: { atk: 6 }, isHelpingHand: true, isCrit: true },
      })
    ).threats[0]!.counters[0]!;

    expect(boosted.bestAttack.maxPercent).toBeGreaterThan(baseline.bestAttack.maxPercent);
    expect(boosted.threatReturn.minPercent).toBe(baseline.threatReturn.minPercent);
    expect(boosted.threatReturn.maxPercent).toBe(baseline.threatReturn.maxPercent);
    expect(boosted.surviveVerdict).toBe("always");
  });

  it("returns all matching candidates beyond topPerThreat without a per-filter cap when ensureFilterCoverage is true", async () => {
    const threatModel = makeThreatModel(
      makeSet("Garchomp", {
        ability: "Rough Skin",
        nature: "Jolly",
        sps: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 },
        moves: ["Earthquake", "Dragon Claw", "Rock Slide", "Protect"],
      }),
    );

    const fillers: RosterPoolCandidate[] = Array.from({ length: 10 }, () => ({
      set: makeSet("Baxcalibur", {
        item: "Loaded Dice",
        ability: "Thermal Exchange",
        nature: "Jolly",
        sps: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 },
        moves: ["Icicle Spear", "Ice Shard", "Glaive Rush", "Protect"],
      }),
      baseStats: { hp: 115, atk: 145, def: 92, spa: 75, spd: 86, spe: 87 },
      usagePercent: 0,
      isFromUsage: false,
    }));

    // Five redirectors outside top 10 with identical surviveVerdict/usage bucket.
    const redirectors: RosterPoolCandidate[] = Array.from({ length: 5 }, () => ({
      set: makeSet("Amoonguss", {
        item: "Rocky Helmet",
        ability: "Regenerator",
        nature: "Bold",
        sps: { hp: 32, atk: 0, def: 32, spa: 0, spd: 2, spe: 0 },
        moves: ["Spore", "Rage Powder", "Pollen Puff", "Protect"],
      }),
      baseStats: { hp: 114, atk: 85, def: 70, spa: 85, spd: 80, spe: 30 },
      usagePercent: 0,
      isFromUsage: false,
    }));

    const pool = [...fillers, ...redirectors];
    const sliced = await buildCounterMatrix(threatModel, {
      pool,
      topPerThreat: 10,
      ensureFilterCoverage: false,
    });
    expect(sliced.threats[0]!.counters.length).toBe(10);
    expect(sliced.threats[0]!.counters.some((c) => c.pokemon.speciesId === "amoonguss")).toBe(false);

    const covered = await buildCounterMatrix(threatModel, {
      pool,
      topPerThreat: 10,
      ensureFilterCoverage: true,
    });
    expect(covered.threats[0]!.counters.length).toBe(15);
    const redirectorMatches = covered.threats[0]!.counters.filter(
      (c) => c.roles.includes("redirector"),
    );
    expect(redirectorMatches.length).toBe(5);

    // Also verify selectCounterCandidates retains ranks 11..15 directly (no cap of 3).
    const baseCandidate = covered.threats[0]!.counters[0]!;
    const ranked = [
      ...Array.from({ length: 10 }, (_, idx) => ({
        ...baseCandidate,
        pokemon: { ...baseCandidate.pokemon, species: `Top${idx + 1}`, speciesId: `top${idx + 1}` },
        roles: ["ohko-check" as const],
        surviveVerdict: "always" as const,
        usagePercent: 0,
        isFromUsage: false,
      })),
      ...Array.from({ length: 5 }, (_, idx) => ({
        ...baseCandidate,
        pokemon: {
          ...baseCandidate.pokemon,
          species: `Redirector${idx + 1}`,
          speciesId: `redirector${idx + 1}`,
        },
        roles: ["redirector" as const],
        surviveVerdict: "never" as const,
        usagePercent: 0,
        isFromUsage: false,
      })),
    ];
    expect(selectCounterCandidates(ranked, 10, false).length).toBe(10);
    expect(
      selectCounterCandidates(ranked, 10, true)
        .filter((c) => c.roles.includes("redirector"))
        .map((c) => c.pokemon.speciesId),
    ).toEqual(["redirector1", "redirector2", "redirector3", "redirector4", "redirector5"]);
  });
});
