import {
  compareExact,
  exactDecimal,
  exactRational,
  type ExactRational,
} from "../common";

/** Versioned conversion factors only; this does not define scale or business rounding. */
export interface WeightStandardSnapshot {
  readonly id: string;
  readonly version: string;
  readonly paePerKyattha: string;
  readonly ywayPerPae: string;
  readonly gramsPerKyattha: ExactRational;
  readonly paePerHalfPae: ExactRational;
}

/** Copies configuration so later changes cannot alter a captured conversion. */
export function captureWeightStandard(
  standard: WeightStandardSnapshot,
): WeightStandardSnapshot {
  if (
    !standard.id.trim() ||
    !standard.version.trim() ||
    typeof standard.paePerKyattha !== "string" ||
    typeof standard.ywayPerPae !== "string" ||
    !/^[1-9][0-9]*$/.test(standard.paePerKyattha) ||
    !/^[1-9][0-9]*$/.test(standard.ywayPerPae) ||
    typeof standard.gramsPerKyattha.numerator !== "string" ||
    typeof standard.gramsPerKyattha.denominator !== "string" ||
    typeof standard.paePerHalfPae.numerator !== "string" ||
    typeof standard.paePerHalfPae.denominator !== "string"
  ) {
    throw new Error("invalid_weight_standard");
  }
  const gramsPerKyattha = exactRational(
    standard.gramsPerKyattha.numerator,
    standard.gramsPerKyattha.denominator,
  );
  const paePerHalfPae = exactRational(
    standard.paePerHalfPae.numerator,
    standard.paePerHalfPae.denominator,
  );
  if (
    BigInt(gramsPerKyattha.numerator) <= 0n ||
    BigInt(paePerHalfPae.numerator) <= 0n
  ) {
    throw new Error("invalid_weight_standard");
  }
  return Object.freeze({
    id: standard.id,
    version: standard.version,
    paePerKyattha: standard.paePerKyattha,
    ywayPerPae: standard.ywayPerPae,
    gramsPerKyattha,
    paePerHalfPae,
  });
}

/** The sole authoritative definition of the owner-confirmed standard. Derived factors are calculated. */
export const MY_GOLD_WEIGHT_STANDARD = captureWeightStandard({
  id: "MY-GOLD-16.329325-V1",
  version: "1",
  paePerKyattha: "16",
  ywayPerPae: "8",
  gramsPerKyattha: exactDecimal("16.329325"),
  paePerHalfPae: exactRational("1", "2"),
});

/** Matching IDs alone cannot authorize calculations with conflicting captured factors. */
export function assertSameWeightStandard(
  left: WeightStandardSnapshot,
  right: WeightStandardSnapshot,
): void {
  const a = captureWeightStandard(left);
  const b = captureWeightStandard(right);
  if (
    a.id !== b.id ||
    a.version !== b.version ||
    a.paePerKyattha !== b.paePerKyattha ||
    a.ywayPerPae !== b.ywayPerPae ||
    compareExact(a.gramsPerKyattha, b.gramsPerKyattha) !== 0 ||
    compareExact(a.paePerHalfPae, b.paePerHalfPae) !== 0
  )
    throw new Error("weight_standard_mismatch");
}
