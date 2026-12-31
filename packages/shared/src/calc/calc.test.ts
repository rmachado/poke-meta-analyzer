import { Generations, Stats } from "@smogon/calc";
import { describe, expect, it } from "vitest";
import {
  CHAMPIONS_MAX_STAT_SP,
  NATURE_MODIFIERS,
  NATURE_NAMES,
  STAT_KEYS,
  spToEquivalentEv,
  type StatLine,
} from "../models/index.js";
import {
  CalcInputError,
  calcDamage,
  calcEffectiveSpeed,
  calcEffectiveStats,
  calcStat,
  calcStats,
  compareSpeed,
  getNatureMultiplier,
} from "./index.js";

const GEN9 = Generations.get(9);
const CHAMP_GEN = Generations.get(0);

describe("Champions stat calculator", () => {
  it("matches exact SP formulas and @smogon/calc across all SP 0..32 and all 25 natures", () => {
    const sampleBases = [1, 20, 50, 78, 95, 100, 105, 115, 130, 155, 255];

    for (let sp = 0; sp <= CHAMPIONS_MAX_STAT_SP; sp++) {
      const ev = spToEquivalentEv(sp);

      for (const base of sampleBases) {
        // HP check
        const expectedHp = base === 1 ? 1 : base + sp + 75;
        const actualHp = calcStat("hp", base, sp);
        expect(Number.isInteger(actualHp)).toBe(true);
        expect(actualHp).toBe(expectedHp);
        expect(actualHp).toBe(Stats.calcStatChampions(CHAMP_GEN.natures, "hp", base, sp));
        expect(actualHp).toBe(Stats.calcStat(GEN9, "hp", base, 31, ev, 50));

        // Non-HP stats across all 25 natures
        for (const nature of NATURE_NAMES) {
          for (const stat of STAT_KEYS) {
            if (stat === "hp") continue;
            const mod = NATURE_MODIFIERS[nature];
            const mult =
              mod.plus === stat ? 1.1 : mod.minus === stat ? 0.9 : 1.0;
            expect(getNatureMultiplier(nature, stat)).toBe(mult);

            const expected = Math.floor((base + sp + 20) * mult);
            const showdownGeneral = Math.floor(
              (Math.floor(((2 * base + 31) * 50) / 100) + 5 + sp) * mult,
            );
            const actual = calcStat(stat, base, sp, { nature });

            expect(Number.isInteger(actual)).toBe(true);
            expect(actual).toBe(expected);
            expect(actual).toBe(showdownGeneral);
            expect(actual).toBe(
              Stats.calcStatChampions(CHAMP_GEN.natures, stat, base, sp, nature),
            );
            expect(actual).toBe(
              Stats.calcStat(GEN9, stat, base, 31, ev, 50, nature),
            );
          }
        }
      }
    }
  });

  it("verifies spToEquivalentEv produces identical Level-50 stats for all SP 0..32", () => {
    for (let sp = 0; sp <= CHAMPIONS_MAX_STAT_SP; sp++) {
      const ev = spToEquivalentEv(sp);
      expect(Math.floor((Math.floor(ev / 4) + 1) / 2)).toBe(sp);
      expect(Stats.calcStat(GEN9, "atk", 100, 31, ev, 50, "Hardy")).toBe(100 + sp + 20);
      expect(Stats.calcStat(GEN9, "hp", 100, 31, ev, 50, "Hardy")).toBe(100 + sp + 75);
    }
  });

  it("supports custom IVs such as 0 Spe and always returns Shedinja HP as 1", () => {
    expect(calcStat("hp", 1, 32)).toBe(1);
    expect(calcStat("hp", 1, 0, { iv: 0 })).toBe(1);
    // Torkoal (base 20 Spe), 0 IV, 0 SP, Quiet (-Spe)
    expect(calcStat("spe", 20, 0, { iv: 0, nature: "Quiet" })).toBe(22);
    // Compare with @smogon/calc
    expect(calcStat("spe", 20, 0, { iv: 0, nature: "Quiet" })).toBe(
      Stats.calcStat(GEN9, "spe", 20, 0, 0, 50, "Quiet"),
    );

    const garchompBase: StatLine = { hp: 108, atk: 130, def: 95, spa: 80, spd: 85, spe: 102 };
    const stats = calcStats(garchompBase, { atk: 32, spd: 2, spe: 32 }, "Jolly");
    expect(stats).toEqual({ hp: 183, atk: 182, def: 115, spa: 90, spd: 107, spe: 169 });
  });

  it("computes effective battle stats for items, Eviolite, Megas, and Huge/Pure Power without mutation", () => {
    const band = calcEffectiveStats({
      species: "Garchomp",
      item: "Choice Band",
      ability: "Rough Skin",
      nature: "Jolly",
      sps: { atk: 32, spe: 32, spd: 2 },
    });
    expect(band.rawStats.atk).toBe(182);
    expect(band.effectiveStats.atk).toBe(Math.floor(182 * 1.5));
    expect(band.effectiveStats.spa).toBe(band.rawStats.spa);
    expect(band.notes.join(" ")).toContain("Choice Band");

    const specs = calcEffectiveStats({
      species: "Gholdengo",
      item: "Choice Specs",
      ability: "Good as Gold",
      nature: "Modest",
      sps: { spa: 32, spe: 32, hp: 2 },
    });
    expect(specs.effectiveStats.spa).toBe(Math.floor(specs.rawStats.spa * 1.5));
    expect(specs.effectiveStats.atk).toBe(specs.rawStats.atk);

    const av = calcEffectiveStats({
      species: "Rillaboom",
      item: "Assault Vest",
      ability: "Grassy Surge",
      nature: "Adamant",
      sps: { hp: 32, atk: 32, spd: 2 },
    });
    expect(av.effectiveStats.spd).toBe(Math.floor(av.rawStats.spd * 1.5));

    const scarf = calcEffectiveStats({
      species: "Landorus-Therian",
      item: "Choice Scarf",
      ability: "Intimidate",
      nature: "Jolly",
      sps: { atk: 32, spe: 32, hp: 2 },
    });
    expect(scarf.effectiveStats.spe).toBe(Math.floor(scarf.rawStats.spe * 1.5));

    // Eviolite boosts NFE Pokémon (Clefairy) and NOT fully evolved Pokémon (Gyarados)
    const clefairy = calcEffectiveStats({
      species: "Clefairy",
      item: "Eviolite",
      ability: "Friend Guard",
      nature: "Bold",
      sps: { hp: 32, def: 32, spd: 2 },
    });
    expect(clefairy.isMega).toBe(false);
    expect(clefairy.effectiveStats.def).toBe(Math.floor(clefairy.rawStats.def * 1.5));
    expect(clefairy.effectiveStats.spd).toBe(Math.floor(clefairy.rawStats.spd * 1.5));

    const gyaradosEviolite = calcEffectiveStats({
      species: "Gyarados",
      item: "Eviolite",
      ability: "Intimidate",
      nature: "Jolly",
      sps: { atk: 32, spe: 32, hp: 2 },
    });
    expect(gyaradosEviolite.isMega).toBe(false);
    expect(gyaradosEviolite.effectiveStats.def).toBe(gyaradosEviolite.rawStats.def);
    expect(gyaradosEviolite.effectiveStats.spd).toBe(gyaradosEviolite.rawStats.spd);

    // Mega Mawile Huge Power doubles Attack without mutating rawStats
    const mawile = calcEffectiveStats({
      species: "Mawile",
      item: "Mawilite",
      ability: "Huge Power",
      nature: "Adamant",
      sps: { hp: 32, atk: 32, spd: 2 },
      isMega: true,
    });
    expect(mawile.species).toBe("Mawile-Mega");
    expect(mawile.isMega).toBe(true);
    expect(mawile.rawStats.atk).toBe(172); // floor((105 + 32 + 20) * 1.1) = 172
    expect(mawile.effectiveStats.atk).toBe(344);
    expect(mawile.notes.join(" ")).toContain("Huge Power");

    // Pre-Mega flag explicitly preserves base stats
    const baseGyarados = calcEffectiveStats({
      species: "Gyarados",
      item: "Gyaradosite",
      ability: "Intimidate",
      nature: "Adamant",
      sps: { atk: 32, spe: 32, hp: 2 },
      isMega: false,
    });
    expect(baseGyarados.species).toBe("Gyarados");
    expect(baseGyarados.rawStats.atk).toBe(194);
  });
});

