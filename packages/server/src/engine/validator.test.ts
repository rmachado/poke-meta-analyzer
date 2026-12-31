import {
  type ValidationPokemonInput,
  type ValidationResult,
  type ValidationTeamInput,
} from "@poke-meta-analyzer/shared";
import { describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import {
  UnsupportedRegulationError,
  parsePokepasteForValidation,
  validateTeam,
} from "./validator.js";

function makeValidRegMDTeam(): ValidationTeamInput {
  return {
    id: "valid-reg-md",
    name: "Reg M-D Double Mega Sample",
    regulationId: "m-d",
    pokemon: [
      {
        species: "Charizard-Mega-Y",
        item: "Charizardite Y",
        ability: "Drought",
        level: 50,
        nature: "Timid",
        sps: { hp: 2, atk: 0, def: 0, spa: 32, spd: 0, spe: 32 },
        moves: ["Heat Wave", "Solar Beam", "Scorching Sands", "Protect"],
        isMega: true,
      },
      {
        species: "Gyarados",
        item: "Gyaradosite",
        ability: "Intimidate",
        level: 50,
        nature: "Adamant",
        sps: { hp: 32, atk: 32, def: 0, spa: 0, spd: 2, spe: 0 },
        moves: ["Waterfall", "Crunch", "Dragon Dance", "Protect"],
        isMega: true,
      },
      {
        species: "Basculegion-F",
        gender: "F",
        item: "Choice Scarf",
        ability: "Adaptability",
        level: 50,
        nature: "Modest",
        sps: { hp: 2, atk: 0, def: 0, spa: 32, spd: 0, spe: 32 },
        moves: ["Last Respects", "Hydro Pump", "Shadow Ball", "Ice Beam"],
        isMega: false,
      },
      {
        species: "Rotom-Wash",
        item: "Sitrus Berry",
        ability: "Levitate",
        level: 50,
        nature: "Calm",
        sps: { hp: 32, atk: 0, def: 16, spa: 2, spd: 16, spe: 0 },
        moves: ["Hydro Pump", "Volt Switch", "Will-O-Wisp", "Protect"],
        isMega: false,
      },
      {
        species: "Ninetales-Alola",
        item: "Light Clay",
        ability: "Snow Warning",
        level: 50,
        nature: "Timid",
        sps: { hp: 2, atk: 0, def: 0, spa: 32, spd: 0, spe: 32 },
        moves: ["Blizzard", "Freeze-Dry", "Aurora Veil", "Protect"],
        isMega: false,
      },
      {
        species: "Incineroar",
        item: "Assault Vest",
        ability: "Intimidate",
        level: 50,
        nature: "Careful",
        sps: { hp: 32, atk: 2, def: 16, spa: 0, spd: 16, spe: 0 },
        moves: ["Fake Out", "Flare Blitz", "Darkest Lariat", "Snarl"],
        isMega: false,
      },
    ],
  };
}

function makeMon(overrides: Partial<ValidationPokemonInput> = {}): ValidationPokemonInput {
  return {
    species: "Gyarados",
    item: "Focus Sash",
    ability: "Intimidate",
    level: 50,
    nature: "Adamant",
    sps: { hp: 32, atk: 32, def: 0, spa: 0, spd: 2, spe: 0 },
    moves: ["Waterfall", "Protect"],
    ...overrides,
  };
}

function allIssues(result: ValidationResult) {
  return [
    ...result.teamIssues,
    ...Object.values(result.pokemonIssues).flat(),
  ];
}

describe("Champions Team & Set Legality Validator", () => {
  it("validates a complete 6-mon Regulation M-D team with 2 Mega Stones and special forms", () => {
    const team = makeValidRegMDTeam();
    const result = validateTeam(team, { regulationId: "m-d" });

    expect(result.valid).toBe(true);
    expect(result.regulationId).toBe("m-d");
    expect(result.formatId).toBe("gen9championsvgc2026regmd");
    expect(result.teamIssues).toEqual([]);
    expect(result.pokemonIssues).toEqual({});
    expect(result.rawProblems).toEqual([]);
  });

  it("supports Mega base-form ability and Mega ability conventions", () => {
    const team = makeValidRegMDTeam();
    // Mega Gyarados with base ability Intimidate
    team.pokemon[1] = {
      species: "Gyarados-Mega",
      item: "Gyaradosite",
      ability: "Intimidate",
      level: 50,
      nature: "Adamant",
      sps: { hp: 32, atk: 32, def: 0, spa: 0, spd: 2, spe: 0 },
      moves: ["Waterfall", "Protect"],
      isMega: true,
    };
    // Mega Charizard Y with base ability Blaze
    team.pokemon[0] = {
      species: "Charizard-Mega-Y",
      item: "Charizardite Y",
      ability: "Blaze",
      level: 50,
      nature: "Timid",
      sps: { hp: 2, atk: 0, def: 0, spa: 32, spd: 0, spe: 32 },
      moves: ["Heat Wave", "Protect"],
      isMega: true,
    };

    const result = validateTeam(team, { regulationId: "m-d" });
    expect(result.valid).toBe(true);
    expect(result.teamIssues).toEqual([]);
    expect(result.pokemonIssues).toEqual({});
  });

  it("rejects duplicate held items (ITEM_CLAUSE) while ignoring empty items", () => {
    const team = makeValidRegMDTeam();
    team.pokemon[4]!.item = "Focus Sash";
    team.pokemon[5]!.item = "Focus Sash";

    const result = validateTeam(team, { regulationId: "m-d" });
    expect(result.valid).toBe(false);
    expect(result.teamIssues.some((i) => i.code === "ITEM_CLAUSE" && i.field === "item")).toBe(true);
    expect(result.rawProblems.some((p) => p.includes("Item Clause"))).toBe(true);

    // Two Pokémon holding no item must NOT trigger ITEM_CLAUSE.
    team.pokemon[4]!.item = "";
    team.pokemon[5]!.item = "";
    const noItemResult = validateTeam(team, { regulationId: "m-d" });
    expect(noItemResult.teamIssues.some((i) => i.code === "ITEM_CLAUSE")).toBe(false);
  });

  it("rejects duplicate species including Gyarados + Mega Gyarados (SPECIES_CLAUSE)", () => {
    const team = makeValidRegMDTeam();
    team.pokemon[0] = makeMon({
      species: "Gyarados",
      item: "Leftovers",
      ability: "Intimidate",
    });
    team.pokemon[1] = makeMon({
      species: "Mega Gyarados",
      item: "Gyaradosite",
      ability: "Mold Breaker",
      isMega: true,
    });

    const result = validateTeam(team, { regulationId: "m-d" });
    expect(result.valid).toBe(false);
    expect(result.teamIssues.some((i) => i.code === "SPECIES_CLAUSE" && i.field === "species")).toBe(true);
    expect(result.rawProblems.some((p) => p.includes("Species Clause"))).toBe(true);
  });

  it("rejects SP > 32 per stat, negative/non-integer SP, and total SP > 66; warns when < 66", () => {
    const overCap = validateTeam(
      {
        pokemon: [
          makeMon({ sps: { hp: 33, atk: 32, def: 0, spa: 0, spd: 1, spe: 0 } }),
        ],
      },
      { regulationId: "m-d", allowIncomplete: true },
    );
    expect(overCap.valid).toBe(false);
    expect(overCap.pokemonIssues[0]?.some((i) => i.code === "SP_STAT_OVER_CAP" && i.severity === "error")).toBe(true);
    expect(overCap.rawProblems.some((p) => p.includes("more than 32 Stat Points"))).toBe(true);

    const overBudget = validateTeam(
      {
        pokemon: [
          makeMon({ sps: { hp: 32, atk: 32, def: 4, spa: 0, spd: 0, spe: 0 } }),
        ],
      },
      { regulationId: "m-d", allowIncomplete: true },
    );
    expect(overBudget.valid).toBe(false);
    expect(overBudget.pokemonIssues[0]?.some((i) => i.code === "SP_TOTAL_OVER_BUDGET" && i.severity === "error")).toBe(true);
    expect(overBudget.rawProblems.some((p) => p.includes("68 total Stat Points"))).toBe(true);

    const negativeSp = validateTeam(
      {
        pokemon: [
          makeMon({ sps: { hp: -1, atk: 32, def: 0, spa: 0, spd: 0, spe: 0 } }),
        ],
      },
      { regulationId: "m-d", allowIncomplete: true },
    );
    expect(negativeSp.valid).toBe(false);
    expect(negativeSp.pokemonIssues[0]?.some((i) => i.code === "SP_STAT_OVER_CAP")).toBe(true);

    const nonIntegerSp = validateTeam(
      {
        pokemon: [
          makeMon({ sps: { hp: 10.5, atk: 32, def: 0, spa: 0, spd: 0, spe: 0 } }),
        ],
      },
      { regulationId: "m-d", allowIncomplete: true },
    );
    expect(nonIntegerSp.valid).toBe(false);
    expect(nonIntegerSp.pokemonIssues[0]?.some((i) => i.code === "SP_STAT_OVER_CAP")).toBe(true);

    const underBudget = validateTeam(
      {
        pokemon: [
          makeMon({ sps: { hp: 32, atk: 32, def: 0, spa: 0, spd: 0, spe: 0 } }),
        ],
      },
      { regulationId: "m-d", allowIncomplete: true },
    );
    expect(underBudget.valid).toBe(true);
    expect(
      underBudget.pokemonIssues[0]?.some(
        (i) => i.code === "SP_TOTAL_OVER_BUDGET" && i.severity === "warning",
      ),
    ).toBe(true);
  });

  it("rejects illegal Champions species across regulations and non-existent Megas", () => {
    const illegalSpecies = validateTeam(
      {
        pokemon: [
          makeMon({
            species: "Koraidon",
            item: "Life Orb",
            ability: "Orichalcum Pulse",
            moves: ["Protect"],
          }),
          makeMon({
            species: "Urshifu",
            item: "Choice Scarf",
            ability: "Unseen Fist",
            moves: ["Wicked Blow", "Protect"],
          }),
          makeMon({
            species: "Mega Whimsicott",
            item: "Sitrus Berry",
            ability: "Prankster",
            moves: ["Tailwind", "Protect"],
          }),
          makeMon({
            species: "Whimsicott",
            item: "Mental Herb",
            ability: "Prankster",
            moves: ["Tailwind", "Protect"],
            isMega: true,
          }),
          makeMon({
            species: "Gyarados",
            item: "Leftovers",
            ability: "Intimidate",
            moves: ["Waterfall", "Protect"],
            isMega: true,
          }),
        ],
      },
      { regulationId: "m-d", allowIncomplete: true },
    );

    expect(illegalSpecies.valid).toBe(false);
    expect(illegalSpecies.pokemonIssues[0]?.some((i) => i.code === "ILLEGAL_SPECIES")).toBe(true);
    expect(illegalSpecies.pokemonIssues[1]?.some((i) => i.code === "ILLEGAL_SPECIES")).toBe(true);
    expect(illegalSpecies.pokemonIssues[2]?.some((i) => i.code === "ILLEGAL_MEGA")).toBe(true);
    expect(illegalSpecies.pokemonIssues[3]?.some((i) => i.code === "ILLEGAL_MEGA")).toBe(true);
    expect(illegalSpecies.pokemonIssues[4]?.some((i) => i.code === "ILLEGAL_MEGA")).toBe(true);

    // Heatran is legal in Reg M-D, banned in Reg M-C, and absent in Reg M-B.
    const heatranSet = makeMon({
      species: "Heatran",
      item: "Leftovers",
      ability: "Flash Fire",
      moves: ["Heat Wave", "Protect"],
    });
    expect(validateTeam({ pokemon: [heatranSet] }, { regulationId: "m-d", allowIncomplete: true }).valid).toBe(true);
    const heatranMC = validateTeam({ pokemon: [heatranSet] }, { regulationId: "m-c", allowIncomplete: true });
    expect(heatranMC.valid).toBe(false);
    expect(heatranMC.pokemonIssues[0]?.some((i) => i.code === "ILLEGAL_SPECIES")).toBe(true);
    const heatranMB = validateTeam({ pokemon: [heatranSet] }, { regulationId: "m-b", allowIncomplete: true });
    expect(heatranMB.valid).toBe(false);
    expect(heatranMB.pokemonIssues[0]?.some((i) => i.code === "ILLEGAL_SPECIES")).toBe(true);
  });

  it("rejects illegal moves, regional contamination, duplicate moves, move count violations, and bad natures", () => {
    const result = validateTeam(
      {
        pokemon: [
          makeMon({
            species: "Ninetales-Alola",
            item: "Light Clay",
            ability: "Snow Warning",
            moves: ["Flamethrower", "Blizzard"],
          }),
          makeMon({
            species: "Gyarados",
            item: "Leftovers",
            ability: "Intimidate",
            moves: ["Protect", "Protect"],
          }),
          makeMon({
            species: "Charizard",
            item: "Focus Sash",
            ability: "Blaze",
            moves: [],
          }),
          makeMon({
            species: "Incineroar",
            item: "Sitrus Berry",
            ability: "Intimidate",
            moves: ["Fake Out", "Flare Blitz", "Knock Off", "Parting Shot", "Protect"],
          }),
          makeMon({
            species: "Kingambit",
            item: "Black Glasses",
            ability: "Defiant",
            nature: "Bogus",
            moves: ["Kowtow Cleave", "Protect"],
          }),
        ],
      },
      { regulationId: "m-d", allowIncomplete: true },
    );

    expect(result.valid).toBe(false);
    expect(result.pokemonIssues[0]?.some((i) => i.code === "ILLEGAL_MOVE")).toBe(true);
    expect(result.pokemonIssues[1]?.some((i) => i.code === "DUPLICATE_MOVE")).toBe(true);
    expect(result.pokemonIssues[2]?.some((i) => i.code === "MOVE_COUNT")).toBe(true);
    expect(result.pokemonIssues[3]?.some((i) => i.code === "MOVE_COUNT")).toBe(true);
    expect(result.pokemonIssues[4]?.some((i) => i.code === "ILLEGAL_NATURE")).toBe(true);
  });

  it("rejects wrong Mega Stone holders, mismatched Mega items, and illegal abilities", () => {
    const result = validateTeam(
      {
        pokemon: [
          makeMon({
            species: "Whimsicott",
            item: "Tyranitarite",
            ability: "Prankster",
            moves: ["Tailwind", "Protect"],
          }),
          makeMon({
            species: "Charizard-Mega-Y",
            item: "Charizardite X",
            ability: "Drought",
            moves: ["Heat Wave", "Protect"],
            isMega: true,
          }),
          makeMon({
            species: "Gyarados-Mega",
            item: "Focus Sash",
            ability: "Mold Breaker",
            moves: ["Waterfall", "Protect"],
            isMega: true,
          }),
          makeMon({
            species: "Charizard",
            item: "Leftovers",
            ability: "Wonder Guard",
            moves: ["Heat Wave", "Protect"],
          }),
        ],
      },
      { regulationId: "m-d", allowIncomplete: true },
    );

    expect(result.valid).toBe(false);
    expect(result.pokemonIssues[0]?.some((i) => i.code === "ILLEGAL_ITEM" && i.field === "item")).toBe(true);
    expect(result.pokemonIssues[1]?.some((i) => i.code === "ILLEGAL_ITEM" && i.field === "item")).toBe(true);
    expect(result.pokemonIssues[2]?.some((i) => i.code === "ILLEGAL_ITEM" && i.field === "item")).toBe(true);
    expect(result.pokemonIssues[3]?.some((i) => i.code === "ILLEGAL_ABILITY" && i.field === "ability")).toBe(true);
  });

  it("handles allowIncomplete mode for WIP teams while still enforcing clauses and per-mon rules", () => {
    const wipValid = validateTeam(
      {
        pokemon: [
          makeMon({ species: "Gyarados", item: "Gyaradosite", ability: "Intimidate" }),
          makeMon({
            species: "Ninetales-Alola",
            item: "Focus Sash",
            ability: "Snow Warning",
            moves: ["Blizzard", "Protect"],
          }),
        ],
      },
      { regulationId: "m-d", allowIncomplete: true },
    );
    expect(wipValid.valid).toBe(true);
    expect(wipValid.teamIssues).toEqual([]);
    expect(wipValid.pokemonIssues).toEqual({});

    const fullModeFail = validateTeam(
      {
        pokemon: [
          makeMon({ species: "Gyarados", item: "Gyaradosite", ability: "Intimidate" }),
          makeMon({
            species: "Ninetales-Alola",
            item: "Focus Sash",
            ability: "Snow Warning",
            moves: ["Blizzard", "Protect"],
          }),
        ],
      },
      { regulationId: "m-d", allowIncomplete: false },
    );
    expect(fullModeFail.valid).toBe(false);
    expect(fullModeFail.teamIssues.some((i) => i.code === "TEAM_SIZE")).toBe(true);

    const wipDupes = validateTeam(
      {
        pokemon: [
          makeMon({ species: "Gyarados", item: "Focus Sash", ability: "Intimidate" }),
          makeMon({
            species: "Gyarados-Mega",
            item: "Focus Sash",
            ability: "Wonder Guard",
            moves: ["Waterfall", "Protect"],
            isMega: true,
          }),
        ],
      },
      { regulationId: "m-d", allowIncomplete: true },
    );
    expect(wipDupes.valid).toBe(false);
    expect(wipDupes.teamIssues.some((i) => i.code === "SPECIES_CLAUSE")).toBe(true);
    expect(wipDupes.teamIssues.some((i) => i.code === "ITEM_CLAUSE")).toBe(true);
    expect(wipDupes.pokemonIssues[1]?.some((i) => i.code === "ILLEGAL_ABILITY")).toBe(true);

    // > 6 Pokémon is still an error even when allowIncomplete is true.
    const team7 = makeValidRegMDTeam();
    team7.pokemon.push(
      makeMon({ species: "Kingambit", item: "Black Glasses", ability: "Defiant" }),
    );
    const overSix = validateTeam(team7, { regulationId: "m-d", allowIncomplete: true });
    expect(overSix.valid).toBe(false);
    expect(overSix.teamIssues.some((i) => i.code === "TEAM_SIZE")).toBe(true);
  });

  it("classifies Nickname Clause violations as FORMAT_RULE team issues", () => {
    const team = makeValidRegMDTeam();
    team.pokemon[0]!.nickname = "Ace";
    team.pokemon[1]!.nickname = "Ace";

    const result = validateTeam(team, { regulationId: "m-d" });
    expect(result.valid).toBe(false);
    expect(result.teamIssues.some((i) => i.code === "FORMAT_RULE" && i.field === "team")).toBe(true);
    expect(result.rawProblems.some((p) => p.toLowerCase().includes("different nicknames"))).toBe(true);
  });

  it("fails fast for unsupported regulation m-a", () => {
    expect(() =>
      validateTeam(makeValidRegMDTeam(), { regulationId: "m-a" }),
    ).toThrow(UnsupportedRegulationError);
  });

  it("parses raw pokepaste losslessly including SPs lines, gender symbols, invalid spreads, and Mega Whimsicott", () => {
    const raw = `Basculegion ♀ @ Choice Scarf
Ability: Adaptability
Level: 50
SPs: 2 HP / 32 SpA / 32 Spe
Modest Nature
- Last Respects
- Protect

Mega Whimsicott @ Tyranitarite
Ability: Prankster
Level: 50
EVs: 33 HP / 32 Atk / 3 SpD
Bogus Nature
- Protect
- Protect`;

    const parsed = parsePokepasteForValidation(raw, "m-d");
    expect(parsed.pokemon).toHaveLength(2);
    expect(parsed.pokemon[0]).toMatchObject({
      species: "Basculegion",
      gender: "F",
      sps: { hp: 2, atk: 0, def: 0, spa: 32, spd: 0, spe: 32 },
    });
    expect(parsed.pokemon[1]).toMatchObject({
      species: "Mega Whimsicott",
      item: "Tyranitarite",
      nature: "Bogus",
      sps: { hp: 33, atk: 32, def: 0, spa: 0, spd: 3, spe: 0 },
      moves: ["Protect", "Protect"],
    });

    const result = validateTeam(parsed, { regulationId: "m-d", allowIncomplete: true });
    expect(result.valid).toBe(false);
    expect(result.pokemonIssues[0]).toBeUndefined();
    const slot1Codes = new Set((result.pokemonIssues[1] ?? []).map((i) => i.code));
    expect(slot1Codes.has("ILLEGAL_MEGA")).toBe(true);
    expect(slot1Codes.has("ILLEGAL_ITEM")).toBe(true);
    expect(slot1Codes.has("SP_STAT_OVER_CAP")).toBe(true);
    expect(slot1Codes.has("SP_TOTAL_OVER_BUDGET")).toBe(true);
    expect(slot1Codes.has("ILLEGAL_NATURE")).toBe(true);
    expect(slot1Codes.has("DUPLICATE_MOVE")).toBe(true);
  });

  it("POST /api/validate accepts both structured JSON team and raw pokepaste", async () => {
    const app = createApp({ DEFAULT_REGULATION: "m-d" });

    // 1. Valid JSON team.
    const validTeamRes = await app.request("/api/validate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        regulationId: "m-d",
        team: makeValidRegMDTeam(),
      }),
    });
    expect(validTeamRes.status).toBe(200);
    const validTeamBody = (await validTeamRes.json()) as ValidationResult;
    expect(validTeamBody.valid).toBe(true);
    expect(validTeamBody.regulationId).toBe("m-d");
    expect(validTeamBody.formatId).toBe("gen9championsvgc2026regmd");
    expect(allIssues(validTeamBody)).toEqual([]);

    // 2. Invalid JSON team with out-of-range SPs, bad nature, and bogus isMega returns 200 (not 422).
    const invalidTeam = makeValidRegMDTeam();
    invalidTeam.pokemon[0]!.sps.hp = 35;
    invalidTeam.pokemon[0]!.nature = "NotANature";
    invalidTeam.pokemon[4]!.isMega = true;
    invalidTeam.pokemon[5]!.item = "Light Clay"; // duplicate of slot 4

    const invalidTeamRes = await app.request("/api/validate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ team: invalidTeam }),
    });
    expect(invalidTeamRes.status).toBe(200);
    const invalidTeamBody = (await invalidTeamRes.json()) as ValidationResult;
    expect(invalidTeamBody.valid).toBe(false);
    expect(invalidTeamBody.teamIssues.some((i) => i.code === "ITEM_CLAUSE")).toBe(true);
    expect(invalidTeamBody.pokemonIssues[0]?.some((i) => i.code === "SP_STAT_OVER_CAP")).toBe(true);
    expect(invalidTeamBody.pokemonIssues[0]?.some((i) => i.code === "ILLEGAL_NATURE")).toBe(true);
    expect(invalidTeamBody.pokemonIssues[4]?.some((i) => i.code === "ILLEGAL_MEGA")).toBe(true);

    // 3. Valid raw pokepaste (full 6-mon Reg M-D team).
    const validPaste = `Charizard-Mega-Y @ Charizardite Y
Ability: Drought
Level: 50
EVs: 2 HP / 32 SpA / 32 Spe
Timid Nature
- Heat Wave
- Protect

Gyarados @ Gyaradosite
Ability: Intimidate
Level: 50
EVs: 32 HP / 32 Atk / 2 SpD
Adamant Nature
- Waterfall
- Protect

Basculegion-F @ Choice Scarf
Ability: Adaptability
Level: 50
SPs: 2 HP / 32 SpA / 32 Spe
Modest Nature
- Last Respects
- Protect

Rotom-Wash @ Sitrus Berry
Ability: Levitate
Level: 50
EVs: 32 HP / 16 Def / 2 SpA / 16 SpD
Calm Nature
- Hydro Pump
- Protect

Ninetales-Alola @ Light Clay
Ability: Snow Warning
Level: 50
EVs: 2 HP / 32 SpA / 32 Spe
Timid Nature
- Blizzard
- Protect

Incineroar @ Assault Vest
Ability: Intimidate
Level: 50
EVs: 32 HP / 2 Atk / 16 Def / 16 SpD
Careful Nature
- Fake Out
- Darkest Lariat`;

    const validPasteRes = await app.request("/api/validate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pokepaste: validPaste, regulationId: "m-d" }),
    });
    expect(validPasteRes.status).toBe(200);
    const validPasteBody = (await validPasteRes.json()) as ValidationResult;
    expect(validPasteBody.valid).toBe(true);
    expect(validPasteBody.rawProblems).toEqual([]);

    // 4. Raw pokepaste with allowIncomplete: true and illegal move.
    const wipPasteRes = await app.request("/api/validate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        allowIncomplete: true,
        pokepaste: `Ninetales-Alola @ Focus Sash
Ability: Snow Warning
Level: 50
EVs: 2 HP / 32 SpA / 32 Spe
Timid Nature
- Flamethrower
- Blizzard`,
      }),
    });
    expect(wipPasteRes.status).toBe(200);
    const wipPasteBody = (await wipPasteRes.json()) as ValidationResult;
    expect(wipPasteBody.valid).toBe(false);
    expect(wipPasteBody.teamIssues).toEqual([]);
    expect(wipPasteBody.pokemonIssues[0]?.some((i) => i.code === "ILLEGAL_MOVE")).toBe(true);

    // 5. Error handling: bad JSON, missing input, both inputs, unsupported m-a.
    const badJson = await app.request("/api/validate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{bad",
    });
    expect(badJson.status).toBe(400);

    const missingInput = await app.request("/api/validate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ regulationId: "m-d" }),
    });
    expect(missingInput.status).toBe(422);

    const bothInputs = await app.request("/api/validate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ team: makeValidRegMDTeam(), pokepaste: validPaste }),
    });
    expect(bothInputs.status).toBe(422);

    const unsupportedReg = await app.request("/api/validate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ regulationId: "m-a", team: makeValidRegMDTeam() }),
    });
    expect(unsupportedReg.status).toBe(422);
    expect(await unsupportedReg.json()).toMatchObject({
      code: "UNSUPPORTED_REGULATION",
    });
  });

  it("rejects one-line incomplete pokepastes instead of returning valid:true", async () => {
    const app = createApp({ DEFAULT_REGULATION: "m-d" });

    for (const pokepaste of [
      "Gyarados @ Focus Sash",
      "Gyarados",
      "Basculegion ♀ @ Choice Scarf",
      "<pre>Gyarados @ Focus Sash</pre>",
    ]) {
      const res = await app.request("/api/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ allowIncomplete: true, pokepaste }),
      });
      expect(res.status).toBe(200);
      const body = (await res.json()) as ValidationResult;
      expect(body.valid).toBe(false);
      expect(body.pokemonIssues[0]?.some((i) => i.code === "MOVE_COUNT")).toBe(true);
    }

    const parsed = parsePokepasteForValidation("Gyarados @ Focus Sash", "m-d");
    expect(parsed.pokemon).toHaveLength(1);
    expect(parsed.pokemon[0]).toMatchObject({
      species: "Gyarados",
      item: "Focus Sash",
      moves: [],
    });
  });

  it("rejects fractional SP text in raw pokepastes instead of truncating to integers", async () => {
    const app = createApp({ DEFAULT_REGULATION: "m-d" });

    for (const label of ["SPs", "EVs"]) {
      const pokepaste = `Gyarados @ Focus Sash
Ability: Intimidate
Level: 50
${label}: 10.5 HP / 32 Atk / 23 SpD
Adamant Nature
- Waterfall
- Protect`;

      const parsed = parsePokepasteForValidation(pokepaste, "m-d");
      expect(parsed.pokemon[0]?.sps).toEqual({
        hp: 10.5,
        atk: 32,
        def: 0,
        spa: 0,
        spd: 23,
        spe: 0,
      });

      const res = await app.request("/api/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ allowIncomplete: true, pokepaste }),
      });
      expect(res.status).toBe(200);
      const body = (await res.json()) as ValidationResult;
      expect(body.valid).toBe(false);
      expect(
        body.pokemonIssues[0]?.some(
          (i) =>
            i.code === "SP_STAT_OVER_CAP" &&
            i.field === "sps" &&
            i.severity === "error" &&
            i.message.includes("10.5"),
        ),
      ).toBe(true);
    }
  });

  it("aligns raw SP/species overrides past Showdown export === headers", async () => {
    const app = createApp({ DEFAULT_REGULATION: "m-d" });
    const exportedPaste = `=== [gen9championsvgc2026regmd] Example ===

Gyarados @ Focus Sash
Ability: Intimidate
Level: 50
SPs: 10.5 HP / 32 Atk / 23 SpD
Adamant Nature
- Waterfall
- Protect`;

    const res = await app.request("/api/validate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ allowIncomplete: true, pokepaste: exportedPaste }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as ValidationResult;
    expect(body.valid).toBe(false);
    expect(
      body.pokemonIssues[0]?.some(
        (i) =>
          i.code === "SP_STAT_OVER_CAP" &&
          i.field === "sps" &&
          i.severity === "error" &&
          i.message.includes("10.5"),
      ),
    ).toBe(true);

    // Multi-block export with extra blank lines and a second team header:
    // only the first team is validated, and block overrides stay aligned.
    const multiTeamExport = `=== [gen9championsvgc2026regmd] Team One ===

Gyarados @ Gyaradosite
Ability: Intimidate
Level: 50
SPs: 32 HP / 32 Atk / 2 SpD
Adamant Nature
- Waterfall
- Protect


Mega Whimsicott @ Leftovers
Ability: Prankster
Level: 50
SPs: 10.5 HP / 32 Def / 23 SpD
Timid Nature
- Tailwind

=== [gen9championsvgc2026regmd] Team Two ===

Charizard @ Choice Specs
Ability: Blaze
Level: 50
SPs: 2 HP / 32 SpA / 32 Spe
Timid Nature
- Heat Wave`;

    const parsed = parsePokepasteForValidation(multiTeamExport, "m-d");
    expect(parsed.pokemon).toHaveLength(2);
    expect(parsed.pokemon[0]?.species).toBe("Gyarados");
    expect(parsed.pokemon[0]?.sps.hp).toBe(32);
    expect(parsed.pokemon[1]?.species).toBe("Mega Whimsicott");
    expect(parsed.pokemon[1]?.sps.hp).toBe(10.5);
  });

  it("rejects signed fractional, exponent, and non-canonical SP tokens", async () => {
    const app = createApp({ DEFAULT_REGULATION: "m-d" });

    for (const token of ["+10.5", "+10", "1e1", "1e-1", ".5", "10.", "10.0"]) {
      const pokepaste = `Gyarados @ Focus Sash
Ability: Intimidate
Level: 50
SPs: ${token} HP / 32 Atk / 23 SpD
Adamant Nature
- Waterfall
- Protect`;

      const res = await app.request("/api/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ allowIncomplete: true, pokepaste }),
      });
      expect(res.status).toBe(200);
      const body = (await res.json()) as ValidationResult;
      expect(body.valid).toBe(false);
      expect(
        body.pokemonIssues[0]?.some(
          (i) =>
            i.code === "SP_STAT_OVER_CAP" &&
            i.field === "sps" &&
            i.severity === "error" &&
            i.message.includes(token),
        ),
      ).toBe(true);
    }
  });

  it("classifies Showdown's 0 Stat Points message with field: 'sps'", () => {
    const result = validateTeam(
      {
        pokemon: [
          makeMon({
            nature: "Serious",
            sps: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
          }),
        ],
      },
      { regulationId: "m-d", allowIncomplete: true },
    );

    expect(result.valid).toBe(false);
    expect(
      result.pokemonIssues[0]?.some(
        (i) => i.code === "FORMAT_RULE" && i.field === "sps",
      ),
    ).toBe(true);
  });
});
