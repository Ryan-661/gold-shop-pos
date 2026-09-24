import type { BranchId, CustomerId, RecordId } from "../core/common";
import type {
  CustomerCollateralItem,
  ShopInventoryItem,
} from "../core/gold/inventory";
import type { GoldMovement } from "../core/gold/movement";
import type { GoldRateQuote } from "../core/gold/rate";
import type { CustomerProfile } from "../core/people/customer";
import type { SupplierProfile } from "../core/people/supplier";
import type { ScannableCode } from "../core/codes";

/** Query ports only. All writes belong to an authenticated atomic command service. */
export interface InventoryQueryRepository {
  findShopItem(
    id: RecordId,
    branchId: BranchId,
  ): Promise<ShopInventoryItem | null>;
  findCollateral(
    id: RecordId,
    branchId: BranchId,
  ): Promise<CustomerCollateralItem | null>;
  listShopItems(branchId: BranchId): Promise<readonly ShopInventoryItem[]>;
  listMovements(
    itemId: RecordId,
    branchId: BranchId,
  ): Promise<readonly GoldMovement[]>;
}

export interface GoldRateQueryRepository {
  findById(id: RecordId, branchId: BranchId): Promise<GoldRateQuote | null>;
  listHistory(
    branchId: BranchId,
    purityGradeId: RecordId,
  ): Promise<readonly GoldRateQuote[]>;
}

export interface CustomerQueryRepository {
  findById(id: CustomerId, branchId: BranchId): Promise<CustomerProfile | null>;
  search(
    query: string,
    branchId: BranchId,
  ): Promise<readonly CustomerProfile[]>;
}

export interface SupplierQueryRepository {
  findById(id: RecordId, branchId: BranchId): Promise<SupplierProfile | null>;
  search(
    query: string,
    branchId: BranchId,
  ): Promise<readonly SupplierProfile[]>;
}

export interface CodeQueryRepository {
  findByValue(value: string, branchId: BranchId): Promise<ScannableCode | null>;
}
