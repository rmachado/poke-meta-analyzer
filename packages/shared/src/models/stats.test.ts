import { Dex } from "@pkmn/dex";
import { describe, expect, it } from "vitest";
import {
  CHAMPIONS_FIXED_IV,
  CHAMPIONS_LEVEL,
  CHAMPIONS_MAX_STAT_SP,
  CHAMPIONS_MAX_TOTAL_SP,
  NATURE_MODIFIERS,
  NATURE_NAMES,
  NatureNameSchema,
  PokemonSetSchema,
  SpSpreadSchema,
  TeamSchema,
  deriveIsMega,
  evToSp,
  remainingSp,
  spToEquivalentEv,
  totalSp,
  validateSpSpread,
} from "./index.js";

describe("SP helpers and schemas", () => {
  it("converts legacy EVs to native Champions SP accurately", () => {
    expect(evToSp(-12)).toBe(0);
    expect(evToSp(0)).toBe(0);
    expect(evToSp(4)).toBe(1);
    expect(evToSp(12)).toBe(2);
    expect(evToSp(244)).toBe(31);
    expect(evToSp(248)).toBe(32);
    expect(evToSp(252)).toBe(32);
    expect(evToSp(400)).toBe(32);
  });

  it("converts Champions SP to equivalent legacy EVs accurately", () => {
    expect(spToEquivalentEv(-1)).toBe(0);
    expect(spToEquivalentEv(0)).toBe(0);
    expect(spToEquivalentEv(1)).toBe(4);
    expect(spToEquivalentEv(2)).toBe(12);
    expect(spToEquivalentEv(31)).toBe(244);
    expect(spToEquivalentEv(32)).toBe(252);
    expect(spToEquivalentEv(40)).toBe(252);
  });

  it("computes totalSp and remainingSp accurately", () => {
    const spread = { hp: 32, atk: 32, def: 2, spa: 0, spd: 0, spe: 0 };
    expect(totalSp(spread)).toBe(66);
    expect(remainingSp(spread)).toBe(0);

    const partial = { hp: 10, atk: 10, def: 10, spa: 10, spd: 10, spe: 10 };
    expect(totalSp(partial)).toBe(60);
    expect(remainingSp(partial)).toBe(6);
  });

  it("accepts valid spreads summing to 66 or less", () => {
    const twoMax = { hp: 32, atk: 32, def: 2, spa: 0, spd: 0, spe: 0 };
    expect(() => SpSpreadSchema.parse(twoMax)).not.toThrow();
    expect(validateSpSpread(twoMax)).toEqual({
      valid: true,
      total: CHAMPIONS_MAX_TOTAL_SP,
      remaining: 0,
      errors: [],
    });

    const evenSix = { hp: 11, atk: 11, def: 11, spa: 11, spd: 11, spe: 11 };
    expect(() => SpSpreadSchema.parse(evenSix)).not.toThrow();
    expect(validateSpSpread(evenSix).valid).toBe(true);

    const empty = { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
    expect(() => SpSpreadSchema.parse(empty)).not.toThrow();
    expect(validateSpSpread(empty).remaining).toBe(CHAMPIONS_MAX_TOTAL_SP);
  });

  it("rejects spreads with >32 in one stat, negative values, non-integers, or total >66", () => {
    const overStat = { hp: CHAMPIONS_MAX_STAT_SP + 1, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
    expect(SpSpreadSchema.safeParse(overStat).success).toBe(false);
    expect(validateSpSpread(overStat).valid).toBe(false);

    const negative = { hp: -1, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
    expect(SpSpreadSchema.safeParse(negative).success).toBe(false);
    expect(validateSpSpread(negative).valid).toBe(false);

    const fractional = { hp: 1.5, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
    expect(SpSpreadSchema.safeParse(fractional).success).toBe(false);
    expect(validateSpSpread(fractional).valid).toBe(false);

    const overTotal = { hp: 32, atk: 32, def: 3, spa: 0, spd: 0, spe: 0 };
    expect(SpSpreadSchema.safeParse(overTotal).success).toBe(false);
    expect(validateSpSpread(overTotal)).toMatchObject({
      valid: false,
      total: 67,
      remaining: -1,
    });
  });
});

describe("Natures", () => {
  it("defines all 25 standard natures matching @pkmn/dex modifiers", () => {
    const dexNatures = Dex.natures.all();
    expect(NATURE_NAMES).toHaveLength(25);
    expect(dexNatures).toHaveLength(25);

    for (const dexNature of dexNatures) {
      const name = NatureNameSchema.parse(dexNature.name);
      const expected = {
        ...(dexNature.plus ? { plus: dexNature.plus } : {}),
        ...(dexNature.minus ? { minus: dexNature.minus } : {}),
      };
      expect(NATURE_MODIFIERS[name]).toEqual(expected);
    }
  });
});

describe("Domain schemas", () => {
  it("validates PokemonSetSchema with default level 50 and TeamSchema", () => {
    const parsedSet = PokemonSetSchema.parse({
      species: "Charizard-Mega-Y",
      speciesId: "charizardmegay",
      dexNum: 6,
      item: "Charizardite Y",
      ability: "Drought",
      nature: "Timid",
      sps: { hp: 2, atk: 0, def: 0, spa: 32, spd: 0, spe: 32 },
      ivs: { atk: 0 },
      moves: ["Heat Wave", "Solar Beam", "Air Slash", "Protect"],
      isMega: true,
      types: ["Fire", "Flying"],
    });
    expect(parsedSet.level).toBe(50);

    const team = TeamSchema.parse({
      id: "team-1",
      name: "Sun Mega",
      regulationId: "m-d",
      pokemon: [parsedSet],
      sourceProvider: "manual",
      placement: 1,
    });
    expect(team.pokemon).toHaveLength(1);
    expect(CHAMPIONS_FIXED_IV).toBe(31);
  });

  it("defaults level to 50 and accepts valid Showdown levels 1-100", () => {
    const baseSet = {
      species: "Gyarados",
      speciesId: "gyarados",
      dexNum: 130,
      item: "Leftovers",
      ability: "Intimidate",
      nature: "Jolly",
      sps: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 },
      moves: ["Waterfall", "Crunch", "Earthquake", "Protect"],
      isMega: false,
    };
    expect(PokemonSetSchema.parse(baseSet).level).toBe(CHAMPIONS_LEVEL);
    expect(PokemonSetSchema.parse({ ...baseSet, level: 50 }).level).toBe(50);
    expect(PokemonSetSchema.parse({ ...baseSet, level: 75 }).level).toBe(75);
    expect(PokemonSetSchema.parse({ ...baseSet, level: 100 }).level).toBe(100);
    expect(PokemonSetSchema.parse({ ...baseSet, level: 49 }).level).toBe(49);
    expect(PokemonSetSchema.parse({ ...baseSet, level: 1 }).level).toBe(1);
    expect(PokemonSetSchema.safeParse({ ...baseSet, level: 0 }).success).toBe(false);
    expect(PokemonSetSchema.safeParse({ ...baseSet, level: -1 }).success).toBe(false);
    expect(PokemonSetSchema.safeParse({ ...baseSet, level: 101 }).success).toBe(false);
    expect(PokemonSetSchema.safeParse({ ...baseSet, level: 50.5 }).success).toBe(false);
  });

  it("enforces isMega consistency with species form and held Mega Stone", () => {
    expect(deriveIsMega("Gyarados", "Gyaradosite")).toBe(true);
    expect(deriveIsMega("Charizard-Mega-Y", "")).toBe(true);
    expect(deriveIsMega("Gyarados", "Eviolite")).toBe(false);

    const gyaradosBase = {
      species: "Gyarados",
      speciesId: "gyarados",
      dexNum: 130,
      ability: "Intimidate",
      nature: "Jolly",
      sps: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 },
      moves: ["Waterfall", "Crunch", "Earthquake", "Protect"],
    };

    expect(
      PokemonSetSchema.safeParse({ ...gyaradosBase, item: "Gyaradosite", isMega: false }).success,
    ).toBe(false);
    expect(
      PokemonSetSchema.safeParse({ ...gyaradosBase, item: "Gyaradosite", isMega: true }).success,
    ).toBe(true);
    expect(
      PokemonSetSchema.safeParse({ ...gyaradosBase, item: "Leftovers", isMega: true }).success,
    ).toBe(false);
    expect(
      PokemonSetSchema.safeParse({
        ...gyaradosBase,
        species: "Charizard-Mega-Y",
        speciesId: "charizardmegay",
        dexNum: 6,
        item: "",
        isMega: false,
      }).success,
    ).toBe(false);
  });

  it("rejects PokemonSetSchema with >4 moves or invalid SP spread", () => {
    const res = PokemonSetSchema.safeParse({
      species: "Gyarados",
      speciesId: "gyarados",
      dexNum: 130,
      item: "Gyaradosite",
      ability: "Intimidate",
      nature: "Jolly",
      sps: { hp: 32, atk: 32, def: 32, spa: 0, spd: 0, spe: 0 },
      moves: ["Waterfall", "Crunch", "Earthquake", "Dragon Dance", "Protect"],
      isMega: true,
    });
    expect(res.success).toBe(false);
  });
});
