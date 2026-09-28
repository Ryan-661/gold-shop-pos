import { describe, expect, it } from "vitest";
import { exactRational } from "../common";
import { mmkDecimal } from "../money/money";
import { calculateSimpleInterest } from "./calculations";
import { actor, policy, snapshot } from "./fixtures.test-support";
import {
  createPawnPolicySnapshot,
  type PawnPolicyConfiguration,
} from "./policy";

describe("pawn policy snapshots", () => {
  it("loads the provisional defaults from configuration", () => {
    expect(policy()).toMatchObject({
      monthlyInterestRate: exactRational("1", "50"),
      termMonths: 6,
      extensionMonths: 6,
      interestMethod: "simple",
      extensionMethod: "fixed_cycle",
      paymentAllocation: "interest_then_principal",
    });
  });

  it("retains independent nested values and custom-term evidence after settings change", () => {
    const current = {
      ...policy(),
      monthlyInterestRate: { numerator: "1", denominator: "50" },
    };
    const enteredBy = { ...actor() };
    const customTerms = { reason: "Owner example", approvalId: "approval-1" };
    const historical = createPawnPolicySnapshot(
      current,
      enteredBy,
      customTerms,
    );
    current.monthlyInterestRate.denominator = "40";
    current.termMonths = 3;
    current.active = false;
    enteredBy.actorId = "different-user";
    customTerms.reason = "Changed later";
    expect(historical).toMatchObject({
      monthlyInterestRate: exactRational("1", "50"),
      termMonths: 6,
      capturedBy: { actorId: "staff-1" },
      customTerms: { reason: "Owner example", approvalId: "approval-1" },
    });
    expect(
      calculateSimpleInterest(mmkDecimal("4000000"), historical, 6),
    ).toEqual(exactRational("480000", "1"));
    expect(Object.isFrozen(historical)).toBe(true);
    expect(Object.isFrozen(historical.monthlyInterestRate)).toBe(true);
    expect(Object.isFrozen(historical.capturedBy)).toBe(true);
    expect(Object.isFrozen(historical.customTerms)).toBe(true);
    expect(
      Reflect.set(historical.monthlyInterestRate, "numerator", "100"),
    ).toBe(false);
  });

  it.each<Partial<PawnPolicyConfiguration>>([
    { monthlyInterestRate: { numerator: "-1", denominator: "50" } },
    { monthlyInterestRate: { numerator: "1", denominator: "0" } },
    { termMonths: 0 },
    { extensionMonths: -1 },
    { termMonths: 1.5 },
    { extensionMonths: Number.MAX_SAFE_INTEGER + 1 },
    { interestMethod: "compound" },
    { extensionMethod: "payment_date" },
    { paymentAllocation: "principal_first" },
    { id: " " },
    { effectiveDate: "2026-02-30" },
  ])("rejects invalid or unsupported configuration %j", (override) => {
    expect(() => policy(override)).toThrow();
  });

  it("does not create snapshots for inactive or not-yet-effective policies", () => {
    expect(() =>
      createPawnPolicySnapshot(policy({ active: false }), actor()),
    ).toThrow("inactive_pawn_policy");
    expect(() =>
      createPawnPolicySnapshot(
        policy({ effectiveDate: "2026-10-01" }),
        actor(),
      ),
    ).toThrow("invalid_pawn_policy_snapshot");
  });

  it("requires a reason for custom terms and valid capture evidence", () => {
    expect(() =>
      createPawnPolicySnapshot(policy(), actor(), { reason: " " }),
    ).toThrow();
    expect(() =>
      createPawnPolicySnapshot(policy(), { ...actor(), actorId: "" }),
    ).toThrow();
    expect(
      snapshot({
        monthlyInterestRate: exactRational("9", "500"),
        termMonths: 4,
        extensionMonths: 3,
      }).termMonths,
    ).toBe(4);
  });
});
