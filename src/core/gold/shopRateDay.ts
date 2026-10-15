import type { LocalBusinessDate, UtcTimestamp } from "../common";
import type { PurposeGoldRate } from "./purposeRate";
import {
  copyData,
  instant,
  later,
  quoteCopy,
  record,
  sameContent,
  type Instant,
} from "./shopRateEvidence";

export type ShopRatePurpose = "SHOP_BUY" | "SHOP_SELL";
export type ShopRateQuote = PurposeGoldRate<ShopRatePurpose>;

/** Synthetic evidence only: possessing this record cannot authenticate an owner. */
export interface SyntheticShopRateConfirmation {
  readonly quote: ShopRateQuote;
  readonly confirmedAtUtc: UtcTimestamp;
  readonly rateDate: LocalBusinessDate;
}

export interface ShopRateDayCheck {
  readonly scope: "date_and_quote_binding_only";
  readonly timeZone: "Asia/Yangon";
  readonly checkedAtUtc: UtcTimestamp;
  readonly rateDate: LocalBusinessDate;
  readonly quote: ShopRateQuote;
  readonly confirmation: SyntheticShopRateConfirmation;
}

const yangonDate = new Intl.DateTimeFormat("en", {
  timeZone: "Asia/Yangon",
  calendar: "gregory",
  numberingSystem: "latn",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function dateOf(value: Instant): LocalBusinessDate {
  const parts = yangonDate.formatToParts(value.date);
  const part = (type: "year" | "month" | "day") =>
    parts.find((entry) => entry.type === type)?.value;
  const year = part("year")?.padStart(4, "0");
  const date = `${year}-${part("month")}-${part("day")}`;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date))
    throw new Error("invalid_shop_rate_instant");
  return date;
}

/** Explicit UTC input only; no ambient clock or laptop timezone. */
export function myanmarRateDate(atUtc: UtcTimestamp): LocalBusinessDate {
  return dateOf(instant(atUtc));
}

/**
 * Checks one supplied revision's same-day evidence, not official/current-rate status.
 * Does not authenticate an owner, select revisions, verify approval, evaluate quote
 * effective-time applicability, read a clock, mutate history or authorize writes.
 */
export function checkShopRateDay(
  quote: ShopRateQuote,
  confirmation: SyntheticShopRateConfirmation | undefined,
  atUtc: UtcTimestamp,
): ShopRateDayCheck {
  const checked = instant(atUtc);
  const rateDate = dateOf(checked);
  const capturedQuote = quoteCopy(quote);
  if (confirmation === undefined)
    throw new Error("missing_shop_rate_confirmation");
  let capturedConfirmation: SyntheticShopRateConfirmation;
  try {
    const data = record(copyData(confirmation));
    const confirmed = instant(data.confirmedAtUtc);
    if (
      typeof data.rateDate !== "string" ||
      data.rateDate !== dateOf(confirmed)
    )
      throw new Error("invalid_shop_rate_confirmation");
    capturedConfirmation = Object.freeze({
      quote: quoteCopy(data.quote),
      confirmedAtUtc: data.confirmedAtUtc as string,
      rateDate: data.rateDate,
    });
  } catch {
    throw new Error("invalid_shop_rate_confirmation");
  }
  if (later(instant(capturedConfirmation.confirmedAtUtc), checked))
    throw new Error("future_shop_rate_confirmation");
  if (!sameContent(capturedQuote, capturedConfirmation.quote))
    throw new Error("shop_rate_confirmation_quote_mismatch");
  if (capturedConfirmation.rateDate !== rateDate)
    throw new Error("shop_rate_confirmation_day_mismatch");
  return Object.freeze({
    scope: "date_and_quote_binding_only",
    timeZone: "Asia/Yangon",
    checkedAtUtc: atUtc,
    rateDate,
    quote: capturedQuote,
    confirmation: capturedConfirmation,
  });
}
