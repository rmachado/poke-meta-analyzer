import {
  CHAMPIONS_LEVEL,
  MetaThreatSchema,
  ThreatModelSchema,
  calcEffectiveSpeed,
  deriveIsMega,
  getSpecies,
  type CalcPokemonInput,
  type NatureName,
  type PokemonSet,
  type RegulationId,
  type StatLine,
  type Team,
} from "@poke-meta-analyzer/shared";
import { describe, expect, it } from "vitest";
import { parseSmogonChaos, type SmogonChaosFile, type UsageProfile } from "../providers/index.js";
import {
  buildBenchmarkSpread,
  buildSpeedLadder,
  buildThreatModelFromTeams,
  buildThreatModelFromUsage,
  deduplicateTeams,
  detectCores,
} from "./threatModel.js";

const FIXED_TIME = "2026-12-31T00:00:00.000Z";
const DEFAULT_REG: RegulationId = "m-d";

function makeSet(
  speciesName: string,
  overrides: Partial<PokemonSet> & { sps?: StatLine; nature?: NatureName | "" } = {},
): PokemonSet {
  const resolved = getSpecies(speciesName, DEFAULT_REG);
  const species = resolved ? resolved.name : speciesName;
  const speciesId = resolved ? resolved.id : speciesName.toLowerCase();
  const dexNum = resolved ? resolved.num : 0;
  const item = overrides.item ?? "";
  const isMega = deriveIsMega(species, item);

  return {
    species,
    speciesId,
    dexNum,
    item,
    ability: overrides.ability ?? (resolved?.abilities[0] ?? ""),
    level: CHAMPIONS_LEVEL,
    nature: overrides.nature ?? "Adamant",
    sps: overrides.sps ?? { hp: 32, atk: 32, def: 0, spa: 0, spd: 2, spe: 0 },
    ...(overrides.ivs ? { ivs: overrides.ivs } : {}),
    moves: overrides.moves ?? ["Protect", "Tackle"],
    isMega,
    ...(resolved ? { types: [...resolved.types] } : {}),
    ...(overrides.spreadMeta ? { spreadMeta: overrides.spreadMeta } : {}),
  };
}

function makeTeam(id: string, pokemon: PokemonSet[], regulationId: RegulationId = DEFAULT_REG): Team {
  return {
    id,
    name: `Team ${id}`,
    regulationId,
    pokemon,
  };
}

