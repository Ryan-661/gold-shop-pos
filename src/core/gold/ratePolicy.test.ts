import { describe, expect, it } from "vitest";
import { exactDecimal, exactRational } from "../common";
import { derivePurityRate } from "./rate";
import {
  captureGoldRateRecordSnapshot,
  createBaseGoldRate,
  createPuritySpecificGoldRate,
} from "./rateBook";
import {
  previewPurityRate,
  type PurityRateChoice,
  type PurityRatePolicy,
  type RateOverrideApproval,
} from "./ratePolicy";
import {
  fixtureActor,
  fixtureBaseRate,
  fixtureBaseSnapshot,
  fixtureGrade,
  fixtureTime,
  gradeExamples,
} from "./purityRate.test-support";

const derivedPolicy: PurityRatePolicy = {
  id: "test-derived-policy",
  version: "1",
  method: "derived",
};
const manualPolicy: PurityRatePolicy = {
  id: "test-manual-policy",
  version: "1",
  method: "manual",
};
const overridePolicy: PurityRatePolicy = {
  id: "test-override-policy",
  version: "1",
  method: "derived_with_approved_override",
};

function overrideChoice(): Extract<
  PurityRateChoice,
  { method: "derived_with_approved_override" }
> {
  return {
    method: "derived_with_approved_override",
    sourceRate: fixtureBaseSnapshot(),
    targetPurity: fixtureGrade("15-pae"),
    direction: "sell",
    overrideRateMmk: exactDecimal("7550000"),
    approval: {
      id: "approval-1",
      sourceRateId: "base-1",
      sourceRateVersion: "1",
      purityGradeId: "15-pae",
      purityGradeVersion: "1",
      direction: "sell",
      approvedAmountMmk: exactDecimal("7550000"),
      reason: "Test approved adjustment",
      approvedBy: { ...fixtureActor, actorId: "manager-1" },
    },
  };
}

describe("paired daily gold rates", () => {
  it("uses full 16-Pae purity, one Kyattha and the confirmed weight standard by default", () => {
    const rate = fixtureBaseRate();
    expect(rate).toMatchObject({
      kind: "base",
      purity: {
        nominalPaeYway: { pae: "16", yway: "0" },
        nominalFraction: exactDecimal("1"),
      },
      basis: {
        unit: "kyattha",
        quantity: exactDecimal("1"),
        weightStandard: {
          id: "MY-GOLD-16.329325-V1",
          gramsPerKyattha: exactDecimal("16.329325"),
        },
      },
      buyRateMmk: exactDecimal("7680000"),
      sellRateMmk: exactDecimal("8000000"),
      effectiveAtUtc: fixtureTime,
      source: "test-fixture",
      branchId: "branch-1",
    });
  });

  it("keeps historical snapshots unchanged after current rates, grade or weight settings change", () => {
    const base = fixtureBaseRate();
    const current = {
      ...base,
      buyRateMmk: { ...base.buyRateMmk },
      sellRateMmk: { ...base.sellRateMmk },
      purity: { ...base.purity, names: { ...base.purity.names } },
      basis: {
        ...base.basis,
        quantity: { ...base.basis.quantity },
        weightStandard: {
          ...base.basis.weightStandard,
          gramsPerKyattha: { ...base.basis.weightStandard.gramsPerKyattha },
        },
      },
    };
    const saved = captureGoldRateRecordSnapshot(current, fixtureTime);
    current.buyRateMmk.numerator = "1000000";
    current.sellRateMmk.numerator = "2000000";
    current.version = "2";
    current.effectiveAtUtc = "2026-09-30T08:00:00Z";
    current.purity.names.en = "Changed";
    current.basis.quantity.numerator = "2";
    current.basis.weightStandard.gramsPerKyattha.numerator = "1";
    expect(saved.buyRateMmk).toEqual(exactDecimal("7680000"));
    expect(saved.sellRateMmk).toEqual(exactDecimal("8000000"));
    expect(saved.version).toBe("1");
    expect(saved.effectiveAtUtc).toBe(fixtureTime);
    expect(saved.purity.names.en).toBe("16 Pae");
    expect(saved.basis.quantity).toEqual(exactDecimal("1"));
    expect(saved.basis.weightStandard.gramsPerKyattha).toEqual(
      exactDecimal("16.329325"),
    );
    expect(Object.isFrozen(saved.basis.weightStandard.gramsPerKyattha)).toBe(
      true,
    );
    expect(Reflect.set(saved.sellRateMmk, "numerator", "0")).toBe(false);
  });

  it("rejects invalid metadata, basis, zero/negative rates and a lower-purity base", () => {
    const input = fixtureBaseRate();
    expect(() =>
      createBaseGoldRate({ ...input, purity: fixtureGrade("15-pae") }),
    ).toThrow("base_rate_requires_full_nominal_purity");
    expect(() =>
      createBaseGoldRate({ ...input, buyRateMmk: exactDecimal("0") }),
    ).toThrow("invalid_rate_amount");
    expect(() =>
      createBaseGoldRate({ ...input, sellRateMmk: exactDecimal("-1") }),
    ).toThrow();
    expect(() =>
      createBaseGoldRate({ ...input, effectiveAtUtc: "invalid" }),
    ).toThrow();
    expect(() =>
      createBaseGoldRate({
        ...input,
        basis: { ...input.basis, quantity: exactDecimal("0") },
      }),
    ).toThrow();
    expect(() => captureGoldRateRecordSnapshot(input, "invalid")).toThrow(
      "invalid_rate_snapshot_time",
    );
  });
});

