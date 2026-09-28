import defaults from "../../config/pawn-policy-defaults.json";
import type { RecordedBy } from "../common";
import { mmkDecimal } from "../money/money";
import { createPawnLedger, type PawnPaymentInput } from "./ledger";
import {
  createPawnPolicy,
  createPawnPolicySnapshot,
  type PawnPolicyConfiguration,
  type PawnPolicySnapshot,
} from "./policy";

export function actor(businessDate = "2026-09-23"): RecordedBy {
  return {
    actorId: "staff-1",
    deviceId: "device-1",
    branchId: "branch-1",
    occurredAtUtc: `${businessDate}T08:00:00Z`,
    businessDate,
    timeZone: "Asia/Yangon",
  };
}

export function policy(overrides: Partial<PawnPolicyConfiguration> = {}) {
  return createPawnPolicy({
    ...defaults,
    id: "pawn-default",
    name: "Development fixture",
    version: "1",
    active: true,
    effectiveDate: "2026-09-23",
    ...overrides,
  });
}

export function snapshot(
  overrides: Partial<PawnPolicyConfiguration> = {},
): PawnPolicySnapshot {
  return createPawnPolicySnapshot(policy(overrides), actor());
}

export function ledger(
  policySnapshot = snapshot(),
  principal = "4000000",
  dueDate = "2027-03-23",
) {
  return createPawnLedger({
    id: "pawn-1",
    branchId: "branch-1",
    principalMmk: mmkDecimal(principal),
    dueDate,
    policySnapshot,
  });
}

export function payment(
  id: string,
  amount: string,
  months = 6,
  date = "2027-03-28",
): PawnPaymentInput {
  return {
    id,
    amountMmk: mmkDecimal(amount),
    applicableMonthsInPeriod: months,
    recordedBy: actor(date),
    paymentLines: [
      {
        id: `${id}-cash`,
        method: { kind: "cash" },
        direction: "in",
        amountMmk: mmkDecimal(amount),
      },
    ],
  };
}
