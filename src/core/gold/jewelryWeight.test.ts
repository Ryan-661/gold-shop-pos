import { describe, expect, expectTypeOf, it } from "vitest";
import { exactDecimal, exactRational } from "../common";
import {
  calculateJewelryEquivalentWeights,
  createPhysicalNetGoldWeight,
  createShopProfitEquivalentWeight,
  createWorkshopMakingEquivalentWeight,
  physicalInventoryYway,
  type PhysicalNetGoldWeight,
  type WorkshopMakingEquivalentWeight,
  type ShopProfitEquivalentWeight,
  type SellingEquivalentWeight,
} from "./jewelryWeight";
import {
  totalYwayToTraditional,
  traditionalToTotalYway,
} from "./weightConversion";
import { MY_GOLD_WEIGHT_STANDARD } from "./weightStandard";
import type { ConvertedWeight, MeasuredWeight } from "./weight";

function ring(workshop = "3", profit = "1", itemId = "ring-1") {
  return calculateJewelryEquivalentWeights({
    itemId,
    physicalNetGoldWeight: createPhysicalNetGoldWeight(
      traditionalToTotalYway({ kyattha: "0", pae: "1", yway: "3" }),
    ),
    workshopMakingEquivalentWeight:
      createWorkshopMakingEquivalentWeight(workshop),
    shopProfitEquivalentWeight: createShopProfitEquivalentWeight(profit),
  });
}