describe("explicit purity-rate policy calculations", () => {
  it.each(gradeExamples)(
    "derives exact buy and sell rates for $id",
    (example) => {
      const targetPurity = fixtureGrade(example.id);
      const sourceRate = fixtureBaseSnapshot();
      expect(
        derivePurityRate(
          exactDecimal("8000000"),
          exactRational(example.numerator, "128"),
        ),
      ).toEqual(exactDecimal(example.sell));
      for (const direction of ["buy", "sell"] as const) {
        const result = previewPurityRate(
          derivedPolicy,
          { method: "derived", sourceRate, targetPurity, direction },
          fixtureActor,
        );
        expect(result.selectedRateMmk).toEqual(
          exactDecimal(example[direction]),
        );
        expect(result.sourceRate.id).toBe("base-1");
        expect(result.policy).toEqual(derivedPolicy);
        expect(result.basis).toEqual(sourceRate.basis);
      }
    },
  );

  it("retains fractional MMK, huge values and validates the purity factor", () => {
    expect(
      derivePurityRate(exactDecimal("1"), exactRational("122", "128")),
    ).toEqual(exactRational("61", "64"));
    expect(
      derivePurityRate(
        exactDecimal("900719925474099300"),
        exactRational("15", "16"),
      ),
    ).toEqual(exactRational("3377699720527872375", "4"));
    expect(() =>
      derivePurityRate(exactDecimal("1"), exactDecimal("1.1")),
    ).toThrow();
    expect(() =>
      derivePurityRate(exactDecimal("-1"), exactDecimal("1")),
    ).toThrow();
  });

  it("uses a manual purity-specific quote even when it differs from proportional derivation", () => {
    const targetPurity = fixtureGrade("15-pae");
    const manual = createPuritySpecificGoldRate({
      ...fixtureBaseRate(),
      id: "manual-1",
      purity: targetPurity,
      buyRateMmk: exactDecimal("7300000"),
      sellRateMmk: exactDecimal("7700000"),
    });
    const sourceRate = captureGoldRateRecordSnapshot(manual, fixtureTime);
    const result = previewPurityRate(
      manualPolicy,
      { method: "manual", sourceRate, targetPurity, direction: "sell" },
      fixtureActor,
    );
    expect(result.selectedRateMmk).toEqual(exactDecimal("7700000"));
    expect("derivedRateMmk" in result).toBe(false);
    expect(
      previewPurityRate(
        manualPolicy,
        { method: "manual", sourceRate, targetPurity, direction: "buy" },
        fixtureActor,
      ).selectedRateMmk,
    ).toEqual(exactDecimal("7300000"));
    expect(() =>
      previewPurityRate(
        manualPolicy,
        {
          method: "manual",
          sourceRate,
          targetPurity: fixtureGrade("14-pae"),
          direction: "sell",
        },
        fixtureActor,
      ),
    ).toThrow("manual_rate_purity_mismatch");
    expect(() =>
      previewPurityRate(
        derivedPolicy,
        { method: "derived", sourceRate, targetPurity, direction: "sell" },
        fixtureActor,
      ),
    ).toThrow("derived_rate_requires_base_quote");
  });

  it("requires an explicit matching policy and branch instead of choosing a transaction method", () => {
    const choice = {
      method: "derived" as const,
      sourceRate: fixtureBaseSnapshot(),
      targetPurity: fixtureGrade("15-pae"),
      direction: "sell" as const,
    };
    expect(() => previewPurityRate(manualPolicy, choice, fixtureActor)).toThrow(
      "invalid_purity_rate_policy",
    );
    expect(() =>
      previewPurityRate(derivedPolicy, choice, {
        ...fixtureActor,
        branchId: "other",
      }),
    ).toThrow("rate_branch_mismatch");
  });

  it("retains the derived amount, override and approval evidence while requiring trusted verification", () => {
    const choice = overrideChoice();
    const result = previewPurityRate(overridePolicy, choice, fixtureActor);
    expect(result).toMatchObject({
      method: "derived_with_approved_override",
      derivedRateMmk: exactDecimal("7500000"),
      selectedRateMmk: exactDecimal("7550000"),
      approvalVerification: "required",
      providedApproval: {
        id: "approval-1",
        reason: "Test approved adjustment",
        approvedBy: { actorId: "manager-1" },
      },
    });
    expect(Object.isFrozen(result)).toBe(true);
    const restored = JSON.parse(JSON.stringify(result)) as typeof result;
    expect(restored).toEqual(result);
  });

  it("rejects missing approval and evidence for another rate, grade, direction, branch or amount", () => {
    const choice = overrideChoice();
    expect(() =>
      previewPurityRate(
        overridePolicy,
        { ...choice, approval: undefined as unknown as RateOverrideApproval },
        fixtureActor,
      ),
    ).toThrow("rate_override_approval_required");
    const overrides: Partial<RateOverrideApproval>[] = [
      { sourceRateId: "other" },
      { sourceRateVersion: "other" },
      { purityGradeId: "14-pae" },
      { purityGradeVersion: "other" },
      { direction: "buy" },
      { approvedAmountMmk: exactDecimal("7550001") },
      { approvedBy: { ...fixtureActor, branchId: "other" } },
    ];
    for (const change of overrides) {
      expect(() =>
        previewPurityRate(
          overridePolicy,
          { ...choice, approval: { ...choice.approval, ...change } },
          fixtureActor,
        ),
      ).toThrow("rate_override_approval_scope_mismatch");
    }
  });
});
