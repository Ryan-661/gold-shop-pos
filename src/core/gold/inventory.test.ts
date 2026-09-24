import { describe, expect, it } from "vitest";
import {
  listShopOwnedItems,
  type CustomerCollateralItem,
  type ShopInventoryItem,
} from "./inventory";

const weights = {
  gross: { value: { numerator: "5", denominator: "1" }, unit: "gram" },
} as const;

const purity = { gradeId: "grade-1", recordedDefinitionVersion: "draft" };

describe("inventory ownership", () => {
  it("excludes customer pawn collateral from shop-owned stock", () => {
    const shopItem: ShopInventoryItem = {
      ownership: "shop",
      id: "item-1",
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
  });
});
