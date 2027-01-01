import { describe, expect, it } from "vitest";
import type { DefensiveProfile, MetaThreat, PokemonSet, ThreatModel } from "../../types";
import {
  INTERLEAVED_LADDER_DEFAULTS,
  clampStatSpWithBudget,
  computeCellSpeedRelation,
  computeInterleavedSpeedRows,
  computeMatchupBreakdown,
  createInitialInlineCalcOptions,
  deriveDisplayedVerdict,
  emptyDamageResult,
  formatCellKo,
  getDefensiveGapSuggestions,
  getDefensiveGapTypes,
  getMaxAllowedSpForStat,
  getThreatsCarryingType,
  isValidChampionsSpread,
  HEATMAP_FIELD_DEFAULTS,
} from "./evaluatorUtils";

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

const INCINEROAR: PokemonSet = {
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
};

const KINGDRA_RAIN: PokemonSet = {
  species: "Kingdra",
  speciesId: "kingdra",
  dexNum: 230,
  item: "Choice Scarf",
  ability: "Swift Swim",
  level: 50,
  nature: "Timid",
  sps: { hp: 2, atk: 0, def: 0, spa: 32, spd: 0, spe: 32 },
  moves: ["Muddy Water", "Draco Meteor", "Ice Beam", "Protect"],
  isMega: false,
  types: ["Water", "Dragon"],
};

const FLUTTER_MANE: PokemonSet = {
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
};

const SAMPLE_THREATS: MetaThreat[] = [
  {
    pokemon: INCINEROAR,
    teamsUsedOn: 10,
    usagePercent: 52.3,
    itemDistribution: { "Safety Goggles": 52 },
    abilityDistribution: { Intimidate: 100 },
    moveDistribution: { "Fake Out": 98, "Flare Blitz": 85 },
    teammates: {},
    commonSpreads: [{ nature: "Careful", sps: INCINEROAR.sps, percent: 40 }],
  },
  {
    pokemon: FLUTTER_MANE,
    teamsUsedOn: 8,
    usagePercent: 44.1,
    itemDistribution: { "Choice Specs": 60 },
    abilityDistribution: { Protosynthesis: 100 },
    moveDistribution: { Moonblast: 99, "Shadow Ball": 90 },
    teammates: {},
    commonSpreads: [{ nature: "Modest", sps: FLUTTER_MANE.sps, percent: 50 }],
  },
];

const SAMPLE_THREAT_MODEL: ThreatModel = {
  regulationId: "m-d",
  sourceSummary: "Test fixture",
  totalTeams: 20,
  threats: SAMPLE_THREATS,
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
  generatedAt: "2027-01-01T00:00:00.000Z",
};

