import type { BranchId, RecordId, UtcTimestamp } from "../common";
import type { MmkDecimal } from "../money/money";
import type { MeasuredWeight } from "../gold/weight";

export interface WorkshopProfile {
  readonly id: RecordId;
  readonly branchId: BranchId;
  readonly name: string;
  readonly phone?: string;
  readonly address?: string;
  readonly notes?: string;
}

export type WorkshopJobStatus =
  "sent" | "in_progress" | "returned" | "cancelled";

export interface WorkshopJob {
  readonly id: RecordId;
  readonly workshopId: RecordId;
  readonly branchId: BranchId;
  readonly itemIds: readonly RecordId[];
  readonly weightSent?: MeasuredWeight;
  readonly weightExpectedBack?: MeasuredWeight;
  readonly weightReturned?: MeasuredWeight;
  readonly makingFeeMmk?: MmkDecimal;
  readonly sentAtUtc: UtcTimestamp;
  readonly expectedReturnAtUtc?: UtcTimestamp;
  readonly returnedAtUtc?: UtcTimestamp;
  readonly status: WorkshopJobStatus;
  readonly notes?: string;
}
