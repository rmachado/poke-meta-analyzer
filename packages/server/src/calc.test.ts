import { describe, expect, it } from "vitest";
import { createApp } from "./app.js";

describe("POST /api/calc/* endpoints", () => {
  it("POST /api/calc/stats returns exact raw and effective Champions SP stats", async () => {
    const app = createApp();
    const res = await app.request("/api/calc/stats", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        set: {
          species: "Mawile",
          item: "Mawilite",
          ability: "Huge Power",
          nature: "Adamant",
          sps: { hp: 32, atk: 32, spd: 2 },
          isMega: true,
        },
      }),
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      species: string;
      isMega: boolean;
      rawStats: { hp: number; atk: number };
      effectiveStats: { atk: number };
      notes: string[];
    };
    expect(body.species).toBe("Mawile-Mega");
    expect(body.isMega).toBe(true);
    expect(body.rawStats.hp).toBe(157);
    expect(body.rawStats.atk).toBe(172);
    expect(body.effectiveStats.atk).toBe(344);
    expect(body.notes.join(" ")).toContain("Huge Power");
  });

  it("POST /api/calc/damage returns accurate Doubles @smogon/calc results and handles edge cases", async () => {
    const app = createApp();
    const res = await app.request("/api/calc/damage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        attacker: {
          species: "Garchomp",
          item: "Choice Band",
          ability: "Rough Skin",
          nature: "Jolly",
          sps: { atk: 32, spe: 32, spd: 2 },
        },
        defender: {
          species: "Incineroar",
          ability: "Intimidate",
          nature: "Careful",
          sps: { hp: 32, def: 16, spd: 16 },
        },
        move: "Stomping Tantrum",
        field: { gameType: "Doubles" },
      }),
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      move: string;
      moveType: string;
      category: string;
      rolls: number[];
      minDamage: number;
      maxDamage: number;
      defenderHp: number;
      effectiveness: number;
      koChance: { n: number; chance: number; text: string };
      desc: string;
    };
    expect(body.move).toBe("Stomping Tantrum");
    expect(body.moveType).toBe("Ground");
    expect(body.category).toBe("Physical");
    expect(body.rolls).toHaveLength(16);
    expect(body.minDamage).toBe(186);
    expect(body.maxDamage).toBe(218);
    expect(body.defenderHp).toBe(202);
    expect(body.effectiveness).toBe(2);
    expect(body.koChance.n).toBe(1);
    expect(body.desc).toContain("Choice Band");

    // Immune move returns 200 without crashing
    const immuneRes = await app.request("/api/calc/damage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        attacker: { species: "Garchomp", ability: "Rough Skin" },
        defender: { species: "Dusclops", ability: "Pressure" },
        move: "Body Slam",
      }),
    });
    expect(immuneRes.status).toBe(200);
    const immuneBody = (await immuneRes.json()) as { maxDamage: number; effectiveness: number };
    expect(immuneBody.maxDamage).toBe(0);
    expect(immuneBody.effectiveness).toBe(0);
  });

  it("POST /api/calc/speed compares speed with Trick Room, weather, and Tailwind", async () => {
    const app = createApp();
    const res = await app.request("/api/calc/speed", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        subject: {
          species: "Torkoal",
          ability: "Drought",
          nature: "Quiet",
          ivs: { spe: 0 },
          sps: { hp: 32, spa: 32 },
        },
        opponents: [
          {
            species: "Whimsicott",
            ability: "Prankster",
            nature: "Timid",
            sps: { hp: 32, spe: 32 },
          },
          {
            species: "Venusaur",
            ability: "Chlorophyll",
            nature: "Modest",
            sps: { spa: 32, spe: 32 },
          },
        ],
        field: {
          weather: "Sun",
          trickRoom: true,
        },
      }),
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      subject: string;
      subjectEffectiveSpeed: number;
      trickRoom: boolean;
      comparisons: Array<{
        opponent: string;
        opponentRawSpeed: number;
        opponentEffectiveSpeed: number;
        outcome: string;
      }>;
    };
    expect(body.subject).toBe("Torkoal");
    expect(body.subjectEffectiveSpeed).toBe(22);
    expect(body.trickRoom).toBe(true);
    expect(body.comparisons[0]?.outcome).toBe("outspeeds");
    expect(body.comparisons[1]?.opponentEffectiveSpeed).toBe(
      body.comparisons[1]!.opponentRawSpeed * 2,
    );
    expect(body.comparisons[1]?.outcome).toBe("outspeeds");
  });

  it("returns 400 for malformed JSON and 422 for invalid schemas or unknown species/moves", async () => {
    const app = createApp();

    for (const path of ["/api/calc/stats", "/api/calc/damage", "/api/calc/speed"]) {
      const badJson = await app.request(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{bad",
      });
      expect(badJson.status).toBe(400);

      const empty = await app.request(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      expect(empty.status).toBe(422);
    }

    const unknownSpecies = await app.request("/api/calc/stats", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ set: { species: "NotARealPokemon" } }),
    });
    expect(unknownSpecies.status).toBe(422);

    const unknownMove = await app.request("/api/calc/damage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        attacker: { species: "Garchomp" },
        defender: { species: "Incineroar" },
        move: "NotARealMove",
      }),
    });
    expect(unknownMove.status).toBe(422);

    // Non-Champions levels (anything other than fixed Level 50) return 422 on all 3 calc endpoints
    const statsLevel100 = await app.request("/api/calc/stats", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ set: { species: "Garchomp", level: 100, sps: { atk: 32 } } }),
    });
    expect(statsLevel100.status).toBe(422);

    const damageLevel49 = await app.request("/api/calc/damage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        attacker: { species: "Garchomp", level: 49 },
        defender: { species: "Incineroar" },
        move: "Earthquake",
      }),
    });
    expect(damageLevel49.status).toBe(422);

    const speedLevel1 = await app.request("/api/calc/speed", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        subject: { species: "Garchomp", level: 1 },
        opponents: [],
      }),
    });
    expect(speedLevel1.status).toBe(422);
  });
});
