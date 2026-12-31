import { describe, expect, it } from "vitest";
import {
  getAbility,
  getItem,
  getLearnset,
  getLegalRoster,
  getMegaFormForStone,
  getMove,
  getSelectableForms,
  getSpecies,
  getTypeEffectiveness,
  isMegaStone,
  normalizeId,
  toID,
} from "./index.js";

describe("Safe normalization", () => {
  it("delegates normalizeId to @pkmn/dex toID without destructive stripping", () => {
    expect(normalizeId("Charizard-Mega-Y")).toBe(toID("Charizard-Mega-Y"));
    expect(normalizeId("Meganium")).toBe("meganium");
    expect(normalizeId("Yanmega")).toBe("yanmega");
    expect(normalizeId("Mew")).not.toBe(normalizeId("Mewtwo"));
  });
});

describe("Champions Dex facade — species resolution", () => {
  it("resolves standard species", () => {
    expect(getSpecies("Tyranitar")?.name).toBe("Tyranitar");
    expect(getSpecies("Garchomp")?.name).toBe("Garchomp");
    expect(getSpecies("Kingambit")?.name).toBe("Kingambit");
  });

  it("resolves classic and Champions/Z-A Mega forms in both naming orders", () => {
    expect(getSpecies("Charizard-Mega-Y")?.name).toBe("Charizard-Mega-Y");
    expect(getSpecies("Mega Charizard Y")?.name).toBe("Charizard-Mega-Y");
    expect(getSpecies("Floette-Mega")?.name).toBe("Floette-Mega");
    expect(getSpecies("Mega Floette")?.name).toBe("Floette-Mega");
    expect(getSpecies("Greninja-Mega")?.name).toBe("Greninja-Mega");
    expect(getSpecies("Mega Greninja")?.name).toBe("Greninja-Mega");
    expect(getSpecies("Dragonite-Mega")?.name).toBe("Dragonite-Mega");
    expect(getSpecies("Mega Dragonite")?.name).toBe("Dragonite-Mega");
    expect(getSpecies("Raichu-Mega-X")?.name).toBe("Raichu-Mega-X");
    expect(getSpecies("Mega Raichu X")?.name).toBe("Raichu-Mega-X");
    expect(getSpecies("Raichu-Mega-Y")?.name).toBe("Raichu-Mega-Y");
    expect(getSpecies("Mega Raichu Y")?.name).toBe("Raichu-Mega-Y");
    expect(getSpecies("Garchomp-Mega-Z")?.name).toBe("Garchomp-Mega-Z");
    expect(getSpecies("Mega Garchomp Z")?.name).toBe("Garchomp-Mega-Z");
  });

  it("resolves regional, appliance, and gender forms", () => {
    expect(getSpecies("Rotom-Wash")?.name).toBe("Rotom-Wash");
    expect(getSpecies("Rotom-W")?.name).toBe("Rotom-Wash");
    expect(getSpecies("Wash Rotom")?.name).toBe("Rotom-Wash");
    expect(getSpecies("Ninetales-Alola")?.name).toBe("Ninetales-Alola");
    expect(getSpecies("Alolan Ninetales")?.name).toBe("Ninetales-Alola");
    expect(getSpecies("Alola Ninetales")?.name).toBe("Ninetales-Alola");
    expect(getSpecies("Arcanine-Hisui")?.name).toBe("Arcanine-Hisui");
    expect(getSpecies("Hisuian Arcanine")?.name).toBe("Arcanine-Hisui");
    expect(getSpecies("Paldean Tauros Blaze")?.name).toBe("Tauros-Paldea-Blaze");
    expect(getSpecies("Basculegion-F")?.name).toBe("Basculegion-F");
    expect(getSpecies("Basculegion (F)")?.name).toBe("Basculegion-F");
    expect(getSpecies("Basculegion ♀")?.name).toBe("Basculegion-F");
    expect(getSpecies("Basculegion ♂")?.name).toBe("Basculegion");
    expect(getSpecies("Meowstic-F")?.name).toBe("Meowstic-F");
    expect(getSpecies("Meowstic ♀")?.name).toBe("Meowstic-F");
  });

  it("handles legacy regression species names without corruption", () => {
    const names = [
      "Meganium",
      "Yanmega",
      "Snorlax",
      "Steelix",
      "Clefairy",
      "Comfey",
      "Delphox",
      "Toxtricity",
    ];
    for (const name of names) {
      expect(getSpecies(name)?.name).toBe(name);
    }

    const mew = getSpecies("Mew");
    const mewtwo = getSpecies("Mewtwo");
    expect(mew?.name).toBe("Mew");
    expect(mew?.id).toBe("mew");
    expect(mew?.num).toBe(151);
    expect(mewtwo?.name).toBe("Mewtwo");
    expect(mewtwo?.id).toBe("mewtwo");
    expect(mewtwo?.num).toBe(150);
  });

  it("returns null for unknown, empty, CAP, True Past, or Primal species", () => {
    expect(getSpecies("")).toBeNull();
    expect(getSpecies("NotARealPokemon")).toBeNull();
    expect(getSpecies("Crucibelle-Mega")).toBeNull();
    expect(getSpecies("Pikachu-Cosplay")).toBeNull();
    expect(getSpecies("Pichu-Spiky-eared")).toBeNull();
    expect(getSpecies("Kyogre-Primal")).toBeNull();
  });
});

