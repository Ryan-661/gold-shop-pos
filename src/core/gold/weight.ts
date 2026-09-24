import type { ExactRational } from "../common";

export type WeightUnit = "kyattha" | "pae" | "yway" | "gram";

/** Original measurement; this does not imply an approved conversion. */
export interface MeasuredWeight {
  readonly value: ExactRational;
  readonly unit: WeightUnit;
  readonly scalePrecision?: string;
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
