import previewConfig from "../config/jewelry-preview.json";
import {
  exactDecimal,
  exactRational,
  type ExactRational,
} from "../core/common";
import { formatMmk } from "../core/money/money";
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

/** Normalize only digits for parsing; the form retains the user's original text. */
export function normalizePreviewDigits(value: string): string {
  return value.replace(/[၀-၉]/g, (digit) =>
    String(digit.charCodeAt(0) - "၀".charCodeAt(0)),
  );
}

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
  const normalized = { ...fields };
  for (const key of [
    "shopSellRateMmkPerKyattha",
    "physicalKyattha",
    "physicalPae",
    "physicalYway",
    "workshopMakingYway",
    "shopProfitYway",
  ] as const) {
    normalized[key] = normalizePreviewDigits(fields[key]).trim();
  }
  const errors: Partial<Record<JewelryPreviewField, JewelryPreviewError>> = {};
  const grade = previewPurityGrades(recordedAtUtc).find(
    (candidate) => candidate.id === fields.purityGradeId,
  );
  if (!grade) errors.purityGradeId = "purityUnavailable";

  const rateText = normalized.shopSellRateMmkPerKyattha;
  if (!rateText) errors.shopSellRateMmkPerKyattha = "rateRequired";
  else if (!positiveRate(rateText))
    errors.shopSellRateMmkPerKyattha = "ratePositiveDecimal";

  for (const key of [
    "physicalKyattha",
    "physicalPae",
    "physicalYway",
  ] as const) {
    if (!/^(0|[1-9][0-9]*)$/.test(normalized[key])) {
      errors[key] = "wholeWeight";
    }
  }
  for (const key of ["workshopMakingYway", "shopProfitYway"] as const) {
    if (!nonnegativeDecimal(normalized[key]))
      errors[key] = "nonnegativeEquivalent";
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
      kyattha: normalized.physicalKyattha,
      pae: normalized.physicalPae,
      yway: normalized.physicalYway,
    });
    const calculation = calculateJewelryGoldBasedPrice({
      branchId: "preview-only",
      itemPurity,
      itemWeights: {
        itemId: "temporary-jewelry-preview-item",
        physicalNetGoldWeight: createPhysicalNetGoldWeight(physicalYway),
        workshopMakingEquivalentWeight: createWorkshopMakingEquivalentWeight(
          normalized.workshopMakingYway,
        ),
        shopProfitEquivalentWeight: createShopProfitEquivalentWeight(
          normalized.shopProfitYway,
        ),
      },
      rateMatrix: createPurityPurposeRateMatrix([temporaryRate]),
    });
    return { ok: true, calculation };
  } catch {
    return { ok: false, errors: {}, generalError: "calculationUnavailable" };
  }
}

/** Grouped exact display: complete terminating decimals, otherwise a fraction. No rounding. */
export function formatExactPreviewValue(value: ExactRational): string {
  const exact = exactRational(value.numerator, value.denominator);
  const numerator = BigInt(exact.numerator);
  const denominator = BigInt(exact.denominator);
  let residual = denominator;
  for (const factor of [2n, 5n]) {
    while (residual % factor === 0n) residual /= factor;
  }
  if (residual !== 1n) {
    return `${formatMmk(numerator)}/${formatMmk(denominator)}`;
  }
  const magnitude = numerator < 0n ? -numerator : numerator;
  let result = formatMmk(magnitude / denominator);
  let remainder = magnitude % denominator;
  if (remainder !== 0n) result += ".";
  while (remainder !== 0n) {
    remainder *= 10n;
    result += (remainder / denominator).toString();
    remainder %= denominator;
  }
  return numerator < 0n ? `-${result}` : result;
}
