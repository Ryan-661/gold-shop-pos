import type { BranchId, RecordId, StaffId, UtcTimestamp } from "../common";
import type { MmkDecimal, SignedMmkDecimal } from "../money/money";

/** Expected cash and discrepancies are recorded facts until accounting rules are approved. */
export interface CashSession {
  readonly id: RecordId;
  readonly cashierId: StaffId;
  readonly branchId: BranchId;
  readonly openedAtUtc: UtcTimestamp;
  readonly closedAtUtc?: UtcTimestamp;
  readonly openingCashMmk: MmkDecimal;
  readonly expectedCashMmk?: MmkDecimal;
  readonly actualCashMmk?: MmkDecimal;
  readonly signedDiscrepancyMmk?: SignedMmkDecimal;
  readonly notes?: string;
  readonly approvalId?: RecordId;
}
