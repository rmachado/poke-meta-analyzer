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

  it("returns distinct authoritative Champions rosters across m-d, m-c, and m-b", () => {
    const rosterMD = getLegalRoster("m-d");
    const rosterMC = getLegalRoster("m-c");
    const rosterMB = getLegalRoster("m-b");
    const byNameMD = new Map(rosterMD.map((entry) => [entry.name, entry]));
    const byNameMC = new Map(rosterMC.map((entry) => [entry.name, entry]));
    const byNameMB = new Map(rosterMB.map((entry) => [entry.name, entry]));

    expect(rosterMB.length).toBeLessThan(rosterMC.length);
    expect(rosterMC.length).toBeLessThan(rosterMD.length);

    expect(byNameMD.get("Tyranitar")?.isMega).toBe(false);
    expect(byNameMD.get("Rotom-Wash")?.types).toEqual(["Electric", "Water"]);
    expect(byNameMD.get("Ninetales-Alola")?.types).toEqual(["Ice", "Fairy"]);
    expect(byNameMD.get("Steelix")?.num).toBe(208);
    expect(byNameMD.get("Heatran")?.num).toBe(485);
    expect(byNameMD.get("Heatran-Mega")?.isMega).toBe(true);
    expect(byNameMD.get("Latias")?.num).toBe(380);
    expect(byNameMD.get("Latios")?.num).toBe(381);
    expect(byNameMD.get("Tatsugiri-Droopy")?.num).toBe(978);

    expect(byNameMD.get("Charizard-Mega-Y")).toMatchObject({
      isMega: true,
      megaStone: "Charizardite Y",
    });
    expect(byNameMD.get("Floette-Mega")).toMatchObject({
      isMega: true,
      megaStone: "Floettite",
    });
    expect(byNameMD.get("Greninja-Mega")).toMatchObject({
      isMega: true,
      megaStone: "Greninjite",
    });
    expect(byNameMD.get("Meowstic-F-Mega")).toMatchObject({
      isMega: true,
      megaStone: "Meowsticite",
    });

    // Reg M-C excludes the 24 M-D additions (and their Megas/forms), while keeping Greninja(-Mega)
    expect(byNameMC.has("Heatran")).toBe(false);
    expect(byNameMC.has("Heatran-Mega")).toBe(false);
    expect(byNameMC.has("Latias")).toBe(false);
    expect(byNameMC.has("Latios")).toBe(false);
    expect(byNameMC.has("Tatsugiri")).toBe(false);
    expect(byNameMC.has("Tatsugiri-Droopy")).toBe(false);
    expect(byNameMC.has("Dondozo")).toBe(false);
    expect(byNameMC.has("Greninja-Bond")).toBe(false);
    expect(byNameMC.has("Greninja")).toBe(true);
    expect(byNameMC.has("Greninja-Mega")).toBe(true);
    expect(byNameMC.has("Salamence")).toBe(true);
    expect(byNameMC.has("Rillaboom")).toBe(true);

    // Reg M-B excludes M-C/M-D additions
    expect(byNameMB.has("Salamence")).toBe(false);
    expect(byNameMB.has("Rillaboom")).toBe(false);
    expect(byNameMB.has("Heatran")).toBe(false);
    expect(byNameMB.has("Garchomp-Mega-Z")).toBe(false);
    expect(byNameMB.has("Steelix")).toBe(true);
    expect(byNameMB.has("Floette-Mega")).toBe(true);

    // M-A has no bundled @pkmn/mods data yet — fail loudly rather than aliasing to M-B.
    expect(() => getLegalRoster("m-a")).toThrow(/does not have bundled Champions mod data/);
    expect(() => getSelectableForms("Rotom", "m-a")).toThrow(
      /does not have bundled Champions mod data/,
    );

    // Non-Champions, non-selectable, and Future-unreleased species are excluded in M-D
    expect(byNameMD.has("Castform-Sunny")).toBe(false);
    expect(byNameMD.has("Palafin-Hero")).toBe(false);
    expect(byNameMD.has("Mimikyu-Busted")).toBe(false);
    expect(byNameMD.has("Charizard-Gmax")).toBe(false);
    expect(byNameMD.has("Crucibelle-Mega")).toBe(false);
    expect(byNameMD.has("Pikachu-Cosplay")).toBe(false);
    expect(byNameMD.has("Pikachu-Rock-Star")).toBe(false);
    expect(byNameMD.has("Pichu-Spiky-eared")).toBe(false);
    expect(byNameMD.has("Eternatus-Eternamax")).toBe(false);
    expect(byNameMD.has("Pokestar UFO")).toBe(false);
    expect(byNameMD.has("Kyogre-Primal")).toBe(false);
    expect(byNameMD.has("Groudon-Primal")).toBe(false);
    expect(byNameMD.has("Yanmega")).toBe(false);
    expect(byNameMD.has("Clefairy")).toBe(false);
    expect(byNameMD.has("Comfey")).toBe(false);
    expect(byNameMD.has("Mew")).toBe(false);
    expect(byNameMD.has("Mewtwo")).toBe(false);
    expect(byNameMD.has("Darkrai-Mega")).toBe(false);
    expect(byNameMD.has("Zygarde-Mega")).toBe(false);
  });
});

describe("Learnset resolution and isolation", () => {
  it("loads m-b learnsets cleanly on cold start before any m-d lookup", async () => {
    const rotomMB = await getLearnset("Rotom-Wash", "m-b");
    expect(rotomMB).toContain("Hydro Pump");
    expect(rotomMB).toContain("Volt Switch");
    expect(rotomMB).not.toContain("Psych Up");

    const steelixMB = await getLearnset("Steelix", "m-b");
    expect(steelixMB).toContain("Earthquake");
    expect(steelixMB).toContain("Iron Head");

    const garchompMB = await getLearnset("Garchomp", "m-b");
    expect(garchompMB).toContain("Earthquake");
    expect(garchompMB).not.toContain("Hidden Power");
  });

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

  it("uses regulation-scoped Champions learnsets including Steelix and m-b vs m-d diffs", async () => {
    const steelix = await getLearnset("Steelix", "m-d");
    expect(steelix).toContain("Earthquake");
    expect(steelix).toContain("Iron Head");

    const rotomMD = await getLearnset("Rotom-Wash", "m-d");
    const rotomMB = await getLearnset("Rotom-Wash", "m-b");
    expect(rotomMD).toContain("Psych Up");
    expect(rotomMB).not.toContain("Psych Up");
    expect(rotomMB).toContain("Hydro Pump");
    expect(rotomMB).toContain("Volt Switch");
    await expect(getLearnset("Rotom-Wash", "m-a")).rejects.toThrow(
      /does not have bundled Champions mod data/,
    );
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
