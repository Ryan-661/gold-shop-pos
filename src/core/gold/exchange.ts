import type { CompletedRecordState, RecordId, RecordedBy } from "../common";
import type { SignedMmkDecimal } from "../money/money";
import type { CompletedSale } from "./sale";
import type { CompletedGoldPurchase } from "./buyback";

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

/** Link validation only. Settlement calculation remains with approved sale/buyback rules. */
export function validateExchangeLink(
  exchange: CompletedExchange,
  sale: CompletedSale,
  purchase: CompletedGoldPurchase,
): void {
  if (
    exchange.saleId !== sale.id ||
    exchange.purchaseId !== purchase.id ||
    sale.id === purchase.id ||
    sale.recordedBy.branchId !== purchase.recordedBy.branchId ||
    exchange.recordedBy.branchId !== sale.recordedBy.branchId
  ) {
    throw new Error("invalid_exchange_link");
  }
}
