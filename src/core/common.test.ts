import { describe, expect, it } from "vitest";
import { exactRational } from "./common";

describe("exact values", () => {
  it("preserves a ratio without floating-point conversion", () => {
    expect(exactRational("1", "3")).toEqual({
      numerator: "1",
      denominator: "3",
    });
  });

  it.each([
    ["1.5", "2"],
    ["1", "0"],
    ["1", "-2"],
    ["1e3", "2"],
  ])("rejects invalid ratio %s/%s", (numerator, denominator) => {
    expect(() => exactRational(numerator, denominator)).toThrow();
  });
});
