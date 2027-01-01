import { describe, expect, it } from "vitest";
import { computeDefaultDateRange } from "./dateRange";

describe("computeDefaultDateRange", () => {
  it("computes a rolling 28-day ISO date window ending at the given date", () => {
    const now = new Date("2027-01-01T12:00:00Z");
    expect(computeDefaultDateRange(28, now)).toBe("2026-12-04 to 2027-01-01");
  });

  it("supports custom window lengths", () => {
    const now = new Date("2027-03-15T00:00:00Z");
    expect(computeDefaultDateRange(7, now)).toBe("2027-03-08 to 2027-03-15");
  });
});
