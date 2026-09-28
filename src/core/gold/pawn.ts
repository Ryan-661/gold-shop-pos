import type {
  BranchId,
  CustomerId,
  LocalBusinessDate,
  RecordId,
  RecordedBy,
  UtcTimestamp,
} from "../common";
import type { MmkDecimal } from "../money/money";
import type { GoldRateSnapshot } from "./rate";
import type { PawnPolicySnapshot } from "../pawn/policy";
import type { PawnFinancialEvent } from "../pawn/ledger";

/** Payment and extension are history events, not contract statuses. */
export type PawnContractStatus = "active" | "overdue" | "redeemed" | "closed";

export type PawnHistoryEvent =
  | PawnFinancialEvent
  | {
      readonly kind: "redemption_recorded";
      readonly id: RecordId;
      readonly settlementPaymentIds: readonly RecordId[];
      readonly recordedBy: RecordedBy;
    }
  | {
      readonly kind: "collateral_released";
      readonly id: RecordId;
      readonly collateralItemIds: readonly RecordId[];
      readonly fromLocationId: RecordId;
      readonly releasedToCustomerId: CustomerId;
      readonly approvalId: RecordId;
      readonly recordedBy: RecordedBy;
    };

export interface PawnContract {
  readonly id: RecordId;
  readonly pawnNumber: string;
  readonly customerId: CustomerId;
  readonly collateralItemIds: readonly RecordId[];
  readonly valuationRate: GoldRateSnapshot;
  readonly estimatedGoldValueMmk: MmkDecimal;
  /** Original principal; outstanding principal is derived from append-only payment events. */
  readonly principalMmk: MmkDecimal;
  /** Separate fees are outside the simple-interest engine and remain unconfirmed. */
  readonly postedChargesMmk: MmkDecimal;
  readonly policySnapshot: PawnPolicySnapshot;
  readonly pawnedAtUtc: UtcTimestamp;
  /** Original contractual due date; extensions retain old/new dates as events. */
  readonly dueDate: LocalBusinessDate;
  readonly branchId: BranchId;
  readonly status: PawnContractStatus;
  readonly recordedBy: RecordedBy;
}

export function summarizePawnHistory(events: readonly PawnHistoryEvent[]): {
  readonly hasPayments: boolean;
  readonly hasExtensions: boolean;
  readonly hasRedemption: boolean;
  readonly hasCustodyRelease: boolean;
} {
  return {
    hasPayments: events.some((event) => event.kind === "payment_recorded"),
    hasExtensions: events.some((event) => event.kind === "extension_recorded"),
    hasRedemption: events.some((event) => event.kind === "redemption_recorded"),
    hasCustodyRelease: events.some(
      (event) => event.kind === "collateral_released",
    ),
  };
}
