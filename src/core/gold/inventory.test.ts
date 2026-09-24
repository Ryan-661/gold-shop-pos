import { describe, expect, it } from "vitest";
import {
  listShopOwnedItems,
  validateCustomerCollateralItem,
  validateShopInventoryItem,
  type CustomerCollateralItem,
  type ShopInventoryItem,
} from "./inventory";

const weights = {
  gross: {
    value: { numerator: "5", denominator: "1" },
    unit: "gram",
    enteredValue: "5",
  },
} as const;

const purity = { gradeId: "grade-1", recordedDefinitionVersion: "draft" };

describe("inventory ownership", () => {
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
