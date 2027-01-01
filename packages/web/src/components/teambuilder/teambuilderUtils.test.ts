import { parsePokepasteWithMeta, renderPokepaste } from "@poke-meta-analyzer/shared";
import { describe, expect, it } from "vitest";
import {
  applySpreadPreset,
  buildDefaultPokemonSet,
  buildRankedMoveOptions,
  clampIvInput,
  clampSpInput,
  filterMovesByLearnsetIds,
  formatNatureOption,
  getGenderFormPair,
  getLegalItems,
  getOwnMegaStones,
  getSpeciesAbilityOptions,
  resolveIssueSlots,
  safeGetLegalRoster,
} from "./teambuilderUtils";

describe("teambuilderUtils", () => {
  it("loads legal Champions items without leaking nonstandard items and distinguishes Eviolite from Mega Stones", () => {
    const itemsMD = getLegalItems("m-d");
    const byName = new Map(itemsMD.map((i) => [i.name, i]));

    expect(byName.has("Focus Sash")).toBe(true);
    expect(byName.get("Focus Sash")?.isMegaStone).toBe(false);
    expect(byName.get("Charizardite X")?.isMegaStone).toBe(true);
    expect(byName.get("Gyaradosite")?.isMegaStone).toBe(true);
    expect(byName.has("Diancite")).toBe(false);
    expect(byName.has("Crucibellite")).toBe(false);
  });

  it("identifies own Mega Stones for base and Mega forms (including Floette-Mega and Meowstic)", () => {
    expect(getOwnMegaStones("Charizard", "m-d")).toEqual(["Charizardite X", "Charizardite Y"]);
    expect(getOwnMegaStones("Charizard-Mega-Y", "m-d")).toContain("Charizardite Y");
    expect(getOwnMegaStones("Gyarados", "m-d")).toEqual(["Gyaradosite"]);
    expect(getOwnMegaStones("Floette-Mega", "m-d")).toEqual(["Floettite"]);
    expect(getOwnMegaStones("Incineroar", "m-d")).toEqual([]);
  });

  it("detects selectable gender form pairs for Basculegion, Meowstic, and Indeedee", () => {
    const basc = getGenderFormPair("Basculegion", "m-d");
    expect(basc?.male.name).toBe("Basculegion");
    expect(basc?.female.name).toBe("Basculegion-F");

    const meowstic = getGenderFormPair("Meowstic", "m-d");
    expect(meowstic?.male.name).toBe("Meowstic");
    expect(meowstic?.female.name).toBe("Meowstic-F");

    const meowsticMega = getGenderFormPair("Meowstic-M-Mega", "m-d");
    expect(meowsticMega?.male.name).toBe("Meowstic-M-Mega");
    expect(meowsticMega?.female.name).toBe("Meowstic-F-Mega");

    expect(getGenderFormPair("Incineroar", "m-d")).toBeNull();
  });

  it("annotates both pre-Mega base abilities and post-Mega ability for Mega forms", () => {
    const charX = getSpeciesAbilityOptions("Charizard-Mega-X", "m-d");
    expect(charX.some((a) => a.name === "Blaze" && a.isPreMega)).toBe(true);
    expect(charX.some((a) => a.name === "Solar Power" && a.isPreMega && a.isHidden)).toBe(true);
    expect(charX.some((a) => a.name === "Tough Claws" && a.isMegaAbility)).toBe(true);

    const incin = getSpeciesAbilityOptions("Incineroar", "m-d");
    expect(incin.some((a) => a.name === "Intimidate" && a.isHidden)).toBe(true);
    expect(incin.every((a) => !a.isPreMega && !a.isMegaAbility)).toBe(true);
  });

  it("auto-fills Mega Stone when building a default set for a Mega species", () => {
    const roster = safeGetLegalRoster("m-d")!;
    const megaGyarados = roster.find((r) => r.name === "Gyarados-Mega")!;
    const set = buildDefaultPokemonSet(megaGyarados, "m-d");
    expect(set.item).toBe("Gyaradosite");
    expect(set.isMega).toBe(true);
    expect(set.nature).toBe("Hardy");
    expect(set.level).toBe(50);
  });

  it("ranks legal learnset moves by meta usage % first then alphabetically", () => {
    const ranked = buildRankedMoveOptions(
      ["Brick Break", "Fake Out", "Protect", "Flare Blitz"],
      { "Fake Out": 96.4, Protect: 85.0, "Flare Blitz": 68.0 },
      "m-d",
    );
    expect(ranked.map((m) => m.name)).toEqual([
      "Fake Out",
      "Protect",
      "Flare Blitz",
      "Brick Break",
    ]);
    expect(ranked[0]?.usagePercent).toBe(96.4);
    expect(ranked[3]?.usagePercent).toBe(0);
    expect(ranked[0]?.type).toBe("Normal");
    expect(ranked[0]?.category).toBe("Physical");
  });

  it("computes spread presets, nature labels, and clamps SP/IV inputs accurately", () => {
    expect(
      applySpreadPreset("max-offense-speed", {
        hp: 80,
        atk: 120,
        def: 80,
        spa: 60,
        spd: 80,
        spe: 100,
      }),
    ).toEqual({ hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 });

    expect(
      applySpreadPreset("max-offense-speed", {
        hp: 80,
        atk: 60,
        def: 80,
        spa: 130,
        spd: 80,
        spe: 100,
      }),
    ).toEqual({ hp: 2, atk: 0, def: 0, spa: 32, spd: 0, spe: 32 });

    expect(
      applySpreadPreset("bulky-offense", {
        hp: 100,
        atk: 115,
        def: 90,
        spa: 70,
        spd: 90,
        spe: 60,
      }),
    ).toEqual({ hp: 32, atk: 32, def: 0, spa: 0, spd: 2, spe: 0 });

    expect(formatNatureOption("Adamant")).toBe("Adamant (+Atk / -SpA)");
    expect(formatNatureOption("Hardy")).toBe("Hardy (Neutral)");

    expect(clampSpInput(-5)).toBe(0);
    expect(clampSpInput(45)).toBe(32);
    expect(clampSpInput("18")).toBe(18);
    expect(clampIvInput(-2)).toBe(0);
    expect(clampIvInput(40)).toBe(31);
  });

  it("round-trips Champions SP spreads losslessly through renderPokepaste and parsePokepasteWithMeta", () => {
    const team = {
      id: "roundtrip-1",
      name: "Roundtrip Team",
      regulationId: "m-d" as const,
      pokemon: [
        {
          species: "Incineroar",
          speciesId: "incineroar",
          dexNum: 727,
          item: "Sitrus Berry",
          ability: "Intimidate",
          level: 50,
          nature: "Careful" as const,
          sps: { hp: 32, atk: 0, def: 15, spa: 0, spd: 17, spe: 2 },
          moves: ["Fake Out", "Flare Blitz", "Parting Shot", "Protect"],
          isMega: false,
          types: ["Fire", "Dark"],
        },
        {
          species: "Charizard-Mega-Y",
          speciesId: "charizardmegay",
          dexNum: 6,
          item: "Charizardite Y",
          ability: "Drought",
          level: 50,
          nature: "Timid" as const,
          sps: { hp: 2, atk: 0, def: 0, spa: 32, spd: 0, spe: 32 },
          moves: ["Heat Wave", "Solar Beam", "Air Slash", "Protect"],
          isMega: true,
          types: ["Fire", "Flying"],
        },
      ],
    };

    const exported = renderPokepaste(team);
    expect(exported).not.toContain("Tera Type:");
    const reimported = parsePokepasteWithMeta(exported, {
      regulationId: "m-d",
      spreadMode: "auto",
    });
    expect(reimported.convertedFromEvs).toBe(false);
    expect(reimported.team.pokemon.map((p) => p.sps)).toEqual(
      team.pokemon.map((p) => p.sps),
    );
    expect(reimported.team.pokemon.map((p) => p.species)).toEqual(
      team.pokemon.map((p) => p.species),
    );
    expect(reimported.team.pokemon.map((p) => p.item)).toEqual(
      team.pokemon.map((p) => p.item),
    );
  });

  it("maps real slotless ITEM_CLAUSE and SPECIES_CLAUSE teamIssues to affected slots", () => {
    const team = {
      id: "clause-team",
      name: "Clause Test",
      regulationId: "m-d" as const,
      pokemon: [
        {
          species: "Incineroar",
          speciesId: "incineroar",
          dexNum: 727,
          item: "Focus Sash",
          ability: "Intimidate",
          level: 50,
          nature: "Careful" as const,
          sps: { hp: 32, atk: 0, def: 16, spa: 0, spd: 18, spe: 0 },
          moves: ["Fake Out"],
          isMega: false,
        },
        {
          species: "Garchomp",
          speciesId: "garchomp",
          dexNum: 445,
          item: "Focus Sash",
          ability: "Rough Skin",
          level: 50,
          nature: "Jolly" as const,
          sps: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 },
          moves: ["Earthquake"],
          isMega: false,
        },
      ],
    };

    expect(
      resolveIssueSlots(
        {
          code: "ITEM_CLAUSE",
          severity: "error",
          field: "item",
          message:
            'Duplicate item "Focus Sash" (slots 1, 2). Item Clause allows only one of each held item.',
        },
        team,
      ),
    ).toEqual([0, 1]);

    // Fallback when message omits "(slots ...)"
    expect(
      resolveIssueSlots(
        {
          code: "ITEM_CLAUSE",
          severity: "error",
          field: "item",
          message: "Item Clause violated.",
        },
        team,
      ),
    ).toEqual([0, 1]);

    const speciesDupTeam = {
      ...team,
      pokemon: [
        team.pokemon[1]!,
        {
          ...team.pokemon[1]!,
          species: "Garchomp-Mega",
          speciesId: "garchompmega",
          item: "Garchompite",
          isMega: true,
        },
      ],
    };
    expect(
      resolveIssueSlots(
        {
          code: "SPECIES_CLAUSE",
          severity: "error",
          field: "species",
          message: "Species Clause violated.",
        },
        speciesDupTeam,
      ),
    ).toEqual([0, 1]);

    expect(
      filterMovesByLearnsetIds(
        ["Flamethrower", "Protect"],
        new Set(["blizzard", "protect"]),
      ),
    ).toEqual(["Protect"]);
  });
});