describe("Champions damage calculator (@smogon/calc)", () => {
  it("applies Choice Band 1.5x (not 2.25x) to physical moves only and 1.0x to special moves", () => {
    const base = {
      species: "Garchomp",
      ability: "Rough Skin",
      nature: "Jolly" as const,
      sps: { atk: 32, spa: 0, spe: 32, spd: 2 },
    };
    const defender = {
      species: "Incineroar",
      ability: "Intimidate",
      nature: "Careful" as const,
      sps: { hp: 32, def: 16, spd: 16 },
    };

    const physNoItem = calcDamage(base, defender, "Stomping Tantrum");
    const physBand = calcDamage({ ...base, item: "Choice Band" }, defender, "Stomping Tantrum");
    const physRatio = physBand.maxDamage / physNoItem.maxDamage;
    expect(physNoItem.minDamage).toBe(122);
    expect(physNoItem.maxDamage).toBe(146);
    expect(physBand.minDamage).toBe(186);
    expect(physBand.maxDamage).toBe(218);
    expect(physRatio).toBeGreaterThan(1.45);
    expect(physRatio).toBeLessThan(1.55);

    const specNoItem = calcDamage(base, defender, "Earth Power");
    const specBand = calcDamage({ ...base, item: "Choice Band" }, defender, "Earth Power");
    expect(specBand.rolls).toEqual(specNoItem.rolls);
  });

  it("applies Black Glasses / Charcoal 1.2x (not 1.44x) only to matching move types", () => {
    const kingambit = {
      species: "Kingambit",
      ability: "Defiant",
      nature: "Adamant" as const,
      sps: { hp: 32, atk: 32, spd: 2 },
    };
    const target = {
      species: "Rillaboom",
      ability: "Grassy Surge",
      nature: "Adamant" as const,
      sps: { hp: 32, def: 16, spd: 16 },
    };

    const noItemDark = calcDamage(kingambit, target, "Kowtow Cleave");
    const blackGlassesDark = calcDamage(
      { ...kingambit, item: "Black Glasses" },
      target,
      "Kowtow Cleave",
    );
    const ratio = blackGlassesDark.maxDamage / noItemDark.maxDamage;
    expect(ratio).toBeGreaterThan(1.18);
    expect(ratio).toBeLessThan(1.24);

    const noItemSteel = calcDamage(kingambit, target, "Iron Head");
    const blackGlassesSteel = calcDamage(
      { ...kingambit, item: "Black Glasses" },
      target,
      "Iron Head",
    );
    expect(blackGlassesSteel.rolls).toEqual(noItemSteel.rolls);

    const torkoal = {
      species: "Torkoal",
      ability: "White Smoke",
      nature: "Modest" as const,
      sps: { hp: 32, spa: 32, spd: 2 },
    };
    const fireNoItem = calcDamage(torkoal, target, "Flamethrower");
    const fireCharcoal = calcDamage({ ...torkoal, item: "Charcoal" }, target, "Flamethrower");
    const fireRatio = fireCharcoal.maxDamage / fireNoItem.maxDamage;
    expect(fireRatio).toBeGreaterThan(1.18);
    expect(fireRatio).toBeLessThan(1.24);
  });

  it("applies critical hit 1.5x (not 2.25x) and ignores attacker drops & defender boosts", () => {
    const attacker = {
      species: "Garchomp",
      ability: "Rough Skin",
      nature: "Adamant" as const,
      sps: { atk: 32, spe: 32, hp: 2 },
    };
    const defender = {
      species: "Snorlax",
      ability: "Thick Fat",
      nature: "Careful" as const,
      sps: { hp: 32, def: 32, spd: 2 },
    };

    const normal = calcDamage(attacker, defender, "Stomping Tantrum");
    const crit = calcDamage(attacker, defender, "Stomping Tantrum", { isCrit: true });
    const critRatio = crit.maxDamage / normal.maxDamage;
    expect(critRatio).toBeGreaterThan(1.48);
    expect(critRatio).toBeLessThan(1.54);

    const critIgnoringStages = calcDamage(attacker, defender, "Stomping Tantrum", {
      isCrit: true,
      attackerBoosts: { atk: -2 },
      defenderBoosts: { def: 2 },
    });
    expect(critIgnoringStages.rolls).toEqual(crit.rolls);
  });

  it("handles stat stages accurately (+1 Def reduces damage to ~2/3, +2 Atk doubles damage)", () => {
    const attacker = {
      species: "Garchomp",
      ability: "Rough Skin",
      nature: "Adamant" as const,
      sps: { atk: 32, spe: 32, hp: 2 },
    };
    const defender = {
      species: "Rillaboom",
      ability: "Grassy Surge",
      nature: "Careful" as const,
      sps: { hp: 32, def: 16, spd: 16 },
    };

    const base = calcDamage(attacker, defender, "Stomping Tantrum");
    const plusOneDef = calcDamage(attacker, defender, "Stomping Tantrum", {
      defenderBoosts: { def: 1 },
    });
    expect(plusOneDef.maxDamage).toBeLessThan(base.maxDamage);
    const defRatio = plusOneDef.maxDamage / base.maxDamage;
    expect(defRatio).toBeGreaterThan(0.64);
    expect(defRatio).toBeLessThan(0.7);

    const plusTwoAtk = calcDamage(attacker, defender, "Stomping Tantrum", {
      attackerBoosts: { atk: 2 },
    });
    const atkRatio = plusTwoAtk.maxDamage / base.maxDamage;
    expect(atkRatio).toBeGreaterThan(1.96);
    expect(atkRatio).toBeLessThan(2.04);
  });

  it("applies Doubles 0.75x spread multiplier automatically and respects isSpread override", () => {
    const garchomp = {
      species: "Garchomp",
      ability: "Rough Skin",
      nature: "Jolly" as const,
      sps: { atk: 32, spe: 32, hp: 2 },
    };
    const lapras = {
      species: "Lapras",
      ability: "Shell Armor",
      nature: "Modest" as const,
      sps: { hp: 32, spa: 32, spd: 2 },
    };

    for (const move of ["Earthquake", "Rock Slide"]) {
      const spreadAuto = calcDamage(garchomp, lapras, move, { gameType: "Doubles" });
      const singles = calcDamage(garchomp, lapras, move, { gameType: "Singles" });
      const overrideSingle = calcDamage(garchomp, lapras, move, {
        gameType: "Doubles",
        isSpread: false,
      });
      expect(overrideSingle.rolls).toEqual(singles.rolls);
      const ratio = spreadAuto.maxDamage / singles.maxDamage;
      expect(ratio).toBeGreaterThan(0.73);
      expect(ratio).toBeLessThan(0.77);
    }

    const heatWaveAttacker = {
      species: "Charizard-Mega-Y",
      item: "Charizardite Y",
      ability: "Drought",
      nature: "Timid" as const,
      sps: { spa: 32, spe: 32, hp: 2 },
    };
    const hwSpread = calcDamage(heatWaveAttacker, lapras, "Heat Wave", { gameType: "Doubles" });
    const hwSingle = calcDamage(heatWaveAttacker, lapras, "Heat Wave", { gameType: "Singles" });
    expect(hwSpread.maxDamage / hwSingle.maxDamage).toBeGreaterThan(0.73);
    expect(hwSpread.maxDamage / hwSingle.maxDamage).toBeLessThan(0.77);
  });

  it("respects active abilities: Huge Power, Pixilate, Guts, Sheer Force, Dragonize", () => {
    const garchomp = {
      species: "Garchomp",
      ability: "Rough Skin",
      nature: "Jolly" as const,
      sps: { hp: 0, def: 0, spd: 0 },
    };

    // Huge Power doubles Attack on Mawile-Mega
    const mawileNoPower = calcDamage(
      {
        species: "Mawile-Mega",
        item: "Mawilite",
        ability: "Intimidate",
        nature: "Adamant",
        sps: { atk: 32 },
      },
      garchomp,
      "Iron Head",
    );
    const mawileHugePower = calcDamage(
      {
        species: "Mawile-Mega",
        item: "Mawilite",
        ability: "Huge Power",
        nature: "Adamant",
        sps: { atk: 32 },
      },
      garchomp,
      "Iron Head",
    );
    expect(mawileHugePower.maxDamage / mawileNoPower.maxDamage).toBeGreaterThan(1.96);
    expect(mawileHugePower.maxDamage / mawileNoPower.maxDamage).toBeLessThan(2.04);

    // Omitted/empty ability must NOT reinstate slot-0 ability (Huge Power) during clone()
    const mawileEmptyAbility = calcDamage(
      {
        species: "Mawile-Mega",
        item: "Mawilite",
        ability: "",
        nature: "Adamant",
        sps: { atk: 32 },
      },
      garchomp,
      "Iron Head",
    );
    expect(mawileEmptyAbility.minDamage).toBe(67);
    expect(mawileEmptyAbility.maxDamage).toBe(81);
    expect(mawileEmptyAbility.rolls).toEqual(mawileNoPower.rolls);
    expect(mawileEmptyAbility.desc).not.toContain("Huge Power");

    // Empty ability on defender must NOT reinstate slot-0 ability (e.g. Levitate)
    const hydreigonNoAbility = calcDamage(
      garchomp,
      { species: "Hydreigon", ability: "", nature: "Timid", sps: {} },
      "Stomping Tantrum",
    );
    expect(hydreigonNoAbility.maxDamage).toBeGreaterThan(0);
    expect(hydreigonNoAbility.effectiveness).toBe(1);

    // Pixilate turns Hyper Voice into Fairy 1.2x (super-effective vs Dragon, neutral vs pure Ghost)
    const gardePixilate = {
      species: "Gardevoir-Mega",
      item: "Gardevoirite",
      ability: "Pixilate",
      nature: "Modest" as const,
      sps: { spa: 32 },
    };
    const hvDragon = calcDamage(gardePixilate, garchomp, "Hyper Voice");
    expect(hvDragon.moveType).toBe("Fairy");
    expect(hvDragon.effectiveness).toBe(2);
    expect(hvDragon.koChance.n).toBe(1);
    expect(hvDragon.koChance.chance).toBe(1);

    const dusclops = {
      species: "Dusclops",
      ability: "Pressure",
      nature: "Bold" as const,
      sps: { hp: 32, spd: 32 },
    };
    const hvGhost = calcDamage(gardePixilate, dusclops, "Hyper Voice");
    expect(hvGhost.moveType).toBe("Fairy");
    expect(hvGhost.effectiveness).toBe(1);
    expect(hvGhost.minDamage).toBeGreaterThan(0);

    // Dragonize turns Body Slam into Dragon type
    const fera = calcDamage(
      {
        species: "Feraligatr-Mega",
        item: "Feraligite",
        ability: "Dragonize",
        nature: "Adamant",
        sps: { atk: 32 },
      },
      garchomp,
      "Body Slam",
    );
    expect(fera.moveType).toBe("Dragon");
    expect(fera.effectiveness).toBe(2);

    // Guts ignores burn drop and boosts physical moves 1.5x; non-Guts burn halves damage
    const gutsAttacker = {
      species: "Conkeldurr",
      ability: "Guts",
      nature: "Adamant" as const,
      sps: { atk: 32 },
    };
    const noStatus = calcDamage(gutsAttacker, dusclops, "Knock Off");
    const burnedGuts = calcDamage(gutsAttacker, dusclops, "Knock Off", { attackerStatus: "brn" });
    const burnedNoGuts = calcDamage(
      { ...gutsAttacker, ability: "Iron Fist" },
      dusclops,
      "Knock Off",
      { attackerStatus: "brn" },
    );
    expect(burnedGuts.maxDamage / noStatus.maxDamage).toBeGreaterThan(1.45);
    expect(burnedGuts.maxDamage / noStatus.maxDamage).toBeLessThan(1.55);
    expect(burnedNoGuts.maxDamage).toBeLessThan(noStatus.maxDamage);
    expect(burnedNoGuts.maxDamage / noStatus.maxDamage).toBeGreaterThan(0.45);
    expect(burnedNoGuts.maxDamage / noStatus.maxDamage).toBeLessThan(0.55);

    // Sheer Force boosts secondary-effect moves 1.3x
    const noSf = calcDamage(
      { species: "Landorus", ability: "Sand Force", nature: "Modest", sps: { spa: 32 } },
      dusclops,
      "Earth Power",
    );
    const withSf = calcDamage(
      { species: "Landorus", ability: "Sheer Force", nature: "Modest", sps: { spa: 32 } },
      dusclops,
      "Earth Power",
    );
    expect(withSf.maxDamage / noSf.maxDamage).toBeGreaterThan(1.28);
    expect(withSf.maxDamage / noSf.maxDamage).toBeLessThan(1.33);
  });

  it("matches Showdown weather, terrain, Doubles screens (2/3), and Helping Hand (1.5x)", () => {
    const torkoal = {
      species: "Torkoal",
      ability: "White Smoke",
      nature: "Modest" as const,
      sps: { hp: 32, spa: 32 },
    };
    const snorlax = {
      species: "Snorlax",
      ability: "Immunity",
      nature: "Careful" as const,
      sps: { hp: 32, spd: 32 },
    };

    const neutralFire = calcDamage(torkoal, snorlax, "Flamethrower");
    const sunFire = calcDamage(torkoal, snorlax, "Flamethrower", { weather: "Sun" });
    const rainFire = calcDamage(torkoal, snorlax, "Flamethrower", { weather: "Rain" });
    expect(sunFire.maxDamage / neutralFire.maxDamage).toBeGreaterThan(1.48);
    expect(sunFire.maxDamage / neutralFire.maxDamage).toBeLessThan(1.54);
    expect(rainFire.maxDamage / neutralFire.maxDamage).toBeGreaterThan(0.47);
    expect(rainFire.maxDamage / neutralFire.maxDamage).toBeLessThan(0.53);

    const lightScreen = calcDamage(torkoal, snorlax, "Flamethrower", { isLightScreen: true });
    expect(lightScreen.maxDamage / neutralFire.maxDamage).toBeGreaterThan(0.64);
    expect(lightScreen.maxDamage / neutralFire.maxDamage).toBeLessThan(0.7);

    const helpingHand = calcDamage(torkoal, snorlax, "Flamethrower", { isHelpingHand: true });
    expect(helpingHand.maxDamage / neutralFire.maxDamage).toBeGreaterThan(1.48);
    expect(helpingHand.maxDamage / neutralFire.maxDamage).toBeLessThan(1.54);

    // Grassy Terrain boosts Grass 1.3x and halves Earthquake
    const rillaboom = {
      species: "Rillaboom",
      ability: "Overgrow",
      nature: "Adamant" as const,
      sps: { hp: 32, atk: 32 },
    };
    const woodBase = calcDamage(rillaboom, snorlax, "Wood Hammer");
    const woodGrassy = calcDamage(rillaboom, snorlax, "Wood Hammer", { terrain: "Grassy" });
    expect(woodGrassy.maxDamage / woodBase.maxDamage).toBeGreaterThan(1.27);
    expect(woodGrassy.maxDamage / woodBase.maxDamage).toBeLessThan(1.33);

    const eqBase = calcDamage(rillaboom, snorlax, "Earthquake");
    const eqGrassy = calcDamage(rillaboom, snorlax, "Earthquake", { terrain: "Grassy" });
    expect(eqGrassy.maxDamage / eqBase.maxDamage).toBeGreaterThan(0.47);
    expect(eqGrassy.maxDamage / eqBase.maxDamage).toBeLessThan(0.53);
  });

  it("handles immune, status, multi-hit, Freeze-Dry, Reg M-D Megas, Aegislash, and even-IV edge cases", () => {
    const garchomp = {
      species: "Garchomp",
      ability: "Rough Skin",
      nature: "Jolly" as const,
      sps: { atk: 32, spe: 32, hp: 2 },
    };
    const dusclops = {
      species: "Dusclops",
      ability: "Pressure",
      nature: "Bold" as const,
      sps: { hp: 32, def: 32 },
    };

    const immune = calcDamage(garchomp, dusclops, "Body Slam");
    expect(immune.maxDamage).toBe(0);
    expect(immune.effectiveness).toBe(0);
    expect(immune.rolls).toHaveLength(16);
    expect(immune.koChance).toEqual({ n: 0, chance: 0, text: "no effect" });

    const status = calcDamage(garchomp, dusclops, "Protect");
    expect(status.category).toBe("Status");
    expect(status.maxDamage).toBe(0);
    expect(status.koChance).toEqual({ n: 0, chance: 0, text: "status move" });

    const multi = calcDamage(garchomp, dusclops, "Scale Shot", { hits: 4 });
    expect(multi.rolls).toHaveLength(16);
    expect(multi.maxDamage).toBeGreaterThan(multi.minDamage);

    const freezeDry = calcDamage(
      { species: "Lapras", ability: "Shell Armor", nature: "Modest", sps: { spa: 32 } },
      { species: "Pelipper", ability: "Drizzle", nature: "Bold", sps: { hp: 32 } },
      "Freeze-Dry",
    );
    expect(freezeDry.effectiveness).toBe(4);
    expect(freezeDry.koChance.n).toBe(1);

    // Reg M-D species/alias coverage
    const aegislash = calcDamage(garchomp, { species: "Aegislash", ability: "Stance Change" }, "Earthquake");
    expect(aegislash.maxDamage).toBeGreaterThan(0);

    const heatranMega = calcDamage(
      { species: "Heatran-Mega", item: "Heatranite", ability: "Flash Fire", nature: "Modest", sps: { spa: 32 } },
      dusclops,
      "Heat Wave",
    );
    expect(heatranMega.maxDamage).toBeGreaterThan(0);

    // Even IV (0) with sp=1 stays consistent with calcStat AND survives @smogon/calc cloning
    const customIv = calcDamage(
      { species: "Torkoal", ability: "Drought", nature: "Quiet", ivs: { spe: 0 }, sps: { spe: 1 } },
      { species: "Dusclops", ability: "Pressure", nature: "Bold", ivs: { hp: 0 }, sps: { hp: 1 } },
      "Heat Wave",
    );
    expect(customIv.defenderHp).toBe(calcStat("hp", 40, 1, { iv: 0 }));

    // 0 SpA IV, 1 SP, Modest Torkoal has exact SpA 100 (not 99) -> 104-126 vs Careful Rillaboom
    expect(calcStat("spa", 85, 1, { iv: 0, nature: "Modest" })).toBe(100);
    const evenIvDamage = calcDamage(
      { species: "Torkoal", ability: "White Smoke", nature: "Modest", ivs: { spa: 0 }, sps: { spa: 1 } },
      { species: "Rillaboom", ability: "Grassy Surge", nature: "Careful", sps: {} },
      "Flamethrower",
    );
    expect(evenIvDamage.minDamage).toBe(104);
    expect(evenIvDamage.maxDamage).toBe(126);

    // Non-Champions levels (anything other than 50) are rejected
    expect(() =>
      calcEffectiveStats({ species: "Garchomp", level: 100 as 50, sps: { atk: 32 } }),
    ).toThrow();
    expect(() =>
      calcDamage({ species: "Garchomp", level: 49 as 50 }, dusclops, "Earthquake"),
    ).toThrow();
    expect(() =>
      calcEffectiveSpeed({ species: "Garchomp", level: 1 as 50 }),
    ).toThrow();

    expect(() => calcDamage({ species: "NotAPokemon" }, dusclops, "Tackle")).toThrow(CalcInputError);
    expect(() => calcDamage(garchomp, dusclops, "NotAMove")).toThrow(CalcInputError);
  });
});

