import { describe, expect, it } from "vitest";
import { exactDecimal, exactRational } from "../core/common";
import {
  calculateJewelryPreview,
  defaultPreviewPurityGradeId,
  formatExactPreviewValue,
  normalizePreviewDigits,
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
    physicalSource: "traditional",
    physicalGrams: "0",
    physicalKyattha: "0",
    physicalPae: "1",
    physicalYway: "3",
    workshopMakingYway: "3",
    shopProfitYway: "1",
    ...overrides,
  };
}

describe("temporary jewelry preview input", () => {
  it("normalizes Myanmar and mixed digits without changing other characters", () => {
    expect(normalizePreviewDigits("၀၁၂၃၄၅၆၇၈၉")).toBe("0123456789");
    expect(normalizePreviewDigits(" 8၀0၁.၂5 ")).toBe(" 8001.25 ");
    expect(normalizePreviewDigits("-၁,၀၀၀/၃e၂။abc\0")).toBe("-1,000/3e2။abc\0");
  });

  it("parses every numeric field while preserving frozen original text", () => {
    const original = Object.freeze(
      fields({
        shopSellRateMmkPerKyattha: " ၁၂8.၅ ",
        physicalKyattha: "၁",
        physicalPae: "၂",
        physicalYway: "၃",
        workshopMakingYway: "၀.၅",
        shopProfitYway: "0.၂",
      }),
    );
    const before = { ...original };
    const result = calculateJewelryPreview(original, time);
    const normalizedResult = calculateJewelryPreview(
      fields({
        shopSellRateMmkPerKyattha: "128.5",
        physicalKyattha: "1",
        physicalPae: "2",
        physicalYway: "3",
        workshopMakingYway: "0.5",
        shopProfitYway: "0.2",
      }),
      time,
    );
    expect(result.ok).toBe(true);
    if (!result.ok || !normalizedResult.ok) throw new Error("invalid_fixture");
    expect(result.calculation).toEqual(normalizedResult.calculation);
    expect(result.inputEvidence.source.enteredText).toEqual({
      kyattha: "၁",
      pae: "၂",
      yway: "၃",
    });
    expect(original).toEqual(before);
  });

  it.each([
    "၀",
    "-၁",
    "၀၁",
    "၁,၀၀၀",
    "၁e၃",
    "၁/၂",
    "၁။၂",
    "၁.",
    ".၅",
    "၁\0",
    "١٢",
    "１２",
  ])("retains positive-rate validation for %s", (value) => {
    expect(
      calculateJewelryPreview(
        fields({ shopSellRateMmkPerKyattha: value }),
        time,
      ),
    ).toMatchObject({
      ok: false,
      errors: { shopSellRateMmkPerKyattha: "ratePositiveDecimal" },
    });
  });

  it.each(["-၁", "၀၁", "၁.၅", "၁,၀၀၀", "၁e၃", "၁/၂", ""])(
    "retains whole-count validation for %s",
    (value) => {
      for (const key of ["physicalKyattha", "physicalPae"] as const) {
        expect(
          calculateJewelryPreview(fields({ [key]: value }), time),
        ).toMatchObject({ ok: false, errors: { [key]: "wholeWeight" } });
      }
    },
  );

  it.each(["-၁", "၀၁", "၁,၀၀၀", "၁e၃", "၁/၂", "၁။၅", ""])(
    "retains equivalent validation for %s",
    (value) => {
      for (const key of ["workshopMakingYway", "shopProfitYway"] as const) {
        expect(
          calculateJewelryPreview(fields({ [key]: value }), time),
        ).toMatchObject({
          ok: false,
          errors: { [key]: "nonnegativeEquivalent" },
        });
      }
    },
  );

  it("preserves a large exact rate with Myanmar digits beyond Number precision", () => {
    const rate = "90071992547409931234567890.125";
    const result = calculateJewelryPreview(
      fields({
        shopSellRateMmkPerKyattha: rate.replace(/[0-9]/g, (digit) =>
          String.fromCharCode(0x1040 + Number(digit)),
        ),
        physicalKyattha: "၁",
        physicalPae: "၀",
        physicalYway: "၀",
        workshopMakingYway: "၀",
        shopProfitYway: "၀",
      }),
      time,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.calculation.goldBasedPriceMmk).toEqual(exactDecimal(rate));
    expect(formatExactPreviewValue(result.calculation.goldBasedPriceMmk)).toBe(
      "90,071,992,547,409,931,234,567,890.125",
    );
  });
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
        shopProfitYway: "0.2",
      }),
      time,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.calculation.itemWeights.physicalNetGoldWeight.yway).toEqual(
      exactDecimal("136"),
    );
    expect(result.calculation.itemWeights.sellingEquivalentWeight.yway).toEqual(
      exactDecimal("136.7"),
    );
    expect(result.calculation.goldBasedPriceMmk).toEqual(exactDecimal("136.7"));
    expect(formatExactPreviewValue(result.calculation.goldBasedPriceMmk)).toBe(
      "136.7",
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

describe("readable exact preview formatting", () => {
  it.each([
    ["937500", "1", "937,500"],
    ["3984375", "4", "996,093.75"],
    ["2109375", "2", "1,054,687.5"],
    ["1", "3", "1/3"],
    ["10000", "6", "5,000/3"],
    ["1", "1001", "1/1,001"],
    ["-1", "8", "-0.125"],
    ["-2109375", "2", "-1,054,687.5"],
    ["-1", "3", "-1/3"],
    ["0", "3", "0"],
    ["2000", "2", "1,000"],
  ])("formats %s/%s exactly", (numerator, denominator, expected) => {
    expect(
      formatExactPreviewValue(Object.freeze({ numerator, denominator })),
    ).toBe(expected);
  });

  it("retains complete tiny decimals without a precision cap", () => {
    expect(
      formatExactPreviewValue(exactRational("1", "1" + "0".repeat(40))),
    ).toBe("0." + "0".repeat(39) + "1");
  });

  it("rejects invalid exact values rather than displaying an approximation", () => {
    expect(() =>
      formatExactPreviewValue({ numerator: "1", denominator: "0" }),
    ).toThrow();
    expect(() =>
      formatExactPreviewValue({ numerator: "1.5", denominator: "2" }),
    ).toThrow();
  });
});
