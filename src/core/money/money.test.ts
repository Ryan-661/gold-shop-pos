import { describe, expect, it } from "vitest";
import {
  addMmk,
  mmkDecimal,
  mmkFromDecimal,
  mmkToDecimal,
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
  });

  it.each(["1.5", "-1", "1e3", "01", " 1", ""])(
    "rejects invalid MMK input %s",
    (value) => {
      expect(() => mmkFromDecimal(value)).toThrow();
      expect(() => mmkDecimal(value)).toThrow();
    },
  );
});
