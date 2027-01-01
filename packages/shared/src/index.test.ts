import { describe, expect, it } from "vitest";
import {
  CHAMPIONS_REGULATIONS,
  DEFAULT_REGULATION,
  DEFAULT_REGULATION_ID,
  HealthResponseSchema,
  REGULATION_IDS,
  REGULATION_REGISTRY,
  RegulationDefinitionSchema,
  RegulationIdSchema,
  RegulationSchema,
  getRegulation,
  listRegulationDefinitions,
  listRegulations,
} from "./index.js";

describe("@poke-meta-analyzer/shared", () => {
  it("lists all four Champions regulations with exactly one active", () => {
    const regs = listRegulations();
    expect(regs.map((r) => r.id)).toEqual(["m-a", "m-b", "m-c", "m-d"]);
    expect(regs.filter((r) => r.active).map((r) => r.id)).toEqual([DEFAULT_REGULATION_ID]);
    for (const reg of regs) {
      expect(() => RegulationSchema.parse(reg)).not.toThrow();
      expect(reg.rules).toEqual({
        level: 50,
        teamSize: 6,
        doubles: true,
        megaEvolution: true,
        terastallization: false,
        dynamax: false,
        statSystem: "sp",
        maxTotalSp: 66,
        maxStatSp: 32,
        fixedIvs: 31,
      });
    }
  });

  it("marks the requested regulation as active without mutating base definitions", () => {
    const regs = listRegulations("m-b");
    expect(regs.filter((r) => r.active).map((r) => r.id)).toEqual(["m-b"]);
    expect(CHAMPIONS_REGULATIONS).toHaveLength(4);
    expect(DEFAULT_REGULATION).toBe("m-d");
    expect(Object.keys(REGULATION_REGISTRY)).toEqual(["m-a", "m-b", "m-c", "m-d"]);
  });

  it("exposes full regulation definitions including format IDs and date windows", () => {
    const defs = listRegulationDefinitions();
    expect(defs).toHaveLength(4);
    for (const def of defs) {
      expect(() => RegulationDefinitionSchema.parse(def)).not.toThrow();
    }
    expect(getRegulation("m-d")).toMatchObject({
      id: "m-d",
      name: "Regulation M-D",
      showdownFormatId: "gen9championsvgc2026regmd",
      pikalyticsFormatId: "gen9championsvgc2026regmd",
      smogonStatsFormatId: "gen9championsvgc2026regmd",
    });
  });

  it("derives RegulationIdSchema strictly from the single registry source and prevents mutation leaks", () => {
    expect(RegulationIdSchema.options).toEqual(REGULATION_IDS);
    expect(Object.keys(REGULATION_REGISTRY)).toEqual(REGULATION_IDS);
    expect(CHAMPIONS_REGULATIONS.map((r) => r.id)).toEqual(REGULATION_IDS);

    const copy = getRegulation("m-d");
    copy.rules.level = 100;
    copy.dateWindow.start = "2099-01-01";
    expect(getRegulation("m-d").rules.level).toBe(50);
    expect(getRegulation("m-d").dateWindow.start).toBe("2026-12-02");
    expect(Object.isFrozen(REGULATION_IDS)).toBe(true);
    expect(Object.isFrozen(REGULATION_REGISTRY["m-d"])).toBe(true);
    expect(Object.isFrozen(REGULATION_REGISTRY["m-d"].rules)).toBe(true);
    expect(Object.isFrozen(REGULATION_REGISTRY["m-d"].dateWindow)).toBe(true);
  });

  it("validates health response schema", () => {
    const parsed = HealthResponseSchema.parse({
      healthy: true,
      runtime: "cloudflare-workers",
      defaultRegulation: "m-d",
    });
    expect(parsed.defaultRegulation).toBe("m-d");
  });
});
