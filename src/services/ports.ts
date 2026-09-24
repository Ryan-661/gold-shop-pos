import type {
  BranchId,
  DeviceId,
  RecordId,
  StaffId,
  UtcTimestamp,
} from "../core/common";
import type { MmkDecimal } from "../core/money/money";
import type { CompletedGoldPurchase } from "../core/gold/buyback";
import type { CompletedExchange } from "../core/gold/exchange";
import type { CompletedSale } from "../core/gold/sale";
import type { PawnContract } from "../core/gold/pawn";
import type { GoldMovement } from "../core/gold/movement";
import type { AuditEvent } from "../core/security/audit";
import type { PermissionKey } from "../core/security/authorization";

export interface AuthenticatedContext {
  readonly staffId: StaffId;
  readonly sessionId: RecordId;
  readonly deviceId: DeviceId;
  readonly branchId: BranchId;
}

/** Proposed role names only; the owner must approve their permissions. */
export type ProposedRoleCode =
  | "owner"
  | "manager"
  | "cashier"
  | "inventory"
  | "pawn_staff"
  | "accountant"
  | "viewer";

export interface RoleAssignment {
  readonly staffId: StaffId;
  readonly role: ProposedRoleCode;
  readonly branchId: BranchId;
}

export interface AuthenticationPort {
  openSession(credentials: {
    readonly loginId: string;
    readonly password: string;
    readonly deviceId: DeviceId;
  }): Promise<AuthenticatedContext>;
  closeSession(context: AuthenticatedContext): Promise<void>;
}

export interface SecurityPort {
  requireAuthenticatedContext(): Promise<AuthenticatedContext>;
  assertPermission(
    context: AuthenticatedContext,
    action: PermissionKey,
  ): Promise<void>;
  assertManagerApproval(
    context: AuthenticatedContext,
    action: PermissionKey,
    approvalId: RecordId,
  ): Promise<ApprovalEvidence>;
}

export interface ApprovalEvidence {
  readonly id: RecordId;
  readonly actorId: StaffId;
  readonly approverId: StaffId;
  readonly action: PermissionKey;
  readonly reason: string;
  readonly branchId: BranchId;
  readonly deviceId: DeviceId;
  readonly approvedAtUtc: UtcTimestamp;
}

export interface PaymentMovement {
  readonly id: RecordId;
  readonly sourceRecordId: RecordId;
  readonly direction: "cash_in" | "cash_out";
  readonly amountMmk: MmkDecimal;
  readonly methodCode: string;
  readonly occurredAtUtc: UtcTimestamp;
}

export type FinancialSnapshot =
  CompletedSale | CompletedGoldPurchase | CompletedExchange | PawnContract;

/** One storage transaction must write all of these or none of them. */
export interface AtomicBusinessCommit {
  readonly idempotencyKey: string;
  readonly record: FinancialSnapshot;
  readonly itemMovements: readonly GoldMovement[];
  readonly paymentMovements: readonly PaymentMovement[];
  readonly auditEntries: readonly AuditEvent[];
  readonly humanNumberAllocation?: string;
}

export interface LocalPersistencePort {
  commitAtomically(commit: AtomicBusinessCommit): Promise<void>;
}

export interface DeviceIdentityPort {
  getDeviceId(): Promise<DeviceId>;
}

export interface ReceiptPrinterPort {
  printImmutableSnapshot(recordId: RecordId, reprint: boolean): Promise<void>;
}

export interface BackupPort {
  createConsistentBackup(): Promise<void>;
  verifyRestoreOnSeparateStore(): Promise<void>;
}
