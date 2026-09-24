import { compareExact, exactRational, isUtcTimestamp } from "../common";
import type {
  BranchId,
  ExactRational,
  RecordId,
  StaffId,
  UtcTimestamp,
} from "../common";
import { isWeightUnit, type WeightUnit } from "./weight";

export type RateDirection = "buy" | "sell";

export interface GoldRateQuote {
  readonly id: RecordId;
  readonly direction: RateDirection;
  readonly amountMmkPerUnit: ExactRational;
  readonly unit: WeightUnit;
  readonly purityGradeId: RecordId;
  readonly effectiveAtUtc: UtcTimestamp;
  readonly createdAtUtc: UtcTimestamp;
  readonly branchId: BranchId;
  readonly source: string;
  readonly createdBy: StaffId;
  readonly approvedBy?: StaffId;
  readonly note?: string;
}

export function validateGoldRateQuote(quote: GoldRateQuote): void {
  if (
    !quote.id.trim() ||
    !quote.purityGradeId.trim() ||
    !quote.branchId.trim() ||
    !quote.createdBy.trim() ||
    !quote.source.trim() ||
    (quote.direction !== "buy" && quote.direction !== "sell") ||
    !isWeightUnit(quote.unit) ||
    !isUtcTimestamp(quote.effectiveAtUtc) ||
    !isUtcTimestamp(quote.createdAtUtc)
  ) {
    throw new Error("invalid_rate_quote");
  }
  const amount = exactRational(
    quote.amountMmkPerUnit.numerator,
    quote.amountMmkPerUnit.denominator,
  );
  if (compareExact(amount, exactRational("0", "1")) <= 0) {
    throw new Error("invalid_rate_amount");
  }
}

/** Copied into a completed record; later quote edits cannot change this value. */
export interface GoldRateSnapshot extends GoldRateQuote {
  readonly capturedAtUtc: UtcTimestamp;
}

export function captureRateSnapshot(
  quote: GoldRateQuote,
  capturedAtUtc: UtcTimestamp,
): GoldRateSnapshot {
  validateGoldRateQuote(quote);
  return Object.freeze({
    ...quote,
    amountMmkPerUnit: Object.freeze({ ...quote.amountMmkPerUnit }),
    capturedAtUtc,
  });
}
