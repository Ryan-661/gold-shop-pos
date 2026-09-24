import type {
  CompletedRecordState,
  CustomerId,
  RecordId,
  RecordedBy,
} from "../common";
import type { MmkDecimal } from "../money/money";
import type { ValuationSnapshot } from "./pricing";
import type { ItemWeightMeasurements } from "./weight";
import type { PurityObservation } from "./purity";
import type { PaymentLine } from "../money/payment";

export interface PurchaseDeductionSnapshot {
  readonly code: string;
  readonly amountMmk: MmkDecimal;
  readonly reason?: string;
}

export interface GoldPurchaseLineSnapshot {
  readonly receivedShopInventoryItemId: RecordId;
  readonly destinationClass: "used" | "scrap";
  readonly measuredWeights: ItemWeightMeasurements;
  readonly purity: PurityObservation;
  readonly valuation: ValuationSnapshot;
  readonly deductions: readonly PurchaseDeductionSnapshot[];
  readonly payoutMmk: MmkDecimal;
}

export interface CompletedGoldPurchase {
  readonly id: RecordId;
  readonly receiptNumber: string;
  readonly customerId: CustomerId;
  readonly lines: readonly GoldPurchaseLineSnapshot[];
  readonly payoutMmk: MmkDecimal;
  readonly paymentLines: readonly PaymentLine[];
  readonly state: CompletedRecordState;
  readonly recordedBy: RecordedBy;
  readonly reversesRecordId?: RecordId;
}
