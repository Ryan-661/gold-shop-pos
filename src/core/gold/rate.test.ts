import { describe, expect, it } from "vitest";
import {
  captureRateSnapshot,
  validateGoldRateQuote,
  type GoldRateQuote,
} from "./rate";

describe("rate snapshots", () => {
  it("keeps quoted values unchanged when a current rate object is edited", () => {
    const current = {
      id: "rate-1",
      direction: "sell",
      amountMmkPerUnit: { numerator: "123456", denominator: "1" },
      unit: "gram",
      purityGradeId: "grade-1",
      effectiveAtUtc: "2026-09-25T00:00:00Z",
      createdAtUtc: "2026-09-25T00:00:00Z",
      branchId: "branch-1",
      source: "shop-entry",
      createdBy: "staff-1",
    } satisfies GoldRateQuote;

    const snapshot = captureRateSnapshot(current, "2026-09-25T01:00:00Z");
    current.amountMmkPerUnit.numerator = "999999";

    expect(snapshot.amountMmkPerUnit.numerator).toBe("123456");
    expect(snapshot.id).toBe("rate-1");
    expect(Object.isFrozen(snapshot.amountMmkPerUnit)).toBe(true);
  });

  it("rejects non-positive or malformed rates without selecting a shop price", () => {
    const quote: GoldRateQuote = {
      id: "rate-2",
      direction: "buy",
      amountMmkPerUnit: { numerator: "0", denominator: "1" },
      unit: "gram",
      purityGradeId: "grade-1",
      effectiveAtUtc: "2026-09-25T00:00:00Z",
      createdAtUtc: "2026-09-25T00:00:00Z",
      branchId: "branch-1",
      source: "shop-entry",
      createdBy: "staff-1",
    };
    expect(() => validateGoldRateQuote(quote)).toThrow("invalid_rate_amount");
    expect(() =>
      validateGoldRateQuote({
        ...quote,
        amountMmkPerUnit: { numerator: "1.2", denominator: "1" },
      }),
    ).toThrow("invalid_exact_rational");
  });
});
