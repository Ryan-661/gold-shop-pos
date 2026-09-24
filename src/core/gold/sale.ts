import type {
  CompletedRecordState,
  CustomerId,
  RecordId,
  RecordedBy,
} from "../common";
import type { MmkDecimal } from "../money/money";
import type { ValuationSnapshot } from "./pricing";
import type { PaymentLine } from "../money/payment";

export type SaleDraftStatus = "draft" | "held";

export interface SaleDraft {
  readonly id: RecordId;
  readonly customerId?: CustomerId;
  readonly shopInventoryItemIds: readonly RecordId[];
  readonly status: SaleDraftStatus;
  readonly branchId: RecordId;
  readonly updatedBy: RecordedBy;
}

export interface SaleLineSnapshot {
  readonly shopInventoryItemId: RecordId;
  readonly valuation: ValuationSnapshot;
  readonly goldValueMmk: MmkDecimal;
  readonly makingChargeMmk: MmkDecimal;
  readonly stoneValueMmk: MmkDecimal;
  readonly otherChargesMmk: MmkDecimal;
  readonly discountMmk: MmkDecimal;
  readonly lineTotalMmk: MmkDecimal;
}

export interface CompletedSale {
  readonly id: RecordId;
  readonly receiptNumber: string;
  readonly customerId?: CustomerId;
  readonly lines: readonly SaleLineSnapshot[];
  readonly totalMmk: MmkDecimal;
  readonly paymentLines: readonly PaymentLine[];
  readonly state: CompletedRecordState;
  readonly recordedBy: RecordedBy;
  readonly reversesRecordId?: RecordId;
}
