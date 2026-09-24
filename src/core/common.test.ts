import { describe, expect, it } from "vitest";
import {
  compareExact,
  exactDecimal,
  exactRational,
  isLocalBusinessDate,
  isUtcTimestamp,
  multiplyExact,
} from "./common";

describe("exact values", () => {
  it("preserves a ratio without floating-point conversion", () => {
    expect(exactRational("1", "3")).toEqual({
      numerator: "1",
      denominator: "3",
    });
    expect(exactRational("2", "4")).toEqual({
      numerator: "1",
      denominator: "2",
    });
    expect(exactDecimal("0.125")).toEqual({ numerator: "1", denominator: "8" });
    expect(multiplyExact(exactDecimal("0.1"), exactDecimal("0.2"))).toEqual({
      numerator: "1",
      denominator: "50",
    });
    expect(compareExact(exactRational("1", "3"), exactRational("2", "5"))).toBe(
      -1,
    );
  });

  it.each([
    ["1.5", "2"],
    ["1", "0"],
    ["1", "-2"],
    ["1e3", "2"],
  ])("rejects invalid ratio %s/%s", (numerator, denominator) => {
    expect(() => exactRational(numerator, denominator)).toThrow();
  });

  it("rejects calendar-invalid UTC timestamps and business dates", () => {
    expect(isUtcTimestamp("2026-02-30T00:00:00Z")).toBe(false);
    expect(isLocalBusinessDate("2026-02-30")).toBe(false);
    expect(isUtcTimestamp("2026-09-25T00:00:00Z")).toBe(true);
  });
});
