import { describe, expect, it } from "vitest";
import { TeamSchema } from "../models/index.js";
import {
  cleanPokepasteHtml,
  parsePokepaste,
  parsePokepasteWithMeta,
  renderPokepaste,
} from "./index.js";

describe("pokepaste parser & renderer", () => {
  it("parses itemless Pokémon without merging them into the previous set", () => {
    const paste = `
Gyarados @ Gyaradosite
Ability: Intimidate
Level: 50
EVs: 32 HP / 32 Atk / 2 SpD
Adamant Nature
- Waterfall
- Crunch
- Dragon Dance
- Protect

Incineroar
Ability: Intimidate
Level: 50
EVs: 32 HP / 17 Def / 17 SpD
Careful Nature
- Fake Out
- Flare Blitz
- Knock Off
- Parting Shot

Porygon2
Ability: Download
Level: 50
EVs: 32 HP / 17 Def / 17 SpD
Sassy Nature
IVs: 0 Atk / 0 Spe
- Trick Room
- Ice Beam
- Thunderbolt
- Recover
`;

    const team = parsePokepaste(paste);
    expect(() => TeamSchema.parse(team)).not.toThrow();
    expect(team.pokemon).toHaveLength(3);
    expect(team.pokemon[0]).toMatchObject({
      species: "Gyarados",
      item: "Gyaradosite",
      isMega: true,
    });
    expect(team.pokemon[1]).toMatchObject({
      species: "Incineroar",
      item: "",
      isMega: false,
      moves: ["Fake Out", "Flare Blitz", "Knock Off", "Parting Shot"],
    });
    expect(team.pokemon[2]).toMatchObject({
      species: "Porygon2",
      item: "",
      isMega: false,
      ivs: { atk: 0, spe: 0 },
    });
  });

  it("parses nicknames, gender markers, gendered forms, and Mega naming variants", () => {
    const paste = `
Sparky (Incineroar) (M) @ Sitrus Berry
Ability: Intimidate
Level: 50
EVs: 32 HP / 10 Atk / 12 Def / 12 SpD
Careful Nature
- Fake Out
- Flare Blitz
- Knock Off
- Parting Shot

Indeedee (F) @ Psychic Seed
Ability: Psychic Surge
Level: 50
EVs: 32 HP / 32 Def / 2 SpD
Bold Nature
- Follow Me
- Helping Hand
- Trick Room
- Psychic

Basculegion-F @ Choice Scarf
Ability: Adaptability
Level: 50
EVs: 2 HP / 32 SpA / 32 Spe
Modest Nature
- Last Respects
- Muddy Water
- Ice Beam
- Flip Turn

Swimmy (Basculegion ♀) @ Life Orb
Ability: Adaptability
Level: 50
EVs: 2 HP / 32 SpA / 32 Spe
Modest Nature
- Shadow Ball
- Hydro Pump
- Ice Beam
- Protect

Basculegion ♂ @ Focus Sash
Ability: Adaptability
Level: 50
EVs: 2 HP / 32 Atk / 32 Spe
Adamant Nature
- Wave Crash
- Last Respects
- Aqua Jet
- Protect

Mega Gengar @ Gengarite
Ability: Shadow Tag
Level: 50
EVs: 2 HP / 32 SpA / 32 Spe
Timid Nature
- Shadow Ball
- Sludge Bomb
- Icy Wind
- Protect
`;

    const { team, warnings, convertedFromEvs } = parsePokepasteWithMeta(paste);
    expect(warnings).toEqual([]);
    expect(convertedFromEvs).toBe(false);
    expect(() => TeamSchema.parse(team)).not.toThrow();
    expect(team.pokemon).toHaveLength(6);

    expect(team.pokemon[0]).toMatchObject({
      nickname: "Sparky",
      species: "Incineroar",
      speciesId: "incineroar",
      gender: "M",
      item: "Sitrus Berry",
      isMega: false,
    });
    expect(team.pokemon[1]).toMatchObject({
      species: "Indeedee-F",
      speciesId: "indeedeef",
      gender: "F",
      item: "Psychic Seed",
    });
    expect(team.pokemon[1]?.nickname).toBeUndefined();
    expect(team.pokemon[2]).toMatchObject({
      species: "Basculegion-F",
      speciesId: "basculegionf",
      gender: "F",
      item: "Choice Scarf",
    });
    expect(team.pokemon[3]).toMatchObject({
      nickname: "Swimmy",
      species: "Basculegion-F",
      speciesId: "basculegionf",
      gender: "F",
      item: "Life Orb",
    });
    expect(team.pokemon[4]).toMatchObject({
      species: "Basculegion",
      speciesId: "basculegion",
      gender: "M",
      item: "Focus Sash",
    });
    expect(team.pokemon[5]).toMatchObject({
      species: "Gengar-Mega",
      speciesId: "gengarmega",
      item: "Gengarite",
      isMega: true,
    });
  });

  it("handles Charizard-Mega-Y, Mega Charizard Y, and Charizard @ Charizardite Y", () => {
    const paste = `
Charizard-Mega-Y @ Charizardite Y
Ability: Drought
Level: 50
EVs: 2 HP / 32 SpA / 32 Spe
Timid Nature
- Heat Wave
- Solar Beam
- Air Slash
- Protect

Mega Charizard Y @ Charizardite Y
Ability: Drought
Level: 50
EVs: 2 HP / 32 SpA / 32 Spe
Timid Nature
- Heat Wave
- Solar Beam
- Air Slash
- Protect

Charizard @ Charizardite Y
Ability: Blaze
Level: 50
EVs: 2 HP / 32 SpA / 32 Spe
Timid Nature
- Heat Wave
- Solar Beam
- Air Slash
- Protect
`;

    const team = parsePokepaste(paste);
    expect(() => TeamSchema.parse(team)).not.toThrow();
    expect(team.pokemon).toHaveLength(3);
    expect(team.pokemon[0]).toMatchObject({
      species: "Charizard-Mega-Y",
      speciesId: "charizardmegay",
      isMega: true,
    });
    expect(team.pokemon[1]).toMatchObject({
      species: "Charizard-Mega-Y",
      speciesId: "charizardmegay",
      isMega: true,
    });
    expect(team.pokemon[2]).toMatchObject({
      species: "Charizard",
      speciesId: "charizard",
      item: "Charizardite Y",
      isMega: true,
    });
  });

  it("marks isMega accurately for Mega Stones vs non-Mega items", () => {
    const paste = `
Gyarados @ Gyaradosite
Ability: Intimidate
Level: 50
EVs: 32 HP / 32 Atk / 2 SpD
Adamant Nature
- Waterfall
- Protect

Porygon2 @ Eviolite
Ability: Download
Level: 50
EVs: 32 HP / 17 Def / 17 SpD
Sassy Nature
- Trick Room
- Recover
`;

    const team = parsePokepaste(paste);
    expect(team.pokemon[0]?.isMega).toBe(true);
    expect(team.pokemon[1]?.isMega).toBe(false);
  });

  it("parses pokepast.es HTML documents with nested tags and HTML entities", () => {
    const html = `
<!doctype html>
<html>
<head><title>Champions Team</title></head>
<body>
<article>
<pre><span class="type-fire">Chomp</span> (<span class="type-dragon">Garchomp</span>) (F) @ <span class="item">Garchompite</span>
Ability: Rough Skin
Level: 50
EVs: 2 HP / 32 Atk / 32 Spe
Jolly Nature
- Earthquake
- Dragon Claw
- Rock Slide
- Protect</pre>
</article>
<article>
<pre>Basculegion &#x2640; @ Choice Scarf
Ability: Adaptability
Level: 50
SPs: 2 HP / 32 SpA / 32 Spe
Modest Nature
- Last Respects
- Muddy Water
- Ice Beam
- Flip Turn</pre>
</article>
<article>
<pre>Farigiraf @ Safety Goggles<br />Ability: Armor Tail<br />Level: 50<br />EVs: 32 HP / 17 Def / 17 SpD<br />Bold Nature<br />- Trick Room<br />- Helping Hand<br />- Psychic<br />- Protect</pre>
</article>
<aside>Footer &amp; junk &lt;ignored&gt;</aside>
</body>
</html>
`;

    expect(cleanPokepasteHtml("<span>A &amp;lt; B &amp; C</span>")).toBe("A &lt; B & C");
    const { team, warnings, convertedFromEvs } = parsePokepasteWithMeta(html);
    expect(warnings).toEqual([]);
    expect(convertedFromEvs).toBe(false);
    expect(team.pokemon).toHaveLength(3);
    expect(team.pokemon[0]).toMatchObject({
      nickname: "Chomp",
      species: "Garchomp",
      gender: "F",
      item: "Garchompite",
      isMega: true,
      sps: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 },
    });
    expect(team.pokemon[1]).toMatchObject({
      species: "Basculegion-F",
      gender: "F",
      item: "Choice Scarf",
      sps: { hp: 2, atk: 0, def: 0, spa: 32, spd: 0, spe: 32 },
    });
    expect(team.pokemon[2]).toMatchObject({
      species: "Farigiraf",
      item: "Safety Goggles",
      sps: { hp: 32, atk: 0, def: 17, spa: 0, spd: 17, spe: 0 },
    });
  });

  it("supports SPs: label on both import and display render", () => {
    const paste = `
Gyarados @ Gyaradosite
Ability: Intimidate
Level: 50
SPs: 32 HP / 32 Atk / 2 SpD
Adamant Nature
- Waterfall
- Crunch
- Dragon Dance
- Protect
`;

    const { team, warnings, convertedFromEvs } = parsePokepasteWithMeta(paste);
    expect(warnings).toEqual([]);
    expect(convertedFromEvs).toBe(false);
    expect(team.pokemon[0]?.sps).toEqual({ hp: 32, atk: 32, def: 0, spa: 0, spd: 2, spe: 0 });

    const defaultRendered = renderPokepaste(team);
    expect(defaultRendered).toContain("EVs: 32 HP / 32 Atk / 2 SpD");
    expect(defaultRendered).not.toContain("SPs:");

    const displayRendered = renderPokepaste(team, { label: "SPs" });
    expect(displayRendered).toContain("SPs: 32 HP / 32 Atk / 2 SpD");
  });

  it("preserves exact team data across 5 repeated parse -> render round-trip cycles", () => {
    const originalPaste = `
Nick (Incineroar) (M) @ Sitrus Berry
Ability: Intimidate
Level: 50
EVs: 32 HP / 10 Atk / 12 Def / 12 SpD
Careful Nature
- Fake Out
- Flare Blitz
- Knock Off
- Parting Shot

Gyarados @ Gyaradosite
Ability: Intimidate
Level: 50
EVs: 32 HP / 32 Atk / 2 SpD
Adamant Nature
- Waterfall
- Crunch
- Dragon Dance
- Protect

Charizard-Mega-Y @ Charizardite Y
Ability: Drought
Level: 50
EVs: 2 HP / 32 SpA / 32 Spe
Timid Nature
IVs: 0 Atk
- Heat Wave
- Solar Beam
- Air Slash
- Protect

Indeedee-F @ Psychic Seed
Ability: Psychic Surge
Level: 50
EVs: 32 HP / 32 Def / 2 SpD
Bold Nature
- Follow Me
- Helping Hand
- Trick Room
- Psychic

Basculegion-F @ Choice Scarf
Ability: Adaptability
Level: 50
EVs: 2 HP / 32 SpA / 32 Spe
Modest Nature
- Last Respects
- Muddy Water
- Ice Beam
- Flip Turn

Porygon2
Ability: Download
Level: 50
EVs: 32 HP / 17 Def / 17 SpD
Sassy Nature
IVs: 0 Atk / 0 Spe
- Trick Room
- Ice Beam
- Thunderbolt
- Recover
`;

    const initial = parsePokepasteWithMeta(originalPaste);
    expect(initial.warnings).toEqual([]);
    expect(initial.convertedFromEvs).toBe(false);

    let currentTeam = initial.team;
    let rendered = renderPokepaste(currentTeam);
    expect(rendered).not.toContain("Tera Type");
    expect(rendered).not.toContain("Tera Type: None");
    expect(rendered).toContain("EVs: 32 HP / 32 Atk / 2 SpD");

    for (let cycle = 0; cycle < 5; cycle++) {
      const reparsed = parsePokepasteWithMeta(rendered);
      expect(reparsed.warnings).toEqual([]);
      expect(reparsed.convertedFromEvs).toBe(false);
      expect(reparsed.team).toEqual(currentTeam);
      rendered = renderPokepaste(reparsed.team);
      currentTeam = reparsed.team;
    }
  });

  it("auto-converts legacy SV EV spreads and flags convertedFromEvs", () => {
    const legacyPaste = `
Dragonite @ Choice Band
Ability: Multiscale
Level: 50
Tera Type: Normal
EVs: 252 HP / 4 Atk / 252 Spe
Adamant Nature
- Extreme Speed
- Outrage
- Earthquake
- Protect

Incineroar @ Sitrus Berry
Ability: Intimidate
Level: 50
EVs: 248 HP / 8 Def / 252 SpD
Careful Nature
- Fake Out
- Flare Blitz
- Knock Off
- Parting Shot
`;

    const { team, warnings, convertedFromEvs } = parsePokepasteWithMeta(legacyPaste);
    expect(convertedFromEvs).toBe(true);
    expect(warnings.length).toBeGreaterThanOrEqual(2);
    expect(team.pokemon[0]?.sps).toEqual({ hp: 32, atk: 1, def: 0, spa: 0, spd: 0, spe: 32 });
    expect(team.pokemon[1]?.sps).toEqual({ hp: 32, atk: 0, def: 2, spa: 0, spd: 32, spe: 0 });

    const rendered = renderPokepaste(team);
    expect(rendered).not.toContain("Tera Type");
    expect(rendered).toContain("EVs: 32 HP / 1 Atk / 32 Spe");
    expect(rendered).toContain("EVs: 32 HP / 2 Def / 32 SpD");
  });

  it("respects explicit spreadMode: 'ev' and 'sp'", () => {
    const smallPaste = `
Gyarados @ Sitrus Berry
Ability: Intimidate
Level: 50
EVs: 12 HP / 20 Atk / 4 Spe
Adamant Nature
- Waterfall
- Protect
`;

    const asSp = parsePokepasteWithMeta(smallPaste, { spreadMode: "sp" });
    expect(asSp.convertedFromEvs).toBe(false);
    expect(asSp.team.pokemon[0]?.sps).toEqual({ hp: 12, atk: 20, def: 0, spa: 0, spd: 0, spe: 4 });

    const asEv = parsePokepasteWithMeta(smallPaste, { spreadMode: "ev" });
    expect(asEv.convertedFromEvs).toBe(true);
    expect(asEv.warnings.length).toBe(1);
    expect(asEv.team.pokemon[0]?.sps).toEqual({ hp: 2, atk: 3, def: 0, spa: 0, spd: 0, spe: 1 });
  });

  it("auto-detects legacy EV spreads solely from total > 66 even when every stat <= 32", () => {
    const paste = `
Mew @ Leftovers
Ability: Synchronize
Level: 50
EVs: 12 HP / 12 Atk / 12 Def / 12 SpA / 12 SpD / 12 Spe
Hardy Nature
- Protect
`;

    const { team, convertedFromEvs, warnings } = parsePokepasteWithMeta(paste);
    expect(convertedFromEvs).toBe(true);
    expect(warnings.length).toBe(1);
    expect(team.pokemon[0]?.sps).toEqual({ hp: 2, atk: 2, def: 2, spa: 2, spd: 2, spe: 2 });
  });

  it("omits IVs line when all IVs are 31 and emits only non-31 IVs otherwise", () => {
    const paste = `
Gyarados @ Sitrus Berry
Ability: Intimidate
Level: 50
EVs: 32 HP / 32 Atk / 2 SpD
Adamant Nature
IVs: 31 HP / 31 Atk / 31 Def / 31 SpA / 31 SpD / 31 Spe
- Waterfall
- Protect

Porygon2 @ Eviolite
Ability: Download
Level: 50
EVs: 32 HP / 17 Def / 17 SpD
Sassy Nature
IVs: 31 HP / 0 Atk / 31 Def / 31 SpA / 31 SpD / 0 Spe
- Trick Room
- Recover
`;

    const team = parsePokepaste(paste);
    expect(team.pokemon[0]?.ivs).toBeUndefined();
    expect(team.pokemon[1]?.ivs).toEqual({ atk: 0, spe: 0 });

    const rendered = renderPokepaste(team);
    expect(rendered).not.toContain("31 HP");
    expect(rendered).toContain("IVs: 0 Atk / 0 Spe");
  });

  it("dedupes moves, caps at 4, preserves explicit levels, and emits warnings for unknown entries", () => {
    const paste = `
Gyarados @ Fake Stone
Ability: Fake Ability
Level: 100
EVs: 32 HP / 32 Atk / 2 SpD
Adamant Nature
- Waterfall
- waterfall
- Protect
- Crunch
- Earthquake
- Dragon Dance
`;

    const { team, warnings } = parsePokepasteWithMeta(paste);
    expect(team.pokemon[0]?.level).toBe(100);
    expect(team.pokemon[0]?.moves).toEqual(["Waterfall", "Protect", "Crunch", "Earthquake"]);
    expect(warnings.some((w) => w.includes("Fake Stone"))).toBe(true);
    expect(warnings.some((w) => w.includes("Fake Ability"))).toBe(true);
    expect(warnings.some((w) => w.includes("Dragon Dance"))).toBe(true);
  });

  it("preserves explicit non-50 levels and defaults absent levels to 50 through round-trip", () => {
    const paste = `
Gyarados @ Leftovers
Level: 75
- Waterfall

Incineroar @ Sitrus Berry
- Fake Out
`;

    const { team, warnings } = parsePokepasteWithMeta(paste);
    expect(warnings).toEqual([]);
    expect(() => TeamSchema.parse(team)).not.toThrow();
    expect(team.pokemon[0]?.level).toBe(75);
    expect(team.pokemon[1]?.level).toBe(50);

    const rendered = renderPokepaste(team);
    expect(rendered).toContain("Level: 75");
    expect(rendered).toContain("Level: 50");

    const reparsed = parsePokepasteWithMeta(rendered);
    expect(reparsed.warnings).toEqual([]);
    expect(reparsed.team).toEqual(team);
  });

  it("preserves explicit nicknames that normalize to the same species ID", () => {
    const paste = `
Gyarados! (Gyarados) @ Leftovers
Level: 50
- Waterfall
`;

    const { team, warnings } = parsePokepasteWithMeta(paste);
    expect(warnings).toEqual([]);
    expect(team.pokemon[0]?.nickname).toBe("Gyarados!");
    expect(team.pokemon[0]?.species).toBe("Gyarados");

    const rendered = renderPokepaste(team);
    expect(rendered.split("\n")[0]).toBe("Gyarados! (Gyarados) @ Leftovers");

    const reparsed = parsePokepasteWithMeta(rendered);
    expect(reparsed.warnings).toEqual([]);
    expect(reparsed.team).toEqual(team);
  });

  it("decodes full HTML5 named entities such as &eacute; from pokepast.es HTML", () => {
    const html = "<pre>Pok&eacute; (Gyarados) @ Leftovers<br>- Waterfall</pre>";
    const { team, warnings } = parsePokepasteWithMeta(html);
    expect(warnings).toEqual([]);
    expect(team.pokemon[0]?.nickname).toBe("Poké");

    const rendered = renderPokepaste(team);
    expect(rendered.split("\n")[0]).toBe("Poké (Gyarados) @ Leftovers");
  });

  it("does not decode HTML entities or strip angle brackets in plain Showdown text", () => {
    const paste = `
A &copy; (Gyarados) @ Leftovers
Level: 50
- Waterfall

<3 (Incineroar) @ Sitrus Berry
Level: 50
- Fake Out
`;
    const { team, warnings } = parsePokepasteWithMeta(paste);
    expect(warnings).toEqual([]);
    expect(team.pokemon[0]?.nickname).toBe("A &copy;");
    expect(team.pokemon[1]?.nickname).toBe("<3");

    const rendered = renderPokepaste(team);
    expect(rendered).toContain("A &copy; (Gyarados) @ Leftovers");
    expect(rendered).toContain("<3 (Incineroar) @ Sitrus Berry");

    const reparsed = parsePokepasteWithMeta(rendered);
    expect(reparsed.warnings).toEqual([]);
    expect(reparsed.team).toEqual(team);
  });

  it("never emits Tera Type: None for any Champions regulation", () => {
    const team = parsePokepaste(`
Gyarados @ Gyaradosite
Ability: Intimidate
Level: 50
Tera Type: None
EVs: 32 HP / 32 Atk / 2 SpD
Adamant Nature
- Waterfall
- Protect
`);
    for (const regId of ["m-a", "m-b", "m-c", "m-d"] as const) {
      const rendered = renderPokepaste({ ...team, regulationId: regId });
      expect(rendered).not.toContain("Tera Type");
    }
  });

  it("renders SPs in canonical HP / Atk / Def / SpA / SpD / Spe order omitting zeros", () => {
    const team = parsePokepaste(`
Gyarados @ Gyaradosite
Ability: Intimidate
Level: 50
EVs: 2 SpD / 32 Spe / 0 Def / 32 Atk
Jolly Nature
- Waterfall
- Protect
`);

    const rendered = renderPokepaste(team);
    expect(rendered).toContain("EVs: 32 Atk / 2 SpD / 32 Spe");
    expect(rendered).not.toContain("0 Def");
  });

  it("clamps invalid >32 or >66 spreads in explicit sp mode with warnings so output stays schema-valid", () => {
    const paste = `
Gyarados @ Gyaradosite
Ability: Intimidate
Level: 50
EVs: 32 HP / 32 Atk / 10 Def
Adamant Nature
- Waterfall
- Protect
`;

    const { team, warnings, convertedFromEvs } = parsePokepasteWithMeta(paste, {
      spreadMode: "sp",
    });
    expect(convertedFromEvs).toBe(false);
    expect(warnings.some((w) => w.includes("exceeds Champions max"))).toBe(true);
    expect(() => TeamSchema.parse(team)).not.toThrow();
    expect(team.pokemon[0]?.sps).toEqual({ hp: 32, atk: 32, def: 2, spa: 0, spd: 0, spe: 0 });
  });

  it("returns an empty team for empty/whitespace input", () => {
    const { team, warnings, convertedFromEvs } = parsePokepasteWithMeta("   \n\n  ");
    expect(team.pokemon).toEqual([]);
    expect(warnings).toEqual([]);
    expect(convertedFromEvs).toBe(false);
    expect(renderPokepaste(team)).toBe("");
  });
});
