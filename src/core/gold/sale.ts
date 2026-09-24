import type {
  CompletedRecordState,
  CustomerId,
  RecordId,
  RecordedBy,
} from "../common";
import type { MmkDecimal } from "../money/money";
import type { ValuationSnapshot } from "./pricing";

export interface CompletedSale {
  readonly id: RecordId;
  readonly receiptNumber: string;
  readonly customerId?: CustomerId;
  readonly shopInventoryItemIds: readonly RecordId[];
  readonly valuation: ValuationSnapshot;
  readonly totalMmk: MmkDecimal;
  readonly state: CompletedRecordState;
  readonly recordedBy: RecordedBy;
  readonly reversesRecordId?: RecordId;
}
