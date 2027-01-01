import { describe, expect, it } from "vitest";
import { getSpecies } from "../dex/index.js";
import {
  CHAMPIONS_LEVEL,
  deriveIsMega,
  type Team,
  type TeamEvaluation,
} from "../models/index.js";
import { detectPlaystyle } from "../analysis/index.js";
import { renderEvaluationMarkdown, renderReportMarkdown } from "./markdown.js";

function makeEvaluation(): TeamEvaluation {
  const garchomp = getSpecies("Garchomp", "m-d")!;
  const team: Team = {
    id: "team-md",
    name: "Champions Sample",
    regulationId: "m-d",
    pokemon: [
      {
        species: garchomp.name,
        speciesId: garchomp.id,
        dexNum: garchomp.num,
        item: "Life Orb",
        ability: "Rough Skin",
        level: CHAMPIONS_LEVEL,
        nature: "Jolly",
        sps: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 },
        moves: ["Earthquake", "Dragon Claw", "Rock Slide", "Protect"],
        isMega: deriveIsMega(garchomp.name, "Life Orb"),
        types: [...garchomp.types],
      },
    ],
  };

  return {
    regulationId: "m-d",
    team,
    validation: {
      valid: true,
      regulationId: "m-d",
      formatId: "gen9championsvgc2026regmd",
      teamIssues: [],
      pokemonIssues: {},
      rawProblems: [],
    },
    playstyle: detectPlaystyle(team),
    defensiveProfile: { types: [], redFlags: [] },
    offensiveCoverage: { threats: [], coverageGaps: [] },
    matchupMatrix: { teamSpecies: ["Garchomp"], threatSpecies: [], cells: [[]] },
    interleavedSpeedLadder: [],
    generatedAt: "2026-12-31T00:00:00.000Z",
  };
}

describe("renderReportMarkdown / renderEvaluationMarkdown", () => {
  it("handles 0, 1, and 2+ suggested leads without crashing and embeds exact Champions SPs", () => {
    const evaluation = makeEvaluation();

    // 0 leads
    const md0 = renderEvaluationMarkdown(evaluation, { suggestedLeads: [] });
    expect(md0).toContain("EVs: 2 HP / 32 Atk / 32 Spe");
    expect(md0).toContain("Jolly Nature");
    expect(md0).toContain("✅ Legal");
    expect(md0).not.toContain("### Suggested Leads");

    // 1-element lead (used to throw IndexError in legacy markdown.py)
    const md1 = renderEvaluationMarkdown(evaluation, {
      suggestedLeads: [["Garchomp"]],
      pilotNotes: "Lead aggressively with Earthquake.",
    });
    expect(md1).toContain("### Suggested Leads");
    expect(md1).toContain("- Garchomp");
    expect(md1).not.toContain("undefined");
    expect(md1).toContain("Lead aggressively with Earthquake.");

    // 2-element and 3-element leads + empty sub-array mixed in
    const mdMulti = renderReportMarkdown({
      regulationId: "m-d",
      teams: [
        {
          title: "Lead Test",
          evaluation,
          suggestedLeads: [[], ["Garchomp"], ["Garchomp", "Pelipper"], ["A", "B", "C"]],
          keyInteractions: ["Earthquake hits both foes."],
        },
      ],
    });
    expect(mdMulti).toContain("- Garchomp\n");
    expect(mdMulti).toContain("- Garchomp + Pelipper");
    expect(mdMulti).toContain("- A + B + C");
    expect(mdMulti).toContain("Earthquake hits both foes.");
  });
});
