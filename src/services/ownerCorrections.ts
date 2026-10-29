import type {
  CorrectionCommand,
  CorrectionContext,
  CorrectionPlan,
  CorrectionRecord,
  CorrectionCode,
  CorrectionKind,
} from "../core/operations/ownerCorrections";
export interface CorrectionPrepared {
  readonly id: string;
  readonly command: CorrectionCommand;
  readonly context: CorrectionContext;
  readonly plan: CorrectionPlan;
}
export type CorrectionRecovery =
  | { readonly status: "committed"; readonly record: CorrectionRecord }
  | { readonly status: "abandoned" }
  | {
      readonly status: "prepared";
      readonly prepared: CorrectionPrepared;
      readonly available: boolean;
    };
export interface CorrectionWorkspace {
  readonly today: string;
  readonly locked: boolean;
  readonly postingEnabled?: boolean;
  readonly context: CorrectionContext | null;
  readonly basis: string | null;
  readonly history: readonly CorrectionRecord[];
  readonly pending: CorrectionRecovery | null;
}
export type CorrectionResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: CorrectionCode };
export interface OwnerCorrectionsApi {
  read(
    input: {
      readonly kind: CorrectionKind;
      readonly reference: string;
      readonly pendingId: string | null;
    },
    passphrase: string,
  ): Promise<CorrectionResult<CorrectionWorkspace>>;
  prepare(
    command: CorrectionCommand,
    passphrase: string,
  ): Promise<CorrectionResult<CorrectionPrepared>>;
  commit(
    id: string,
    reviewed: boolean,
    passphrase: string,
  ): Promise<CorrectionResult<CorrectionRecord>>;
  recover(
    id: string,
    passphrase: string,
  ): Promise<CorrectionResult<CorrectionRecovery>>;
  abandon(
    id: string,
    passphrase: string,
  ): Promise<CorrectionResult<{ readonly abandoned: true }>>;
}
declare global {
  interface Window {
    readonly ownerCorrections?: OwnerCorrectionsApi;
  }
}
