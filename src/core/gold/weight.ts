import {
  compareExact,
  exactDecimal,
  exactRational,
  type ExactRational,
} from "../common";

export type WeightUnit = "kyattha" | "pae" | "yway" | "gram";

export function isWeightUnit(value: string): value is WeightUnit {
  return (
    value === "kyattha" ||
    value === "pae" ||
    value === "yway" ||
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
  const exactValue = rule.convertExactly(measurement);
  if (compareExact(exactValue, exactRational("0", "1")) < 0) {
    throw new Error("negative_weight");
  }
  return Object.freeze({
    exactValue,
    canonicalUnit: rule.canonicalUnit,
    conversionRuleVersion: rule.version,
    original: measurement,
  });
}

/** Present only after the owner approves a conversion rule and canonical unit. */
export interface ConvertedWeight {
  readonly exactValue: ExactRational;
  readonly canonicalUnit: WeightUnit;
  readonly conversionRuleVersion: string;
  readonly original: MeasuredWeight;
}

export interface ItemWeightMeasurements {
  readonly gross: MeasuredWeight;
  readonly stone?: MeasuredWeight;
  readonly otherMaterial?: MeasuredWeight;
  readonly netGold?: ConvertedWeight;
}