describe("Mega Stones and entity lookups", () => {
  it("identifies Mega Stones strictly from Dex item data (never regex)", () => {
    expect(isMegaStone("Eviolite")).toBe(false);
    expect(isMegaStone("Leftovers")).toBe(false);
    expect(isMegaStone("Crucibellite")).toBe(false);

    expect(isMegaStone("Gyaradosite")).toBe(true);
    expect(isMegaStone("Charizardite Y")).toBe(true);
    expect(isMegaStone("Floettite")).toBe(true);
    expect(isMegaStone("Greninjite")).toBe(true);
    expect(isMegaStone("Dragoninite")).toBe(true);
    expect(isMegaStone("Raichunite X")).toBe(true);
    expect(isMegaStone("Raichunite Y")).toBe(true);
    expect(isMegaStone("Garchompite Z")).toBe(true);
  });

  it("maps Mega Stones to target Mega forms respecting base species", () => {
    expect(getMegaFormForStone("Gyaradosite")).toBe("Gyarados-Mega");
    expect(getMegaFormForStone("Charizardite Y", "Charizard")).toBe("Charizard-Mega-Y");
    expect(getMegaFormForStone("Floettite", "Floette-Eternal")).toBe("Floette-Mega");
    expect(getMegaFormForStone("Floettite", "Floette")).toBeNull();
    expect(getMegaFormForStone("Meowsticite", "Meowstic-F")).toBe("Meowstic-F-Mega");
    expect(getMegaFormForStone("Meowsticite", "Meowstic")).toBe("Meowstic-M-Mega");
    expect(getMegaFormForStone("Eviolite")).toBeNull();
  });

  it("resolves canonical moves, items, and abilities", () => {
    expect(getMove("sucker punch")?.name).toBe("Sucker Punch");
    expect(getMove("FakeMove")).toBeNull();
    expect(getItem("eviolite")?.name).toBe("Eviolite");
    expect(getItem("FakeItem")).toBeNull();
    expect(getAbility("intimidate")?.name).toBe("Intimidate");
    expect(getAbility("FakeAbility")).toBeNull();
  });
});

describe("Selectable forms and legal roster", () => {
  it("excludes battle-only forms from getSelectableForms", () => {
    expect(getSelectableForms("Castform").map((f) => f.name)).toEqual([]);
    expect(getSelectableForms("Palafin").map((f) => f.name)).toEqual([]);
    expect(getSelectableForms("Mimikyu").map((f) => f.name)).toEqual([]);

    const rotomForms = getSelectableForms("Rotom").map((f) => f.name);
    expect(rotomForms).toContain("Rotom-Wash");
    expect(rotomForms).toContain("Rotom-Heat");

    const ninetalesForms = getSelectableForms("Ninetales").map((f) => f.name);
    expect(ninetalesForms).toEqual(["Ninetales-Alola"]);

    const basculegionForms = getSelectableForms("Basculegion").map((f) => f.name);
    expect(basculegionForms).toEqual(["Basculegion-F"]);
  });

  it("includes legal species, selectable forms, and Champions Megas in getLegalRoster", () => {
    const roster = getLegalRoster("m-d");
    const byName = new Map(roster.map((entry) => [entry.name, entry]));

    expect(byName.get("Tyranitar")?.isMega).toBe(false);
    expect(byName.get("Rotom-Wash")?.types).toEqual(["Electric", "Water"]);
    expect(byName.get("Ninetales-Alola")?.types).toEqual(["Ice", "Fairy"]);
    expect(byName.get("Steelix")?.num).toBe(208);

    expect(byName.get("Charizard-Mega-Y")).toMatchObject({
      isMega: true,
      megaStone: "Charizardite Y",
    });
    expect(byName.get("Floette-Mega")).toMatchObject({
      isMega: true,
      megaStone: "Floettite",
    });
    expect(byName.get("Greninja-Mega")).toMatchObject({
      isMega: true,
      megaStone: "Greninjite",
    });
    expect(byName.get("Meowstic-F-Mega")).toMatchObject({
      isMega: true,
      megaStone: "Meowsticite",
    });

    expect(byName.has("Castform-Sunny")).toBe(false);
    expect(byName.has("Palafin-Hero")).toBe(false);
    expect(byName.has("Mimikyu-Busted")).toBe(false);
    expect(byName.has("Charizard-Gmax")).toBe(false);
    expect(byName.has("Crucibelle-Mega")).toBe(false);
    expect(byName.has("Pikachu-Cosplay")).toBe(false);
    expect(byName.has("Pikachu-Rock-Star")).toBe(false);
    expect(byName.has("Pichu-Spiky-eared")).toBe(false);
    expect(byName.has("Eternatus-Eternamax")).toBe(false);
    expect(byName.has("Pokestar UFO")).toBe(false);
    expect(byName.has("Kyogre-Primal")).toBe(false);
    expect(byName.has("Groudon-Primal")).toBe(false);
  });
});