describe("threatModel engine", () => {
  it("computes exact usagePercent and per-set moveDistribution (100% NOT 25%)", () => {
    const customSpread: StatLine = { hp: 28, atk: 12, def: 16, spa: 0, spd: 10, spe: 0 };
    const flexPool = [
      "Dragonite",
      "Rillaboom",
      "Incineroar",
      "Farigiraf",
      "Garchomp",
      "Pelipper",
      "Basculegion",
      "Torkoal",
      "Lilligant-Hisui",
      "Gyarados",
    ];

    const teams: Team[] = [];
    for (let i = 0; i < 10; i++) {
      const f1 = makeSet(flexPool[i % flexPool.length]!, {
        item: "Sitrus Berry",
        moves: ["Protect", "Facade", "Earthquake", "Rock Slide"],
      });
      const f2 = makeSet(flexPool[(i + 3) % flexPool.length]!, {
        item: "Life Orb",
        moves: ["Protect", "Ice Beam", "Thunderbolt", "Flamethrower"],
      });
      const f3 = makeSet(flexPool[(i + 5) % flexPool.length]!, {
        item: "Safety Goggles",
        moves: ["Protect", "Encore", "Helping Hand", "Follow Me"],
      });

      const roster: PokemonSet[] = [f1, f2, f3];
      if (i < 6) {
        roster.push(
          makeSet("Kingambit", {
            item: i < 4 ? "Black Glasses" : "Assault Vest",
            ability: "Defiant",
            nature: "Adamant",
            sps: customSpread,
            moves: ["Protect", "Kowtow Cleave", "Sucker Punch", "Low Kick"],
          }),
        );
      } else {
        roster.push(
          makeSet("Tyranitar", {
            item: "Choice Band",
            ability: "Sand Stream",
            nature: "Adamant",
            sps: { hp: 32, atk: 32, def: 0, spa: 0, spd: 2, spe: 0 },
            moves: ["Rock Slide", "Knock Off", "Low Kick", "Protect"],
          }),
        );
      }

      teams.push(makeTeam(`team-${i + 1}`, roster));
    }

    const model = buildThreatModelFromTeams(teams, {
      regulationId: DEFAULT_REG,
      generatedAt: FIXED_TIME,
    });

    // Validates cleanly against shared Zod schema
    expect(() => ThreatModelSchema.parse(model)).not.toThrow();
    expect(model.totalTeams).toBe(10);

    const kingambit = model.threats.find((t) => t.pokemon.species === "Kingambit");
    expect(kingambit).toBeDefined();
    expect(kingambit!.teamsUsedOn).toBe(6);
    expect(kingambit!.usagePercent).toBe(60.0);
    expect(kingambit!.moveDistribution["Protect"]).toBe(100.0);
    expect(kingambit!.moveDistribution["Kowtow Cleave"]).toBe(100.0);
    expect(kingambit!.itemDistribution["Black Glasses"]).toBe(66.7);
    expect(kingambit!.itemDistribution["Assault Vest"]).toBe(33.3);
    expect(kingambit!.abilityDistribution["Defiant"]).toBe(100.0);
    // Preserves custom observed spread verbatim instead of overwriting with 32/32/2
    expect(kingambit!.pokemon.sps).toEqual(customSpread);
    expect(kingambit!.pokemon.nature).toBe("Adamant");
    expect(kingambit!.commonSpreads[0]).toEqual({
      nature: "Adamant",
      sps: customSpread,
      percent: 100,
    });
  });

  it("enriches missing spreads from Smogon usage snapshot and uses benchmark fallback only when unavailable", () => {
    const emptySps: StatLine = { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
    const teams = [
      makeTeam("t1", [
        makeSet("Incineroar", {
          item: "Sitrus Berry",
          ability: "Intimidate",
          nature: "",
          sps: emptySps,
          moves: ["Fake Out", "Flare Blitz", "Parting Shot", "Knock Off"],
        }),
        makeSet("Clefairy", {
          item: "Eviolite",
          ability: "Friend Guard",
          nature: "",
          sps: emptySps,
          moves: ["Follow Me", "Helping Hand", "Protect", "Moonblast"],
        }),
      ]),
    ];

    const snapshotSpread: StatLine = { hp: 30, atk: 4, def: 14, spa: 0, spd: 18, spe: 0 };
    const usageSnapshot: Record<string, UsageProfile> = {
      incineroar: {
        species: "Incineroar",
        speciesId: "incineroar",
        usagePercent: 55,
        abilities: { Intimidate: 100 },
        items: { "Sitrus Berry": 80 },
        moves: { "Fake Out": 98 },
        teammates: {},
        spreads: [{ nature: "Careful", sps: snapshotSpread, percent: 42 }],
      },
    };

    const model = buildThreatModelFromTeams(teams, {
      regulationId: DEFAULT_REG,
      usageSnapshot,
      generatedAt: FIXED_TIME,
    });

    const incin = model.threats.find((t) => t.pokemon.species === "Incineroar")!;
    expect(incin.pokemon.nature).toBe("Careful");
    expect(incin.pokemon.sps).toEqual(snapshotSpread);

    const clefairy = model.threats.find((t) => t.pokemon.species === "Clefairy")!;
    expect(clefairy.pokemon.isMega).toBe(false); // Eviolite must NEVER trigger Mega detection
    const benchmark = buildBenchmarkSpread("Clefairy", DEFAULT_REG);
    expect(clefairy.pokemon.sps).toEqual(benchmark.sps);
    expect(clefairy.pokemon.nature).toBe(benchmark.nature);
    expect(
      clefairy.pokemon.sps.hp +
        clefairy.pokemon.sps.atk +
        clefairy.pokemon.sps.def +
        clefairy.pokemon.sps.spa +
        clefairy.pokemon.sps.spd +
        clefairy.pokemon.sps.spe,
    ).toBe(66);
  });

  it("never overwrites observed spreads with Smogon snapshot spreads", () => {
    const observed: StatLine = { hp: 28, atk: 12, def: 16, spa: 0, spd: 10, spe: 0 };
    const teams = [
      makeTeam("t1", [
        makeSet("Incineroar", {
          item: "Safety Goggles",
          ability: "Intimidate",
          nature: "Impish",
          sps: observed,
          moves: ["Fake Out", "Knock Off", "Parting Shot", "Flare Blitz"],
        }),
      ]),
    ];

    const usageSnapshot: Record<string, UsageProfile> = {
      incineroar: {
        species: "Incineroar",
        speciesId: "incineroar",
        usagePercent: 55,
        abilities: { Intimidate: 100 },
        items: { "Sitrus Berry": 80 },
        moves: { "Fake Out": 98 },
        teammates: {},
        spreads: [
          {
            nature: "Adamant",
            sps: { hp: 32, atk: 32, def: 0, spa: 0, spd: 2, spe: 0 },
            percent: 90,
          },
        ],
      },
    };

    const model = buildThreatModelFromTeams(teams, {
      regulationId: DEFAULT_REG,
      usageSnapshot,
      generatedAt: FIXED_TIME,
    });

    const incin = model.threats[0]!;
    expect(incin.pokemon.nature).toBe("Impish");
    expect(incin.pokemon.sps).toEqual(observed);
  });

  it("deduplicates identical teams by ID and by canonical content hash", () => {
    const core = [
      makeSet("Kingambit", { item: "Black Glasses", moves: ["Protect", "Kowtow Cleave"] }),
      makeSet("Incineroar", { item: "Sitrus Berry", moves: ["Fake Out", "Protect"] }),
    ];
    const reordered = [
      makeSet("Incineroar", { item: "Sitrus Berry", moves: ["Protect", "Fake Out"] }),
      makeSet("Kingambit", { item: "Black Glasses", moves: ["Kowtow Cleave", "Protect"] }),
    ];
    const different = [
      makeSet("Rillaboom", { item: "Assault Vest", moves: ["Fake Out", "Grassy Glide"] }),
      makeSet("Dragonite", { item: "Choice Band", moves: ["Extreme Speed", "Outrage"] }),
    ];

    const deduped = deduplicateTeams(
      [
        makeTeam("id-1", core),
        makeTeam("id-1", different), // duplicate ID
        makeTeam("id-2", reordered), // identical content hash despite different order/ID
        makeTeam("id-3", different),
      ],
      DEFAULT_REG,
    );

    expect(deduped.map((t) => t.id)).toEqual(["id-1", "id-3"]);
  });

  it("detects 2-mon and 3-mon cores accurately even when every 6-mon team has differing flex slots", () => {
    const rainCore = [
      makeSet("Pelipper", { item: "Focus Sash", ability: "Drizzle", moves: ["Hurricane", "Protect"] }),
      makeSet("Basculegion", { item: "Life Orb", ability: "Swift Swim", moves: ["Wave Crash", "Protect"] }),
      makeSet("Rillaboom", { item: "Assault Vest", ability: "Grassy Surge", moves: ["Fake Out", "Grassy Glide"] }),
    ];

    const teams: Team[] = [
      makeTeam("r1", [...rainCore, makeSet("Incineroar"), makeSet("Farigiraf"), makeSet("Garchomp")]),
      makeTeam("r2", [...rainCore, makeSet("Dragonite"), makeSet("Kingambit"), makeSet("Clefairy")]),
      makeTeam("r3", [...rainCore, makeSet("Tyranitar"), makeSet("Excadrill"), makeSet("Gyarados")]),
      makeTeam("s1", [
        makeSet("Torkoal", { ability: "Drought" }),
        makeSet("Lilligant-Hisui", { ability: "Chlorophyll" }),
        makeSet("Farigiraf"),
        makeSet("Incineroar"),
        makeSet("Dragonite"),
        makeSet("Kingambit"),
      ]),
      makeTeam("s2", [
        makeSet("Torkoal", { ability: "Drought" }),
        makeSet("Lilligant-Hisui", { ability: "Chlorophyll" }),
        makeSet("Meganium"),
        makeSet("Yanmega"),
        makeSet("Steelix"),
        makeSet("Snorlax"),
      ]),
    ];

    const cores = detectCores(teams, DEFAULT_REG);

    const pelBasc = cores.find(
      (c) => c.size === 2 && c.species.includes("Pelipper") && c.species.includes("Basculegion"),
    );
    expect(pelBasc).toEqual({
      species: ["Basculegion", "Pelipper"],
      size: 2,
      teamCount: 3,
      usagePercent: 60,
    });

    const sunPair = cores.find(
      (c) => c.size === 2 && c.species.includes("Torkoal") && c.species.includes("Lilligant-Hisui"),
    );
    expect(sunPair).toEqual({
      species: ["Lilligant-Hisui", "Torkoal"],
      size: 2,
      teamCount: 2,
      usagePercent: 40,
    });

    const rainTriple = cores.find(
      (c) =>
        c.size === 3 &&
        c.species.includes("Pelipper") &&
        c.species.includes("Basculegion") &&
        c.species.includes("Rillaboom"),
    );
    expect(rainTriple).toEqual({
      species: ["Basculegion", "Pelipper", "Rillaboom"],
      size: 3,
      teamCount: 3,
      usagePercent: 60,
    });

    // 2-mon cores meet `>= 2 teams OR >= 10%`; 3-mon cores require `>= 2 teams`
    expect(cores.filter((c) => c.size === 3).every((c) => c.teamCount >= 2)).toBe(true);
    expect(cores.filter((c) => c.size === 2).every((c) => c.teamCount >= 2 || c.usagePercent >= 10)).toBe(true);
    // Caps respected
    expect(cores.filter((c) => c.size === 2).length).toBeLessThanOrEqual(12);
    expect(cores.filter((c) => c.size === 3).length).toBeLessThanOrEqual(8);

    // Every 6-mon composition is unique (5 archetypes, 1 team each)
    const model = buildThreatModelFromTeams(teams, {
      regulationId: DEFAULT_REG,
      generatedAt: FIXED_TIME,
    });
    expect(model.archetypes).toHaveLength(5);
    expect(model.archetypes.every((a) => a.teamCount === 1 && a.usagePercent === 20)).toBe(true);
  });

  it("includes 2-mon cores at 1/1 (100%) and exact 10% boundary (1/10), and excludes below 10% (1/11)", () => {
    const fillerSpecies = [
      "Dragonite",
      "Rillaboom",
      "Incineroar",
      "Farigiraf",
      "Garchomp",
      "Torkoal",
      "Kingambit",
      "Tyranitar",
      "Excadrill",
      "Gyarados",
    ];
    const targetPair = [makeSet("Pelipper"), makeSet("Basculegion")];

    expect(detectCores([makeTeam("only-1", targetPair)], DEFAULT_REG)).toEqual([
      {
        species: ["Basculegion", "Pelipper"],
        size: 2,
        teamCount: 1,
        usagePercent: 100,
      },
    ]);

    const tenTeams: Team[] = [
      makeTeam("p1", targetPair),
      ...fillerSpecies.slice(0, 9).map((sp, i) => makeTeam(`f${i + 1}`, [makeSet(sp)])),
    ];

    const tenCores = detectCores(tenTeams, DEFAULT_REG);
    expect(tenCores).toEqual([
      {
        species: ["Basculegion", "Pelipper"],
        size: 2,
        teamCount: 1,
        usagePercent: 10,
      },
    ]);

    const elevenTeams: Team[] = [
      ...tenTeams,
      makeTeam("f10", [makeSet(fillerSpecies[9]!)]),
    ];
    expect(detectCores(elevenTeams, DEFAULT_REG)).toEqual([]);
  });

  it("preserves exact Smogon usagePercent precision in Usage-Stats Mode and bounds schema percentages to 0..100", () => {
    const usageTable: Record<string, UsageProfile> = {
      kingambit: {
        species: "Kingambit",
        speciesId: "kingambit",
        usagePercent: 12.34,
        abilities: { Defiant: 100 },
        items: { "Black Glasses": 100 },
        moves: { Protect: 100, "Kowtow Cleave": 98.5 },
        teammates: { Incineroar: 45.2 },
        spreads: [
          {
            nature: "Adamant",
            sps: { hp: 32, atk: 32, def: 0, spa: 0, spd: 2, spe: 0 },
            percent: 60.5,
          },
        ],
      },
      incineroar: {
        species: "Incineroar",
        speciesId: "incineroar",
        usagePercent: 105.5,
        abilities: { Intimidate: 100 },
        items: { "Sitrus Berry": 100 },
        moves: { "Fake Out": 100 },
        teammates: {},
        spreads: [],
      },
    };

    const model = buildThreatModelFromUsage(usageTable, {
      regulationId: DEFAULT_REG,
      totalTeams: 1000,
      generatedAt: FIXED_TIME,
    });

    expect(() => ThreatModelSchema.parse(model)).not.toThrow();
    const kingambit = model.threats.find((t) => t.pokemon.species === "Kingambit")!;
    expect(kingambit.usagePercent).toBe(12.34);
    expect(kingambit.teamsUsedOn).toBe(123);

    const incin = model.threats.find((t) => t.pokemon.species === "Incineroar")!;
    expect(incin.usagePercent).toBe(100);

    // Schema rejects out-of-range distribution percentages
    expect(
      MetaThreatSchema.safeParse({
        ...kingambit,
        itemDistribution: { "Black Glasses": 101 },
      }).success,
    ).toBe(false);
    expect(
      MetaThreatSchema.safeParse({
        ...kingambit,
        moveDistribution: { Protect: -1 },
      }).success,
    ).toBe(false);
  });

  it("preserves marginal nature metadata when converting UsageProfile spreads to CommonSpread", () => {
    const model = buildThreatModelFromUsage(
      {
        rillaboom: {
          species: "Rillaboom",
          speciesId: "rillaboom",
          usagePercent: 28.5,
          abilities: { "Grassy Surge": 100 },
          items: { "Assault Vest": 62.3 },
          moves: { "Fake Out": 98.1, "Grassy Glide": 97.4 },
          teammates: { Incineroar: 45.2 },
          natures: { Adamant: 89.3 },
          spreads: [
            {
              nature: "Adamant",
              sps: { hp: 32, atk: 32, def: 0, spa: 0, spd: 0, spe: 2 },
              percent: 7.2,
              naturePercent: 89.3,
              isMarginal: true,
            },
          ],
        },
      },
      {
        regulationId: DEFAULT_REG,
        totalTeams: 1000,
        generatedAt: FIXED_TIME,
      },
    );

    expect(() => ThreatModelSchema.parse(model)).not.toThrow();
    expect(model.threats[0]!.pokemon.spreadMeta).toEqual({
      isMarginal: true,
      naturePercent: 89.3,
      spreadPercent: 7.2,
    });
    expect(model.threats[0]!.commonSpreads).toEqual([
      {
        nature: "Adamant",
        sps: { hp: 32, atk: 32, def: 0, spa: 0, spd: 0, spe: 2 },
        percent: 7.2,
        naturePercent: 89.3,
        isMarginal: true,
      },
    ]);
  });

  it("does not count marginal featured-team or usageSnapshot spreads as observed joint spreads in buildThreatModelFromTeams", () => {
    const marginalTeam = makeTeam("pikalytics-1", [
      makeSet("Rillaboom", {
        nature: "Adamant",
        sps: { hp: 32, atk: 32, def: 0, spa: 0, spd: 0, spe: 2 },
        spreadMeta: {
          isMarginal: true,
          naturePercent: 89.3,
          spreadPercent: 7.2,
        },
      }),
    ]);

    // Marginal-only featured team keeps marginal provenance and source spread share (7.2%, never 100%).
    const marginalOnlyModel = buildThreatModelFromTeams([marginalTeam], {
      regulationId: DEFAULT_REG,
      generatedAt: FIXED_TIME,
    });
    expect(() => ThreatModelSchema.parse(marginalOnlyModel)).not.toThrow();
    const marginalThreat = marginalOnlyModel.threats[0]!;
    expect(marginalThreat.pokemon.spreadMeta).toEqual({
      isMarginal: true,
      naturePercent: 89.3,
      spreadPercent: 7.2,
    });
    expect(marginalThreat.commonSpreads).toEqual([
      {
        nature: "Adamant",
        sps: { hp: 32, atk: 32, def: 0, spa: 0, spd: 0, spe: 2 },
        percent: 7.2,
        naturePercent: 89.3,
        isMarginal: true,
      },
    ]);

    // Mixed with a genuinely observed team: only the observed joint spread counts.
    const observedTeam = makeTeam("pokepaste-1", [
      makeSet("Rillaboom", {
        nature: "Jolly",
        sps: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 },
      }),
    ]);
    const mixedModel = buildThreatModelFromTeams([marginalTeam, observedTeam], {
      regulationId: DEFAULT_REG,
      generatedAt: FIXED_TIME,
    });
    const mixedThreat = mixedModel.threats[0]!;
    expect(mixedThreat.pokemon.spreadMeta).toBeUndefined();
    expect(mixedThreat.commonSpreads).toEqual([
      {
        nature: "Jolly",
        sps: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 },
        percent: 100,
      },
    ]);

    // Zero-SP team enriched from a marginal usageSnapshot preserves marginal provenance.
    const zeroSpTeam = makeTeam("zero-sp", [
      makeSet("Rillaboom", {
        nature: "",
        sps: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
      }),
    ]);
    const snapshotModel = buildThreatModelFromTeams([zeroSpTeam], {
      regulationId: DEFAULT_REG,
      generatedAt: FIXED_TIME,
      usageSnapshot: {
        rillaboom: {
          species: "Rillaboom",
          speciesId: "rillaboom",
          usagePercent: 28.5,
          abilities: { "Grassy Surge": 100 },
          items: { "Assault Vest": 62.3 },
          moves: { "Fake Out": 98.1 },
          teammates: {},
          spreads: [
            {
              nature: "Adamant",
              sps: { hp: 32, atk: 32, def: 0, spa: 0, spd: 0, spe: 2 },
              percent: 7.2,
              naturePercent: 89.3,
              isMarginal: true,
            },
          ],
        },
      },
    });
    expect(snapshotModel.threats[0]!.pokemon.spreadMeta).toEqual({
      isMarginal: true,
      naturePercent: 89.3,
      spreadPercent: 7.2,
    });
    expect(snapshotModel.threats[0]!.commonSpreads).toEqual([
      {
        nature: "Adamant",
        sps: { hp: 32, atk: 32, def: 0, spa: 0, spd: 0, spe: 2 },
        percent: 7.2,
        naturePercent: 89.3,
        isMarginal: true,
      },
    ]);

    // Nature-only marginal set (zero SPs) preserves reported nature & provenance without inventing a 100% joint spread.
    const natureOnlyMarginalTeam = makeTeam("pikalytics-nature-only", [
      makeSet("Rillaboom", {
        nature: "Calm",
        sps: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
        spreadMeta: {
          isMarginal: true,
          naturePercent: 80,
        },
      }),
    ]);
    const natureOnlyModel = buildThreatModelFromTeams([natureOnlyMarginalTeam], {
      regulationId: DEFAULT_REG,
      generatedAt: FIXED_TIME,
    });
    expect(() => ThreatModelSchema.parse(natureOnlyModel)).not.toThrow();
    const natureOnlyThreat = natureOnlyModel.threats[0]!;
    expect(natureOnlyThreat.pokemon.nature).toBe("Calm");
    expect(natureOnlyThreat.pokemon.sps).toEqual({ hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 });
    expect(natureOnlyThreat.pokemon.spreadMeta).toEqual({
      isMarginal: true,
      naturePercent: 80,
    });
    expect(natureOnlyThreat.commonSpreads).toEqual([]);

    // Mixed with an observed joint spread: observed spread wins cleanly without marginal contamination.
    const mixedNatureOnlyModel = buildThreatModelFromTeams(
      [natureOnlyMarginalTeam, observedTeam],
      {
        regulationId: DEFAULT_REG,
        generatedAt: FIXED_TIME,
      },
    );
    expect(mixedNatureOnlyModel.threats[0]!.pokemon.nature).toBe("Jolly");
    expect(mixedNatureOnlyModel.threats[0]!.pokemon.spreadMeta).toBeUndefined();
    expect(mixedNatureOnlyModel.threats[0]!.commonSpreads).toEqual([
      {
        nature: "Jolly",
        sps: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 },
        percent: 100,
      },
    ]);
  });

  it("builds a complete ThreatModel in Usage-Stats Mode directly from mocked Smogon chaos JSON", () => {
    const chaos: SmogonChaosFile = {
      info: {
        metagame: "gen9championsvgc2026regmd",
        cutoff: 1630,
        "number of battles": 1000,
      },
      data: {
        Pelipper: {
          "Raw count": 300,
          usage: 0.3,
          Abilities: { Drizzle: 295, "Keen Eye": 5 },
          Items: { "Focus Sash": 200, "Damp Rock": 100 },
          Moves: { Hurricane: 290, "Weather Ball": 250, Tailwind: 240, Protect: 280 },
          Spreads: { "Modest:2/0/0/32/0/32": 200, "Timid:2/0/0/32/0/32": 100 },
          Teammates: { Basculegion: 270, Rillaboom: 180 },
        },
        Basculegion: {
          "Raw count": 280,
          usage: 0.28,
          Abilities: { "Swift Swim": 240, Adaptability: 40 },
          Items: { "Life Orb": 180, "Choice Scarf": 60, "Mystic Water": 40 },
          Moves: { "Wave Crash": 275, "Last Respects": 260, "Aqua Jet": 200, Protect: 250 },
          Spreads: { "Adamant:2/32/0/0/0/32": 280 },
          Teammates: { Pelipper: 260, Rillaboom: 170 },
        },
        Rillaboom: {
          "Raw count": 350,
          usage: 0.35,
          Abilities: { "Grassy Surge": 350 },
          Items: { "Assault Vest": 300, "Miracle Seed": 50 },
          Moves: { "Fake Out": 340, "Grassy Glide": 330, "Wood Hammer": 290, "U-turn": 220 },
          Spreads: { "Adamant:32/32/0/0/2/0": 350 },
          Teammates: { Pelipper: 190, Basculegion: 180 },
        },
        Kingambit: {
          "Raw count": 220,
          usage: 0.22,
          Abilities: { Defiant: 218, "Supreme Overlord": 2 },
          Items: { "Black Glasses": 160, "Assault Vest": 60 },
          Moves: { "Kowtow Cleave": 220, "Sucker Punch": 215, Protect: 220, "Low Kick": 180 },
          Spreads: { "Brave:32/32/0/0/2/0": 220 },
          Teammates: { Rillaboom: 100 },
        },
      },
    };

    const usageTable = parseSmogonChaos(chaos, DEFAULT_REG);
    const model = buildThreatModelFromUsage(usageTable, {
      regulationId: DEFAULT_REG,
      eloCutoff: 1630,
      topN: 10,
      generatedAt: FIXED_TIME,
    });

    expect(() => ThreatModelSchema.parse(model)).not.toThrow();
    expect(model.sourceSummary).toContain("1630+");
    expect(model.threats).toHaveLength(4);

    // Threats ordered by Smogon usage %
    expect(model.threats.map((t) => t.pokemon.species)).toEqual([
      "Rillaboom",
      "Pelipper",
      "Basculegion",
      "Kingambit",
    ]);

    const kingambit = model.threats.find((t) => t.pokemon.species === "Kingambit")!;
    expect(kingambit.usagePercent).toBe(22);
    expect(kingambit.moveDistribution["Protect"]).toBe(100);
    expect(kingambit.pokemon.nature).toBe("Brave");
    expect(kingambit.pokemon.sps).toEqual({ hp: 32, atk: 32, def: 0, spa: 0, spd: 2, spe: 0 });

    // Teammate co-occurrence 2-mon and 3-mon cores detected
    const pelBasc = model.cores.find(
      (c) => c.size === 2 && c.species.includes("Pelipper") && c.species.includes("Basculegion"),
    );
    expect(pelBasc).toBeDefined();
    expect(pelBasc!.usagePercent).toBeGreaterThan(20);

    const rainTriple = model.cores.find(
      (c) =>
        c.size === 3 &&
        c.species.includes("Pelipper") &&
        c.species.includes("Basculegion") &&
        c.species.includes("Rillaboom"),
    );
    expect(rainTriple).toBeDefined();
    expect(rainTriple!.usagePercent).toBeGreaterThan(0);

    // Archetypes synthesized from usage table
    expect(model.archetypes.length).toBeGreaterThan(0);

    // Speed ladder includes Basculegion Swift Swim + Choice Scarf variant (>= 15% usage!)
    const bascBase = model.speedLadder.find(
      (e) => e.species === "Basculegion" && e.item === "Life Orb",
    );
    const bascScarf = model.speedLadder.find(
      (e) => e.species === "Basculegion" && e.item === "Choice Scarf",
    );
    expect(bascBase).toBeDefined();
    expect(bascBase!.weatherSpeed).toBeDefined();
    expect(bascBase!.notes).toContain("Swift Swim (Rain)");
    expect(bascScarf).toBeDefined();
    expect(bascScarf!.notes).toContain("Choice Scarf");
  });

  it("speed ladder matches calcEffectiveSpeed, enforces active ability only, handles variants and Megas", () => {
    const bascSet = makeSet("Basculegion", {
      item: "Life Orb",
      ability: "Swift Swim",
      nature: "Adamant",
      sps: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 },
    });
    const excadrillSet = makeSet("Excadrill", {
      item: "Focus Sash",
      ability: "Mold Breaker",
      nature: "Jolly",
      sps: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 },
    });
    const kingdraSniperSet = makeSet("Kingdra", {
      item: "Scope Lens",
      ability: "Sniper",
      nature: "Modest",
      sps: { hp: 2, atk: 0, def: 0, spa: 32, spd: 0, spe: 32 },
    });
    const kingambitMinSpe = makeSet("Kingambit", {
      item: "Black Glasses",
      ability: "Defiant",
      nature: "Brave",
      sps: { hp: 32, atk: 32, def: 0, spa: 0, spd: 2, spe: 0 },
      ivs: { spe: 0 },
    });
    const gyaradosMega = makeSet("Gyarados", {
      item: "Gyaradosite",
      ability: "Intimidate",
      nature: "Jolly",
      sps: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 },
    });

    const ladder = buildSpeedLadder(
      [
        {
          pokemon: bascSet,
          teamsUsedOn: 10,
          usagePercent: 50,
          itemDistribution: { "Life Orb": 80, "Choice Scarf": 14 }, // below 15% threshold -> NO Scarf variant
          abilityDistribution: { "Swift Swim": 100 },
          moveDistribution: { "Wave Crash": 100 },
          teammates: {},
          commonSpreads: [{ nature: "Adamant", sps: bascSet.sps, percent: 100 }],
        },
        {
          pokemon: excadrillSet,
          teamsUsedOn: 10,
          usagePercent: 50,
          itemDistribution: { "Focus Sash": 60, "Choice Scarf": 20 }, // >= 15% -> Scarf variant
          abilityDistribution: { "Mold Breaker": 70, "Sand Rush": 30 }, // >= 15% -> Sand Rush variant
          moveDistribution: { Earthquake: 100 },
          teammates: {},
          commonSpreads: [{ nature: "Jolly", sps: excadrillSet.sps, percent: 100 }],
        },
        {
          pokemon: kingdraSniperSet,
          teamsUsedOn: 5,
          usagePercent: 25,
          itemDistribution: { "Scope Lens": 100 },
          abilityDistribution: { Sniper: 100 },
          moveDistribution: { "Draco Meteor": 100 },
          teammates: {},
          commonSpreads: [{ nature: "Modest", sps: kingdraSniperSet.sps, percent: 100 }],
        },
        {
          pokemon: kingambitMinSpe,
          teamsUsedOn: 5,
          usagePercent: 25,
          itemDistribution: { "Black Glasses": 100 },
          abilityDistribution: { Defiant: 100 },
          moveDistribution: { "Kowtow Cleave": 100 },
          teammates: {},
          commonSpreads: [{ nature: "Brave", sps: kingambitMinSpe.sps, percent: 100 }],
        },
        {
          pokemon: gyaradosMega,
          teamsUsedOn: 5,
          usagePercent: 25,
          itemDistribution: { Gyaradosite: 80, "Choice Scarf": 20 }, // Mega must NOT emit Scarf variant
          abilityDistribution: { Intimidate: 100 },
          moveDistribution: { Waterfall: 100 },
          teammates: {},
          commonSpreads: [{ nature: "Jolly", sps: gyaradosMega.sps, percent: 100 }],
        },
      ],
      DEFAULT_REG,
    );

    // Strictly sorted descending by effectiveSpeed
    for (let i = 1; i < ladder.length; i++) {
      expect(ladder[i - 1]!.effectiveSpeed).toBeGreaterThanOrEqual(ladder[i]!.effectiveSpeed);
    }

    // Basculegion: matches calcEffectiveSpeed in dry, Tailwind, and Rain; NO Scarf variant (14% < 15%)
    const bascCalc: CalcPokemonInput = { ...bascSet, level: CHAMPIONS_LEVEL };
    const bascEntries = ladder.filter((e) => e.species === "Basculegion");
    expect(bascEntries).toHaveLength(1);
    expect(bascEntries[0]!.effectiveSpeed).toBe(
      calcEffectiveSpeed(bascCalc, { regulationId: DEFAULT_REG }).effectiveSpeed,
    );
    expect(bascEntries[0]!.tailwindSpeed).toBe(
      calcEffectiveSpeed(bascCalc, { tailwind: true, regulationId: DEFAULT_REG }).effectiveSpeed,
    );
    expect(bascEntries[0]!.weatherSpeed).toBe(
      calcEffectiveSpeed(bascCalc, { weather: "Rain", regulationId: DEFAULT_REG }).effectiveSpeed,
    );

    // Excadrill: base + Choice Scarf variant + Sand Rush variant
    const excaScarf = ladder.find((e) => e.species === "Excadrill" && e.item === "Choice Scarf");
    const excaSand = ladder.find((e) => e.species === "Excadrill" && e.ability === "Sand Rush");
    expect(excaScarf).toBeDefined();
    expect(excaScarf!.notes).toContain("Choice Scarf");
    expect(excaScarf!.effectiveSpeed).toBe(
      calcEffectiveSpeed(
        { ...excadrillSet, level: CHAMPIONS_LEVEL, item: "Choice Scarf" },
        { regulationId: DEFAULT_REG },
      ).effectiveSpeed,
    );
    expect(excaSand).toBeDefined();
    expect(excaSand!.notes).toContain("Sand Rush (Sand)");
    expect(excaSand!.weatherSpeed).toBe(
      calcEffectiveSpeed(
        { ...excadrillSet, level: CHAMPIONS_LEVEL, ability: "Sand Rush" },
        { weather: "Sand", regulationId: DEFAULT_REG },
      ).effectiveSpeed,
    );

    // Active ability only: Sniper Kingdra must NOT receive Swift Swim weatherSpeed
    const kingdra = ladder.find((e) => e.species === "Kingdra")!;
    expect(kingdra.weatherSpeed).toBeUndefined();
    expect(kingdra.notes).not.toContain("Swift Swim (Rain)");

    // Min Speed note and 0 Spe IV respected
    const kingambit = ladder.find((e) => e.species === "Kingambit")!;
    expect(kingambit.notes).toContain("Min Speed (0 SP, -Spe)");
    expect(kingambit.effectiveSpeed).toBe(
      calcEffectiveSpeed({ ...kingambitMinSpe, level: CHAMPIONS_LEVEL }, { regulationId: DEFAULT_REG }).effectiveSpeed,
    );

    // Mega Gyarados resolved properly and NEVER gets a Choice Scarf variant
    const gyaraEntries = ladder.filter((e) => e.species.startsWith("Gyarados"));
    expect(gyaraEntries).toHaveLength(1);
    expect(gyaraEntries[0]!.species).toBe("Gyarados-Mega");
    expect(gyaraEntries[0]!.isMega).toBe(true);
    expect(gyaraEntries[0]!.baseSpeed).toBe(81);
    expect(gyaraEntries[0]!.item).toBe("Gyaradosite");
  });

  it("handles empty inputs cleanly and supports multiple regulations", () => {
    const emptyTeamsModel = buildThreatModelFromTeams([], {
      regulationId: "m-b",
      generatedAt: FIXED_TIME,
    });
    expect(() => ThreatModelSchema.parse(emptyTeamsModel)).not.toThrow();
    expect(emptyTeamsModel.regulationId).toBe("m-b");
    expect(emptyTeamsModel.totalTeams).toBe(0);
    expect(emptyTeamsModel.threats).toEqual([]);
    expect(emptyTeamsModel.cores).toEqual([]);
    expect(emptyTeamsModel.archetypes).toEqual([]);
    expect(emptyTeamsModel.speedLadder).toEqual([]);

    const emptyUsageModel = buildThreatModelFromUsage({}, {
      regulationId: "m-c",
      generatedAt: FIXED_TIME,
    });
    expect(() => ThreatModelSchema.parse(emptyUsageModel)).not.toThrow();
    expect(emptyUsageModel.regulationId).toBe("m-c");
    expect(emptyUsageModel.threats).toEqual([]);
  });

  it("labels Pikalytics usage threat models and synthesized archetypes truthfully without Smogon relabeling", () => {
    const usageTable: Record<string, UsageProfile> = {
      garchomp: {
        species: "Garchomp",
        speciesId: "garchomp",
        usagePercent: 41,
        abilities: { "Rough Skin": 98 },
        items: { "Life Orb": 52 },
        moves: { Earthquake: 90, Protect: 80, "Rock Slide": 70, "Dragon Claw": 60 },
        teammates: { Incineroar: 45 },
        spreads: [
          {
            nature: "Jolly",
            sps: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 },
            percent: 32.7,
          },
        ],
      },
      incineroar: {
        species: "Incineroar",
        speciesId: "incineroar",
        usagePercent: 35,
        abilities: { Intimidate: 100 },
        items: { "Sitrus Berry": 60 },
        moves: { "Fake Out": 98, "Flare Blitz": 80, "Parting Shot": 75, Protect: 50 },
        teammates: { Garchomp: 45 },
        spreads: [
          {
            nature: "Careful",
            sps: { hp: 32, atk: 2, def: 16, spa: 0, spd: 16, spe: 0 },
            percent: 25,
          },
        ],
      },
    };

    const model = buildThreatModelFromUsage(usageTable, {
      regulationId: "m-d",
      sourceProvider: "pikalytics",
      eloCutoff: 1630,
      source: {
        provider: "pikalytics",
        dataKind: "ladder-usage",
        requestedProvider: "pikalytics",
        requestedRegulationId: "m-d",
        actualRegulationId: "m-d",
        formatId: "gen9championsvgc2026regmd",
        isFallback: false,
      },
      generatedAt: FIXED_TIME,
    });

    expect(() => ThreatModelSchema.parse(model)).not.toThrow();
    expect(model.sourceSummary).toBe("Pikalytics Usage Stats (Regulation M-D)");
    expect(model.sourceSummary).not.toMatch(/smogon/i);
    expect(model.source?.provider).toBe("pikalytics");
    expect(model.archetypes.length).toBeGreaterThan(0);
    for (const arch of model.archetypes) {
      expect(arch.sampleTeam.sourceProvider).toBe("pikalytics");
      expect(arch.sampleTeam.name).toMatch(/^Pikalytics Meta #\d+/);
      expect(arch.sampleTeam.name).not.toMatch(/smogon/i);
    }
  });
});
