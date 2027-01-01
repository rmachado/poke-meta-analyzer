import { describe, expect, it } from "vitest";
import type { CounterCandidate, MetaThreat, ThreatModel } from "../../types";
import {
  clampUsageBarWidth,
  computeSpeedLadderRows,
  filterCounters,
  filterThreats,
  formatKoBadge,
} from "./metaUtils";

function makeThreat(overrides: Partial<MetaThreat> & Pick<MetaThreat["pokemon"], "species" | "speciesId">): MetaThreat {
  const { species, speciesId, ...rest } = overrides;
  return {
    pokemon: {
      species,
      speciesId,
      dexNum: 445,
      item: "Life Orb",
      ability: "Rough Skin",
      level: 50,
      nature: "Jolly",
      sps: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 },
      moves: ["Earthquake", "Protect"],
      isMega: false,
      types: ["Dragon", "Ground"],
      ...rest.pokemon,
    },
    teamsUsedOn: rest.teamsUsedOn ?? 5,
    usagePercent: rest.usagePercent ?? 50,
    itemDistribution: rest.itemDistribution ?? { "Life Orb": 60 },
    abilityDistribution: rest.abilityDistribution ?? { "Rough Skin": 100 },
    moveDistribution: rest.moveDistribution ?? { Protect: 85, Earthquake: 90 },
    teammates: rest.teammates ?? {},
    commonSpreads: rest.commonSpreads ?? [],
  };
}

function makeCounter(overrides: Partial<CounterCandidate> = {}): CounterCandidate {
  return {
    pokemon: {
      species: "Rillaboom",
      speciesId: "rillaboom",
      dexNum: 812,
      item: "Assault Vest",
      ability: "Grassy Surge",
      level: 50,
      nature: "Adamant",
      sps: { hp: 32, atk: 32, def: 2, spa: 0, spd: 0, spe: 0 },
      moves: ["Grassy Glide", "Fake Out", "Wood Hammer", "U-turn"],
      isMega: false,
      types: ["Grass"],
    },
    threatSpecies: "Basculegion",
    threatSpeciesId: "basculegion",
    bestAttack: {
      move: "Grassy Glide",
      moveType: "Grass",
      category: "Physical",
      rolls: [100],
      minDamage: 100,
      maxDamage: 118,
      minPercent: 85,
      maxPercent: 101,
      defenderHp: 195,
      effectiveness: 2,
      koChance: { n: 1, chance: 0.75, text: "75% chance to OHKO" },
      desc: "Grassy Glide vs. Basculegion",
    },
    threatReturn: {
      move: "Wave Crash",
      moveType: "Water",
      category: "Physical",
      rolls: [60],
      minDamage: 60,
      maxDamage: 72,
      minPercent: 30,
      maxPercent: 36,
      defenderHp: 207,
      effectiveness: 0.5,
      koChance: { n: 3, chance: 1, text: "guaranteed 3HKO" },
      desc: "Wave Crash vs. Rillaboom",
    },
    surviveVerdict: "always",
    survivesTwoHits: true,
    speedNormal: "slower",
    speedTailwind: "outspeeds",
    speedTrickRoom: "outspeeds",
    roles: ["ohko-check", "bulky-check", "fake-out-pivot"],
    matchupTier: 4,
    surviveTier: 3,
    speedTier: 0,
    usagePercent: 28.4,
    score: 90,
    isFromUsage: true,
    ...overrides,
  };
}

