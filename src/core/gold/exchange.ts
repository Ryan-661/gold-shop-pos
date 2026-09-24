import type { CompletedRecordState, RecordId, RecordedBy } from "../common";
import type { SignedMmkDecimal } from "../money/money";

/** Settlement is signed decimal MMK; negative means the shop pays out. */
export interface CompletedExchange {
  readonly id: RecordId;
  readonly saleId: RecordId;
  readonly purchaseId: RecordId;
  readonly signedSettlementMmk: SignedMmkDecimal;
  readonly state: CompletedRecordState;
  readonly recordedBy: RecordedBy;
  readonly reversesRecordId?: RecordId;
}
