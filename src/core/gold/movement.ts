import {
  validateRecordedBy,
  type BranchId,
  type RecordId,
  type RecordedBy,
} from "../common";

export type ShopMovementType =
  | "purchase"
  | "sale"
  | "buyback_intake"
  | "exchange_intake"
  | "exchange_output"
  | "repair_out"
  | "repair_in"
  | "goldsmith_out"
  | "goldsmith_return"
  | "branch_transfer"
  | "manual_adjustment";

export type CollateralMovementType = "pawn_intake" | "pawn_release";

interface MovementBase {
  readonly id: RecordId;
  readonly itemId: RecordId;
  readonly fromLocationId?: RecordId;
  readonly toLocationId?: RecordId;
  readonly toBranchId?: BranchId;
  readonly relatedTransactionId: RecordId;
  readonly reason?: string;
  readonly recordedBy: RecordedBy;
  readonly approvalId?: RecordId;
}

export type GoldMovement =
  | (MovementBase & {
      readonly ownership: "shop";
      readonly type: ShopMovementType;
    })
  | (MovementBase & {
      readonly ownership: "customer";
      readonly type: CollateralMovementType;
    });

const shopTypes = new Set<ShopMovementType>([
  "purchase",
  "sale",
  "buyback_intake",
  "exchange_intake",
  "exchange_output",
  "repair_out",
  "repair_in",
  "goldsmith_out",
  "goldsmith_return",
  "branch_transfer",
  "manual_adjustment",
]);
const collateralTypes = new Set<CollateralMovementType>([
  "pawn_intake",
  "pawn_release",
]);

/** Checks untrusted records at a boundary; permission approval is a separate service decision. */
export function validateGoldMovement(movement: GoldMovement): void {
  if (
    !movement.id.trim() ||
    !movement.itemId.trim() ||
    !movement.relatedTransactionId.trim() ||
    (!movement.fromLocationId && !movement.toLocationId)
  ) {
    throw new Error("invalid_gold_movement");
  }
  validateRecordedBy(movement.recordedBy);
  if (movement.ownership === "shop") {
    if (!shopTypes.has(movement.type))
      throw new Error("invalid_shop_movement_type");
    if (movement.type === "manual_adjustment" && !movement.reason?.trim()) {
      throw new Error("movement_reason_required");
    }
    if (movement.type === "branch_transfer" && !movement.toBranchId?.trim()) {
      throw new Error("movement_destination_branch_required");
    }
  } else if (
    movement.ownership !== "customer" ||
    !collateralTypes.has(movement.type)
  ) {
    throw new Error("invalid_collateral_movement_type");
  }
}
