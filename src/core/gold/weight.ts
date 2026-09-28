import {
  compareExact,
  exactDecimal,
  exactRational,
  type ExactRational,
} from "../common";
import type { WeightStandardSnapshot } from "./weightStandard";

/** half_pae is the domain code for ခြမ်း. Display labels belong in localization. */
export type WeightUnit = "kyattha" | "pae" | "yway" | "half_pae" | "gram";

export function isWeightUnit(value: string): value is WeightUnit {
  return (
    value === "kyattha" ||
    value === "pae" ||
    value === "yway" ||
    value === "half_pae" ||
    value === "gram"
  );
}

/** Original measurement; this does not imply an approved conversion. */
export interface MeasuredWeight {
  readonly value: ExactRational;
  readonly unit: WeightUnit;
  readonly enteredValue: string;
  readonly scalePrecision?: string;
}

export function parseMeasuredWeight(
  enteredValue: string,
  unit: WeightUnit,
  scalePrecision?: string,
): MeasuredWeight {
  if (!isWeightUnit(unit)) throw new Error("invalid_weight_unit");
  const value = exactDecimal(enteredValue);
  if (compareExact(value, exactRational("0", "1")) < 0) {
    throw new Error("negative_weight");
  }
  return Object.freeze({
    value,
    unit,
    enteredValue,
    ...(scalePrecision === undefined ? {} : { scalePrecision }),
  });
}

export interface WeightNormalizationRule {
  readonly version: string;
  readonly canonicalUnit: WeightUnit;
  convertExactly(measurement: MeasuredWeight): ExactRational;
}

/** Requires an externally approved rule; no conversion is built into this module. */
export function normalizeWeight(
  measurement: MeasuredWeight,
  rule: WeightNormalizationRule,
): ConvertedWeight {
  if (!rule.version.trim()) throw new Error("missing_weight_rule_version");
  if (!isWeightUnit(rule.canonicalUnit)) throw new Error("invalid_weight_unit");
  if (
    typeof measurement.value.numerator !== "string" ||
    typeof measurement.value.denominator !== "string"
  )
    throw new Error("invalid_exact_weight_input");
  const original = parseMeasuredWeight(
    measurement.enteredValue,
    measurement.unit,
    measurement.scalePrecision,
  );
  const measuredValue = exactRational(
    measurement.value.numerator,
    measurement.value.denominator,
  );
  if (compareExact(original.value, measuredValue) !== 0)
    throw new Error("inconsistent_weight_measurement");
  const converted = rule.convertExactly(original);
  if (
    typeof converted.numerator !== "string" ||
    typeof converted.denominator !== "string"
  )
    throw new Error("invalid_exact_weight_input");
  const exactValue = exactRational(converted.numerator, converted.denominator);
  if (compareExact(exactValue, exactRational("0", "1")) < 0) {
    throw new Error("negative_weight");
  }
  return Object.freeze({
    exactValue,
    canonicalUnit: rule.canonicalUnit,
    conversionRuleVersion: rule.version,
    original,
  });
}

/** The output unit is explicit; this type does not choose database or scale precision. */
export interface ConvertedWeight {
  readonly exactValue: ExactRational;
  readonly canonicalUnit: WeightUnit;
  readonly conversionRuleVersion: string;
  readonly original: MeasuredWeight;
  /** Additive metadata for versioned conversions; old generic records are not backfilled. */
  readonly weightStandard?: WeightStandardSnapshot;
}

export interface ItemWeightMeasurements {
  readonly gross: MeasuredWeight;
  readonly stone?: MeasuredWeight;
  readonly otherMaterial?: MeasuredWeight;
  readonly netGold?: ConvertedWeight;
}
