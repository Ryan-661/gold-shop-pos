import {
  exactDecimal,
  exactRational,
  multiplyExact,
  type ExactRational,
} from "../common";
import {
  isWeightUnit,
  normalizeWeight,
  type ConvertedWeight,
  type MeasuredWeight,
  type WeightUnit,
} from "./weight";
import {
  captureWeightStandard,
  MY_GOLD_WEIGHT_STANDARD,
  type WeightStandardSnapshot,
} from "./weightStandard";

/** Decimal strings or exact fractions; JavaScript number values are not accepted. */
export type ExactWeightInput = string | ExactRational;

/** Whole-number component counts. Overflow is accepted and normalized; decimals are not counts. */
export interface TraditionalWeightInput {
  readonly kyattha: string;
  readonly pae: string;
  readonly yway: string;
  readonly halfPae?: string;
}

/** The remainder is part of the weight and must never be discarded during conversion/storage. */
export interface TraditionalWeightBreakdown {
  readonly whole: {
    readonly kyattha: string;
    readonly pae: string;
    readonly yway: string;
  };
  readonly remainderYway: ExactRational;
  readonly weightStandard: WeightStandardSnapshot;
}

export interface WeightConversionSnapshot extends ConvertedWeight {
  readonly weightStandard: WeightStandardSnapshot;
}

function nonNegativeWeight(input: ExactWeightInput): ExactRational {
  if (
    typeof input !== "string" &&
    (input === null ||
      typeof input !== "object" ||
      typeof input.numerator !== "string" ||
      typeof input.denominator !== "string")
  )
    throw new Error("invalid_exact_weight_input");
  const value =
    typeof input === "string"
      ? exactDecimal(input)
      : exactRational(input.numerator, input.denominator);
  if (BigInt(value.numerator) < 0n) throw new Error("negative_weight");
  return value;
}

function wholeCount(input: string): bigint {
  if (typeof input !== "string" || !/^(0|[1-9][0-9]*)$/.test(input))
    throw new Error("invalid_whole_weight_component");
  return BigInt(input);
}

function divideExact(
  value: ExactRational,
  divisor: ExactRational,
): ExactRational {
  return multiplyExact(
    value,
    exactRational(divisor.denominator, divisor.numerator),
  );
}

function addExact(left: ExactRational, right: ExactRational): ExactRational {
  return exactRational(
    (
      BigInt(left.numerator) * BigInt(right.denominator) +
      BigInt(right.numerator) * BigInt(left.denominator)
    ).toString(),
    (BigInt(left.denominator) * BigInt(right.denominator)).toString(),
  );
}

function gramsPerUnit(
  unit: WeightUnit,
  standard: WeightStandardSnapshot,
): ExactRational {
  const gramsPerPae = divideExact(
    standard.gramsPerKyattha,
    exactRational(standard.paePerKyattha, "1"),
  );
  switch (unit) {
    case "kyattha":
      return standard.gramsPerKyattha;
    case "pae":
      return gramsPerPae;
    case "yway":
      return divideExact(gramsPerPae, exactRational(standard.ywayPerPae, "1"));
    case "half_pae":
      return multiplyExact(gramsPerPae, standard.paePerHalfPae);
    case "gram":
      return exactRational("1", "1");
  }
}

/** Pure exact conversion. Results may be fractional; no display/settlement rounding is applied. */
export function convertWeightValue(
  input: ExactWeightInput,
  from: WeightUnit,
  to: WeightUnit,
  standard: WeightStandardSnapshot = MY_GOLD_WEIGHT_STANDARD,
): ExactRational {
  if (!isWeightUnit(from) || !isWeightUnit(to))
    throw new Error("invalid_weight_unit");
  const snapshot = captureWeightStandard(standard);
  const grams = multiplyExact(
    nonNegativeWeight(input),
    gramsPerUnit(from, snapshot),
  );
  return divideExact(grams, gramsPerUnit(to, snapshot));
}

export function kyatthaToGrams(
  value: ExactWeightInput,
  standard = MY_GOLD_WEIGHT_STANDARD,
): ExactRational {
  return convertWeightValue(value, "kyattha", "gram", standard);
}

export function paeToGrams(
  value: ExactWeightInput,
  standard = MY_GOLD_WEIGHT_STANDARD,
): ExactRational {
  return convertWeightValue(value, "pae", "gram", standard);
}

export function ywayToGrams(
  value: ExactWeightInput,
  standard = MY_GOLD_WEIGHT_STANDARD,
): ExactRational {
  return convertWeightValue(value, "yway", "gram", standard);
}

export function halfPaeToPae(
  value: ExactWeightInput,
  standard = MY_GOLD_WEIGHT_STANDARD,
): ExactRational {
  return convertWeightValue(value, "half_pae", "pae", standard);
}

