import type { PostingState } from "./operationalPosting";
export interface RecoverySummary {
  readonly expenses?: {
    readonly count: number;
    readonly lastReference: string | null;
    readonly lastAtUtc: string | null;
    readonly nextCounter: string;
    readonly pendingCount: number;
  };
  readonly stocktaking?: { readonly counts: number; readonly events: string };
  readonly exchanges?: {
    readonly count: number;
    readonly pendingCount: number;
    readonly lastId: string | null;
  };
  readonly buybacks?: {
    readonly count: number;
    readonly lastReference: string | null;
    readonly lastAtUtc: string | null;
    readonly nextCounter: string;
    readonly pendingCount: number;
  };
  readonly posting?: PostingState & {
    readonly events: number;
    readonly pendingCount: number;
  };
  readonly branchId: string;
  readonly ownerFingerprint: string;
  readonly sales: number;
  readonly items: number;
  readonly nextCounter: string;
  readonly lastReference: string | null;
  readonly lastAtUtc: string | null;
  readonly pendingCount: number;
  readonly locked: boolean;
  readonly corrections?: {
    readonly events: number;
    readonly pendingCount: number;
    readonly lastAtUtc: string | null;
  };
  readonly books?: {
    readonly events: number;
    readonly pendingCount: number;
    readonly lastAtUtc: string | null;
  };
  readonly pawn?: {
    readonly contracts: number;
    readonly events: string;
    readonly nextCounter: string;
    readonly lastReference: string | null;
    readonly lastAtUtc: string | null;
    readonly lastEventAtUtc: string | null;
    readonly pendingCount: number;
  };
}
export interface ContinuityConfirmation {
  readonly expenseCount?: string;
  readonly expenseLastReference?: string | null;
  readonly expenseLastAtUtc?: string | null;
  readonly expenseNextCounter?: string;
  readonly stocktakingCounts?: string;
  readonly stocktakingEvents?: string;
  readonly exchangeCount?: string;
  readonly exchangeLastId?: string | null;
  readonly buybackCount?: string;
  readonly buybackLastReference?: string | null;
  readonly buybackLastAtUtc?: string | null;
  readonly buybackNextCounter?: string;
  readonly lastReference: string | null;
  readonly lastAtUtc: string | null;
  readonly nextCounter: string;
  readonly complete: boolean;
  readonly pendingReviewed: boolean;
  readonly pawnLastReference?: string | null;
  readonly pawnLastAtUtc?: string | null;
  readonly pawnNextCounter?: string;
  readonly pawnEvents?: string;
  readonly pawnLastEventAtUtc?: string | null;
  readonly correctionEvents?: string;
  readonly correctionLastAtUtc?: string | null;
  readonly bookEvents?: string;
  readonly bookLastAtUtc?: string | null;
}
export type RecoveryResult<T> =
  | { readonly ok: true; readonly value: T }
  | {
      readonly ok: false;
      readonly error:
        | "authorization_denied"
        | "recovery_failed"
        | "recovery_continuity_required"
        | "recovery_cancelled";
    };
export interface ProtectedRecoveryApi {
  inspect(passphrase: string): Promise<RecoveryResult<RecoverySummary>>;
  backup(
    passphrase: string,
    recoveryKey: string,
  ): Promise<RecoveryResult<RecoverySummary>>;
  restore(
    passphrase: string,
    recoveryKey: string,
    ownerFingerprint: string,
  ): Promise<RecoveryResult<RecoverySummary>>;
  confirm(
    input: ContinuityConfirmation,
    passphrase: string,
  ): Promise<RecoveryResult<RecoverySummary>>;
  openRestored(): Promise<RecoveryResult<null>>;
}
declare global {
  interface Window {
    readonly protectedRecovery?: ProtectedRecoveryApi;
  }
}
