import type { RecordId } from "../common";
import {
  mmkFromDecimal,
  type MmkDecimal,
  type SignedMmkDecimal,
} from "./money";

export type PaymentMethod =
  | { readonly kind: "cash" | "mmqr" | "bank_transfer" | "card" }
  | { readonly kind: "other"; readonly code: string };

export interface PaymentLine {
  readonly id: RecordId;
  readonly method: PaymentMethod;
  readonly direction: "in" | "out";
  readonly amountMmk: MmkDecimal;
  readonly externalReference?: string;
}

/** Exact arithmetic only; method enablement and settlement rules remain shop decisions. */
export function sumSignedPaymentLines(lines: readonly PaymentLine[]): bigint {
  const seen = new Set<RecordId>();
  let total = 0n;
  for (const line of lines) {
    if (!line.id.trim() || seen.has(line.id))
      throw new Error("invalid_payment_line_id");
    seen.add(line.id);
    if (line.method.kind === "other" && !line.method.code.trim()) {
      throw new Error("invalid_payment_method");
    }
    if (
      line.method.kind !== "cash" &&
      line.method.kind !== "mmqr" &&
      line.method.kind !== "bank_transfer" &&
      line.method.kind !== "card" &&
      line.method.kind !== "other"
    ) {
      throw new Error("invalid_payment_method");
    }
    if (line.direction !== "in" && line.direction !== "out") {
      throw new Error("invalid_payment_direction");
    }
    const amount = mmkFromDecimal(line.amountMmk);
    if (amount === 0n) throw new Error("zero_payment_line");
    total += line.direction === "in" ? amount : -amount;
  }
  return total;
}

export function paymentLinesMatchExpected(
  lines: readonly PaymentLine[],
  expectedSignedMmk: SignedMmkDecimal,
): boolean {
  return sumSignedPaymentLines(lines) === BigInt(expectedSignedMmk);
}
