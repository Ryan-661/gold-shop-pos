import { describe, expect, it } from "vitest";
import { summarizePawnHistory, type PawnHistoryEvent } from "./pawn";
import { mmkDecimal } from "../money/money";

const recordedBy = {
  actorId: "staff-1",
  deviceId: "device-1",
  branchId: "branch-1",
  occurredAtUtc: "2026-09-25T00:00:00Z",
  businessDate: "2026-09-25",
  timeZone: "Asia/Yangon",
};

describe("pawn history", () => {
  it("describes payments and extensions without creating a false contract status", () => {
    const events: PawnHistoryEvent[] = [
      {
        kind: "payment_recorded",
        id: "payment-1",
        amountMmk: mmkDecimal("1000"),
        recordedBy,
      },
      {
        kind: "extension_recorded",
        id: "extension-1",
        oldDueDate: "2026-10-25",
        newDueDate: "2026-11-25",
        approvalId: "approval-1",
        recordedBy,
      },
    ];

    expect(summarizePawnHistory(events)).toEqual({
      hasPayments: true,
      hasExtensions: true,
      hasRedemption: false,
      hasCustodyRelease: false,
    });
    expect(summarizePawnHistory([])).toEqual({
      hasPayments: false,
      hasExtensions: false,
      hasRedemption: false,
      hasCustodyRelease: false,
    });
  });

  it("keeps redemption and physical release as separate history facts", () => {
    const events: PawnHistoryEvent[] = [
      {
        kind: "redemption_recorded",
        id: "redemption-1",
        settlementPaymentIds: ["payment-1"],
        recordedBy,
      },
      {
        kind: "collateral_released",
        id: "release-1",
        collateralItemIds: ["collateral-1"],
        fromLocationId: "vault-1",
        releasedToCustomerId: "customer-1",
        approvalId: "approval-1",
        recordedBy,
      },
    ];
    expect(summarizePawnHistory(events)).toMatchObject({
      hasRedemption: true,
      hasCustodyRelease: true,
    });
  });
});
