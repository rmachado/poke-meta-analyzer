import { describe, expect, it } from "vitest";
import { getSpecies } from "../dex/index.js";
import { CHAMPIONS_LEVEL, deriveIsMega, type NatureName, type PokemonSet, type StatLine, type Team } from "../models/index.js";
import { detectPlaystyle, matchesPlaystyle } from "./playstyle.js";

function makeSet(
  speciesName: string,
  overrides: Partial<PokemonSet> & { sps?: StatLine; nature?: NatureName | "" } = {},
): PokemonSet {
  const resolved = getSpecies(speciesName, "m-d");
  const species = resolved?.name ?? speciesName;
  const item = overrides.item ?? "";
  return {
    species,
    speciesId: resolved?.id ?? speciesName.toLowerCase(),
    dexNum: resolved?.num ?? 0,
    item,
    ability: overrides.ability ?? (resolved?.abilities[0] ?? ""),
    level: CHAMPIONS_LEVEL,
    nature: overrides.nature ?? "Serious",
    sps: overrides.sps ?? { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
    ...(overrides.ivs ? { ivs: overrides.ivs } : {}),
    moves: overrides.moves ?? ["Protect", "Tackle"],
    isMega: deriveIsMega(species, item),
    ...(resolved ? { types: [...resolved.types] } : {}),
  };
}

function makeTeam(pokemon: PokemonSet[], id = "test-team"): Team {
  return {
    id,
    name: "Test Team",
    regulationId: "m-d",
    pokemon,
  };
}

describe("detectPlaystyle", () => {
  it("rejects Rain when team has Weather Ball + Swift Swim but no Rain setter", () => {
    const team = makeTeam([
      makeSet("Kingdra", {
        ability: "Swift Swim",
        moves: ["Weather Ball", "Draco Meteor", "Hydro Pump", "Protect"],
      }),
      makeSet("Barraskewda", {
        ability: "Swift Swim",
        moves: ["Liquidation", "Close Combat", "Aqua Jet", "Protect"],
      }),
      makeSet("Dragonite", {
        ability: "Multiscale",
        moves: ["Extreme Speed", "Dragon Claw", "Earthquake", "Protect"],
      }),
      makeSet("Rillaboom", {
        ability: "Grassy Surge",
        moves: ["Fake Out", "Grassy Glide", "Wood Hammer", "Protect"],
      }),
    ]);

    const result = detectPlaystyle(team);
    expect(result.styles).not.toContain("rain");
    expect(matchesPlaystyle(team, "rain")).toBe(false);
    expect(result.details.weatherSetters).toHaveLength(0);
  });

  it("accepts Rain with Drizzle or Rain Dance setter", () => {
    const rainTeam = makeTeam([
      makeSet("Pelipper", {
        ability: "Drizzle",
        moves: ["Hurricane", "Weather Ball", "Tailwind", "Protect"],
      }),
      makeSet("Barraskewda", {
        ability: "Swift Swim",
        moves: ["Liquidation", "Close Combat", "Aqua Jet", "Protect"],
      }),
    ]);
    expect(matchesPlaystyle(rainTeam, "rain")).toBe(true);
    expect(matchesPlaystyle(rainTeam, "tailwind")).toBe(true);

    const rainDanceTeam = makeTeam([
      makeSet("Whimsicott", {
        ability: "Prankster",
        moves: ["Rain Dance", "Tailwind", "Moonblast", "Protect"],
      }),
    ]);
    expect(matchesPlaystyle(rainDanceTeam, "rain")).toBe(true);
  });

  it("rejects Trick Room when all teammates have base Speed 110 even with 0 Spe SP", () => {
    const fastTrTeam = makeTeam([
      makeSet("Gengar", {
        // base Spe 110
        nature: "Brave",
        sps: { hp: 32, atk: 0, def: 0, spa: 32, spd: 2, spe: 0 },
        moves: ["Trick Room", "Shadow Ball", "Sludge Bomb", "Protect"],
      }),
      makeSet("Espeon", {
        // base Spe 110
        nature: "Quiet",
        sps: { hp: 32, atk: 0, def: 0, spa: 32, spd: 2, spe: 0 },
        moves: ["Psychic", "Dazzling Gleam", "Shadow Ball", "Protect"],
      }),
      makeSet("Jumpluff", {
        // base Spe 110
        nature: "Relaxed",
        sps: { hp: 32, atk: 0, def: 32, spa: 0, spd: 2, spe: 0 },
        moves: ["Sleep Powder", "Pollen Puff", "Rage Powder", "Protect"],
      }),
      makeSet("Tauros", {
        // base Spe 110
        nature: "Brave",
        sps: { hp: 32, atk: 32, def: 0, spa: 0, spd: 2, spe: 0 },
        moves: ["Body Slam", "Close Combat", "Earthquake", "Protect"],
      }),
    ]);

    const result = detectPlaystyle(fastTrTeam);
    expect(result.styles).not.toContain("trick-room");
    expect(matchesPlaystyle(fastTrTeam, "trick room")).toBe(false);
    expect(matchesPlaystyle(fastTrTeam, "tr")).toBe(false);
    expect(result.details.slowPokemon).toHaveLength(0);
  });

  it("accepts a legitimate Trick Room team (setter + >= 2 slow base-Speed mons)", () => {
    const trTeam = makeTeam([
      makeSet("Farigiraf", {
        // base Spe 60
        ability: "Armor Tail",
        nature: "Quiet",
        sps: { hp: 32, atk: 0, def: 16, spa: 18, spd: 0, spe: 0 },
        ivs: { spe: 0 },
        moves: ["Trick Room", "Psychic", "Hyper Voice", "Helping Hand"],
      }),
      makeSet("Torkoal", {
        // base Spe 20
        ability: "Drought",
        nature: "Quiet",
        sps: { hp: 32, atk: 0, def: 0, spa: 32, spd: 2, spe: 0 },
        ivs: { spe: 0 },
        moves: ["Eruption", "Heat Wave", "Earth Power", "Protect"],
      }),
      makeSet("Ursaluna", {
        // base Spe 50
        ability: "Guts",
        nature: "Brave",
        sps: { hp: 32, atk: 32, def: 0, spa: 0, spd: 2, spe: 0 },
        ivs: { spe: 0 },
        moves: ["Facade", "Headlong Rush", "Earthquake", "Protect"],
      }),
    ]);

    const result = detectPlaystyle(trTeam);
    expect(result.styles).toContain("trick-room");
    expect(result.styles).toContain("sun");
    expect(matchesPlaystyle(trTeam, "tr")).toBe(true);
    expect(result.details.slowPokemon.length).toBeGreaterThanOrEqual(3);
  });

  it("detects Sand, Snow, Screens, Hyper Offense, and Balance", () => {
    const sandSnowScreens = makeTeam([
      makeSet("Tyranitar", {
        ability: "Sand Stream",
        moves: ["Rock Slide", "Knock Off", "Low Kick", "Protect"],
      }),
      makeSet("Ninetales-Alola", {
        ability: "Snow Warning",
        moves: ["Blizzard", "Moonblast", "Aurora Veil", "Protect"],
      }),
    ]);
    expect(matchesPlaystyle(sandSnowScreens, "sand")).toBe(true);
    expect(matchesPlaystyle(sandSnowScreens, "snow")).toBe(true);
    expect(matchesPlaystyle(sandSnowScreens, "screens")).toBe(true);

    const dualScreens = makeTeam([
      makeSet("Grimmsnarl", {
        ability: "Prankster",
        moves: ["Reflect", "Light Screen", "Spirit Break", "Parting Shot"],
      }),
    ]);
    expect(matchesPlaystyle(dualScreens, "screens")).toBe(true);

    const hoTeam = makeTeam([
      makeSet("Garchomp", { moves: ["Earthquake", "Dragon Claw", "Rock Slide", "Iron Head"] }),
      makeSet("Dragonite", { moves: ["Extreme Speed", "Dragon Claw", "Earthquake", "Fire Punch"] }),
      makeSet("Gengar", { moves: ["Shadow Ball", "Sludge Bomb", "Dazzling Gleam", "Energy Ball"] }),
      makeSet("Salamence", { moves: ["Draco Meteor", "Heat Wave", "Hyper Voice", "Earthquake"] }),
    ]);
    expect(matchesPlaystyle(hoTeam, "hyper-offense")).toBe(true);
    expect(detectPlaystyle(hoTeam).primary).toBe("hyper-offense");

    const balanceTeam = makeTeam([
      makeSet("Incineroar", {
        ability: "Intimidate",
        moves: ["Fake Out", "Flare Blitz", "Parting Shot", "Protect"],
      }),
      makeSet("Rillaboom", {
        ability: "Grassy Surge",
        moves: ["Fake Out", "Wood Hammer", "Protect", "U-turn"],
      }),
      makeSet("Amoonguss", {
        ability: "Regenerator",
        moves: ["Spore", "Rage Powder", "Pollen Puff", "Protect"],
      }),
      makeSet("Farigiraf", {
        ability: "Armor Tail",
        moves: ["Helping Hand", "Psychic", "Trick Room", "Protect"],
      }),
    ]);
    expect(matchesPlaystyle(balanceTeam, "balance")).toBe(true);
  });
});
