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

/** Payment and extension are history events, not contract statuses. */
export type PawnContractStatus = "active" | "overdue" | "redeemed" | "closed";

export type PawnHistoryEvent =
  | {
      readonly kind: "payment_recorded";
      readonly id: RecordId;
      readonly amountMmk: MmkDecimal;
      readonly recordedBy: RecordedBy;
    }
  | {
      readonly kind: "extension_recorded";
      readonly id: RecordId;
      readonly oldDueDate: LocalBusinessDate;
      readonly newDueDate: LocalBusinessDate;
      readonly approvalId: RecordId;
      readonly recordedBy: RecordedBy;
    }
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
  readonly principalMmk: MmkDecimal;
  /** Recorded charges only; no accrual or allocation formula exists yet. */
  readonly postedChargesMmk: MmkDecimal;
  readonly chargePolicyId: RecordId;
  readonly chargePolicyVersion: string;
  readonly pawnedAtUtc: UtcTimestamp;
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