describe("Learnset resolution and isolation", () => {
  it("isolates regional form learnsets from base Kanto species", async () => {
    const alola = await getLearnset("Ninetales-Alola", "m-d");
    expect(alola).toContain("Blizzard");
    expect(alola).toContain("Aurora Veil");
    expect(alola).not.toContain("Flamethrower");
    expect(alola).not.toContain("Overheat");

    const kanto = await getLearnset("Ninetales", "m-d");
    expect(kanto).toContain("Flamethrower");
    expect(kanto).toContain("Overheat");
    expect(kanto).not.toContain("Aurora Veil");
  });

  it("inherits appliance base moves and pre-evolution moves", async () => {
    const rotomWash = await getLearnset("Rotom-Wash", "m-d");
    expect(rotomWash).toContain("Hydro Pump");
    expect(rotomWash).toContain("Volt Switch");

    const kingambit = await getLearnset("Kingambit", "m-d");
    expect(kingambit).toContain("Sucker Punch");

    const conkeldurr = await getLearnset("Conkeldurr", "m-d");
    expect(conkeldurr).toContain("Mach Punch");
  });

  it("filters out historical-only learnset sources (e.g. Gen 4-7 Hidden Power / Return)", async () => {
    const garchomp = await getLearnset("Garchomp", "m-d");
    expect(garchomp).toContain("Earthquake");
    expect(garchomp).toContain("Draco Meteor");
    expect(garchomp).not.toContain("Hidden Power");
    expect(garchomp).not.toContain("Return");
    expect(garchomp).not.toContain("Frustration");
    expect(garchomp).not.toContain("Pursuit");
  });

  it("inherits learnsets for Mega forms and non-regional alternate forms", async () => {
    const floetteMega = await getLearnset("Floette-Mega", "m-d");
    expect(floetteMega).toContain("Moonblast");
    expect(floetteMega).toContain("Light of Ruin");

    const tatsugiriDroopy = await getLearnset("Tatsugiri-Droopy", "m-d");
    expect(tatsugiriDroopy).toContain("Draco Meteor");
  });
});

describe("Type effectiveness", () => {
  it("computes exact effectiveness multipliers including immunities and dual types", () => {
    expect(getTypeEffectiveness("Electric", ["Ground"])).toBe(0);
    expect(getTypeEffectiveness("Normal", ["Ghost"])).toBe(0);
    expect(getTypeEffectiveness("Ghost", ["Normal", "Dark"])).toBe(0);
    expect(getTypeEffectiveness("Ground", ["Flying", "Steel"])).toBe(0);
    expect(getTypeEffectiveness("Fire", ["Grass", "Bug"])).toBe(4);
    expect(getTypeEffectiveness("Water", ["Fire", "Ground"])).toBe(4);
    expect(getTypeEffectiveness("Ice", ["Dragon", "Flying"])).toBe(4);
    expect(getTypeEffectiveness("Ice", ["Fire", "Water"])).toBe(0.25);
    expect(getTypeEffectiveness("Fire", ["Steel"])).toBe(2);
    expect(getTypeEffectiveness("Fighting", ["Fairy"])).toBe(0.5);
    expect(getTypeEffectiveness("Normal", ["Normal"])).toBe(1);
    expect(getTypeEffectiveness("water", ["fire", "ground"])).toBe(4);
  });
});
