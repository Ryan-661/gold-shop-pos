import {
  compareExact,
  exactRational,
  isUtcTimestamp,
  type BranchId,
  type RecordId,
  type UtcTimestamp,
} from "../common";
import type { MmkDecimal } from "../money/money";
import type { PhotoReference } from "../media";
import type { ItemWeightMeasurements } from "./weight";
import type { PurityObservation } from "./purity";
import { isWeightUnit, type MeasuredWeight } from "./weight";

export type ShopInventoryStatus =
  | "in_stock"
  | "reserved"
  | "sold"
  | "with_goldsmith"
  | "under_repair"
  | "transferred"
  | "damaged"
  | "scrap";

export interface ShopInventoryItem {
  readonly ownership: "shop";
  readonly id: RecordId;
  readonly itemCode: string;
  readonly barcodeOrQr?: string;
  readonly category: string;
  readonly description?: string;
  readonly designCode?: string;
  readonly purity: PurityObservation;
  readonly weights: ItemWeightMeasurements;
  readonly makingCostMmk?: MmkDecimal;
  readonly purchaseCostMmk?: MmkDecimal;
  readonly supplierId?: RecordId;
  readonly goldsmithId?: RecordId;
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

const shopStatuses = new Set<ShopInventoryStatus>([
  "in_stock",
  "reserved",
  "sold",
  "with_goldsmith",
  "under_repair",
  "transferred",
  "damaged",
  "scrap",
]);

function validatePhysicalMeasurements(weights: ItemWeightMeasurements): void {
  for (const weight of [
    weights.gross,
    weights.stone,
    weights.otherMaterial,
    weights.netGold,
  ]) {
    if (weight && "role" in weight && weight.role !== "physical_net_gold") {
      throw new Error("pricing_equivalent_is_not_inventory_weight");
    }
  }
  validateGrossWeight(weights.gross);
}

function validateGrossWeight(gross: MeasuredWeight): void {
  const value = exactRational(gross.value.numerator, gross.value.denominator);
  if (
    !isWeightUnit(gross.unit) ||
    !gross.enteredValue.trim() ||
    compareExact(value, exactRational("0", "1")) <= 0
  ) {
    throw new Error("invalid_gross_weight");
  }
}

export function validateShopInventoryItem(item: ShopInventoryItem): void {
  if (
    item.ownership !== "shop" ||
    !item.id.trim() ||
    !item.itemCode.trim() ||
    !item.category.trim() ||
    !item.purity.gradeId.trim() ||
    !item.purity.recordedDefinitionVersion.trim() ||
    !item.branchId.trim() ||
    !item.storageLocationId.trim() ||
    !shopStatuses.has(item.status) ||
    !isUtcTimestamp(item.createdAtUtc) ||
    !isUtcTimestamp(item.updatedAtUtc)
  ) {
    throw new Error("invalid_shop_inventory_item");
  }
  validatePhysicalMeasurements(item.weights);
}

export function validateCustomerCollateralItem(
  item: CustomerCollateralItem,
): void {
  if (
    item.ownership !== "customer" ||
    !item.id.trim() ||
    !item.pawnContractId.trim() ||
    !item.description.trim() ||
    !item.purity.gradeId.trim() ||
    !item.purity.recordedDefinitionVersion.trim() ||
    !item.branchId.trim() ||
    !item.storageLocationId.trim()
  ) {
    throw new Error("invalid_customer_collateral_item");
  }
  validatePhysicalMeasurements(item.weights);
}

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
