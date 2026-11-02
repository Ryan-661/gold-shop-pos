import { describe, expect, it, vi } from "vitest";
import { exactDecimal } from "../common";
import { formatDocumentReference } from "../documentReference";
import {
  calculateBuyback,
  captureBuybackCommand,
  captureBuybackEntry,
  captureBuybackReview,
  roundBuyback,
} from "./customerBuyback";
import {
  fixtureBuybackCommand,
  fixtureBuybackEntry,
  fixtureBuybackRate,
} from "./customerBuyback.test-support";
import { fixtureTime } from "./purityRate.test-support";
describe("Customer Gold Buyback v1 exact contracts", () => {
  it("preserves the owner-approved exact worked example and negotiated adjustment", () => {
    const c = fixtureBuybackCommand(),
      before = structuredClone(c);
    expect(c.review.calculation).toMatchObject({
      physicalYway: exactDecimal("11"),
      goldMmk: exactDecimal("644531.25"),
      deductionMmk: exactDecimal("4500"),
      afterDeductionMmk: exactDecimal("640031.25"),
      defaultRoundedMmk: exactDecimal("640000"),
      roundingAdjustmentMmk: exactDecimal("-31.25"),
      payableMmk: exactDecimal("640000"),
    });
    expect(
      fixtureBuybackCommand(fixtureBuybackEntry({ negotiatedMmk: "640500" }))
        .review.calculation.negotiatedAdjustmentMmk,
    ).toEqual(exactDecimal("500"));
    expect(captureBuybackCommand(c)).toEqual(c);
    expect(c).toEqual(before);
    expect(
      Object.isFrozen(captureBuybackCommand(c).review.measurements.netGold),
    ).toBe(true);
  });
  it.each([
    ["49.999", "0"],
    ["50", "100"],
    ["150", "200"],
    ["900719925474099350", "900719925474099400"],
  ])("rounds %s to %s without Number", (input, expected) =>
    expect(roundBuyback(exactDecimal(input))).toEqual(exactDecimal(expected)),
  );
  it("uses independent purity-specific SHOP_BUY, preserves captured standard and precise gram conversion", () => {
    const entry = fixtureBuybackEntry({
      purityId: "16-pae",
      measurements: {
        gross: null,
        stone: null,
        netGold: { unit: "gram", enteredText: "၁.403" },
      },
      deductionMmk: "၀",
      deductionReason: null,
      zeroDeductionConfirmed: true,
    });
    const result = calculateBuyback(
      entry,
      fixtureBuybackRate("8000000", "16-pae"),
      fixtureTime,
    );
    expect(result.calculation.physicalYway).toEqual({
      numerator: "7183360",
      denominator: "653173",
    });
    expect(result.measurements.netGold!.source).toEqual(
      entry.measurements.netGold,
    );
    expect(() =>
      calculateBuyback(entry, fixtureBuybackRate(), fixtureTime),
    ).toThrow("buyback_rate_changed");
  });
  it.each([
    { gradeAndNetVerified: false },
    {
      measurements: {
        gross: { unit: "gram", enteredText: "2" },
        stone: null,
        netGold: null,
      },
    },
    {
      measurements: {
        gross: null,
        stone: null,
        netGold: { unit: "gram", enteredText: "1.4031" },
      },
    },
    { source: "own_voucher", originalReference: null, voucherVerified: true },
    { deductionMmk: "0", deductionReason: null, zeroDeductionConfirmed: false },
    { deductionReason: null },
    { deductionMmk: "4500.5" },
    { stoneTreatment: "transferred", stoneTransferAgreed: false },
  ])("rejects incomplete/invalid source evidence %j", (changes) => {
    expect(() =>
      calculateBuyback(
        { ...fixtureBuybackEntry(), ...changes } as never,
        fixtureBuybackRate(),
        fixtureTime,
      ),
    ).toThrow();
  });
  it("keeps unknown measurements null and requires explicit stone-transfer agreement", () => {
    const c = fixtureBuybackCommand(
      fixtureBuybackEntry({
        stoneTreatment: "transferred",
        stoneTransferAgreed: true,
      }),
    );
    expect(captureBuybackCommand(c).review.measurements.gross).toBeNull();
    expect(c.review.measurements.stone).toBeNull();
  });
  it("rejects altered review content and invalid daily/current evidence", () => {
    const c = fixtureBuybackCommand();
    expect(() =>
      captureBuybackReview({
        ...c.review,
        calculation: { ...c.review.calculation, payableMmk: exactDecimal("1") },
      }),
    ).toThrow();
    expect(() =>
      calculateBuyback(
        c.review.entry,
        { ...c.review.rate, purpose: "SHOP_SELL" },
        fixtureTime,
      ),
    ).toThrow();
    expect(() =>
      calculateBuyback(c.review.entry, c.review.rate, "2030-01-01T00:00:00Z"),
    ).toThrow();
  });
  it.each(["cash", "mmqr", "bank"] as const)(
    "rejects fractional %s and balanced fractional splits",
    (field) => {
      const c = fixtureBuybackCommand();
      expect(() =>
        captureBuybackCommand({
          ...c,
          payment: { ...c.payment, [field]: "0.5" },
        }),
      ).toThrow();
      expect(() =>
        captureBuybackCommand({
          ...c,
          payment: {
            ...c.payment,
            cash: "639999.5",
            mmqr: "0.5",
            electronicVerified: true,
          },
        }),
      ).toThrow();
    },
  );
  it("accepts verified mixed exact payouts and rejects overpayment or unverified handover", () => {
    const c = fixtureBuybackCommand(),
      payment = {
        ...c.payment,
        cash: "၆00000",
        mmqr: "30000",
        bank: "10000",
        electronicVerified: true,
      };
    expect(captureBuybackCommand({ ...c, payment }).payment.cash).toBe(
      "၆00000",
    );
    for (const change of [
      { cash: "600001" },
      { electronicVerified: false },
      { payoutCompleted: false },
    ])
      expect(() =>
        captureBuybackCommand({ ...c, payment: { ...payment, ...change } }),
      ).toThrow();
  });
  it("rejects accessors, coercible values and unsupported fields without invoking hooks", () => {
    const hook = vi.fn(() => {
      throw Error("synthetic_secret");
    });
    const bad = Object.defineProperty({}, "description", { get: hook });
    expect(() => captureBuybackEntry(bad)).toThrow("invalid_buyback");
    expect(() =>
      captureBuybackEntry({
        ...fixtureBuybackEntry(),
        deductionMmk: { toString: hook },
      }),
    ).toThrow("invalid_buyback");
    expect(() =>
      captureBuybackCommand({ ...fixtureBuybackCommand(), authority: true }),
    ).toThrow("invalid_buyback");
    expect(hook).not.toHaveBeenCalled();
  });
  it.each([1n, 2n, 999999n, 1000000n, 9007199254740993n])(
    "formats the separate approved BUY reference without advancing it: %s",
    (n) =>
      expect(formatDocumentReference("gold_purchase", n)).toBe(
        "BUY-" + n.toString().padStart(6, "0"),
      ),
  );
});
