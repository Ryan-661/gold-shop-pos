import {
  compareExact,
  exactRational,
  isUtcTimestamp,
  type BranchId,
  type ExactRational,
  type RecordId,
  type UtcTimestamp,
} from "../common";
import type { MmkDecimal } from "../money/money";
import type { PhotoReference } from "../media";
import type { PurityObservation } from "./purity";
import {
  isWeightUnit,
  parseMeasuredWeight,
  type ConvertedWeight,
  type ItemWeightMeasurements,
  type MeasuredWeight,
  type WeightUnit,
} from "./weight";
import { captureWeightStandard } from "./weightStandard";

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
    weights.netGold?.original,
  ]) {
    if (
      weight !== null &&
      typeof weight === "object" &&
      "role" in weight &&
      weight.role !== "physical_net_gold"
    ) {
      throw new Error("pricing_equivalent_is_not_inventory_weight");
    }
  }
  validateGrossWeight(weights.gross);
  for (const measurement of [weights.stone, weights.otherMaterial]) {
    if (measurement !== undefined) {
      const value = validateMeasuredPhysicalWeight(measurement);
      rejectComponentAboveGross(weights.gross, measurement.unit, value);
    }
  }
  if (weights.netGold !== undefined) {
    validateNetGoldWeight(weights.netGold);
    rejectComponentAboveGross(
      weights.gross,
      weights.netGold.canonicalUnit,
      weights.netGold.exactValue,
    );
    rejectComponentAboveGross(
      weights.gross,
      weights.netGold.original.unit,
      weights.netGold.original.value,
    );
  }
}

function physicalWeightValue(value: ExactRational): ExactRational {
  if (
    value === null ||
    typeof value !== "object" ||
    typeof value.numerator !== "string" ||
    typeof value.denominator !== "string"
  ) {
    throw new Error("invalid_exact_weight_input");
  }
  const exactValue = exactRational(value.numerator, value.denominator);
  if (compareExact(exactValue, exactRational("0", "1")) < 0) {
    throw new Error("negative_weight");
  }
  return exactValue;
}

function validateMeasuredPhysicalWeight(
  measurement: MeasuredWeight,
): ExactRational {
  if (
    measurement === null ||
    typeof measurement !== "object" ||
    typeof measurement.enteredValue !== "string" ||
    (measurement.scalePrecision !== undefined &&
      typeof measurement.scalePrecision !== "string")
  ) {
    throw new Error("invalid_weight_measurement");
  }
  const value = physicalWeightValue(measurement.value);
  const original = parseMeasuredWeight(
    measurement.enteredValue,
    measurement.unit,
    measurement.scalePrecision,
  );
  if (compareExact(value, original.value) !== 0) {
    throw new Error("inconsistent_weight_measurement");
  }
  return value;
}

function validateNetGoldWeight(netGold: ConvertedWeight): void {
  if (
    netGold === null ||
    typeof netGold !== "object" ||
    !isWeightUnit(netGold.canonicalUnit) ||
    typeof netGold.conversionRuleVersion !== "string" ||
    !netGold.conversionRuleVersion.trim()
  ) {
    throw new Error("invalid_net_gold_conversion");
  }
  physicalWeightValue(netGold.exactValue);
  validateMeasuredPhysicalWeight(netGold.original);
  if (netGold.weightStandard !== undefined) {
    captureWeightStandard(netGold.weightStandard);
  }
}

/** Compare only units already recorded alike; do not infer conversions or deductions. */
function rejectComponentAboveGross(
  gross: MeasuredWeight,
  unit: WeightUnit,
  value: ExactRational,
): void {
  if (unit === gross.unit && compareExact(value, gross.value) > 0) {
    throw new Error("physical_component_exceeds_gross_weight");
  }
}

function validateGrossWeight(gross: MeasuredWeight): void {
  const value = validateMeasuredPhysicalWeight(gross);
  if (compareExact(value, exactRational("0", "1")) <= 0) {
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
