import type { BranchId, RecordId, StaffId, UtcTimestamp } from "../common";
import type { PhotoReference } from "../media";
import type { MmkDecimal } from "../money/money";

/** Category codes are shop configuration, not a fixed accounting chart. */
export interface ExpenseRecord {
  readonly id: RecordId;
  readonly categoryCode: string;
  readonly amountMmk: MmkDecimal;
  readonly description: string;
  readonly occurredAtUtc: UtcTimestamp;
  readonly branchId: BranchId;
  readonly recordedBy: StaffId;
  readonly attachments: readonly PhotoReference[];
  readonly approvalStatus: "pending" | "approved" | "rejected";
  readonly approvalId?: RecordId;
}
