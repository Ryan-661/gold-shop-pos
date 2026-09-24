import { describe, expect, it } from "vitest";
import { exactDecimal } from "../common";
import {
  addMmk,
  compareMmk,
  formatMmk,
  mmkDecimal,
  mmkFromDecimal,
  mmkToDecimal,
  multiplyMmkByRational,
  signedDifferenceMmk,
  signedMmkToDecimal,
} from "./money";

describe("integer MMK handling", () => {
  it("keeps large totals exact beyond JavaScript safe integers", () => {
    const total = addMmk(
      mmkFromDecimal("9007199254740993"),
      mmkFromDecimal("9007199254740993"),
    );
    expect(mmkToDecimal(total)).toBe("18014398509481986");
  });

  it("represents an exchange payout as a signed exact difference", () => {
    const settlement = signedDifferenceMmk(
      mmkFromDecimal("120000"),
      mmkFromDecimal("130001"),
    );
    expect(signedMmkToDecimal(settlement)).toBe("-10001");
    expect(formatMmk(settlement)).toBe("-10,001");
  });

  it("compares and formats exact MMK amounts", () => {
    expect(compareMmk(mmkFromDecimal("1"), mmkFromDecimal("1000"))).toBe(-1);
    expect(compareMmk(mmkFromDecimal("1000"), mmkFromDecimal("1000"))).toBe(0);
    expect(formatMmk(mmkFromDecimal("10000000"))).toBe("10,000,000");
  });

  it("keeps fractional multiplication exact until a rounding rule is approved", () => {
    expect(
      multiplyMmkByRational(mmkFromDecimal("1"), exactDecimal("0.3")),
    ).toEqual({
      numerator: "3",
      denominator: "10",
    });
  });

  it.each(["1.5", "-1", "1e3", "01", " 1", ""])(
    "rejects invalid MMK input %s",
    (value) => {
      expect(() => mmkFromDecimal(value)).toThrow();
      expect(() => mmkDecimal(value)).toThrow();
    },
  );
});
