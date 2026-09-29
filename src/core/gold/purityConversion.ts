import {
  exactDecimal,
  exactRational,
  multiplyExact,
  type ExactRational,
} from "../common";

/** A purity scale, independent of the physical gold-weight standard. */
export const MY_PURITY_SCALE = Object.freeze({
  id: "MY-PURITY-16-PAE-V1",
  fullPurityPae: "16",
  ywayPerPae: "8",
  fullPurityKarats: "24",
});

export interface PaeYwayPurity {
  readonly pae: string;
  readonly yway: string;
}

export interface PaeYwayPurityBreakdown extends PaeYwayPurity {
  readonly remainderYway: ExactRational;
}

export function copyExactValue(value: ExactRational): ExactRational {
  if (
    typeof value.numerator !== "string" ||
    typeof value.denominator !== "string"
  )
    throw new Error("invalid_exact_rational");
  return exactRational(value.numerator, value.denominator);
}

export function purityFraction(value: ExactRational): ExactRational {
  const fraction = copyExactValue(value);
  if (
    BigInt(fraction.numerator) < 0n ||
    BigInt(fraction.numerator) > BigInt(fraction.denominator)
  )
    throw new Error("invalid_purity_fraction");
  return fraction;
}

function whole(value: string): bigint {
  if (typeof value !== "string" || !/^(0|[1-9][0-9]*)$/.test(value))
    throw new Error("invalid_purity_component");
  return BigInt(value);
}

function fullPurityYway(): bigint {
  return (
    BigInt(MY_PURITY_SCALE.fullPurityPae) * BigInt(MY_PURITY_SCALE.ywayPerPae)
  );
}

export function purityFromPaeYway(value: PaeYwayPurity): ExactRational {
  return purityFraction(
    exactRational(
      (
        whole(value.pae) * BigInt(MY_PURITY_SCALE.ywayPerPae) +
        whole(value.yway)
      ).toString(),
      fullPurityYway().toString(),
    ),
  );
}

/** Arbitrary assay fractions can have fractional purity Yway; the remainder is preserved. */
export function purityToPaeYway(value: ExactRational): PaeYwayPurityBreakdown {
  const fraction = purityFraction(value);
  const numerator = BigInt(fraction.numerator) * fullPurityYway();
  const denominator = BigInt(fraction.denominator);
  const wholeYway = numerator / denominator;
  const ywayPerPae = BigInt(MY_PURITY_SCALE.ywayPerPae);
  return Object.freeze({
    pae: (wholeYway / ywayPerPae).toString(),
    yway: (wholeYway % ywayPerPae).toString(),
    remainderYway: exactRational(
      (numerator % denominator).toString(),
      denominator.toString(),
    ),
  });
}

export function purityFromPaeYwayBreakdown(
  value: PaeYwayPurityBreakdown,
): ExactRational {
  const remainder = purityFraction(value.remainderYway);
  if (
    BigInt(remainder.numerator) === BigInt(remainder.denominator) ||
    whole(value.yway) >= BigInt(MY_PURITY_SCALE.ywayPerPae)
  )
    throw new Error("invalid_purity_breakdown");
  const totalWhole =
    whole(value.pae) * BigInt(MY_PURITY_SCALE.ywayPerPae) + whole(value.yway);
  return purityFraction(
    exactRational(
      (
        totalWhole * BigInt(remainder.denominator) +
        BigInt(remainder.numerator)
      ).toString(),
      (fullPurityYway() * BigInt(remainder.denominator)).toString(),
    ),
  );
}

export function purityToPercentage(value: ExactRational): ExactRational {
  return multiplyExact(purityFraction(value), exactRational("100", "1"));
}

export function purityFromPercentage(
  value: string | ExactRational,
): ExactRational {
  const exact =
    typeof value === "string" ? exactDecimal(value) : copyExactValue(value);
  return purityFraction(multiplyExact(exact, exactRational("1", "100")));
}

export function purityToKarat(value: ExactRational): ExactRational {
  return multiplyExact(
    purityFraction(value),
    exactRational(MY_PURITY_SCALE.fullPurityKarats, "1"),
  );
}

export function purityFromKarat(value: string | ExactRational): ExactRational {
  const exact =
    typeof value === "string" ? exactDecimal(value) : copyExactValue(value);
  return purityFraction(
    multiplyExact(exact, exactRational("1", MY_PURITY_SCALE.fullPurityKarats)),
  );
}

/** Exact numeric display only: terminating decimal, or a fraction when no finite decimal exists. */
function exactDisplay(value: ExactRational): string {
  const numerator = BigInt(value.numerator);
  const denominator = BigInt(value.denominator);
  let residual = denominator;
  for (const factor of [2n, 5n])
    while (residual % factor === 0n) residual /= factor;
  if (residual !== 1n) return `${value.numerator}/${value.denominator}`;
  let result = (numerator / denominator).toString();
  let remainder = numerator % denominator;
  if (remainder !== 0n) result += ".";
  while (remainder !== 0n) {
    remainder *= 10n;
    result += (remainder / denominator).toString();
    remainder %= denominator;
  }
  return result;
}

/** Unit labels/suffixes belong to the UI's localization layer. */
export function formatPurityPercentage(value: ExactRational): string {
  return exactDisplay(purityToPercentage(value));
}

export function formatPurityKarat(value: ExactRational): string {
  return exactDisplay(purityToKarat(value));
}
