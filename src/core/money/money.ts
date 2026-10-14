import { exactRational, multiplyExact, type ExactRational } from "../common";

/** Non-negative integer MMK. No JavaScript number enters the public API. */
export type Mmk = bigint & { readonly __mmk: unique symbol };
export type MmkDecimal = string & { readonly __mmkDecimal: unique symbol };
export type SignedMmkDecimal = string & {
  readonly __signedMmkDecimal: unique symbol;
};

const unsignedInteger = /^(0|[1-9][0-9]*)$/;

export function mmkFromDecimal(value: string): Mmk {
  if (typeof value !== "string" || !unsignedInteger.test(value)) {
    throw new Error("invalid_mmk_decimal");
  }
  return BigInt(value) as Mmk;
}

export function mmkToDecimal(value: Mmk): MmkDecimal {
  if (typeof value !== "bigint") throw new Error("invalid_mmk_value");
  return value.toString(10) as MmkDecimal;
}

export function mmkDecimal(value: string): MmkDecimal {
  return mmkToDecimal(mmkFromDecimal(value));
}

export function signedMmkToDecimal(value: bigint): SignedMmkDecimal {
  if (typeof value !== "bigint") throw new Error("invalid_signed_mmk_value");
  return value.toString(10) as SignedMmkDecimal;
}

export function addMmk(left: Mmk, right: Mmk): Mmk {
  return (left + right) as Mmk;
}

export function compareMmk(left: Mmk, right: Mmk): -1 | 0 | 1 {
  return left < right ? -1 : left > right ? 1 : 0;
}

/** Exact result may be fractional MMK. A shop-approved rounding rule is required before settlement. */
export function multiplyMmkByRational(
  amount: Mmk,
  ratio: ExactRational,
): ExactRational {
  return multiplyExact(exactRational(amount.toString(), "1"), ratio);
}

/** Western digit grouping for preview only; receipt number conventions remain TBD. */
export function formatMmk(value: bigint): string {
  const negative = value < 0n;
  const digits = (negative ? -value : value).toString();
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return negative ? `-${grouped}` : grouped;
}

/** A signed settlement: negative means money flows from the shop. */
export function signedDifferenceMmk(left: Mmk, right: Mmk): bigint {
  return left - right;
}
