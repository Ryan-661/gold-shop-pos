// Internal validation shared only by the disconnected shop-rate evidence helpers.
import { createPurposeGoldRate, type PurposeGoldRate } from "./purposeRate";
import type { PurityGradeSnapshot } from "./purity";

type ShopRateQuote = PurposeGoldRate<"SHOP_BUY" | "SHOP_SELL">;

/** Same identity/definition semantics as the supplied matrix; presentation is not identity. */
export function definition(purity: PurityGradeSnapshot) {
  return {
    id: purity.id,
    definitionVersion: purity.definitionVersion,
    purityScaleId: purity.purityScaleId,
    nominalPaeYway: purity.nominalPaeYway,
    nominalFraction: purity.nominalFraction,
  };
}

export interface Instant {
  readonly second: string;
  readonly fraction: string;
  readonly date: Date;
}

/** Guard before regex/Date coercion; retain fractional seconds for exact ordering. */
export function instant(value: unknown): Instant {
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

export function later(left: Instant, right: Instant): boolean {
  if (left.second !== right.second) return left.second > right.second;
  const length = Math.max(left.fraction.length, right.fraction.length);
  return left.fraction.padEnd(length, "0") > right.fraction.padEnd(length, "0");
}

/** Local defensive copy only. Never invoke data accessors or coercion hooks. */
export function copyData(
  value: unknown,
  ancestors = new Set<object>(),
): unknown {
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

export function record(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw new Error("invalid_shop_rate_data");
  return value as Record<string, unknown>;
}

export function quoteCopy(value: unknown): ShopRateQuote {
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

/** Compare validated canonical copies: quotes or projected purity definitions. */
export function sameContent(left: unknown, right: unknown): boolean {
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
