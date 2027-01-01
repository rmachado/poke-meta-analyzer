import {
  CHAMPIONS_LEVEL,
  TeamEvaluationSchema,
  deriveIsMega,
  getSpecies,
  type NatureName,
  type PokemonSet,
  type StatLine,
  type Team,
  type ThreatModel,
} from "@poke-meta-analyzer/shared";
import { describe, expect, it } from "vitest";
import { evaluateTeam } from "./evaluator.js";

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
    ...(overrides.ivs ? { ivs: overrides.ivs } : {}),
    moves: overrides.moves ?? ["Protect", "Tackle"],
    isMega: deriveIsMega(resolved.name, item),
    types: [...resolved.types],
  };
}

describe("evaluateTeam", () => {
  it("computes 6xN matchup matrix, flags Ice-weak team against Ninetales-Alola / Baxcalibur, and includes ValidationResult", () => {
    const iceWeakTeam: Team = {
      id: "ice-weak-team",
      name: "Ice Weak Squad",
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

    const threatModel: ThreatModel = {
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
          teamsUsedOn: 5,
          usagePercent: 50,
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
      speedLadder: [
        {
          species: "Ninetales-Alola",
          speciesId: "ninetalesalola",
          isMega: false,
          item: "Light Clay",
          ability: "Snow Warning",
          nature: "Timid",
          speSp: 32,
          baseSpeed: 109,
          effectiveSpeed: 177,
          tailwindSpeed: 354,
          notes: [],
        },
      ],
      generatedAt: "2026-12-31T00:00:00.000Z",
    };

    const evaluation = evaluateTeam({
      team: iceWeakTeam,
      threatModel,
      generatedAt: "2026-12-31T00:00:00.000Z",
    });

    expect(() => TeamEvaluationSchema.parse(evaluation)).not.toThrow();
    expect(evaluation.validation.regulationId).toBe("m-d");
    expect(Array.isArray(evaluation.validation.teamIssues)).toBe(true);

    // 6 x 2 matchup matrix
    expect(evaluation.matchupMatrix.teamSpecies).toHaveLength(6);
    expect(evaluation.matchupMatrix.threatSpecies).toHaveLength(2);
    expect(evaluation.matchupMatrix.cells).toHaveLength(6);
    for (const row of evaluation.matchupMatrix.cells) {
      expect(row).toHaveLength(2);
      for (const cell of row) {
        expect(["favored", "even", "unfavored"]).toContain(cell.verdict);
        expect(["always", "roll", "never"]).toContain(cell.surviveVerdict);
        expect(["outspeeds", "slower", "tie"]).toContain(cell.speedNormal);
        expect(["outspeeds", "slower", "tie"]).toContain(cell.speedTailwind);
        expect(["outspeeds", "slower", "tie"]).toContain(cell.speedTrickRoom);
      }
    }

    // Defensive profile flags Ice weakness strongly
    expect(evaluation.defensiveProfile.types).toHaveLength(18);
    const iceFlag = evaluation.defensiveProfile.redFlags.find((f) => f.type === "Ice");
    expect(iceFlag).toBeDefined();
    expect(iceFlag!.weakCount).toBe(6);
    expect(iceFlag!.metaThreatCount).toBe(2);

    // Interleaved speed ladder contains both team & meta entries sorted desc
    expect(evaluation.interleavedSpeedLadder.some((e) => e.source === "team")).toBe(true);
    expect(evaluation.interleavedSpeedLadder.some((e) => e.source === "meta")).toBe(true);
    for (let i = 1; i < evaluation.interleavedSpeedLadder.length; i++) {
      expect(evaluation.interleavedSpeedLadder[i - 1]!.effectiveSpeed).toBeGreaterThanOrEqual(
        evaluation.interleavedSpeedLadder[i]!.effectiveSpeed,
      );
    }

    // Playstyle detects Sand via Hippowdon
    expect(evaluation.playstyle.styles).toContain("sand");
  });

  it("reports offensive coverage gaps when no team member hits 2HKO or super-effective", () => {
    const team: Team = {
      id: "gap-team",
      name: "Normal Only",
      regulationId: "m-d",
      pokemon: [
        makeSet("Dragonite", {
          item: "Sitrus Berry",
          ability: "Multiscale",
          nature: "Adamant",
          sps: { hp: 32, atk: 32, def: 0, spa: 0, spd: 2, spe: 0 },
          moves: ["Protect", "Tackle"],
        }),
      ],
    };
    const threatModel: ThreatModel = {
      regulationId: "m-d",
      sourceSummary: "Ghost Fixture",
      totalTeams: 1,
      threats: [
        {
          pokemon: makeSet("Gengar", {
            item: "Focus Sash",
            ability: "Cursed Body",
            nature: "Timid",
            sps: { hp: 2, atk: 0, def: 0, spa: 32, spd: 0, spe: 32 },
            moves: ["Shadow Ball", "Protect"],
          }),
          teamsUsedOn: 1,
          usagePercent: 100,
          itemDistribution: {},
          abilityDistribution: {},
          moveDistribution: {},
          teammates: {},
          commonSpreads: [],
        },
      ],
      cores: [],
      archetypes: [],
      speedLadder: [],
      generatedAt: "2026-12-31T00:00:00.000Z",
    };

    const evaluation = evaluateTeam({ team, threatModel });
    expect(evaluation.offensiveCoverage.coverageGaps).toHaveLength(1);
    expect(evaluation.offensiveCoverage.coverageGaps[0]!.threatSpecies).toBe("Gengar");
    expect(evaluation.offensiveCoverage.coverageGaps[0]!.isCoverageGap).toBe(true);
  });

  it("validates raw unmodified SP spreads while keeping normalized evaluation schema-valid", () => {
    const illegalTeam = {
      id: "illegal-sp-team",
      name: "Illegal SP Team",
      regulationId: "m-d" as const,
      pokemon: [
        {
          species: "Garchomp",
          item: "Life Orb",
          ability: "Rough Skin",
          nature: "Jolly",
          sps: { hp: 0, atk: 40, def: 0, spa: 0, spd: 0, spe: 32 },
          moves: ["Earthquake", "Dragon Claw", "Rock Slide", "Protect"],
        },
      ],
    };
    const threatModel: ThreatModel = {
      regulationId: "m-d",
      sourceSummary: "Empty Meta",
      totalTeams: 0,
      threats: [],
      cores: [],
      archetypes: [],
      speedLadder: [],
      generatedAt: "2026-12-31T00:00:00.000Z",
    };

    const evaluation = evaluateTeam({ team: illegalTeam, threatModel });
    expect(() => TeamEvaluationSchema.parse(evaluation)).not.toThrow();
    expect(evaluation.validation.valid).toBe(false);
    const slot0Issues = evaluation.validation.pokemonIssues[0] ?? [];
    expect(slot0Issues.some((i) => i.code === "SP_STAT_OVER_CAP")).toBe(true);
  });

  it("detects super-effective coverage even when a stronger neutral move wins bestAttack", () => {
    const team: Team = {
      id: "se-coverage-team",
      name: "Outrage + Thunder Fang",
      regulationId: "m-d",
      pokemon: [
        makeSet("Garchomp", {
          item: "",
          ability: "Rough Skin",
          nature: "Serious",
          sps: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
          moves: ["Outrage", "Thunder Fang"],
        }),
      ],
    };
    const threatModel: ThreatModel = {
      regulationId: "m-d",
      sourceSummary: "Blastoise Fixture",
      totalTeams: 1,
      threats: [
        {
          pokemon: makeSet("Blastoise", {
            item: "",
            ability: "Torrent",
            nature: "Bold",
            sps: { hp: 32, atk: 0, def: 32, spa: 0, spd: 2, spe: 0 },
            moves: ["Water Pulse", "Protect"],
          }),
          teamsUsedOn: 1,
          usagePercent: 100,
          itemDistribution: {},
          abilityDistribution: {},
          moveDistribution: {},
          teammates: {},
          commonSpreads: [],
        },
      ],
      cores: [],
      archetypes: [],
      speedLadder: [],
      generatedAt: "2026-12-31T00:00:00.000Z",
    };

    const evaluation = evaluateTeam({ team, threatModel });
    const entry = evaluation.offensiveCoverage.threats[0]!;
    expect(entry.bestMove).toBe("Outrage");
    expect(entry.bestCalc.effectiveness).toBe(1);
    expect(entry.maxEffectiveness).toBe(2);
    expect(entry.hasSuperEffective).toBe(true);
    expect(entry.isCoverageGap).toBe(false);
    expect(evaluation.offensiveCoverage.coverageGaps).toHaveLength(0);
  });

  it("inverts directional field options on threat return calcs instead of boosting the threat", () => {
    const team: Team = {
      id: "boost-team",
      name: "Boosted Garchomp",
      regulationId: "m-d",
      pokemon: [
        makeSet("Garchomp", {
          item: "",
          ability: "Rough Skin",
          nature: "Jolly",
          sps: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 },
          moves: ["Earthquake", "Protect"],
        }),
      ],
    };
    const threatModel: ThreatModel = {
      regulationId: "m-d",
      sourceSummary: "Tyranitar Fixture",
      totalTeams: 1,
      threats: [
        {
          pokemon: makeSet("Tyranitar", {
            item: "",
            ability: "Sand Stream",
            nature: "Adamant",
            sps: { hp: 32, atk: 32, def: 0, spa: 0, spd: 2, spe: 0 },
            moves: ["Stone Edge", "Protect"],
          }),
          teamsUsedOn: 1,
          usagePercent: 100,
          itemDistribution: {},
          abilityDistribution: {},
          moveDistribution: {},
          teammates: {},
          commonSpreads: [],
        },
      ],
      cores: [],
      archetypes: [],
      speedLadder: [],
      generatedAt: "2026-12-31T00:00:00.000Z",
    };

    const unboosted = evaluateTeam({ team, threatModel });
    const boosted = evaluateTeam({
      team,
      threatModel,
      field: {
        attackerBoosts: { atk: 6 },
        isHelpingHand: true,
        isReflect: true,
        isCrit: true,
      },
    });

    const unboostedCell = unboosted.matchupMatrix.cells[0]![0]!;
    const boostedCell = boosted.matchupMatrix.cells[0]![0]!;

    // Forward attack reflects Garchomp's +6 Atk boost + Helping Hand + Crit.
    expect(boostedCell.bestAttack.maxPercent).toBeGreaterThan(unboostedCell.bestAttack.maxPercent);
    // Reverse attack (Tyranitar -> Garchomp) must NOT inherit Garchomp's +6 Atk, Helping Hand, Reflect, or Crit.
    expect(boostedCell.threatReturn.minPercent).toBe(unboostedCell.threatReturn.minPercent);
    expect(boostedCell.threatReturn.maxPercent).toBe(unboostedCell.threatReturn.maxPercent);
    expect(boostedCell.surviveVerdict).toBe("always");
    expect(boostedCell.verdict).toBe("favored");
  });

  it("swaps defenderBoosts and attackerStatus onto the threat return calc", () => {
    const team: Team = {
      id: "swap-status-team",
      name: "Burned Garchomp vs Boosted Tyranitar",
      regulationId: "m-d",
      pokemon: [
        makeSet("Garchomp", {
          item: "",
          ability: "Rough Skin",
          nature: "Jolly",
          sps: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 },
          moves: ["Earthquake", "Protect"],
        }),
      ],
    };
    const threatModel: ThreatModel = {
      regulationId: "m-d",
      sourceSummary: "Tyranitar Fixture",
      totalTeams: 1,
      threats: [
        {
          pokemon: makeSet("Tyranitar", {
            item: "",
            ability: "Sand Stream",
            nature: "Adamant",
            sps: { hp: 32, atk: 32, def: 0, spa: 0, spd: 2, spe: 0 },
            moves: ["Stone Edge", "Protect"],
          }),
          teamsUsedOn: 1,
          usagePercent: 100,
          itemDistribution: {},
          abilityDistribution: {},
          moveDistribution: {},
          teammates: {},
          commonSpreads: [],
        },
      ],
      cores: [],
      archetypes: [],
      speedLadder: [],
      generatedAt: "2026-12-31T00:00:00.000Z",
    };

    const baseline = evaluateTeam({ team, threatModel }).matchupMatrix.cells[0]![0]!;
    const withThreatBoost = evaluateTeam({
      team,
      threatModel,
      field: { defenderBoosts: { atk: 2 }, attackerStatus: "brn" },
    }).matchupMatrix.cells[0]![0]!;

    // Forward attack is halved by Garchomp's burn.
    expect(withThreatBoost.bestAttack.maxPercent).toBeLessThan(baseline.bestAttack.maxPercent);
    // Reverse attack receives Tyranitar's +2 Atk boost and does NOT burn Tyranitar.
    expect(withThreatBoost.threatReturn.maxPercent).toBeGreaterThan(
      baseline.threatReturn.maxPercent,
    );
  });
});
