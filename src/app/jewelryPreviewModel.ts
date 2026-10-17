import previewConfig from "../config/jewelry-preview.json";
import {
  exactDecimal,
  exactRational,
  addExact,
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
import {
  capturePurposeRateSnapshot,
  type PurposeGoldRate,
} from "../core/gold/purposeRate";
import { createPurityPurposeRateMatrix } from "../core/gold/rateMatrix";
import { traditionalToTotalYway } from "../core/gold/weightConversion";
import {
  MY_GOLD_WEIGHT_STANDARD,
  captureWeightStandard,
} from "../core/gold/weightStandard";
import { convertWeightValue } from "../core/gold/weightConversion";
import {
  manualWeightDecimal,
  normalizePreviewDigits,
  previewWeightInputPolicy,
} from "./previewWeightInput";
export { normalizePreviewDigits } from "./previewWeightInput";

export type PhysicalSource = "traditional" | "gram";

export interface JewelryPreviewFields {
  readonly purityGradeId: string;
  readonly shopSellRateMmkPerKyattha: string;
  readonly physicalSource: PhysicalSource;
  readonly physicalGrams: string;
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
  | "physicalSource"
  | "physicalYwayStep"
  | "physicalGramPrecision"
  | "makingStep"
  | "profitStep"
  | "nonnegativeEquivalent"
  | "calculationUnavailable";

export type JewelryPreviewResult =
  | {
      readonly ok: true;
      readonly calculation: JewelryGoldBasedPriceCalculation;
      readonly inputEvidence: Readonly<{
        policy: typeof previewWeightInputPolicy;
        capturedAtUtc: string;
        source: Readonly<
          | {
              mode: "gram";
              unit: "gram";
              enteredText: string;
              exactValue: ExactRational;
            }
          | {
              mode: "traditional";
              unit: "kyattha_pae_yway";
              enteredText: Readonly<{
                kyattha: string;
                pae: string;
                yway: string;
              }>;
              exactValue: ExactRational;
            }
        >;
        convertedPhysicalYway: ExactRational;
        weightStandard: ReturnType<typeof captureWeightStandard>;
      }>;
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
  officialRate?: PurposeGoldRate<"SHOP_SELL">,
): JewelryPreviewResult {
  // Capture own primitive strings only, including after an unsafe runtime cast.
  const text = (key: JewelryPreviewField): string | undefined => {
    if (fields === null || typeof fields !== "object") return undefined;
    const descriptor = Object.getOwnPropertyDescriptor(fields, key);
    return descriptor &&
      Object.hasOwn(descriptor, "value") &&
      typeof descriptor.value === "string"
      ? descriptor.value
      : undefined;
  };
  const sourceMode = text("physicalSource");
  const purity = text("purityGradeId");
  const rawRate = text("shopSellRateMmkPerKyattha");
  const rateText =
    rawRate === undefined ? undefined : normalizePreviewDigits(rawRate).trim();
  const errors: Partial<Record<JewelryPreviewField, JewelryPreviewError>> = {};
  const grade = previewPurityGrades(recordedAtUtc).find(
    (candidate) => candidate.id === purity,
  );
  if (!grade) errors.purityGradeId = "purityUnavailable";

  if (!officialRate && rateText === "")
    errors.shopSellRateMmkPerKyattha = "rateRequired";
  else if (!officialRate && (rateText === undefined || !positiveRate(rateText)))
    errors.shopSellRateMmkPerKyattha = "ratePositiveDecimal";

  const weightStandard = captureWeightStandard(
    officialRate?.weightStandard ?? MY_GOLD_WEIGHT_STANDARD,
  );
  let physicalYway: ExactRational | undefined;
  let source:
    | Extract<JewelryPreviewResult, { ok: true }>["inputEvidence"]["source"]
    | undefined;
  if (sourceMode === "traditional") {
    const components: { kyattha: string; pae: string } = {
      kyattha: "",
      pae: "",
    };
    for (const [key, unit] of [
      ["physicalKyattha", "kyattha"],
      ["physicalPae", "pae"],
    ] as const) {
      const raw = text(key);
      const normalized =
        raw === undefined ? undefined : normalizePreviewDigits(raw).trim();
      if (normalized === undefined || !/^(0|[1-9][0-9]*)$/.test(normalized))
        errors[key] = "wholeWeight";
      else components[unit] = normalized;
    }
    try {
      const rawYway = text("physicalYway");
      // Preserve the existing unsigned physical component sign convention.
      if (
        rawYway === undefined ||
        normalizePreviewDigits(rawYway).trim().startsWith("-")
      )
        throw new Error("invalid_physical_yway");
      const yway = manualWeightDecimal(
        rawYway,
        previewWeightInputPolicy.physicalYwayStep,
      );
      if (!errors.physicalKyattha && !errors.physicalPae) {
        physicalYway = addExact(
          traditionalToTotalYway({ ...components, yway: "0" }, weightStandard),
          yway,
        );
        source = Object.freeze({
          mode: "traditional",
          unit: "kyattha_pae_yway",
          enteredText: Object.freeze({
            kyattha: text("physicalKyattha")!,
            pae: text("physicalPae")!,
            yway: rawYway,
          }),
          exactValue: physicalYway,
        });
      }
    } catch {
      errors.physicalYway = "physicalYwayStep";
    }
  } else if (sourceMode === "gram") {
    try {
      const raw = text("physicalGrams");
      const grams = manualWeightDecimal(
        raw,
        previewWeightInputPolicy.physicalGramStep,
        previewWeightInputPolicy.physicalGramDecimalPlaces,
      );
      physicalYway = convertWeightValue(grams, "gram", "yway", weightStandard);
      source = Object.freeze({
        mode: "gram",
        unit: "gram",
        enteredText: raw!,
        exactValue: grams,
      });
    } catch {
      errors.physicalGrams = "physicalGramPrecision";
    }
  } else errors.physicalSource = "physicalSource";
  const equivalents: Partial<
    Record<"workshopMakingYway" | "shopProfitYway", ExactRational>
  > = {};
  for (const key of ["workshopMakingYway", "shopProfitYway"] as const) {
    const raw = text(key);
    if (raw === undefined || !nonnegativeDecimal(normalizePreviewDigits(raw)))
      errors[key] = "nonnegativeEquivalent";
    else
      try {
        equivalents[key] = manualWeightDecimal(
          raw,
          key === "workshopMakingYway"
            ? previewWeightInputPolicy.workshopMakingYwayStep
            : previewWeightInputPolicy.shopProfitYwayStep,
        );
      } catch {
        errors[key] =
          key === "workshopMakingYway" ? "makingStep" : "profitStep";
      }
  }
  if (
    Object.keys(errors).length > 0 ||
    !grade ||
    !physicalYway ||
    !source ||
    rateText === undefined
  )
    return { ok: false, errors };

  try {
    if (
      officialRate &&
      (officialRate.rateType !== "SHOP_SELL" ||
        officialRate.purity.id !== grade.id ||
        officialRate.purity.definitionVersion !== grade.definitionVersion)
    )
      throw new Error("incompatible_preview_rate");
    const itemPurity =
      officialRate?.purity ?? capturePurityGradeSnapshot(grade, recordedAtUtc);
    const temporaryRate = capturePurposeRateSnapshot(
      officialRate ?? {
        id: `temporary-preview-${grade.id}`,
        version: "preview-only",
        rateType: "SHOP_SELL",
        purity: itemPurity,
        weightStandard,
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
    const calculation = calculateJewelryGoldBasedPrice({
      branchId: temporaryRate.branchId,
      itemPurity,
      itemWeights: {
        itemId: "temporary-jewelry-preview-item",
        physicalNetGoldWeight: createPhysicalNetGoldWeight(
          physicalYway,
          "yway",
          weightStandard,
        ),
        workshopMakingEquivalentWeight: createWorkshopMakingEquivalentWeight(
          equivalents.workshopMakingYway!,
          weightStandard,
        ),
        shopProfitEquivalentWeight: createShopProfitEquivalentWeight(
          equivalents.shopProfitYway!,
          weightStandard,
        ),
      },
      rateMatrix: createPurityPurposeRateMatrix([temporaryRate]),
    });
    return Object.freeze({
      ok: true,
      calculation,
      inputEvidence: Object.freeze({
        policy: previewWeightInputPolicy,
        capturedAtUtc: recordedAtUtc,
        source,
        convertedPhysicalYway: physicalYway,
        weightStandard,
      }),
    });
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
