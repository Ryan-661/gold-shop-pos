import type { BranchId, CustomerId, RecordId, UtcTimestamp } from "../common";
import type { PhotoReference } from "../media";
import type { MeasuredWeight } from "../gold/weight";
import type { MmkDecimal } from "../money/money";

export type RepairStatus =
  | "received"
  | "sent_to_goldsmith"
  | "in_progress"
  | "ready"
  | "collected"
  | "cancelled";

export interface RepairJob {
  readonly id: RecordId;
  readonly branchId: BranchId;
  readonly customerId: CustomerId;
  readonly itemDescription: string;
  readonly photos: readonly PhotoReference[];
  readonly weightBefore?: MeasuredWeight;
  readonly weightAfter?: MeasuredWeight;
  readonly issueDescription: string;
  readonly requestedWork: string;
  readonly workshopId?: RecordId;
  readonly depositMmk?: MmkDecimal;
  readonly estimatedCostMmk?: MmkDecimal;
  readonly finalCostMmk?: MmkDecimal;
  readonly receivedAtUtc: UtcTimestamp;
  readonly expectedCompletionAtUtc?: UtcTimestamp;
  readonly completedAtUtc?: UtcTimestamp;
  readonly status: RepairStatus;
  readonly notes?: string;
}
