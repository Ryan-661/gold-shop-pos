import { addExact, type ExactRational, type RecordId } from "../common";
import { convertWeightValue, type ExactWeightInput } from "./weightConversion";
import type { WeightUnit } from "./weight";
import {
  assertSameWeightStandard,
  captureWeightStandard,
  MY_GOLD_WEIGHT_STANDARD,
  type WeightStandardSnapshot,
} from "./weightStandard";

type WeightRole =
  | "physical_net_gold"
  | "workshop_making_equivalent"
  | "shop_profit_equivalent"
  | "selling_equivalent";

/** Deliberately incompatible with MeasuredWeight/ConvertedWeight used by inventory records. */
interface JewelryWeight<R extends WeightRole> {
  readonly role: R;
  readonly yway: ExactRational;
  readonly weightStandard: WeightStandardSnapshot;
}

export type PhysicalNetGoldWeight = JewelryWeight<"physical_net_gold">;
export type WorkshopMakingEquivalentWeight =
  JewelryWeight<"workshop_making_equivalent">;
export type ShopProfitEquivalentWeight =
  JewelryWeight<"shop_profit_equivalent">;
export type SellingEquivalentWeight = JewelryWeight<"selling_equivalent">;

function createWeight<R extends WeightRole>(
  role: R,
  value: ExactWeightInput,
  unit: WeightUnit,
  standard: WeightStandardSnapshot,
): JewelryWeight<R> {
  const weightStandard = captureWeightStandard(standard);
  return Object.freeze({
    role,
    yway: convertWeightValue(value, unit, "yway", weightStandard),
    weightStandard,
  });
}

export function createPhysicalNetGoldWeight(
  value: ExactWeightInput,
  unit: WeightUnit = "yway",
  standard = MY_GOLD_WEIGHT_STANDARD,
): PhysicalNetGoldWeight {
  return createWeight("physical_net_gold", value, unit, standard);
}

/** Input is a quoted Yway equivalent, not a physical measurement. */
export function createWorkshopMakingEquivalentWeight(
  yway: ExactWeightInput,
  standard = MY_GOLD_WEIGHT_STANDARD,
): WorkshopMakingEquivalentWeight {
  return createWeight("workshop_making_equivalent", yway, "yway", standard);
}

export function createShopProfitEquivalentWeight(
  yway: ExactWeightInput,
  standard = MY_GOLD_WEIGHT_STANDARD,
): ShopProfitEquivalentWeight {
  return createWeight("shop_profit_equivalent", yway, "yway", standard);
}

function captureWeight<R extends WeightRole>(
  weight: JewelryWeight<R>,
  role: R,
): JewelryWeight<R> {
  if (weight.role !== role) throw new Error("incorrect_jewelry_weight_role");
  return createWeight(role, weight.yway, "yway", weight.weightStandard);
}

export function captureWorkshopMakingEquivalentWeight(
  weight: WorkshopMakingEquivalentWeight,
): WorkshopMakingEquivalentWeight {
  return captureWeight(weight, "workshop_making_equivalent");
}

/** Only physical weight can cross this inventory boundary, even after an unsafe caller cast. */
export function physicalInventoryYway(
  weight: PhysicalNetGoldWeight,
): ExactRational {
  return captureWeight(weight, "physical_net_gold").yway;
}

export interface JewelryWeightInput {
  readonly itemId: RecordId;
  readonly physicalNetGoldWeight: PhysicalNetGoldWeight;
  readonly workshopMakingEquivalentWeight: WorkshopMakingEquivalentWeight;
  readonly shopProfitEquivalentWeight: ShopProfitEquivalentWeight;
}

export interface JewelryEquivalentWeightSnapshot extends JewelryWeightInput {
  readonly formulaVersion: "JEWELRY-EQUIVALENT-SUM-V1";
  readonly sellingEquivalentWeight: SellingEquivalentWeight;
}

/** Item-specific inputs are copied independently. This computes no customer MMK price or stock movement. */
export function calculateJewelryEquivalentWeights(
  input: JewelryWeightInput,
): JewelryEquivalentWeightSnapshot {
  if (!input.itemId.trim()) throw new Error("missing_jewelry_item_id");
  const physical = captureWeight(
    input.physicalNetGoldWeight,
    "physical_net_gold",
  );
  const workshop = captureWorkshopMakingEquivalentWeight(
    input.workshopMakingEquivalentWeight,
  );
  const profit = captureWeight(
    input.shopProfitEquivalentWeight,
    "shop_profit_equivalent",
  );
  assertSameWeightStandard(physical.weightStandard, workshop.weightStandard);
  assertSameWeightStandard(physical.weightStandard, profit.weightStandard);
  return Object.freeze({
    itemId: input.itemId,
    formulaVersion: "JEWELRY-EQUIVALENT-SUM-V1",
    physicalNetGoldWeight: physical,
    workshopMakingEquivalentWeight: workshop,
    shopProfitEquivalentWeight: profit,
    sellingEquivalentWeight: createWeight(
      "selling_equivalent",
      addExact(addExact(physical.yway, workshop.yway), profit.yway),
      "yway",
      physical.weightStandard,
    ),
  });
}