export function halfPaeToYway(
  value: ExactWeightInput,
  standard = MY_GOLD_WEIGHT_STANDARD,
): ExactRational {
  return convertWeightValue(value, "half_pae", "yway", standard);
}

export function halfPaeToGrams(
  value: ExactWeightInput,
  standard = MY_GOLD_WEIGHT_STANDARD,
): ExactRational {
  return convertWeightValue(value, "half_pae", "gram", standard);
}

/** Whole component input produces an exact total, including half-pae contributions. */
export function traditionalToTotalYway(
  weight: TraditionalWeightInput,
  standard: WeightStandardSnapshot = MY_GOLD_WEIGHT_STANDARD,
): ExactRational {
  const snapshot = captureWeightStandard(standard);
  const kyattha = wholeCount(weight.kyattha);
  const pae = wholeCount(weight.pae);
  const yway = wholeCount(weight.yway);
  const halfPae = wholeCount(
    weight.halfPae === undefined ? "0" : weight.halfPae,
  );
  const wholeYway =
    (kyattha * BigInt(snapshot.paePerKyattha) + pae) *
      BigInt(snapshot.ywayPerPae) +
    yway;
  return addExact(
    exactRational(wholeYway.toString(), "1"),
    halfPaeToYway(halfPae.toString(), snapshot),
  );
}

export function totalYwayToTraditional(
  totalYway: ExactWeightInput,
  standard: WeightStandardSnapshot = MY_GOLD_WEIGHT_STANDARD,
): TraditionalWeightBreakdown {
  const snapshot = captureWeightStandard(standard);
  const total = nonNegativeWeight(totalYway);
  const numerator = BigInt(total.numerator);
  const denominator = BigInt(total.denominator);
  const wholeYway = numerator / denominator;
  const ywayPerPae = BigInt(snapshot.ywayPerPae);
  const ywayPerKyattha = BigInt(snapshot.paePerKyattha) * ywayPerPae;
  return Object.freeze({
    whole: Object.freeze({
      kyattha: (wholeYway / ywayPerKyattha).toString(),
      pae: ((wholeYway % ywayPerKyattha) / ywayPerPae).toString(),
      yway: (wholeYway % ywayPerPae).toString(),
    }),
    remainderYway: exactRational(
      (numerator % denominator).toString(),
      denominator.toString(),
    ),
    weightStandard: snapshot,
  });
}

export function normalizeTraditionalWeight(
  weight: TraditionalWeightInput,
  standard = MY_GOLD_WEIGHT_STANDARD,
): TraditionalWeightBreakdown {
  return totalYwayToTraditional(
    traditionalToTotalYway(weight, standard),
    standard,
  );
}

export function traditionalToGrams(
  weight: TraditionalWeightInput,
  standard = MY_GOLD_WEIGHT_STANDARD,
): ExactRational {
  return ywayToGrams(traditionalToTotalYway(weight, standard), standard);
}

export function gramsToTraditional(
  grams: ExactWeightInput,
  standard = MY_GOLD_WEIGHT_STANDARD,
): TraditionalWeightBreakdown {
  return totalYwayToTraditional(
    convertWeightValue(grams, "gram", "yway", standard),
    standard,
  );
}

/** Recombines the whole components AND remainder, using the captured standard rather than current defaults. */
export function traditionalBreakdownToGrams(
  breakdown: TraditionalWeightBreakdown,
): ExactRational {
  const standard = captureWeightStandard(breakdown.weightStandard);
  const remainder = nonNegativeWeight(breakdown.remainderYway);
  if (
    wholeCount(breakdown.whole.pae) >= BigInt(standard.paePerKyattha) ||
    wholeCount(breakdown.whole.yway) >= BigInt(standard.ywayPerPae) ||
    BigInt(remainder.numerator) >= BigInt(remainder.denominator)
  )
    throw new Error("invalid_traditional_weight_breakdown");
  const whole = {
    kyattha: breakdown.whole.kyattha,
    pae: breakdown.whole.pae,
    yway: breakdown.whole.yway,
  };
  return ywayToGrams(
    addExact(traditionalToTotalYway(whole, standard), remainder),
    standard,
  );
}

/** Preserves original entry/precision and a complete, immutable standard on new conversion snapshots. */
export function convertMeasuredWeight(
  measurement: MeasuredWeight,
  outputUnit: WeightUnit,
  standard: WeightStandardSnapshot = MY_GOLD_WEIGHT_STANDARD,
): WeightConversionSnapshot {
  const weightStandard = captureWeightStandard(standard);
  const converted = normalizeWeight(measurement, {
    version: weightStandard.version,
    canonicalUnit: outputUnit,
    convertExactly: (original) =>
      convertWeightValue(
        original.value,
        original.unit,
        outputUnit,
        weightStandard,
      ),
  });
  return Object.freeze({ ...converted, weightStandard });
}
