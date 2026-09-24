/** Non-negative integer MMK. No JavaScript number enters the public API. */
export type Mmk = bigint & { readonly __mmk: unique symbol };
export type MmkDecimal = string & { readonly __mmkDecimal: unique symbol };
export type SignedMmkDecimal = string & {
  readonly __signedMmkDecimal: unique symbol;
};

const unsignedInteger = /^(0|[1-9][0-9]*)$/;

export function mmkFromDecimal(value: string): Mmk {
  if (!unsignedInteger.test(value)) {
    throw new Error("invalid_mmk_decimal");
  }
  return BigInt(value) as Mmk;
}

export function mmkToDecimal(value: Mmk): MmkDecimal {
  return value.toString(10) as MmkDecimal;
}

export function mmkDecimal(value: string): MmkDecimal {
  return mmkToDecimal(mmkFromDecimal(value));
}

export function signedMmkToDecimal(value: bigint): SignedMmkDecimal {
  return value.toString(10) as SignedMmkDecimal;
}

export function addMmk(left: Mmk, right: Mmk): Mmk {
  return (left + right) as Mmk;
}

/** A signed settlement: negative means money flows from the shop. */
export function signedDifferenceMmk(left: Mmk, right: Mmk): bigint {
  return left - right;
}
