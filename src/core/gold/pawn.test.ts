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
    });
    expect(summarizePawnHistory([])).toEqual({
      hasPayments: false,
      hasExtensions: false,
    });
  });
});
