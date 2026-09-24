import { describe, expect, it } from "vitest";
import { validateGoldMovement, type GoldMovement } from "./movement";

const recordedBy = {
  actorId: "staff-1",
  deviceId: "device-1",
  branchId: "branch-1",
  occurredAtUtc: "2026-09-25T00:00:00Z",
  businessDate: "2026-09-25",
  timeZone: "Asia/Yangon",
};

describe("gold movement ownership", () => {
  it("accepts pawn intake only as customer-owned collateral", () => {
    const movement: GoldMovement = {
      id: "move-1",
      itemId: "collateral-1",
      ownership: "customer",
      type: "pawn_intake",
      toLocationId: "vault-1",
      relatedTransactionId: "pawn-1",
      recordedBy,
    };
    expect(() => validateGoldMovement(movement)).not.toThrow();
    const untrusted = {
      ...movement,
      ownership: "shop",
    } as unknown as GoldMovement;
    expect(() => validateGoldMovement(untrusted)).toThrow(
      "invalid_shop_movement_type",
    );
  });

  it("requires an adjustment reason before any ledger entry could be saved", () => {
    const movement: GoldMovement = {
      id: "move-2",
      itemId: "item-1",
      ownership: "shop",
      type: "manual_adjustment",
      toLocationId: "case-1",
      relatedTransactionId: "adjustment-1",
      recordedBy,
    };
    expect(() => validateGoldMovement(movement)).toThrow(
      "movement_reason_required",
    );
  });

  it("requires an explicit destination branch for transfer records", () => {
    const movement: GoldMovement = {
      id: "move-3",
      itemId: "item-1",
      ownership: "shop",
      type: "branch_transfer",
      fromLocationId: "case-1",
      relatedTransactionId: "transfer-1",
      recordedBy,
    };
    expect(() => validateGoldMovement(movement)).toThrow(
      "movement_destination_branch_required",
    );
  });
});
