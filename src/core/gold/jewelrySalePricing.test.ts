import { describe, expect, it } from "vitest";
import { exactDecimal, exactRational } from "../common";
import {
  calculateJewelryEquivalentWeights,
  createPhysicalNetGoldWeight,
  createShopProfitEquivalentWeight,
  createWorkshopMakingEquivalentWeight,
  physicalInventoryYway,
  type JewelryWeightInput,
} from "./jewelryWeight";
import { calculateJewelryGoldBasedPrice } from "./jewelrySalePricing";
import { capturePurposeRateSnapshot } from "./purposeRate";
import {
  fixtureGrade,
  fixturePurposeRate,
  fixtureTime,
} from "./purityRate.test-support";
import { createPurityPurposeRateMatrix } from "./rateMatrix";
import { traditionalToTotalYway } from "./weightConversion";

function ring(workshop = "3", profit = "1"): JewelryWeightInput {
  return {
    itemId: "ring-1",
    physicalNetGoldWeight: createPhysicalNetGoldWeight(
      traditionalToTotalYway({ kyattha: "0", pae: "1", yway: "3" }),
    ),
    workshopMakingEquivalentWeight:
      createWorkshopMakingEquivalentWeight(workshop),
    shopProfitEquivalentWeight: createShopProfitEquivalentWeight(profit),
  };
}

function sellQuote(purityId: "15-pae" | "16-pae", amount: string) {
  return capturePurposeRateSnapshot(
    {
      ...fixturePurposeRate("SHOP_SELL", amount),
      id: `${purityId}-sell`,
      purity: fixtureGrade(purityId),
    },
    fixtureTime,
  );
}

