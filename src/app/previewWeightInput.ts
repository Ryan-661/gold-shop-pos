import policy from "../config/preview-weight-input.json";
import { exactDecimal, type ExactRational } from "../core/common";

/** Preview-only confirmed input policy; no production settings authority. */
export const previewWeightInputPolicy = Object.freeze({ ...policy });

/** Normalize only primitive text; never invoke runtime coercion hooks. */
export function normalizePreviewDigits(value: string): string {
  if (typeof value !== "string")
    throw new Error("invalid_preview_numeric_text");
  return value.replace(/[၀-၉]/g, (digit) =>
    String(digit.charCodeAt(0) - "၀".charCodeAt(0)),
  );
}

export function manualWeightDecimal(
  input: unknown,
  step: string,
  maximumDecimalPlaces?: number,
): ExactRational {
  if (typeof input !== "string") throw new Error("invalid_manual_weight");
  const text = normalizePreviewDigits(input).trim();
  const value = exactDecimal(text);
  const increment = exactDecimal(step);
  if (
    BigInt(value.numerator) < 0n ||
    BigInt(increment.numerator) <= 0n ||
    (maximumDecimalPlaces !== undefined &&
      (text.split(".")[1]?.length ?? 0) > maximumDecimalPlaces) ||
    (BigInt(value.numerator) * BigInt(increment.denominator)) %
      (BigInt(value.denominator) * BigInt(increment.numerator)) !==
      0n
  )
    throw new Error("invalid_manual_weight");
  return value;
}
