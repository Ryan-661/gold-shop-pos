import { describe, expect, it } from "vitest";
import { exactDecimal, exactRational } from "../core/common";
import {
  calculateJewelryPreview,
  defaultPreviewPurityGradeId,
  formatExactPreviewValue,
  previewPurityGrades,
  type JewelryPreviewFields,
} from "./jewelryPreviewModel";

const time = "2026-09-30T08:00:00Z";

function fields(
  overrides: Partial<JewelryPreviewFields> = {},
): JewelryPreviewFields {
  return {
    purityGradeId: defaultPreviewPurityGradeId,
    shopSellRateMmkPerKyattha: "7900123",
    physicalKyattha: "0",
    physicalPae: "1",
    physicalYway: "3",
    workshopMakingYway: "3",
    shopProfitYway: "1",
    ...overrides,
  };
}

describe("temporary jewelry preview input", () => {
  it("defaults to 15 Pae with separate 16-Pae support and an exact unsaved rate snapshot", () => {
    expect(defaultPreviewPurityGradeId).toBe("15-pae");
    expect(previewPurityGrades(time).map((grade) => grade.id)).toEqual([
      "15-pae",
      "16-pae",
    ]);
    const result = calculateJewelryPreview(fields(), time);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.calculation.shopSellRate).toMatchObject({
      rateType: "SHOP_SELL",
      source: "unsaved-preview-input",
      purity: { id: "15-pae" },
      mmkPerKyattha: exactDecimal("7900123"),
    });
    expect(result.calculation.itemWeights.physicalNetGoldWeight.yway).toEqual(
      exactDecimal("11"),
    );
    expect(result.calculation.itemWeights.sellingEquivalentWeight.yway).toEqual(
      exactDecimal("15"),
    );
    expect(result.calculation.goldBasedPriceMmk).toEqual(
      exactRational("118501845", "128"),
    );
  });

  it("accepts exact decimal equivalents and normalizes whole physical overflow", () => {
    const result = calculateJewelryPreview(
      fields({
        purityGradeId: "16-pae",
        shopSellRateMmkPerKyattha: "128",
        physicalPae: "16",
        physicalYway: "8",
        workshopMakingYway: "0.5",
        shopProfitYway: "0.25",
      }),
      time,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.calculation.itemWeights.physicalNetGoldWeight.yway).toEqual(
      exactDecimal("136"),
    );
    expect(result.calculation.itemWeights.sellingEquivalentWeight.yway).toEqual(
      exactRational("547", "4"),
    );
    expect(result.calculation.goldBasedPriceMmk).toEqual(
      exactRational("547", "4"),
    );
    expect(formatExactPreviewValue(result.calculation.goldBasedPriceMmk)).toBe(
      "547/4",
    );
  });

  it("returns field-specific errors without attempting a transaction", () => {
    const result = calculateJewelryPreview(
      fields({
        shopSellRateMmkPerKyattha: "0",
        physicalKyattha: "-1",
        physicalPae: "1.5",
        workshopMakingYway: "-2",
        shopProfitYway: "abc",
      }),
      time,
    );
    expect(result).toEqual({
      ok: false,
      errors: {
        shopSellRateMmkPerKyattha: "ratePositiveDecimal",
        physicalKyattha: "wholeWeight",
        physicalPae: "wholeWeight",
        workshopMakingYway: "nonnegativeEquivalent",
        shopProfitYway: "nonnegativeEquivalent",
      },
    });
    expect(
      calculateJewelryPreview(fields({ shopSellRateMmkPerKyattha: "" }), time),
    ).toMatchObject({
      ok: false,
      errors: { shopSellRateMmkPerKyattha: "rateRequired" },
    });
  });
});
