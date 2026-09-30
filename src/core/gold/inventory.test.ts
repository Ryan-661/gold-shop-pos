import { describe, expect, it } from "vitest";
import {
  listShopOwnedItems,
  validateCustomerCollateralItem,
  validateShopInventoryItem,
  type CustomerCollateralItem,
  type ShopInventoryItem,
} from "./inventory";
import {
  calculateJewelryEquivalentWeights,
  createPhysicalNetGoldWeight,
  createShopProfitEquivalentWeight,
  createWorkshopMakingEquivalentWeight,
} from "./jewelryWeight";
import type { ItemWeightMeasurements } from "./weight";

const weights = {
  gross: {
    value: { numerator: "5", denominator: "1" },
    unit: "gram",
    enteredValue: "5",
  },
} as const;

const purity = { gradeId: "grade-1", recordedDefinitionVersion: "draft" };

describe("inventory ownership", () => {
  it("rejects pricing equivalents in all inventory measurement slots even after unsafe casts", () => {
    const pricing = calculateJewelryEquivalentWeights({
      itemId: "item-1",
      physicalNetGoldWeight: createPhysicalNetGoldWeight("11"),
      workshopMakingEquivalentWeight: createWorkshopMakingEquivalentWeight("3"),
      shopProfitEquivalentWeight: createShopProfitEquivalentWeight("1"),
    });
    const item: ShopInventoryItem = {
      ownership: "shop",
      id: "item-1",
      itemCode: "TEST-001",
      category: "ring",
      purity,
      weights,
      storageLocationId: "case-1",
      status: "in_stock",
      photos: [],
      branchId: "branch-1",
      createdAtUtc: "2026-09-25T00:00:00Z",
      updatedAtUtc: "2026-09-25T00:00:00Z",
    };
    const collateral: CustomerCollateralItem = {
      ownership: "customer",
      id: "collateral-1",
      pawnContractId: "pawn-1",
      description: "ring",
      purity,
      weights,
      storageLocationId: "vault-1",
      photos: [],
      branchId: "branch-1",
    };
    for (const equivalent of [
      pricing.workshopMakingEquivalentWeight,
      pricing.shopProfitEquivalentWeight,
      pricing.sellingEquivalentWeight,
    ]) {
      for (const slot of ["gross", "stone", "otherMaterial", "netGold"]) {
        const invalid = {
          ...weights,
          [slot]: equivalent,
        } as unknown as ItemWeightMeasurements;
        expect(() =>
          validateShopInventoryItem({ ...item, weights: invalid }),
        ).toThrow("pricing_equivalent_is_not_inventory_weight");
        expect(() =>
          validateCustomerCollateralItem({ ...collateral, weights: invalid }),
        ).toThrow("pricing_equivalent_is_not_inventory_weight");
      }
    }
  });
  it("excludes customer pawn collateral from shop-owned stock", () => {
    const shopItem: ShopInventoryItem = {
      ownership: "shop",
      id: "item-1",
      itemCode: "TEST-001",
      category: "ring",
      purity,
      weights,
      storageLocationId: "case-1",
      status: "in_stock",
      photos: [],
      branchId: "branch-1",
      createdAtUtc: "2026-09-25T00:00:00Z",
      updatedAtUtc: "2026-09-25T00:00:00Z",
    };
    const collateral: CustomerCollateralItem = {
      ownership: "customer",
      id: "collateral-1",
      pawnContractId: "pawn-1",
      description: "ring",
      purity,
      weights,
      storageLocationId: "vault-1",
      photos: [],
      branchId: "branch-1",
    };

    expect(
      listShopOwnedItems([shopItem, collateral]).map((item) => item.id),
    ).toEqual(["item-1"]);
    expect(() => validateShopInventoryItem(shopItem)).not.toThrow();
    expect(() => validateCustomerCollateralItem(collateral)).not.toThrow();
    expect(() =>
      validateShopInventoryItem({ ...shopItem, itemCode: " " }),
    ).toThrow("invalid_shop_inventory_item");
    expect(() =>
      validateCustomerCollateralItem({
        ...collateral,
        weights: {
          gross: {
            ...collateral.weights.gross,
            value: { numerator: "0", denominator: "1" },
          },
        },
      }),
    ).toThrow("invalid_gross_weight");
  });
});
