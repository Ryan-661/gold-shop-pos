import type {
  BranchId,
  ExactRational,
  RecordId,
  StaffId,
  UtcTimestamp,
} from "../common";
import type { WeightUnit } from "./weight";

export type RateDirection = "buy" | "sell";

export interface GoldRateQuote {
  readonly id: RecordId;
  readonly direction: RateDirection;
  readonly amountMmkPerUnit: ExactRational;
  readonly unit: WeightUnit;
  readonly purityGradeId: RecordId;
  readonly effectiveAtUtc: UtcTimestamp;
  readonly branchId: BranchId;
  readonly source: string;
  readonly createdBy: StaffId;
  readonly approvedBy?: StaffId;
}

/** Copied into a completed record; later quote edits cannot change this value. */
export interface GoldRateSnapshot extends GoldRateQuote {
  readonly capturedAtUtc: UtcTimestamp;
}

export function captureRateSnapshot(
  quote: GoldRateQuote,
  capturedAtUtc: UtcTimestamp,
): GoldRateSnapshot {
  return Object.freeze({
    ...quote,
    amountMmkPerUnit: Object.freeze({ ...quote.amountMmkPerUnit }),
    capturedAtUtc,
  });
}