describe("jewelry gold-based selling price", () => {
  it("retains general quarter-Yway profit arithmetic outside the manual preview policy", () => {
    const result = calculateJewelryGoldBasedPrice({
      branchId: "branch-1",
      itemPurity: fixtureGrade("15-pae"),
      itemWeights: {
        ...ring("0.5", "0.25"),
        physicalNetGoldWeight: createPhysicalNetGoldWeight("136"),
      },
      rateMatrix: createPurityPurposeRateMatrix([sellQuote("15-pae", "128")]),
    });
    expect(result.itemWeights.sellingEquivalentWeight.yway).toEqual(
      exactRational("547", "4"),
    );
    expect(result.goldBasedPriceMmk).toEqual(exactRational("547", "4"));
  });
  it("uses the independent 15-Pae SHOP_SELL quote for 11 + 3 + 1 Yway and leaves inventory at 11", () => {
    const price = calculateJewelryGoldBasedPrice({
      branchId: "branch-1",
      itemPurity: fixtureGrade("15-pae"),
      itemWeights: ring(),
      rateMatrix: createPurityPurposeRateMatrix([
        sellQuote("15-pae", "7900123"),
        sellQuote("16-pae", "8100000"),
        fixturePurposeRate("REFERENCE", "10000000"),
        fixturePurposeRate("SHOP_BUY", "6000000"),
      ]),
    });
    expect(price).toMatchObject({
      kind: "calculation_preview",
      formulaVersion: "JEWELRY-GOLD-BASED-PRICE-V1",
      itemWeights: {
        physicalNetGoldWeight: { yway: exactDecimal("11") },
        workshopMakingEquivalentWeight: { yway: exactDecimal("3") },
        shopProfitEquivalentWeight: { yway: exactDecimal("1") },
        sellingEquivalentWeight: { yway: exactDecimal("15") },
      },
      shopSellRate: {
        rateType: "SHOP_SELL",
        mmkPerKyattha: exactDecimal("7900123"),
        purity: { id: "15-pae" },
      },
    });
    expect(price.goldBasedPriceMmk).toEqual(exactRational("118501845", "128"));
    expect(
      physicalInventoryYway(price.itemWeights.physicalNetGoldWeight),
    ).toEqual(exactDecimal("11"));
    expect(price).not.toHaveProperty("checkoutTotalMmk");
    expect(price).not.toHaveProperty("roundedMmk");
  });

  it("supports a separate 16-Pae sale without using the 15-Pae price", () => {
    const price = calculateJewelryGoldBasedPrice({
      branchId: "branch-1",
      itemPurity: fixtureGrade("16-pae"),
      itemWeights: ring(),
      rateMatrix: createPurityPurposeRateMatrix([
        sellQuote("15-pae", "7900123"),
        sellQuote("16-pae", "8000000"),
      ]),
    });
    expect(price.shopSellRate.purity.id).toBe("16-pae");
    expect(price.goldBasedPriceMmk).toEqual(exactDecimal("937500"));
  });

  it("retains fractional MMK and large exact values without a rounding rule", () => {
    const fractional = calculateJewelryGoldBasedPrice({
      branchId: "branch-1",
      itemPurity: fixtureGrade("15-pae"),
      itemWeights: {
        ...ring("0", "0"),
        physicalNetGoldWeight: createPhysicalNetGoldWeight(
          exactRational("1", "3"),
        ),
        workshopMakingEquivalentWeight: createWorkshopMakingEquivalentWeight(
          exactRational("1", "6"),
        ),
      },
      rateMatrix: createPurityPurposeRateMatrix([sellQuote("15-pae", "100")]),
    });
    expect(fractional.itemWeights.sellingEquivalentWeight.yway).toEqual(
      exactRational("1", "2"),
    );
    expect(fractional.goldBasedPriceMmk).toEqual(exactRational("25", "64"));
    const large = calculateJewelryGoldBasedPrice({
      branchId: "branch-1",
      itemPurity: fixtureGrade("16-pae"),
      itemWeights: {
        ...ring("0", "0"),
        physicalNetGoldWeight: createPhysicalNetGoldWeight("9007199254740993"),
      },
      rateMatrix: createPurityPurposeRateMatrix([sellQuote("16-pae", "128")]),
    });
    expect(large.goldBasedPriceMmk).toEqual(exactDecimal("9007199254740993"));
  });

  it("recalculates a supplied breakdown so forged selling weight cannot inflate the price", () => {
    const forged = {
      ...calculateJewelryEquivalentWeights(ring()),
      sellingEquivalentWeight: {
        ...calculateJewelryEquivalentWeights(ring()).sellingEquivalentWeight,
        yway: exactDecimal("999"),
      },
    };
    const result = calculateJewelryGoldBasedPrice({
      branchId: "branch-1",
      itemPurity: fixtureGrade("15-pae"),
      itemWeights: forged,
      rateMatrix: createPurityPurposeRateMatrix([sellQuote("15-pae", "128")]),
    });
    expect(result.itemWeights.sellingEquivalentWeight.yway).toEqual(
      exactDecimal("15"),
    );
    expect(result.goldBasedPriceMmk).toEqual(exactDecimal("15"));
  });

  it("rejects absent matching sell quotes, mismatched standards and negative equivalents", () => {
    const base = {
      branchId: "branch-1",
      itemPurity: fixtureGrade("15-pae"),
      itemWeights: ring(),
      rateMatrix: createPurityPurposeRateMatrix([
        sellQuote("16-pae", "8000000"),
        fixturePurposeRate("SHOP_BUY", "7000000"),
      ]),
    };
    expect(() => calculateJewelryGoldBasedPrice(base)).toThrow(
      "rate_matrix_entry_unavailable",
    );
    expect(() =>
      calculateJewelryGoldBasedPrice({
        ...base,
        rateMatrix: createPurityPurposeRateMatrix([
          {
            ...sellQuote("15-pae", "7900123"),
            weightStandard: {
              ...sellQuote("15-pae", "7900123").weightStandard,
              ywayPerPae: "9",
            },
          },
        ]),
      }),
    ).toThrow("weight_standard_mismatch");
    expect(() =>
      calculateJewelryGoldBasedPrice({
        ...base,
        itemWeights: {
          ...ring(),
          shopProfitEquivalentWeight: {
            ...ring().shopProfitEquivalentWeight,
            yway: exactDecimal("-1"),
          },
        },
      }),
    ).toThrow("negative_weight");
  });

  it("freezes selected rate, purity, weights and exact output against later edits", () => {
    const original = sellQuote("15-pae", "7900123");
    const current = {
      ...original,
      mmkPerKyattha: { numerator: "7900123", denominator: "1" },
    };
    const item = ring();
    const physical = {
      ...item.physicalNetGoldWeight,
      yway: { numerator: "11", denominator: "1" },
    };
    const price = calculateJewelryGoldBasedPrice({
      branchId: "branch-1",
      itemPurity: fixtureGrade("15-pae"),
      itemWeights: { ...item, physicalNetGoldWeight: physical },
      rateMatrix: createPurityPurposeRateMatrix([current]),
    });
    current.mmkPerKyattha.numerator = "9000000";
    current.version = "2";
    physical.yway.numerator = "100";
    expect(price.goldBasedPriceMmk).toEqual(exactRational("118501845", "128"));
    expect(
      physicalInventoryYway(price.itemWeights.physicalNetGoldWeight),
    ).toEqual(exactDecimal("11"));
    expect(price.shopSellRate.mmkPerKyattha).toEqual(exactDecimal("7900123"));
    expect(price.shopSellRate.version).toBe("1");
    for (const value of [
      price,
      price.itemPurity,
      price.shopSellRate,
      price.shopSellRate.mmkPerKyattha,
      price.itemWeights,
      price.itemWeights.physicalNetGoldWeight,
      price.itemWeights.sellingEquivalentWeight.yway,
      price.goldBasedPriceMmk,
    ]) {
      expect(Object.isFrozen(value)).toBe(true);
    }
  });
});
