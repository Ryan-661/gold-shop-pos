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

/** The final action/role matrix and thresholds require owner approval. */
export type SensitiveAction =
  | "complete_sale"
  | "complete_purchase"
  | "complete_exchange"
  | "issue_pawn"
  | "record_pawn_payment"
  | "extend_pawn"
  | "release_collateral"
  | "change_rate"
  | "correct_record"
  | "adjust_stock";

export interface SecurityPort {
  requireAuthenticatedContext(): Promise<AuthenticatedContext>;
  assertPermission(
    context: AuthenticatedContext,
    action: SensitiveAction,
  ): Promise<void>;
  assertManagerApproval(
    context: AuthenticatedContext,
    action: SensitiveAction,
    approvalId: RecordId,
  ): Promise<ApprovalEvidence>;
}

export interface ApprovalEvidence {
  readonly id: RecordId;
  readonly actorId: StaffId;
  readonly approverId: StaffId;
  readonly action: SensitiveAction;
  readonly reason: string;
  readonly branchId: BranchId;
  readonly deviceId: DeviceId;
  readonly approvedAtUtc: UtcTimestamp;
}

export interface AuditEntry {
  readonly id: RecordId;
  readonly actorId: StaffId;
  readonly approverId?: StaffId;
  readonly reason?: string;
  readonly deviceId: DeviceId;
  readonly branchId: BranchId;
  readonly occurredAtUtc: UtcTimestamp;
  readonly action: SensitiveAction;
  readonly subjectId: RecordId;
}

export interface ItemMovement {
  readonly id: RecordId;
  readonly itemId: RecordId;
  readonly ownership: "shop" | "customer";
  readonly fromLocationId?: RecordId;
  readonly toLocationId?: RecordId;
  readonly occurredAtUtc: UtcTimestamp;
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
  readonly itemMovements: readonly ItemMovement[];
  readonly paymentMovements: readonly PaymentMovement[];
  readonly auditEntries: readonly AuditEntry[];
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
