import type { ExactRational } from "../core/common";
import type {
  OperationsDeskErrorCode,
  OperationsInspection,
  OperationsInspectRequest,
  PhysicalGoldPoolSummary,
} from "../core/operations/operationsDesk";
import type { RatePurityId, RatePurpose } from "./goldRateManagement";

export interface OperationsRateReadinessSlot {
  readonly purityGradeId: RatePurityId;
  readonly purpose: RatePurpose;
  readonly validToday: boolean;
  readonly mmkPerKyattha: ExactRational | null;
  readonly confirmedRateDate: string | null;
}

/**
 * Unauthenticated workstation readiness snapshot for the morning dashboard.
 * Contains zero customer records, zero sale/pawn amounts, and zero cash-book figures.
 */
export interface OperationsReadiness {
  readonly today: string;
  readonly enrolled: boolean;
  readonly clockBlocked: boolean;
  readonly postingPurpose: "unclassified" | "operational" | "synthetic";
  readonly postingActive: boolean;
  readonly postingBlockedReason: string | null;
  readonly canInspectProtected: boolean;
  readonly recoveryLocked: boolean;
  readonly confirmedRateCount: number;
  readonly rates: readonly OperationsRateReadinessSlot[];
  readonly shopOwnedStock: PhysicalGoldPoolSummary;
  readonly lastBackupAtUtc?: string | null;
  readonly lastBackupDate?: string | null;
  readonly backedUpToday?: boolean;
}

export type OperationsDeskResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: OperationsDeskErrorCode };

export interface OperationsDeskApi {
  readiness(): Promise<OperationsDeskResult<OperationsReadiness>>;
  inspect(
    request: OperationsInspectRequest,
    passphrase: string,
  ): Promise<OperationsDeskResult<OperationsInspection>>;
}

declare global {
  interface Window {
    readonly operationsDesk?: OperationsDeskApi;
  }
}
