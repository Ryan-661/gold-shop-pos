import { describe, expect, it } from "vitest";
import { exactRational } from "../common";
import { mmkDecimal, mmkFromDecimal, type MmkDecimal } from "../money/money";
import {
  allocatePawnPayment,
  calculateAccruedInterest,
  calculateFixedCycleExtension,
  calculateFutureInterest,
  calculateOutstandingPrincipal,
  calculateSimpleInterest,
  requireWholeMmk,
} from "./calculations";
import { snapshot } from "./fixtures.test-support";

describe("exact pawn calculations", () => {
  it("calculates the owner's six-month interest and principal-plus-interest example", () => {
    const interest = calculateSimpleInterest(
      mmkDecimal("4000000"),
      snapshot(),
      6,
    );
    expect(interest).toEqual(exactRational("480000", "1"));
    expect(
      mmkFromDecimal("4000000") + mmkFromDecimal(requireWholeMmk(interest)),
    ).toBe(4480000n);
  });

  it.each([
    ["480000", "480000", "0", "4000000", "0"],
    ["100000", "100000", "0", "4000000", "380000"],
    ["1000000", "480000", "520000", "3480000", "0"],
    ["4480000", "480000", "4000000", "0", "0"],
  ])(
    "allocates a %s MMK payment to interest then principal",
    (amount, interestPaid, principalPaid, principalAfter, unpaidInterest) => {
      expect(
        allocatePawnPayment(
          mmkDecimal(amount),
          mmkDecimal("4000000"),
          exactRational("480000", "1"),
          snapshot(),
        ),
      ).toEqual({
        amountMmk: amount,
        interestPaidMmk: interestPaid,
        principalPaidMmk: principalPaid,
        principalBeforeMmk: "4000000",
        principalAfterMmk: principalAfter,
        accruedInterestBeforeMmk: "480000",
        accruedInterestAfterMmk: unpaidInterest,
      });
    },
  );

  it("calculates future interest on the reduced principal", () => {
    expect(
      calculateFutureInterest(mmkDecimal("3480000"), snapshot(), 1),
    ).toEqual(exactRational("69600", "1"));
  });

  it("carries unpaid interest without charging interest on it", () => {
    expect(
      calculateAccruedInterest(
        mmkDecimal("4000000"),
        snapshot(),
        1,
        mmkDecimal("30000"),
      ),
    ).toEqual(exactRational("110000", "1"));
  });

  it.each([
    ["1", "40", 3, "300000"],
    ["9", "500", 4, "288000"],
  ])(
    "supports custom exact rates %s/%s and terms",
    (numerator, denominator, months, expected) => {
      const custom = snapshot({
        monthlyInterestRate: exactRational(numerator, denominator),
        termMonths: months,
        extensionMonths: 3,
      });
      expect(
        calculateSimpleInterest(
          mmkDecimal("4000000"),
          custom,
          custom.termMonths,
        ),
      ).toEqual(exactRational(expected, "1"));
      expect(calculateFixedCycleExtension("2027-03-23", custom)).toBe(
        "2027-06-23",
      );
    },
  );

  it("supports zero principal, zero months and exact values beyond Number precision", () => {
    expect(calculateSimpleInterest(mmkDecimal("0"), snapshot(), 6)).toEqual(
      exactRational("0", "1"),
    );
    expect(
      calculateSimpleInterest(mmkDecimal("4000000"), snapshot(), 0),
    ).toEqual(exactRational("0", "1"));
    expect(
      calculateSimpleInterest(mmkDecimal("900719925474099300"), snapshot(), 6),
    ).toEqual(exactRational("108086391056891916", "1"));
    expect(
      calculateOutstandingPrincipal(mmkDecimal("4000000"), [
        mmkDecimal("520000"),
        mmkDecimal("100000"),
      ]),
    ).toBe("3380000");
  });

  it("preserves fractional MMK exactly and blocks settlement without rounding", () => {
    const interest = calculateSimpleInterest(mmkDecimal("1"), snapshot(), 1);
    expect(interest).toEqual(exactRational("1", "50"));
    expect(() =>
      allocatePawnPayment(
        mmkDecimal("1"),
        mmkDecimal("1"),
        interest,
        snapshot(),
      ),
    ).toThrow("pawn_rounding_rule_required");
  });

  it("rejects negative financial values at calculator boundaries", () => {
    const negative = "-1" as MmkDecimal;
    expect(() => calculateSimpleInterest(negative, snapshot(), 1)).toThrow();
    expect(() =>
      allocatePawnPayment(
        negative,
        mmkDecimal("1"),
        exactRational("0", "1"),
        snapshot(),
      ),
    ).toThrow();
    expect(() =>
      allocatePawnPayment(
        mmkDecimal("1"),
        mmkDecimal("1"),
        exactRational("-1", "1"),
        snapshot(),
      ),
    ).toThrow();
    expect(() =>
      calculateAccruedInterest(mmkDecimal("1"), snapshot(), 1, negative),
    ).toThrow();
    expect(() =>
      calculateOutstandingPrincipal(mmkDecimal("10"), [negative]),
    ).toThrow();
    expect(() =>
      calculateSimpleInterest(mmkDecimal("1"), snapshot(), -1),
    ).toThrow();
  });

  it("rejects fractional months, invalid money, zero payments and overpayments", () => {
    expect(() =>
      calculateSimpleInterest(mmkDecimal("1"), snapshot(), 0.5),
    ).toThrow("invalid_pawn_whole_months");
    expect(() =>
      calculateSimpleInterest("1.5" as MmkDecimal, snapshot(), 1),
    ).toThrow();
    expect(() =>
      allocatePawnPayment(
        mmkDecimal("0"),
        mmkDecimal("4000000"),
        exactRational("480000", "1"),
        snapshot(),
      ),
    ).toThrow("zero_pawn_payment");
    expect(() =>
      allocatePawnPayment(
        mmkDecimal("4480001"),
        mmkDecimal("4000000"),
        exactRational("480000", "1"),
        snapshot(),
      ),
    ).toThrow("pawn_overpayment_rule_required");
    expect(() =>
      calculateOutstandingPrincipal(mmkDecimal("1"), [mmkDecimal("2")]),
    ).toThrow("pawn_principal_overpaid");
  });

  it("extends the contractual date across years", () => {
    expect(calculateFixedCycleExtension("2027-03-23", snapshot())).toBe(
      "2027-09-23",
    );
    expect(calculateFixedCycleExtension("2027-09-23", snapshot())).toBe(
      "2028-03-23",
    );
  });

  it.each(["2027-03-31", "2027-02-28", "2028-02-29", "2027-08-30"])(
    "blocks ambiguous month ends instead of inventing a rule: %s",
    (date) => {
      expect(() => calculateFixedCycleExtension(date, snapshot())).toThrow(
        "pawn_month_end_rule_required",
      );
    },
  );

  it("rejects invalid and out-of-range calendar dates", () => {
    expect(() =>
      calculateFixedCycleExtension("2027-02-30", snapshot()),
    ).toThrow("invalid_pawn_due_date");
    expect(() =>
      calculateFixedCycleExtension("9999-12-23", snapshot()),
    ).toThrow("invalid_pawn_due_date");
  });
});