describe("metaUtils", () => {
  it("keeps move usage bar width uncapped up to 100%", () => {
    expect(clampUsageBarWidth(85)).toBe(85);
    expect(clampUsageBarWidth(97.3)).toBe(97.3);
    expect(clampUsageBarWidth(120)).toBe(100);
    expect(clampUsageBarWidth(-5)).toBe(0);
  });

  it("formats KO badges cleanly", () => {
    expect(formatKoBadge({ n: 1, chance: 1, text: "guaranteed OHKO" }).label).toBe("OHKO");
    expect(formatKoBadge({ n: 2, chance: 1, text: "guaranteed 2HKO" }).label).toBe("2HKO");
    expect(formatKoBadge({ n: 3, chance: 1, text: "guaranteed 3HKO" }).label).toBe("3HKO");
    expect(formatKoBadge({ n: 0, chance: 0, text: "no attacking move" }).label).toBe("—");
  });

  it("filters threats by search text, type, and core species", () => {
    const threats: MetaThreat[] = [
      makeThreat({
        species: "Garchomp",
        speciesId: "garchomp",
        pokemon: {
          species: "Garchomp",
          speciesId: "garchomp",
          dexNum: 445,
          item: "Life Orb",
          ability: "Rough Skin",
          level: 50,
          nature: "Jolly",
          sps: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 },
          moves: ["Earthquake", "Protect"],
          isMega: false,
          types: ["Dragon", "Ground"],
        },
      }),
      makeThreat({
        species: "Incineroar",
        speciesId: "incineroar",
        pokemon: {
          species: "Incineroar",
          speciesId: "incineroar",
          dexNum: 727,
          item: "Sitrus Berry",
          ability: "Intimidate",
          level: 50,
          nature: "Careful",
          sps: { hp: 32, atk: 0, def: 16, spa: 0, spd: 18, spe: 0 },
          moves: ["Fake Out", "Flare Blitz"],
          isMega: false,
          types: ["Fire", "Dark"],
        },
        itemDistribution: { "Sitrus Berry": 70 },
        abilityDistribution: { Intimidate: 100 },
        moveDistribution: { "Fake Out": 98, "Flare Blitz": 88 },
      }),
    ];

    expect(
      filterThreats(threats, { search: "intimidate", typeFilter: "", coreSpecies: null }).map(
        (t) => t.pokemon.speciesId,
      ),
    ).toEqual(["incineroar"]);

    expect(
      filterThreats(threats, { search: "", typeFilter: "Ground", coreSpecies: null }).map(
        (t) => t.pokemon.speciesId,
      ),
    ).toEqual(["garchomp"]);

    expect(
      filterThreats(threats, {
        search: "",
        typeFilter: "",
        coreSpecies: ["Incineroar", "Rillaboom"],
      }).map((t) => t.pokemon.speciesId),
    ).toEqual(["incineroar"]);
  });

  it("filters counters by role, survivability, and meta relevance", () => {
    const counters = [
      makeCounter({
        roles: ["ohko-check", "fake-out-pivot"],
        surviveVerdict: "always",
        isFromUsage: true,
        usagePercent: 28,
      }),
      makeCounter({
        pokemon: {
          ...makeCounter().pokemon,
          species: "Gastrodon",
          speciesId: "gastrodon",
        },
        roles: ["bulky-check"],
        surviveVerdict: "roll",
        isFromUsage: false,
        usagePercent: 0,
      }),
      makeCounter({
        pokemon: {
          ...makeCounter().pokemon,
          species: "Weavile",
          speciesId: "weavile",
        },
        roles: ["ohko-check"],
        surviveVerdict: "never",
        isFromUsage: true,
        usagePercent: 4,
      }),
    ];

    expect(
      filterCounters(counters, {
        roleFilter: "ohko-check",
        minSurvive: "all",
        metaOnly: false,
      }).map((c) => c.pokemon.speciesId),
    ).toEqual(["rillaboom", "weavile"]);

    expect(
      filterCounters(counters, {
        roleFilter: "all",
        minSurvive: "always",
        metaOnly: false,
      }).map((c) => c.pokemon.speciesId),
    ).toEqual(["rillaboom"]);

    expect(
      filterCounters(counters, {
        roleFilter: "all",
        minSurvive: "roll",
        metaOnly: true,
      }).map((c) => c.pokemon.speciesId),
    ).toEqual(["rillaboom"]);
  });

  it("applies Tailwind, weather abilities (active only), and Trick Room reversal on Speed Ladder", () => {
    const model: ThreatModel = {
      regulationId: "m-d",
      sourceSummary: "Test",
      totalTeams: 10,
      generatedAt: "2027-01-01T00:00:00.000Z",
      cores: [],
      archetypes: [],
      threats: [
        makeThreat({
          species: "Pelipper",
          speciesId: "pelipper",
          pokemon: {
            species: "Pelipper",
            speciesId: "pelipper",
            dexNum: 279,
            item: "Damp Rock",
            ability: "Drizzle",
            level: 50,
            nature: "Modest",
            sps: { hp: 32, atk: 0, def: 0, spa: 32, spd: 2, spe: 0 },
            moves: ["Weather Ball", "Hurricane"],
            isMega: false,
            types: ["Water", "Flying"],
          },
        }),
        makeThreat({
          species: "Kingdra",
          speciesId: "kingdra",
          pokemon: {
            species: "Kingdra",
            speciesId: "kingdra",
            dexNum: 230,
            item: "Life Orb",
            ability: "Swift Swim",
            level: 50,
            nature: "Modest",
            sps: { hp: 2, atk: 0, def: 0, spa: 32, spd: 0, spe: 32 },
            moves: ["Muddy Water", "Draco Meteor"],
            isMega: false,
            types: ["Water", "Dragon"],
          },
        }),
        makeThreat({
          species: "Garchomp",
          speciesId: "garchomp",
          pokemon: {
            species: "Garchomp",
            speciesId: "garchomp",
            dexNum: 445,
            item: "Life Orb",
            ability: "Rough Skin",
            level: 50,
            nature: "Jolly",
            sps: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 },
            moves: ["Earthquake", "Protect"],
            isMega: false,
            types: ["Dragon", "Ground"],
          },
        }),
        makeThreat({
          species: "Kingdra",
          speciesId: "kingdrasniper",
          pokemon: {
            species: "Kingdra",
            speciesId: "kingdrasniper",
            dexNum: 230,
            item: "Scope Lens",
            ability: "Sniper",
            level: 50,
            nature: "Modest",
            sps: { hp: 2, atk: 0, def: 0, spa: 32, spd: 0, spe: 32 },
            moves: ["Focus Energy", "Draco Meteor"],
            isMega: false,
            types: ["Water", "Dragon"],
          },
        }),
      ],
      speedLadder: [
        {
          species: "Garchomp",
          speciesId: "garchomp",
          isMega: false,
          item: "Life Orb",
          ability: "Rough Skin",
          nature: "Jolly",
          speSp: 32,
          baseSpeed: 102,
          effectiveSpeed: 169,
          tailwindSpeed: 338,
          notes: [],
        },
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
          species: "Kingdra",
          speciesId: "kingdrasniper",
          isMega: false,
          item: "Scope Lens",
          ability: "Sniper",
          nature: "Modest",
          speSp: 32,
          baseSpeed: 85,
          effectiveSpeed: 137,
          tailwindSpeed: 274,
          notes: [],
        },
        {
          species: "Pelipper",
          speciesId: "pelipper",
          isMega: false,
          item: "Damp Rock",
          ability: "Drizzle",
          nature: "Modest",
          speSp: 0,
          baseSpeed: 65,
          effectiveSpeed: 85,
          tailwindSpeed: 170,
          notes: [],
        },
      ],
    };

    const normal = computeSpeedLadderRows(model, {
      tailwind: false,
      trickRoom: false,
      weather: "",
    });
    expect(normal[0]?.entry.speciesId).toBe("garchomp");
    expect(normal[0]?.effectiveSpeed).toBe(169);
    expect(normal[normal.length - 1]?.entry.speciesId).toBe("pelipper");
    expect(normal.every((r) => !r.isFastestUnderTr)).toBe(true);

    // Rain doubles ONLY active Swift Swim Kingdra, NOT Sniper Kingdra
    const rain = computeSpeedLadderRows(model, {
      tailwind: false,
      trickRoom: false,
      weather: "Rain",
    });
    expect(rain[0]?.entry.speciesId).toBe("kingdra");
    expect(rain[0]?.effectiveSpeed).toBe(274);
    expect(rain.find((r) => r.entry.speciesId === "kingdrasniper")?.effectiveSpeed).toBe(137);

    // Tailwind doubles all speeds
    const tw = computeSpeedLadderRows(model, {
      tailwind: true,
      trickRoom: false,
      weather: "",
    });
    expect(tw.find((r) => r.entry.speciesId === "garchomp")?.effectiveSpeed).toBe(338);

    // Trick Room reverses order and marks lowest speed as fastest under TR
    const tr = computeSpeedLadderRows(model, {
      tailwind: false,
      trickRoom: true,
      weather: "",
    });
    expect(tr[0]?.entry.speciesId).toBe("pelipper");
    expect(tr[0]?.isFastestUnderTr).toBe(true);
    expect(tr[tr.length - 1]?.entry.speciesId).toBe("garchomp");
    expect(tr[tr.length - 1]?.isFastestUnderTr).toBe(false);
  });

  it("recalculates duplicate-species Speed Ladder variants using each entry's own item and ability", () => {
    const model: ThreatModel = {
      regulationId: "m-d",
      sourceSummary: "Variant Test",
      totalTeams: 10,
      generatedAt: "2027-01-01T00:00:00.000Z",
      cores: [],
      archetypes: [],
      threats: [
        makeThreat({
          species: "Kingdra",
          speciesId: "kingdra",
          pokemon: {
            species: "Kingdra",
            speciesId: "kingdra",
            dexNum: 230,
            item: "Scope Lens",
            ability: "Sniper",
            level: 50,
            nature: "Modest",
            sps: { hp: 2, atk: 0, def: 0, spa: 32, spd: 0, spe: 32 },
            moves: ["Focus Energy", "Draco Meteor"],
            isMega: false,
            types: ["Water", "Dragon"],
          },
        }),
        makeThreat({
          species: "Garchomp",
          speciesId: "garchomp",
          pokemon: {
            species: "Garchomp",
            speciesId: "garchomp",
            dexNum: 445,
            item: "Life Orb",
            ability: "Rough Skin",
            level: 50,
            nature: "Jolly",
            sps: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 },
            moves: ["Earthquake", "Protect"],
            isMega: false,
            types: ["Dragon", "Ground"],
          },
        }),
      ],
      speedLadder: [
        {
          species: "Garchomp",
          speciesId: "garchomp",
          isMega: false,
          item: "Life Orb",
          ability: "Rough Skin",
          nature: "Jolly",
          speSp: 32,
          baseSpeed: 102,
          effectiveSpeed: 169,
          tailwindSpeed: 338,
          notes: [],
        },
        {
          species: "Garchomp",
          speciesId: "garchomp",
          isMega: false,
          item: "Choice Scarf",
          ability: "Rough Skin",
          nature: "Jolly",
          speSp: 32,
          baseSpeed: 102,
          effectiveSpeed: 253,
          tailwindSpeed: 507,
          notes: ["Choice Scarf"],
        },
        {
          species: "Kingdra",
          speciesId: "kingdra",
          isMega: false,
          item: "Scope Lens",
          ability: "Sniper",
          nature: "Modest",
          speSp: 32,
          baseSpeed: 85,
          effectiveSpeed: 137,
          tailwindSpeed: 274,
          notes: [],
        },
        {
          species: "Kingdra",
          speciesId: "kingdra",
          isMega: false,
          item: "Scope Lens",
          ability: "Swift Swim",
          nature: "Modest",
          speSp: 32,
          baseSpeed: 85,
          effectiveSpeed: 137,
          tailwindSpeed: 274,
          notes: ["Swift Swim (Rain)"],
        },
      ],
    };

    const normal = computeSpeedLadderRows(model, {
      tailwind: false,
      trickRoom: false,
      weather: "",
    });
    const scarfGarchomp = normal.find(
      (r) => r.entry.speciesId === "garchomp" && r.entry.item === "Choice Scarf",
    );
    const orbGarchomp = normal.find(
      (r) => r.entry.speciesId === "garchomp" && r.entry.item === "Life Orb",
    );
    expect(scarfGarchomp?.effectiveSpeed).toBe(253);
    expect(orbGarchomp?.effectiveSpeed).toBe(169);

    // Rain doubles ONLY the Swift Swim Kingdra variant, NOT the representative Sniper Kingdra
    const rain = computeSpeedLadderRows(model, {
      tailwind: false,
      trickRoom: false,
      weather: "Rain",
    });
    const swiftSwimKingdra = rain.find(
      (r) => r.entry.speciesId === "kingdra" && r.entry.ability === "Swift Swim",
    );
    const sniperKingdra = rain.find(
      (r) => r.entry.speciesId === "kingdra" && r.entry.ability === "Sniper",
    );
    expect(swiftSwimKingdra?.effectiveSpeed).toBe(274);
    expect(sniperKingdra?.effectiveSpeed).toBe(137);
  });
});