describe("evaluatorUtils", () => {
  it("enforces native Champions 0-32 per stat and <=66 total SP budget", () => {
    const base = { hp: 32, atk: 32, def: 0, spa: 0, spd: 0, spe: 0 };
    expect(getMaxAllowedSpForStat(base, "spe")).toBe(2);
    expect(clampStatSpWithBudget(base, "spe", 20)).toEqual({
      ...base,
      spe: 2,
    });

    // At 66/66, cannot increase another stat
    const full = { hp: 32, atk: 32, def: 0, spa: 0, spd: 0, spe: 2 };
    expect(clampStatSpWithBudget(full, "def", 4)).toEqual(full);
    // Lowering is always allowed
    expect(clampStatSpWithBudget(full, "atk", 10)).toEqual({ ...full, atk: 10 });

    // Illegal over-budget spread still allows reductions but blocks increases
    const over = { hp: 32, atk: 32, def: 10, spa: 0, spd: 0, spe: 0 };
    expect(clampStatSpWithBudget(over, "def", 12)).toEqual(over);
    expect(clampStatSpWithBudget(over, "def", 2)).toEqual({ ...over, def: 2 });

    // Validation rejects over-cap totals and out-of-range/non-integer per-stat values
    expect(isValidChampionsSpread(full)).toBe(true);
    expect(isValidChampionsSpread({ hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 })).toBe(true);
    expect(isValidChampionsSpread(over)).toBe(false);
    expect(isValidChampionsSpread({ hp: 32, atk: 32, def: 9, spa: 0, spd: 0, spe: 0 })).toBe(false);
    expect(isValidChampionsSpread({ hp: 33, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 })).toBe(false);
    expect(isValidChampionsSpread({ hp: -1, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 })).toBe(false);
    expect(isValidChampionsSpread({ hp: 1.5, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 })).toBe(false);
  });

  it("formats compact cell KO labels and derives verdict consistently", () => {
    const ohko = { ...emptyDamageResult("Earthquake"), category: "Physical" as const, maxPercent: 112, koChance: { n: 1, chance: 1, text: "guaranteed OHKO" } };
    const twoHko = { ...emptyDamageResult("Dragon Claw"), category: "Physical" as const, maxPercent: 61, koChance: { n: 2, chance: 1, text: "guaranteed 2HKO" } };
    const chip = { ...emptyDamageResult("Rock Slide"), category: "Physical" as const, maxPercent: 34.6, koChance: { n: 3, chance: 0.9, text: "3HKO" } };

    expect(formatCellKo(ohko)).toBe("OHKO");
    expect(formatCellKo(twoHko)).toBe("2HKO");
    expect(formatCellKo(chip)).toBe("35%");
    expect(formatCellKo(emptyDamageResult())).toBe("—");

    // Both OHKO: speed relation flips favored vs unfavored vs even
    expect(deriveDisplayedVerdict(ohko, ohko, "outspeeds")).toBe("favored");
    expect(deriveDisplayedVerdict(ohko, ohko, "slower")).toBe("unfavored");
    expect(deriveDisplayedVerdict(ohko, ohko, "tie")).toBe("even");
  });

  it("computes speed relations for Normal, Tailwind ours/theirs, and Trick Room", () => {
    // Garchomp (169) vs Incineroar (82)
    expect(
      computeCellSpeedRelation(
        GARCHOMP,
        INCINEROAR,
        { weather: "", tailwindOurs: false, tailwindTheirs: false, trickRoom: false },
        "m-d",
      ),
    ).toBe("outspeeds");

    // Trick Room flips Garchomp to slower
    expect(
      computeCellSpeedRelation(
        GARCHOMP,
        INCINEROAR,
        { weather: "", tailwindOurs: false, tailwindTheirs: false, trickRoom: true },
        "m-d",
      ),
    ).toBe("slower");

    // Opponent Tailwind doubles Incineroar to 164 (still slower than 169) vs Flutter Mane (187)
    expect(
      computeCellSpeedRelation(
        GARCHOMP,
        FLUTTER_MANE,
        { weather: "", tailwindOurs: false, tailwindTheirs: false, trickRoom: false },
        "m-d",
      ),
    ).toBe("slower");
    expect(
      computeCellSpeedRelation(
        GARCHOMP,
        FLUTTER_MANE,
        { weather: "", tailwindOurs: true, tailwindTheirs: false, trickRoom: false },
        "m-d",
      ),
    ).toBe("outspeeds");
    expect(
      computeCellSpeedRelation(
        GARCHOMP,
        FLUTTER_MANE,
        { weather: "", tailwindOurs: true, tailwindTheirs: true, trickRoom: false },
        "m-d",
      ),
    ).toBe("slower");
  });

  it("computes interleaved speed ladder without double-stacking Choice Scarf and reverses under Trick Room", () => {
    const normalRows = computeInterleavedSpeedRows(
      [GARCHOMP, KINGDRA_RAIN],
      SAMPLE_THREAT_MODEL,
      INTERLEAVED_LADDER_DEFAULTS,
      "m-d",
    );
    expect(normalRows.map((r) => `${r.source}:${r.speciesId}`)).toEqual([
      "team:kingdra", // 150 * 1.5 = 225 (Scarf)
      "meta:fluttermane", // 187
      "team:garchomp", // 169
      "meta:incineroar", // 82
    ]);
    expect(normalRows[0]!.effectiveSpeed).toBe(225);
    expect(normalRows[0]!.gapToNext).toBe(38);

    // Scarf preview MUST NOT double-stack Choice Scarf on Kingdra
    const scarfPreview = computeInterleavedSpeedRows(
      [GARCHOMP, KINGDRA_RAIN],
      SAMPLE_THREAT_MODEL,
      { ...INTERLEAVED_LADDER_DEFAULTS, teamScarfPreview: true },
      "m-d",
    );
    const kingdraRow = scarfPreview.find((r) => r.source === "team" && r.speciesId === "kingdra")!;
    const garchompRow = scarfPreview.find((r) => r.source === "team" && r.speciesId === "garchomp")!;
    expect(kingdraRow.effectiveSpeed).toBe(225);
    expect(garchompRow.effectiveSpeed).toBe(253); // 169 * 1.5 = 253.5 -> 253 (pokeRound rounds half down)

    // Rain activates Kingdra Swift Swim (2x) with Scarf (1.5x)
    const rainRows = computeInterleavedSpeedRows(
      [KINGDRA_RAIN],
      SAMPLE_THREAT_MODEL,
      { ...INTERLEAVED_LADDER_DEFAULTS, weather: "Rain" },
      "m-d",
    );
    expect(rainRows[0]!.speciesId).toBe("kingdra");
    expect(rainRows[0]!.effectiveSpeed).toBe(450);

    // Trick Room reverses order and flags slowest as fastest in TR
    const trRows = computeInterleavedSpeedRows(
      [GARCHOMP, KINGDRA_RAIN],
      SAMPLE_THREAT_MODEL,
      { ...INTERLEAVED_LADDER_DEFAULTS, trickRoom: true },
      "m-d",
    );
    expect(trRows[0]!.speciesId).toBe("incineroar");
    expect(trRows[0]!.isFastestUnderTr).toBe(true);
    expect(trRows[trRows.length - 1]!.speciesId).toBe("kingdra");
  });

  it("computes live matchup breakdowns reacting to toggles and SP tweaks", () => {
    const baseOpts = createInitialInlineCalcOptions(HEATMAP_FIELD_DEFAULTS);
    const base = computeMatchupBreakdown(GARCHOMP, INCINEROAR, GARCHOMP.sps, baseOpts, "m-d");

    expect(base.userMoves).toHaveLength(4);
    expect(base.threatMoves).toHaveLength(4);
    expect(base.speedRelation).toBe("outspeeds");

    const baseEq = base.userMoves.find((m) => m.move === "Earthquake")!;
    expect(baseEq.rolls).toHaveLength(16);
    expect(baseEq.maxPercent).toBeGreaterThan(0);

    // Helping Hand increases damage
    const hh = computeMatchupBreakdown(
      GARCHOMP,
      INCINEROAR,
      GARCHOMP.sps,
      { ...baseOpts, isHelpingHand: true },
      "m-d",
    );
    const hhEq = hh.userMoves.find((m) => m.move === "Earthquake")!;
    expect(hhEq.maxDamage).toBeGreaterThan(baseEq.maxDamage);

    // Intimidate (-1 Atk) lowers physical damage
    const intim = computeMatchupBreakdown(
      GARCHOMP,
      INCINEROAR,
      GARCHOMP.sps,
      { ...baseOpts, userBoosts: { atk: -1 } },
      "m-d",
    );
    const intimEq = intim.userMoves.find((m) => m.move === "Earthquake")!;
    expect(intimEq.maxDamage).toBeLessThan(baseEq.maxDamage);

    // Lowering Atk SP lowers Earthquake damage immediately
    const lowerAtk = computeMatchupBreakdown(
      GARCHOMP,
      INCINEROAR,
      { hp: 32, atk: 0, def: 2, spa: 0, spd: 0, spe: 32 },
      baseOpts,
      "m-d",
    );
    const lowerEq = lowerAtk.userMoves.find((m) => m.move === "Earthquake")!;
    expect(lowerEq.maxDamage).toBeLessThan(baseEq.maxDamage);

    // Trick Room flips speed relation inside breakdown
    const tr = computeMatchupBreakdown(
      GARCHOMP,
      INCINEROAR,
      GARCHOMP.sps,
      { ...baseOpts, trickRoom: true },
      "m-d",
    );
    expect(tr.speedRelation).toBe("slower");
  });

  it("finds top threats carrying a STAB type sorted by usage", () => {
    const fairyThreats = getThreatsCarryingType(SAMPLE_THREATS, "Fairy", "m-d");
    expect(fairyThreats.map((t) => t.pokemon.species)).toEqual(["Flutter Mane"]);
    const fireThreats = getThreatsCarryingType(SAMPLE_THREATS, "Fire", "m-d");
    expect(fireThreats.map((t) => t.pokemon.species)).toEqual(["Incineroar"]);
  });

  it("detects defensive gap types sorted by severity and excludes covered or zero-weak types", () => {
    const profile: DefensiveProfile = {
      types: [
        {
          type: "Fire",
          weakCount: 0,
          quadWeakCount: 0,
          resistCount: 2,
          immuneCount: 0,
          weakPokemon: [],
          resistPokemon: ["Garchomp", "Kingdra"],
          immunePokemon: [],
          metaThreatCount: 2,
          metaPrevalencePercent: 40,
          isRedFlag: false,
        },
        {
          type: "Water",
          weakCount: 2,
          quadWeakCount: 0,
          resistCount: 1,
          immuneCount: 0,
          weakPokemon: ["Incineroar", "Heatran"],
          resistPokemon: ["Kingdra"],
          immunePokemon: [],
          metaThreatCount: 2,
          metaPrevalencePercent: 30,
          isRedFlag: false,
        },
        {
          type: "Ground",
          weakCount: 2,
          quadWeakCount: 1,
          resistCount: 0,
          immuneCount: 0,
          weakPokemon: ["Incineroar", "Heatran"],
          resistPokemon: [],
          immunePokemon: [],
          metaThreatCount: 1,
          metaPrevalencePercent: 20,
          isRedFlag: false,
        },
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
          type: "Rock",
          weakCount: 1,
          quadWeakCount: 0,
          resistCount: 0,
          immuneCount: 0,
          weakPokemon: ["Dragonite"],
          resistPokemon: [],
          immunePokemon: [],
          metaThreatCount: 1,
          metaPrevalencePercent: 12,
          isRedFlag: false,
        },
        {
          type: "Bug",
          weakCount: 1,
          quadWeakCount: 0,
          resistCount: 0,
          immuneCount: 0,
          weakPokemon: ["Rillaboom"],
          resistPokemon: [],
          immunePokemon: [],
          metaThreatCount: 0,
          metaPrevalencePercent: 0,
          isRedFlag: false,
        },
      ],
      redFlags: [],
    };

    const gaps = getDefensiveGapTypes(profile);
    expect(gaps.map((g) => `${g.type}:${g.severity}`)).toEqual([
      "Fairy:red-flag",
      "Ground:uncovered",
      "Rock:single-uncovered",
    ]);
  });

  it("suggests meta Pokemon ranked by gaps covered, low compounded weaknesses, and meta usage", () => {
    const makeThreat = (
      species: string,
      speciesId: string,
      types: string[],
      ability: string,
      usagePercent: number,
      options?: { item?: string; usageRank?: number; isMega?: boolean },
    ): MetaThreat => ({
      pokemon: {
        species,
        speciesId,
        dexNum: 1,
        item: options?.item ?? "",
        ability,
        level: 50,
        nature: "Modest",
        sps: { hp: 32, atk: 0, def: 0, spa: 32, spd: 2, spe: 0 },
        moves: ["Protect"],
        isMega: options?.isMega ?? false,
        types,
      },
      teamsUsedOn: 10,
      usagePercent,
      ...(options?.usageRank !== undefined ? { usageRank: options.usageRank } : {}),
      itemDistribution: {},
      abilityDistribution: {},
      moveDistribution: {},
      teammates: {},
      commonSpreads: [],
    });

    const gapTypes = getDefensiveGapTypes({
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
          type: "Ground",
          weakCount: 2,
          quadWeakCount: 0,
          resistCount: 0,
          immuneCount: 0,
          weakPokemon: ["Incineroar", "Heatran"],
          resistPokemon: [],
          immunePokemon: [],
          metaThreatCount: 1,
          metaPrevalencePercent: 30,
          isRedFlag: false,
        },
      ],
      redFlags: [],
    });

    const metaPool: MetaThreat[] = [
      makeThreat("Garchomp", "garchomp", ["Dragon", "Ground"], "Rough Skin", 80), // On team -> excluded
      makeThreat("Rillaboom", "rillaboom", ["Grass"], "Grassy Surge", 50), // 1 gap (Ground), 0 weak
      makeThreat("Gholdengo", "gholdengo", ["Steel", "Ghost"], "Good as Gold", 45), // 1 gap (Fairy), 1 weak (Ground)
      makeThreat("Amoonguss", "amoonguss", ["Grass", "Poison"], "Regenerator", 30), // 2 gaps (Fairy & Ground)? Grass/Poison: Fairy 0.5x, Ground 1x -> 1 gap (Fairy), 0 weak
      makeThreat("Rotom-Wash", "rotomwash", ["Water", "Electric"], "Levitate", 20), // 1 gap (Ground via Levitate), 0 weak
      makeThreat("Corviknight", "corviknight", ["Flying", "Steel"], "Mirror Armor", 15), // 2 gaps (Fairy 0.5x & Ground 0x), 0 weak
      makeThreat("Heatran", "heatran", ["Fire", "Steel"], "Flash Fire", 25), // 1 gap (Fairy 0.25x), 1 weak (4x Ground)
    ];

    const unfiltered = getDefensiveGapSuggestions({
      gapTypes,
      threats: metaPool,
      teamPokemon: [GARCHOMP],
      regulationId: "m-d",
    });

    expect(unfiltered.map((s) => s.threat.pokemon.species)).toEqual([
      "Corviknight", // 2 covered, 0 weak
      "Rillaboom", // 1 covered, 0 weak, 50%
      "Amoonguss", // 1 covered, 0 weak, 30%
      "Rotom-Wash", // 1 covered (Levitate), 0 weak, 20%
      "Gholdengo", // 1 covered, 1 weak, 45%
      "Heatran", // 1 covered, 1 weak, 25%
    ]);

    const rotom = unfiltered.find((s) => s.threat.pokemon.speciesId === "rotomwash")!;
    expect(rotom.covered).toEqual([
      { type: "Ground", multiplier: 0, source: "ability", abilityName: "Levitate" },
    ]);

    const gholdengo = unfiltered.find((s) => s.threat.pokemon.speciesId === "gholdengo")!;
    expect(gholdengo.weakTo).toEqual([{ type: "Ground", multiplier: 2 }]);

    // Filtering to a single gap type sorts strictly by meta usage DESC
    const fairyOnly = getDefensiveGapSuggestions({
      gapTypes,
      threats: metaPool,
      teamPokemon: [GARCHOMP],
      regulationId: "m-d",
      filterType: "Fairy",
    });
    expect(fairyOnly.map((s) => s.threat.pokemon.species)).toEqual([
      "Gholdengo", // 45%
      "Amoonguss", // 30%
      "Heatran", // 25%
      "Corviknight", // 15%
    ]);

    // Rank-only sources (usagePercent = 0) sort by usageRank ASC
    const rankPool: MetaThreat[] = [
      makeThreat("Corviknight", "corviknight", ["Flying", "Steel"], "Mirror Armor", 0, {
        usageRank: 12,
      }),
      makeThreat("Amoonguss", "amoonguss", ["Grass", "Poison"], "Regenerator", 0, {
        usageRank: 4,
      }),
      makeThreat("Rillaboom", "rillaboom", ["Grass"], "Grassy Surge", 0, {
        usageRank: 1,
      }),
    ];
    const rankSorted = getDefensiveGapSuggestions({
      gapTypes: gapTypes.filter((g) => g.type === "Fairy"),
      threats: rankPool,
      teamPokemon: [],
      regulationId: "m-d",
      filterType: "Fairy",
    });
    expect(rankSorted.map((s) => s.threat.pokemon.species)).toEqual([
      "Amoonguss",
      "Corviknight",
    ]);

    // Resolves Mega Stone typings (Charizard + Charizardite X -> Fire/Dragon resists Fire 0.25x)
    const fireGap = getDefensiveGapTypes({
      types: [
        {
          type: "Fire",
          weakCount: 3,
          quadWeakCount: 0,
          resistCount: 0,
          immuneCount: 0,
          weakPokemon: ["Rillaboom", "Amoonguss", "Gholdengo"],
          resistPokemon: [],
          immunePokemon: [],
          metaThreatCount: 1,
          metaPrevalencePercent: 40,
          isRedFlag: true,
        },
      ],
      redFlags: [],
    });
    const megaPool: MetaThreat[] = [
      makeThreat("Charizard", "charizard", ["Fire", "Flying"], "Blaze", 22, {
        item: "Charizardite X",
        isMega: true,
      }),
    ];
    const megaSuggestions = getDefensiveGapSuggestions({
      gapTypes: fireGap,
      threats: megaPool,
      teamPokemon: [],
      regulationId: "m-d",
    });
    expect(megaSuggestions).toHaveLength(1);
    expect(megaSuggestions[0]!.types).toEqual(["Fire", "Dragon"]);
    expect(megaSuggestions[0]!.covered).toEqual([
      { type: "Fire", multiplier: 0.25, source: "type" },
    ]);
  });
});
