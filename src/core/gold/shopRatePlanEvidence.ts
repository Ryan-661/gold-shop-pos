// Internal validation shared only by disconnected shop-rate planners.
import type { UtcTimestamp } from "../common";
import type { SyntheticCurrentShopRateReference } from "./shopRateCurrent";
import type { ShopRateQuote } from "./shopRateDay";
import { copyData, quoteCopy, record, sameContent } from "./shopRateEvidence";

/** Retain optional original capture context; it is not quote revision identity. */
export type SyntheticPublicationPlanQuote = ShopRateQuote & {
  readonly capturedAtUtc?: UtcTimestamp;
};
export interface SyntheticPublicationPlanReference extends SyntheticCurrentShopRateReference {
  readonly quote: SyntheticPublicationPlanQuote;
}

export function keys(
  data: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[] = [],
): void {
  if (
    required.some((key) => !Object.hasOwn(data, key)) ||
    Object.keys(data).some(
      (key) => !required.includes(key) && !optional.includes(key),
    )
  )
    throw new Error("invalid_shop_rate_plan_data");
}

export function identity(value: unknown): string {
  if (typeof value !== "string" || !value.trim())
    throw new Error("invalid_shop_rate_plan_data");
  return value;
}

/** Normalize through existing validators, rejecting unsupported fields rather than dropping them. */
export function planQuote(value: unknown): SyntheticPublicationPlanQuote {
  const data = record(copyData(value));
  const quote = quoteCopy(data);
  const captured = Object.hasOwn(data, "capturedAtUtc")
    ? { capturedAtUtc: data.capturedAtUtc as string }
    : {};
  const canonical = Object.freeze({ ...quote, ...captured });
  const purity = record(data.purity),
    standard = record(data.weightStandard);
  const normalized = {
    ...data,
    mmkPerKyattha: quote.mmkPerKyattha,
    purity: { ...purity, nominalFraction: quote.purity.nominalFraction },
    weightStandard: {
      ...standard,
      gramsPerKyattha: quote.weightStandard.gramsPerKyattha,
      paePerHalfPae: quote.weightStandard.paePerHalfPae,
    },
  };
  // Rational input records must also contain only their supported two fields.
  for (const fraction of [
    data.mmkPerKyattha,
    purity.nominalFraction,
    standard.gramsPerKyattha,
    standard.paePerHalfPae,
  ])
    keys(record(fraction), ["numerator", "denominator"]);
  if (!sameContent(normalized, canonical))
    throw new Error("invalid_shop_rate_plan_data");
  return canonical;
}

export function referenceCopy(
  value: unknown,
): SyntheticPublicationPlanReference | null {
  if (value === null) return null;
  const data = record(value);
  keys(data, ["publicationId", "quote"]);
  return Object.freeze({
    publicationId: identity(data.publicationId),
    quote: planQuote(data.quote),
  });
}

/** Outer snapshot capture is payload context, not existing quote revision identity. */
export function referenceBinding(
  value: SyntheticPublicationPlanReference | null,
) {
  return value === null
    ? null
    : { publicationId: value.publicationId, quote: quoteCopy(value.quote) };
}
