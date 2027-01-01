import { describe, expect, it } from "vitest";
import { itemSpriteUrl, spriteUrl } from "./sprite";

const BASE = "https://www.serebii.net/pokemonhome/pokemon/small";

describe("spriteUrl", () => {
  it("does NOT treat Eviolite as a Mega Stone", () => {
    expect(
      spriteUrl({ species: "Porygon2", dexNum: 233, item: "Eviolite", isMega: false }),
    ).toBe(`${BASE}/233.png`);
    expect(
      spriteUrl({ species: "Clefairy", dexNum: 35, item: "Eviolite", isMega: false }),
    ).toBe(`${BASE}/035.png`);
    expect(
      spriteUrl({ species: "Gyarados", dexNum: 130, item: "Eviolite", isMega: false }),
    ).toBe(`${BASE}/130.png`);
    expect(spriteUrl({ id: "233", item: "Eviolite" })).toBe(`${BASE}/233.png`);
    expect(spriteUrl({ id: "035", item: "Eviolite" })).toBe(`${BASE}/035.png`);
  });

  it("resolves Mega Evolution sprites from Mega Stones and Mega species names", () => {
    expect(
      spriteUrl({ species: "Gyarados", dexNum: 130, item: "Gyaradosite", isMega: false }),
    ).toBe(`${BASE}/130-m.png`);
    expect(
      spriteUrl({ species: "Charizard-Mega-Y", dexNum: 6, item: "Charizardite Y", isMega: true }),
    ).toBe(`${BASE}/006-my.png`);
    expect(
      spriteUrl({ species: "Charizard", dexNum: 6, item: "Charizardite Y", isMega: false }),
    ).toBe(`${BASE}/006-my.png`);
    expect(
      spriteUrl({ species: "Charizard-Mega-X", dexNum: 6, item: "Charizardite X", isMega: true }),
    ).toBe(`${BASE}/006-mx.png`);
    expect(
      spriteUrl({ species: "Charizard-Mega-Y", item: "" }),
    ).toBe(`${BASE}/006-my.png`);
    expect(
      spriteUrl({ species: "Garchomp-Mega-Z", dexNum: 445, item: "Garchompite Z", isMega: true }),
    ).toBe(`${BASE}/445-mz.png`);
    expect(spriteUrl({ id: "130", item: "Gyaradosite" })).toBe(`${BASE}/130-m.png`);
    expect(spriteUrl({ id: "006", item: "Charizardite Y" })).toBe(`${BASE}/006-my.png`);
    expect(spriteUrl({ id: "670-m", item: "Floettite" })).toBe(`${BASE}/670-m.png`);
  });

  it("resolves gender and regional forms cleanly", () => {
    expect(
      spriteUrl({ species: "Basculegion-F", dexNum: 902, gender: "F", isMega: false }),
    ).toBe(`${BASE}/902-f.png`);
    expect(
      spriteUrl({ species: "Indeedee-F", dexNum: 876, gender: "F", isMega: false }),
    ).toBe(`${BASE}/876-f.png`);
    expect(
      spriteUrl({ species: "Arcanine-Hisui", dexNum: 59, isMega: false }),
    ).toBe(`${BASE}/059-h.png`);
    expect(
      spriteUrl({ species: "Ninetales-Alola", dexNum: 38, isMega: false }),
    ).toBe(`${BASE}/038-a.png`);
    expect(
      spriteUrl({ species: "Gyarados", dexNum: 130, gender: "F", item: "Life Orb", isMega: false }),
    ).toBe(`${BASE}/130.png`);
  });

  it("returns undefined for missing or unsafe ids", () => {
    expect(spriteUrl({})).toBeUndefined();
    expect(spriteUrl({ id: "../etc/passwd" })).toBeUndefined();
    expect(spriteUrl({ id: "INVALID_ID" })).toBeUndefined();
  });
});

describe("itemSpriteUrl", () => {
  it("builds kebab-case PokeAPI item sprite URLs and ignores empty values", () => {
    const itemBase = "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/items";
    expect(itemSpriteUrl("Choice Specs")).toBe(`${itemBase}/choice-specs.png`);
    expect(itemSpriteUrl("Sitrus Berry")).toBe(`${itemBase}/sitrus-berry.png`);
    expect(itemSpriteUrl("King's Rock")).toBe(`${itemBase}/kings-rock.png`);
    expect(itemSpriteUrl("Charizardite X")).toBe(`${itemBase}/charizardite-x.png`);
    expect(itemSpriteUrl("")).toBeUndefined();
    expect(itemSpriteUrl("No item")).toBeUndefined();
  });
});
