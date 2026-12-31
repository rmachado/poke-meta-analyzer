import { describe, expect, it } from "vitest";
import {
  CHAMPIONS_REGULATIONS,
  DEFAULT_REGULATION_ID,
  HealthResponseSchema,
  RegulationSchema,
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