describe("Champions speed tier calculator", () => {
  it("computes effective speed from active ability ONLY (Sniper does not get Swift Swim in Rain)", () => {
    const kingdraSwift = calcEffectiveSpeed(
      {
        species: "Kingdra",
        ability: "Swift Swim",
        nature: "Modest",
        sps: { spa: 32, spe: 32 },
      },
      { weather: "Rain" },
    );
    const kingdraSniper = calcEffectiveSpeed(
      {
        species: "Kingdra",
        ability: "Sniper",
        nature: "Modest",
        sps: { spa: 32, spe: 32 },
      },
      { weather: "Rain" },
    );
    expect(kingdraSwift.effectiveSpeed).toBe(kingdraSwift.rawSpeed * 2);
    expect(kingdraSniper.effectiveSpeed).toBe(kingdraSniper.rawSpeed);
    expect(kingdraSniper.modifiers).toEqual([]);
  });

  it("handles weather/terrain abilities, Unburden, Protosynthesis, Quark Drive, items, stages, paralysis, and Tailwind", () => {
    const venusaur = calcEffectiveSpeed(
      { species: "Venusaur", ability: "Chlorophyll", nature: "Modest", sps: { spe: 32 } },
      { weather: "Sun" },
    );
    expect(venusaur.effectiveSpeed).toBe(venusaur.rawSpeed * 2);

    const excadrill = calcEffectiveSpeed(
      { species: "Excadrill", ability: "Sand Rush", nature: "Jolly", sps: { spe: 32 } },
      { weather: "Sand" },
    );
    expect(excadrill.effectiveSpeed).toBe(excadrill.rawSpeed * 2);

    const cetitan = calcEffectiveSpeed(
      { species: "Cetitan", ability: "Slush Rush", nature: "Jolly", sps: { spe: 32 } },
      { weather: "Snow" },
    );
    expect(cetitan.effectiveSpeed).toBe(cetitan.rawSpeed * 2);

    const raichuAlola = calcEffectiveSpeed(
      { species: "Raichu-Alola", ability: "Surge Surfer", nature: "Timid", sps: { spe: 32 } },
      { terrain: "Electric" },
    );
    expect(raichuAlola.effectiveSpeed).toBe(raichuAlola.rawSpeed * 2);

    const sneaslerOff = calcEffectiveSpeed(
      { species: "Sneasler", ability: "Unburden", nature: "Jolly", sps: { spe: 32 } },
      { unburdenActive: false },
    );
    const sneaslerOn = calcEffectiveSpeed(
      { species: "Sneasler", ability: "Unburden", nature: "Jolly", sps: { spe: 32 } },
      { unburdenActive: true },
    );
    expect(sneaslerOff.effectiveSpeed).toBe(sneaslerOff.rawSpeed);
    expect(sneaslerOn.effectiveSpeed).toBe(sneaslerOn.rawSpeed * 2);

    // Active Unburden ignores speed modifiers from the consumed held item
    const sneaslerIronBall = calcEffectiveSpeed(
      { species: "Sneasler", ability: "Unburden", item: "Iron Ball", nature: "Hardy", sps: {} },
      { unburdenActive: true },
    );
    expect(sneaslerIronBall.rawSpeed).toBe(140);
    expect(sneaslerIronBall.effectiveSpeed).toBe(280);
    expect(sneaslerIronBall.modifiers).toEqual(["Unburden (2×)"]);

    const sneaslerScarf = calcEffectiveSpeed(
      { species: "Sneasler", ability: "Unburden", item: "Choice Scarf", nature: "Hardy", sps: {} },
      { unburdenActive: true },
    );
    expect(sneaslerScarf.effectiveSpeed).toBe(280);
    expect(sneaslerScarf.modifiers).toEqual(["Unburden (2×)"]);

    // Inactive Unburden still applies the held item's speed modifier
    const sneaslerIronBallInactive = calcEffectiveSpeed(
      { species: "Sneasler", ability: "Unburden", item: "Iron Ball", nature: "Hardy", sps: {} },
      { unburdenActive: false },
    );
    expect(sneaslerIronBallInactive.effectiveSpeed).toBe(70);

    // Protosynthesis boosts Speed only when Speed is the highest non-HP stat
    const flutterSpeedHighest = calcEffectiveSpeed(
      {
        species: "Flutter Mane",
        ability: "Protosynthesis",
        nature: "Timid",
        sps: { spe: 32, spa: 32 },
      },
      { weather: "Sun" },
    );
    expect(flutterSpeedHighest.effectiveSpeed).toBe(
      Math.floor(flutterSpeedHighest.rawSpeed * 1.5),
    );
    const flutterSpaHighest = calcEffectiveSpeed(
      {
        species: "Flutter Mane",
        ability: "Protosynthesis",
        nature: "Modest",
        sps: { spa: 32, spe: 0 },
      },
      { weather: "Sun" },
    );
    expect(flutterSpaHighest.effectiveSpeed).toBe(flutterSpaHighest.rawSpeed);

    // Quark Drive with Booster Energy
    const ironBundle = calcEffectiveSpeed({
      species: "Iron Bundle",
      ability: "Quark Drive",
      item: "Booster Energy",
      nature: "Timid",
      sps: { spe: 32, spa: 32 },
    });
    expect(ironBundle.effectiveSpeed).toBe(Math.floor(ironBundle.rawSpeed * 1.5));

    // Scarf, Iron Ball, Macho Brace, Tailwind, Paralysis, stages
    const base = calcEffectiveSpeed({
      species: "Garchomp",
      ability: "Rough Skin",
      nature: "Hardy",
      sps: {},
    });
    expect(
      calcEffectiveSpeed({ species: "Garchomp", item: "Choice Scarf" }).effectiveSpeed,
    ).toBe(Math.floor(base.rawSpeed * 1.5));
    expect(
      calcEffectiveSpeed({ species: "Garchomp", item: "Iron Ball" }).effectiveSpeed,
    ).toBe(Math.floor(base.rawSpeed * 0.5));
    expect(
      calcEffectiveSpeed({ species: "Garchomp", item: "Macho Brace" }).effectiveSpeed,
    ).toBe(Math.floor(base.rawSpeed * 0.5));
    expect(
      calcEffectiveSpeed({ species: "Garchomp" }, { tailwind: true }).effectiveSpeed,
    ).toBe(base.rawSpeed * 2);
    expect(
      calcEffectiveSpeed({ species: "Garchomp" }, { paralyzed: true }).effectiveSpeed,
    ).toBe(Math.floor(base.rawSpeed * 0.5));
    expect(
      calcEffectiveSpeed({ species: "Garchomp" }, { stage: 2 }).effectiveSpeed,
    ).toBe(base.rawSpeed * 2);
    expect(
      calcEffectiveSpeed({ species: "Garchomp" }, { stage: -1 }).effectiveSpeed,
    ).toBe(Math.floor((base.rawSpeed * 2) / 3));
  });

  it("flips outspeeds / slower under Trick Room and applies weather to both sides", () => {
    const torkoal = {
      species: "Torkoal",
      ability: "Drought",
      nature: "Quiet" as const,
      ivs: { spe: 0 },
      sps: { hp: 32, spa: 32 },
    };
    const whimsicott = {
      species: "Whimsicott",
      ability: "Prankster",
      nature: "Timid" as const,
      sps: { hp: 32, spe: 32 },
    };
    const venusaur = {
      species: "Venusaur",
      ability: "Chlorophyll",
      nature: "Modest" as const,
      sps: { spa: 32, spe: 32 },
    };

    const normal = compareSpeed(torkoal, [whimsicott], { trickRoom: false });
    expect(normal.comparisons[0]?.outcome).toBe("slower");

    const trickRoom = compareSpeed(torkoal, [whimsicott], { trickRoom: true });
    expect(trickRoom.trickRoom).toBe(true);
    expect(trickRoom.comparisons[0]?.outcome).toBe("outspeeds");
    expect(trickRoom.subjectEffectiveSpeed).toBe(22);

    // Weather applies to opponents as well (Venusaur gets Chlorophyll in Sun)
    const inSun = compareSpeed(whimsicott, [venusaur], { weather: "Sun" });
    expect(inSun.comparisons[0]?.opponentEffectiveSpeed).toBe(
      inSun.comparisons[0]!.opponentRawSpeed * 2,
    );
    expect(inSun.comparisons[0]?.outcome).toBe("slower");

    // Side-specific Tailwind
    const tailwindComp = compareSpeed(
      { species: "Garchomp", nature: "Jolly", sps: { spe: 32 } },
      [{ species: "Dragapult", nature: "Timid", sps: { spe: 32 } }],
      { subjectTailwind: true, opponentTailwind: false },
    );
    expect(tailwindComp.comparisons[0]?.outcome).toBe("outspeeds");

    const tieComp = compareSpeed(
      { species: "Garchomp", nature: "Jolly", sps: { spe: 32 } },
      [{ species: "Garchomp", nature: "Jolly", sps: { spe: 32 } }],
      { trickRoom: true },
    );
    expect(tieComp.comparisons[0]?.outcome).toBe("tie");
  });
});
