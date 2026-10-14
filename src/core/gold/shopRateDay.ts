import type { LocalBusinessDate, UtcTimestamp } from "../common";
import { createPurposeGoldRate, type PurposeGoldRate } from "./purposeRate";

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

interface Instant {
  readonly second: string;
  readonly fraction: string;
  readonly date: Date;
}

/** Guard before regex/Date coercion; retain fractional seconds for exact ordering. */
function instant(value: unknown): Instant {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(value)
  )
    throw new Error("invalid_shop_rate_instant");
  const second = value.slice(0, 19);
  const date = new Date(`${second}Z`);
  if (
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 19) !== second ||
    date.getUTCFullYear() < 1
  )
    throw new Error("invalid_shop_rate_instant");
  return {
    second,
    fraction: value.includes(".") ? value.slice(20, -1) : "",
    date,
  };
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

function later(left: Instant, right: Instant): boolean {
  if (left.second !== right.second) return left.second > right.second;
  const length = Math.max(left.fraction.length, right.fraction.length);
  return left.fraction.padEnd(length, "0") > right.fraction.padEnd(length, "0");
}

/** Local defensive copy only. Never invoke data accessors or coercion hooks. */
function copyData(value: unknown, ancestors = new Set<object>()): unknown {
  if (
    value === undefined ||
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean"
  )
    return value;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "object" || Array.isArray(value) || ancestors.has(value))
    throw new Error("invalid_shop_rate_data");
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== null && prototype !== Object.prototype)
    throw new Error("invalid_shop_rate_data");
  const copy: Record<string, unknown> = Object.create(null);
  const descriptors = Object.getOwnPropertyDescriptors(value);
  ancestors.add(value);
  for (const key of Reflect.ownKeys(descriptors)) {
    if (typeof key !== "string" || !Object.hasOwn(descriptors, key))
      throw new Error("invalid_shop_rate_data");
    const descriptor = descriptors[key]!;
    if (!Object.hasOwn(descriptor, "value"))
      throw new Error("invalid_shop_rate_data");
    copy[key] = copyData(descriptor.value, ancestors);
  }
  ancestors.delete(value);
  return copy;
}

function record(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw new Error("invalid_shop_rate_data");
  return value as Record<string, unknown>;
}

function quoteCopy(value: unknown): ShopRateQuote {
  try {
    const quote = record(copyData(value));
    if (quote.rateType !== "SHOP_BUY" && quote.rateType !== "SHOP_SELL")
      throw new Error("invalid_shop_rate_quote");
    for (const key of ["id", "version", "branchId", "source", "createdBy"]) {
      if (typeof quote[key] !== "string")
        throw new Error("invalid_shop_rate_quote");
    }
    for (const key of ["approvedBy", "note"]) {
      if (quote[key] !== undefined && typeof quote[key] !== "string")
        throw new Error("invalid_shop_rate_quote");
    }
    const purity = record(quote.purity);
    for (const time of [
      quote.createdAtUtc,
      quote.effectiveAtUtc,
      purity.createdAtUtc,
      purity.updatedAtUtc,
      purity.capturedAtUtc,
    ])
      instant(time);
    if (Object.hasOwn(quote, "capturedAtUtc")) instant(quote.capturedAtUtc);
    // The copied data is untrusted until the existing quote/purity/standard validators pass.
    return createPurposeGoldRate(quote as unknown as ShopRateQuote);
  } catch {
    throw new Error("invalid_shop_rate_quote");
  }
}

/** Both operands are validated, normalized and independently frozen quote copies. */
function sameContent(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (
    left === null ||
    right === null ||
    typeof left !== "object" ||
    typeof right !== "object"
  )
    return false;
  const a = record(left);
  const b = record(right);
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => Object.hasOwn(b, key) && sameContent(a[key], b[key]))
  );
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
