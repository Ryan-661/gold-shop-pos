import type {
  BranchId,
  DeviceId,
  RecordId,
  StaffId,
  UtcTimestamp,
} from "../common";

export type PermissionKey =
  | "sale.create"
  | "sale.complete"
  | "sale.void"
  | "goldPurchase.complete"
  | "exchange.complete"
  | "goldRate.update"
  | "pawn.create"
  | "pawn.payment.record"
  | "pawn.extend"
  | "pawn.redeem"
  | "pawn.collateral.release"
  | "inventory.adjust"
  | "record.correct"
  | "reports.financial.view"
  | "users.manage";

export interface PermissionGrant {
  readonly staffId: StaffId;
  readonly branchId: BranchId;
  readonly permission: PermissionKey;
  readonly active: boolean;
}

/** Use only with grants loaded by a trusted service. Missing grants deny access. */
export function hasExplicitPermission(
  grants: readonly PermissionGrant[],
  staffId: StaffId,
  branchId: BranchId,
  permission: PermissionKey,
): boolean {
  return grants.some(
    (grant) =>
      grant.active &&
      grant.staffId === staffId &&
      grant.branchId === branchId &&
      grant.permission === permission,
  );
}

export interface ManagerApprovalRequest {
  readonly id: RecordId;
  readonly action: PermissionKey;
  readonly subjectId: RecordId;
  readonly requestedBy: StaffId;
  readonly branchId: BranchId;
  readonly deviceId: DeviceId;
  readonly reason: string;
  readonly requestedAtUtc: UtcTimestamp;
}
