import {
  compareExact,
  exactRational,
  isUtcTimestamp,
  multiplyExact,
} from "../common";
import { copyExactValue, purityFraction } from "./purityConversion";
import type {
  BranchId,
  ExactRational,
  RecordId,
  StaffId,
  UtcTimestamp,
} from "../common";
import { isWeightUnit, type WeightUnit } from "./weight";

export type RateDirection = "buy" | "sell";

export interface GoldRateMetadata {
  readonly id: RecordId;
  readonly effectiveAtUtc: UtcTimestamp;
  readonly createdAtUtc: UtcTimestamp;
  readonly branchId: BranchId;
  readonly source: string;
  readonly createdBy: StaffId;
  readonly approvedBy?: StaffId;
  readonly note?: string;
}

/** Legacy single-direction quote; new daily records retain paired rates and full basis snapshots. */
export interface GoldRateQuote extends GoldRateMetadata {
  readonly direction: RateDirection;
  readonly amountMmkPerUnit: ExactRational;
  readonly unit: WeightUnit;
  readonly purityGradeId: RecordId;
}

export function validateGoldRateMetadata(quote: GoldRateMetadata): void {
  if (
    !quote.id.trim() ||
    !quote.branchId.trim() ||
    !quote.createdBy.trim() ||
    !quote.source.trim() ||
    !isUtcTimestamp(quote.effectiveAtUtc) ||
    !isUtcTimestamp(quote.createdAtUtc) ||
    quote.approvedBy?.trim() === ""
  )
    throw new Error("invalid_rate_quote");
}

export function positiveGoldRate(value: ExactRational): ExactRational {
  const amount = copyExactValue(value);
  if (compareExact(amount, exactRational("0", "1")) <= 0)
    throw new Error("invalid_rate_amount");
  return amount;
}

/** Optional proportional calculation for a full-purity base rate; never rounds MMK. */
export function derivePurityRate(
  baseRate: ExactRational,
  nominalPurity: ExactRational,
): ExactRational {
  return multiplyExact(
    positiveGoldRate(baseRate),
    purityFraction(nominalPurity),
  );
}

export function validateGoldRateQuote(quote: GoldRateQuote): void {
  validateGoldRateMetadata(quote);
  if (
    !quote.purityGradeId.trim() ||
    (quote.direction !== "buy" && quote.direction !== "sell") ||
    !isWeightUnit(quote.unit)
  ) {
    throw new Error("invalid_rate_quote");
  }
  positiveGoldRate(quote.amountMmkPerUnit);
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
  if (!isUtcTimestamp(capturedAtUtc))
    throw new Error("invalid_rate_snapshot_time");
  return Object.freeze({
    ...quote,
    amountMmkPerUnit: positiveGoldRate(quote.amountMmkPerUnit),
    capturedAtUtc,
  });
}
