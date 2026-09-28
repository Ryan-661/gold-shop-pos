import { describe, expect, it } from "vitest";
import { summarizePawnHistory, type PawnHistoryEvent } from "./pawn";
import {
  actor,
  ledger,
  payment,
  snapshot,
} from "../pawn/fixtures.test-support";
import { appendPawnExtension, appendPawnPayment } from "../pawn/ledger";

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
    const paid = appendPawnPayment(ledger(), payment("payment-1", "480000"));
    const { events } = appendPawnExtension(paid, {
      id: "extension-1",
      paymentId: "payment-1",
      newPolicySnapshot: snapshot(),
      approvalId: "approval-1",
      reason: "Customer request",
      recordedBy: actor("2027-03-28"),
    });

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
