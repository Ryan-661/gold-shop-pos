import type { BranchId, RecordId, UtcTimestamp } from "../common";
import type { MmkDecimal } from "../money/money";
import type { ItemWeightMeasurements } from "./weight";
import type { PurityObservation } from "./purity";

export type ShopInventoryStatus =
  | "in_stock"
  | "reserved"
  | "sold"
  | "with_goldsmith"
  | "under_repair"
  | "transferred"
  | "scrap";

export interface PhotoReference {
  readonly id: RecordId;
  readonly contentHash: string;
  readonly mediaType: string;
}

export interface ShopInventoryItem {
  readonly ownership: "shop";
  readonly id: RecordId;
  readonly barcodeOrQr?: string;
  readonly category: string;
  readonly designCode?: string;
  readonly purity: PurityObservation;
  readonly weights: ItemWeightMeasurements;
  readonly makingCostMmk?: MmkDecimal;
  readonly purchaseCostMmk?: MmkDecimal;
  readonly supplierId?: RecordId;
  readonly storageLocationId: RecordId;
  readonly status: ShopInventoryStatus;
  readonly photos: readonly PhotoReference[];
  readonly branchId: BranchId;
  readonly createdAtUtc: UtcTimestamp;
  readonly updatedAtUtc: UtcTimestamp;
}

export interface CustomerCollateralItem {
  readonly ownership: "customer";
  readonly id: RecordId;
  readonly pawnContractId: RecordId;
  readonly description: string;
  readonly purity: PurityObservation;
  readonly weights: ItemWeightMeasurements;
  readonly storageLocationId: RecordId;
  readonly photos: readonly PhotoReference[];
  readonly branchId: BranchId;
}

export type PhysicalGoldHolding = ShopInventoryItem | CustomerCollateralItem;

export function isShopOwned(
  item: PhysicalGoldHolding,
): item is ShopInventoryItem {
  return item.ownership === "shop";
}

export function listShopOwnedItems(
  items: readonly PhysicalGoldHolding[],
): ShopInventoryItem[] {
  return items.filter(isShopOwned);
}