describe("jewelry equivalent weights", () => {
  it("adds 11 physical + 3 workshop + 1 profit to 15 equivalent Yway while inventory stays 11", () => {
    const item = ring();
    expect(item.physicalNetGoldWeight.yway).toEqual(exactDecimal("11"));
    expect(item.workshopMakingEquivalentWeight.yway).toEqual(exactDecimal("3"));
    expect(item.shopProfitEquivalentWeight.yway).toEqual(exactDecimal("1"));
    expect(item.sellingEquivalentWeight.yway).toEqual(exactDecimal("15"));
    expect(physicalInventoryYway(item.physicalNetGoldWeight)).toEqual(
      exactDecimal("11"),
    );
    expect(
      totalYwayToTraditional(
        item.sellingEquivalentWeight.yway,
        item.sellingEquivalentWeight.weightStandard,
      ),
    ).toMatchObject({
      whole: { kyattha: "0", pae: "1", yway: "7" },
      remainderYway: exactDecimal("0"),
    });
  });

  it.each([
    ["0", "1", "12"],
    ["3", "0", "14"],
    ["0", "0", "11"],
    ["5", "2", "18"],
  ])(
    "supports item-specific workshop %s and profit %s",
    (workshop, profit, expected) => {
      const item = ring(workshop, profit, `item-${workshop}-${profit}`);
      expect(item.sellingEquivalentWeight.yway).toEqual(exactDecimal(expected));
      expect(physicalInventoryYway(item.physicalNetGoldWeight)).toEqual(
        exactDecimal("11"),
      );
      expect(ring().sellingEquivalentWeight.yway).toEqual(exactDecimal("15"));
    },
  );

  it("keeps physical and pricing roles incompatible at compile time and runtime", () => {
    expectTypeOf<WorkshopMakingEquivalentWeight>().not.toExtend<PhysicalNetGoldWeight>();
    expectTypeOf<ShopProfitEquivalentWeight>().not.toExtend<PhysicalNetGoldWeight>();
    expectTypeOf<SellingEquivalentWeight>().not.toExtend<PhysicalNetGoldWeight>();
    expectTypeOf<SellingEquivalentWeight>().not.toExtend<MeasuredWeight>();
    expectTypeOf<SellingEquivalentWeight>().not.toExtend<ConvertedWeight>();
    const item = ring();
    for (const equivalent of [
      item.workshopMakingEquivalentWeight,
      item.shopProfitEquivalentWeight,
      item.sellingEquivalentWeight,
    ]) {
      const cast = equivalent as unknown as PhysicalNetGoldWeight;
      expect(() => physicalInventoryYway(cast)).toThrow(
        "incorrect_jewelry_weight_role",
      );
      expect(() =>
        calculateJewelryEquivalentWeights({
          ...item,
          physicalNetGoldWeight: cast,
        }),
      ).toThrow("incorrect_jewelry_weight_role");
      expect(() =>
        createPhysicalNetGoldWeight(equivalent as unknown as string),
      ).toThrow("invalid_exact_weight_input");
    }
  });

  it("rejects negative physical, workshop and profit weights including caller-forged records", () => {
    for (const create of [
      createPhysicalNetGoldWeight,
      createWorkshopMakingEquivalentWeight,
      createShopProfitEquivalentWeight,
    ]) {
      expect(() => create("-1")).toThrow("negative_weight");
      expect(() => create(3 as unknown as string)).toThrow(
        "invalid_exact_weight_input",
      );
    }
    expect(() =>
      calculateJewelryEquivalentWeights({
        ...ring(),
        shopProfitEquivalentWeight: {
          ...ring().shopProfitEquivalentWeight,
          yway: exactDecimal("-1"),
        },
      }),
    ).toThrow("negative_weight");
  });

  it("retains exact fractions, gram conversions and values beyond safe JS integers", () => {
    expect(createPhysicalNetGoldWeight("1.4033013671875", "gram").yway).toEqual(
      exactDecimal("11"),
    );
    const item = calculateJewelryEquivalentWeights({
      ...ring(),
      physicalNetGoldWeight: createPhysicalNetGoldWeight("9007199254740993"),
      workshopMakingEquivalentWeight: createWorkshopMakingEquivalentWeight(
        exactRational("1", "3"),
      ),
      shopProfitEquivalentWeight: createShopProfitEquivalentWeight(
        exactRational("1", "6"),
      ),
    });
    expect(item.sellingEquivalentWeight.yway).toEqual(
      exactRational("18014398509481987", "2"),
    );
  });

  it("rejects mismatched standard identity, version or factors", () => {
    for (const standard of [
      { ...MY_GOLD_WEIGHT_STANDARD, id: "another-standard" },
      { ...MY_GOLD_WEIGHT_STANDARD, version: "2" },
      { ...MY_GOLD_WEIGHT_STANDARD, ywayPerPae: "9" },
      { ...MY_GOLD_WEIGHT_STANDARD, gramsPerKyattha: exactDecimal("16") },
      { ...MY_GOLD_WEIGHT_STANDARD, paePerHalfPae: exactRational("1", "3") },
    ]) {
      expect(() =>
        calculateJewelryEquivalentWeights({
          ...ring(),
          workshopMakingEquivalentWeight: createWorkshopMakingEquivalentWeight(
            "3",
            standard,
          ),
        }),
      ).toThrow("weight_standard_mismatch");
    }
  });

  it("copies and freezes item inputs so later editing cannot change the breakdown", () => {
    const workshop = {
      ...ring().workshopMakingEquivalentWeight,
      yway: { numerator: "3", denominator: "1" },
    };
    const item = calculateJewelryEquivalentWeights({
      ...ring(),
      workshopMakingEquivalentWeight: workshop,
    });
    workshop.yway.numerator = "9";
    expect(item.workshopMakingEquivalentWeight.yway).toEqual(exactDecimal("3"));
    expect(item.sellingEquivalentWeight.yway).toEqual(exactDecimal("15"));
    for (const value of [
      item,
      item.physicalNetGoldWeight,
      item.workshopMakingEquivalentWeight,
      item.shopProfitEquivalentWeight,
      item.sellingEquivalentWeight,
      item.sellingEquivalentWeight.yway,
      item.sellingEquivalentWeight.weightStandard,
    ]) {
      expect(Object.isFrozen(value)).toBe(true);
    }
  });
});
