import previewConfig from "../config/jewelry-preview.json";
import { exactDecimal, type ExactRational } from "../core/common";
import {
  createPhysicalNetGoldWeight,
  createShopProfitEquivalentWeight,
  createWorkshopMakingEquivalentWeight,
} from "../core/gold/jewelryWeight";
import {
  calculateJewelryGoldBasedPrice,
  type JewelryGoldBasedPriceCalculation,
} from "../core/gold/jewelrySalePricing";
import { createConfirmedPurityCatalog } from "../core/gold/purityCatalog";
import { capturePurityGradeSnapshot } from "../core/gold/purity";
import { capturePurposeRateSnapshot } from "../core/gold/purposeRate";
import { createPurityPurposeRateMatrix } from "../core/gold/rateMatrix";
import { traditionalToTotalYway } from "../core/gold/weightConversion";
import { MY_GOLD_WEIGHT_STANDARD } from "../core/gold/weightStandard";

export interface JewelryPreviewFields {
  readonly purityGradeId: string;
  readonly shopSellRateMmkPerKyattha: string;
  readonly physicalKyattha: string;
  readonly physicalPae: string;
  readonly physicalYway: string;
  readonly workshopMakingYway: string;
  readonly shopProfitYway: string;
}

export type JewelryPreviewField = keyof JewelryPreviewFields;
export type JewelryPreviewError =
  | "purityUnavailable"
  | "rateRequired"
  | "ratePositiveDecimal"
  | "wholeWeight"
  | "nonnegativeEquivalent"
  | "calculationUnavailable";

export type JewelryPreviewResult =
  | {
      readonly ok: true;
      readonly calculation: JewelryGoldBasedPriceCalculation;
    }
  | {
      readonly ok: false;
      readonly errors: Partial<
        Record<JewelryPreviewField, JewelryPreviewError>
      >;
      readonly generalError?: JewelryPreviewError;
    };

/** Preview configuration is separate from official branch settings. */
export const defaultPreviewPurityGradeId = previewConfig.defaultPurityGradeId;

export function previewPurityGrades(recordedAtUtc: string) {
  const catalog = createConfirmedPurityCatalog(recordedAtUtc);
  if (
    !previewConfig.selectablePurityGradeIds.includes(
      defaultPreviewPurityGradeId,
    )
  ) {
    throw new Error("invalid_preview_purity_configuration");
  }
  return Object.freeze(
    previewConfig.selectablePurityGradeIds.map((id) => {
      const grade = catalog.find(
        (candidate) => candidate.id === id && candidate.active,
      );
      if (!grade) throw new Error("invalid_preview_purity_configuration");
      return grade;
    }),
  );
}

function positiveRate(value: string): boolean {
  try {
    return BigInt(exactDecimal(value.trim()).numerator) > 0n;
  } catch {
    return false;
  }
}

function nonnegativeDecimal(value: string): boolean {
  try {
    return BigInt(exactDecimal(value.trim()).numerator) >= 0n;
  } catch {
    return false;
  }
}

/** Uses only the existing exact domain engines; no rate or calculation is persisted. */
export function calculateJewelryPreview(
  fields: JewelryPreviewFields,
  recordedAtUtc = new Date().toISOString(),
): JewelryPreviewResult {
  const errors: Partial<Record<JewelryPreviewField, JewelryPreviewError>> = {};
  const grade = previewPurityGrades(recordedAtUtc).find(
    (candidate) => candidate.id === fields.purityGradeId,
  );
  if (!grade) errors.purityGradeId = "purityUnavailable";

  const rateText = fields.shopSellRateMmkPerKyattha.trim();
  if (!rateText) errors.shopSellRateMmkPerKyattha = "rateRequired";
  else if (!positiveRate(rateText))
    errors.shopSellRateMmkPerKyattha = "ratePositiveDecimal";

  for (const key of [
    "physicalKyattha",
    "physicalPae",
    "physicalYway",
  ] as const) {
    if (!/^(0|[1-9][0-9]*)$/.test(fields[key].trim())) {
      errors[key] = "wholeWeight";
    }
  }
  for (const key of ["workshopMakingYway", "shopProfitYway"] as const) {
    if (!nonnegativeDecimal(fields[key])) errors[key] = "nonnegativeEquivalent";
  }
  if (Object.keys(errors).length > 0 || !grade) return { ok: false, errors };

  try {
    const itemPurity = capturePurityGradeSnapshot(grade, recordedAtUtc);
    const temporaryRate = capturePurposeRateSnapshot(
      {
        id: `temporary-preview-${grade.id}`,
        version: "preview-only",
        rateType: "SHOP_SELL",
        purity: itemPurity,
        weightStandard: MY_GOLD_WEIGHT_STANDARD,
        unit: "kyattha",
        mmkPerKyattha: exactDecimal(rateText),
        effectiveAtUtc: recordedAtUtc,
        createdAtUtc: recordedAtUtc,
        branchId: "preview-only",
        source: "unsaved-preview-input",
        createdBy: "preview-only",
      },
      recordedAtUtc,
    );
    const physicalYway = traditionalToTotalYway({
      kyattha: fields.physicalKyattha.trim(),
      pae: fields.physicalPae.trim(),
      yway: fields.physicalYway.trim(),
    });
    const calculation = calculateJewelryGoldBasedPrice({
      branchId: "preview-only",
      itemPurity,
      itemWeights: {
        itemId: "temporary-jewelry-preview-item",
        physicalNetGoldWeight: createPhysicalNetGoldWeight(physicalYway),
        workshopMakingEquivalentWeight: createWorkshopMakingEquivalentWeight(
          fields.workshopMakingYway.trim(),
        ),
        shopProfitEquivalentWeight: createShopProfitEquivalentWeight(
          fields.shopProfitYway.trim(),
        ),
      },
      rateMatrix: createPurityPurposeRateMatrix([temporaryRate]),
    });
    return { ok: true, calculation };
  } catch {
    return { ok: false, errors: {}, generalError: "calculationUnavailable" };
  }
}

/** Display the complete rational number, without an MMK rounding policy. */
export function formatExactPreviewValue(value: ExactRational): string {
  return value.denominator === "1"
    ? value.numerator
    : `${value.numerator}/${value.denominator}`;
}
