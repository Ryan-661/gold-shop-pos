import type {
  BranchId,
  DeviceId,
  RecordId,
  StaffId,
  UtcTimestamp,
} from "../common";

/** Snapshot refs point to protected append-only storage, not ordinary logs. */
export interface AuditEvent {
  readonly id: RecordId;
  readonly actorId: StaffId;
  readonly action: string;
  readonly entityType: string;
  readonly entityId: RecordId;
  readonly occurredAtUtc: UtcTimestamp;
  readonly branchId: BranchId;
  readonly deviceId: DeviceId;
  readonly reason?: string;
  readonly approvalId?: RecordId;
  readonly beforeSnapshotRef?: RecordId;
  readonly afterSnapshotRef?: RecordId;
}
