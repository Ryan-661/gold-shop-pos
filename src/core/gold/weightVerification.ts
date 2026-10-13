import { compareExact, exactRational, type ExactRational } from "../common";
import {
  isWeightUnit,
  normalizeWeight,
  parseMeasuredWeight,
  type ConvertedWeight,
  type MeasuredWeight,
  type WeightNormalizationRule,
} from "./weight";
import { convertMeasuredWeight } from "./weightConversion";
import { captureWeightStandard } from "./weightStandard";

function nonNegativeExact(value: ExactRational): ExactRational {
  if (
    value === null ||
    typeof value !== "object" ||
    typeof value.numerator !== "string" ||
    typeof value.denominator !== "string"
  ) {
    throw new Error("invalid_exact_weight_input");
  }
  const exact = exactRational(value.numerator, value.denominator);
  if (BigInt(exact.numerator) < 0n) throw new Error("negative_weight");
  return exact;
}

function validatedOriginal(measurement: MeasuredWeight): MeasuredWeight {
  if (
    measurement === null ||
    typeof measurement !== "object" ||
    typeof measurement.enteredValue !== "string" ||
    (measurement.scalePrecision !== undefined &&
      typeof measurement.scalePrecision !== "string")
  ) {
    throw new Error("invalid_weight_measurement");
  }
  const value = nonNegativeExact(measurement.value);
  const parsed = parseMeasuredWeight(
    measurement.enteredValue,
    measurement.unit,
    measurement.scalePrecision,
  );
  if (compareExact(value, parsed.value) !== 0) {
    throw new Error("inconsistent_weight_measurement");
  }
  return parsed;
}

/**
 * Checks arithmetic consistency only; throws if evidence is missing or inconsistent.
 * Captured standards are used explicitly, never replaced by current defaults or
 * legacyContext. For records without a standard, the caller must establish trust
 * in legacyContext before supplying it; matching version/unit metadata is not trust.
 * Does not mutate/backfill records, certify standard authenticity, authorize an
 * operation or grant permission to write inventory.
 */
export function verifyConvertedWeight(
  record: ConvertedWeight,
  legacyContext?: WeightNormalizationRule,
): void {
  if (
    record === null ||
    typeof record !== "object" ||
    !isWeightUnit(record.canonicalUnit) ||
    typeof record.conversionRuleVersion !== "string" ||
    !record.conversionRuleVersion.trim()
  ) {
    throw new Error("invalid_weight_conversion_record");
  }
  const stored = nonNegativeExact(record.exactValue);
  const original = validatedOriginal(record.original);
  let expected: ConvertedWeight;
  if (record.weightStandard !== undefined) {
    const standard = captureWeightStandard(record.weightStandard);
    if (record.conversionRuleVersion !== standard.version) {
      throw new Error("weight_conversion_version_mismatch");
    }
    expected = convertMeasuredWeight(original, record.canonicalUnit, standard);
  } else {
    if (legacyContext === undefined) {
      throw new Error("missing_legacy_weight_conversion_context");
    }
    if (
      legacyContext === null ||
      typeof legacyContext !== "object" ||
      typeof legacyContext.version !== "string" ||
      !legacyContext.version.trim() ||
      !isWeightUnit(legacyContext.canonicalUnit) ||
      typeof legacyContext.convertExactly !== "function"
    ) {
      throw new Error("invalid_legacy_weight_conversion_context");
    }
    if (legacyContext.version !== record.conversionRuleVersion) {
      throw new Error("weight_conversion_version_mismatch");
    }
    if (legacyContext.canonicalUnit !== record.canonicalUnit) {
      throw new Error("weight_conversion_unit_mismatch");
    }
    expected = normalizeWeight(original, legacyContext);
  }
  if (compareExact(stored, expected.exactValue) !== 0) {
    throw new Error("weight_conversion_amount_mismatch");
  }
}
