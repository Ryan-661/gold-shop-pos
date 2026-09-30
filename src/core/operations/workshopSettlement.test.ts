import { describe, expect, it } from "vitest";
import { exactDecimal, exactRational } from "../common";
import {
  createShopProfitEquivalentWeight,
  createWorkshopMakingEquivalentWeight,
  type WorkshopMakingEquivalentWeight,
} from "../gold/jewelryWeight";
import {
  fixtureActor,
  fixturePurposeRate,
} from "../gold/purityRate.test-support";
import type { ReferenceRateSnapshot } from "../gold/purposeRate";
import { calculateWorkshopSettlement } from "./workshopSettlement";

function input(amount = "8000000", making = "3") {
  return {
    id: "settlement-calculation-1",
    workshopId: "workshop-1",
    jobId: "job-1",
    itemId: "ring-1",
    workshopMakingEquivalentWeight:
      createWorkshopMakingEquivalentWeight(making),
    referenceRate: fixturePurposeRate("REFERENCE", amount),
    recordedBy: { ...fixtureActor },
    note: "fictional example",
  };
}

describe("workshop settlement calculations", () => {
  it("calculates reference rate times 3/128 and retains the full evidence", () => {
    const result = calculateWorkshopSettlement(input());
    expect(result.calculatedMmk).toEqual(exactDecimal("187500"));
    expect(result).toMatchObject({
      kind: "calculation_preview",
      formulaVersion: "WORKSHOP-REFERENCE-YWAY-V1",
      id: "settlement-calculation-1",
      workshopId: "workshop-1",
      jobId: "job-1",
      itemId: "ring-1",
      referenceRate: {
        rateType: "REFERENCE",
        mmkPerKyattha: exactDecimal("8000000"),
      },
      workshopMakingEquivalentWeight: { yway: exactDecimal("3") },
      recordedBy: fixtureActor,
    });
  });

  it("supports zero workshop making equivalent", () => {
    expect(
      calculateWorkshopSettlement(input("8000000", "0")).calculatedMmk,
    ).toEqual(exactDecimal("0"));
  });

  it("preserves fractional MMK without inventing a payment amount or rounding", () => {
    const result = calculateWorkshopSettlement(input("100", "3"));
    expect(result.calculatedMmk).toEqual(exactRational("75", "32"));
    expect(result).not.toHaveProperty("paidMmk");
  });

  it("supports fractional equivalents, fractional rates and very large amounts exactly", () => {
    const value = input();
    const result = calculateWorkshopSettlement({
      ...value,
      workshopMakingEquivalentWeight: createWorkshopMakingEquivalentWeight(
        exactRational("1", "3"),
      ),
      referenceRate: {
        ...value.referenceRate,
        mmkPerKyattha: exactRational("9007199254740993", "5"),
      },
    });
    expect(result.calculatedMmk).toEqual(
      exactRational("9007199254740993", "1920"),
    );
  });

  it("isolates an old settlement from current rate, equivalent and staff edits", () => {
    const value = input();
    const current = {
      ...value.referenceRate,
      mmkPerKyattha: { numerator: "8000000", denominator: "1" },
    };
    const making = {
      ...value.workshopMakingEquivalentWeight,
      yway: { numerator: "3", denominator: "1" },
    };
    const old = calculateWorkshopSettlement({
      ...value,
      referenceRate: current,
      workshopMakingEquivalentWeight: making,
    });
    current.mmkPerKyattha.numerator = "9600000";
    current.version = "2";
    making.yway.numerator = "5";
    value.recordedBy.actorId = "different-staff";
    expect(
      calculateWorkshopSettlement({ ...value, referenceRate: current })
        .calculatedMmk,
    ).toEqual(exactDecimal("225000"));
    expect(old.calculatedMmk).toEqual(exactDecimal("187500"));
    expect(old.referenceRate.version).toBe("1");
    expect(old.referenceRate.mmkPerKyattha).toEqual(exactDecimal("8000000"));
    expect(old.workshopMakingEquivalentWeight.yway).toEqual(exactDecimal("3"));
    expect(old.recordedBy.actorId).toBe("staff-1");
    expect(old.referenceRate).not.toBe(current);
    for (const value of [
      old,
      old.referenceRate,
      old.referenceRate.mmkPerKyattha,
      old.workshopMakingEquivalentWeight,
      old.workshopMakingEquivalentWeight.yway,
      old.recordedBy,
      old.calculatedMmk,
    ])
      expect(Object.isFrozen(value)).toBe(true);
    expect(Reflect.set(old.calculatedMmk, "numerator", "0")).toBe(false);
  });

  it.each(["SHOP_SELL", "SHOP_BUY"] as const)(
    "rejects %s even when cast as a reference snapshot",
    (purpose) => {
      expect(() =>
        calculateWorkshopSettlement({
          ...input(),
          referenceRate: fixturePurposeRate(
            purpose,
          ) as unknown as ReferenceRateSnapshot,
        }),
      ).toThrow("workshop_requires_reference_rate");
    },
  );

  it("rejects profit equivalents, negative making amounts and inconsistent standards", () => {
    const value = input();
    expect(() =>
      calculateWorkshopSettlement({
        ...value,
        workshopMakingEquivalentWeight: createShopProfitEquivalentWeight(
          "3",
        ) as unknown as WorkshopMakingEquivalentWeight,
      }),
    ).toThrow("incorrect_jewelry_weight_role");
    expect(() =>
      calculateWorkshopSettlement({
        ...value,
        workshopMakingEquivalentWeight: {
          ...value.workshopMakingEquivalentWeight,
          yway: exactDecimal("-1"),
        },
      }),
    ).toThrow("negative_weight");
    expect(() =>
      calculateWorkshopSettlement({
        ...value,
        referenceRate: {
          ...value.referenceRate,
          weightStandard: {
            ...value.referenceRate.weightStandard,
            ywayPerPae: "9",
          },
        },
      }),
    ).toThrow("weight_standard_mismatch");
  });

  it("rejects another branch and a rate that is not effective by settlement time", () => {
    const value = input();
    expect(() =>
      calculateWorkshopSettlement({
        ...value,
        referenceRate: { ...value.referenceRate, branchId: "branch-2" },
      }),
    ).toThrow("settlement_rate_branch_mismatch");
    expect(() =>
      calculateWorkshopSettlement({
        ...value,
        referenceRate: {
          ...value.referenceRate,
          effectiveAtUtc: "2026-09-30T08:00:00Z",
        },
      }),
    ).toThrow("settlement_rate_not_yet_effective");
  });

  it("validates calculation identity and settlement date evidence", () => {
    expect(() =>
      calculateWorkshopSettlement({ ...input(), jobId: "" }),
    ).toThrow("invalid_workshop_settlement_identity");
    expect(() =>
      calculateWorkshopSettlement({
        ...input(),
        recordedBy: { ...fixtureActor, businessDate: "2026-02-30" },
      }),
    ).toThrow("invalid_recorded_by");
  });
});
