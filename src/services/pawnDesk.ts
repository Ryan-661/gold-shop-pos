import type {
  PawnAssessment,
  PawnCommand,
  PawnContract,
  PawnErrorCode,
  PawnFinancial,
  PawnPlan,
  PawnState,
} from "../core/pawn/desk";
export interface PawnEvent {
  readonly id: string;
  readonly contractId: string;
  readonly revision: string;
  readonly actorId: string;
  readonly branchId: string;
  readonly deviceId: string;
  readonly atUtc: string;
  readonly command: PawnCommand;
  readonly financial: PawnFinancial;
  readonly dueDateAfter: string;
  readonly principalAfter: string;
}
export interface PawnDetail {
  readonly state: PawnState;
  readonly assessment: PawnAssessment;
  readonly events: readonly PawnEvent[];
}
export interface PawnOutcome {
  readonly scope: "committed_pawn_action";
  readonly replayed: boolean;
  readonly event: PawnEvent;
  readonly contract: PawnContract;
  readonly detail: PawnDetail;
}
export interface PawnWorkspace {
  readonly items: readonly PawnDetail[];
  readonly pending: readonly PawnPrepared[];
  readonly recent: PawnPrepared | null;
  readonly date: string;
}
export interface PawnPrepared {
  readonly id: string;
  readonly command: PawnCommand;
  readonly financial: PawnFinancial;
  readonly state: PawnState;
}
export type PawnRecovery =
  | { readonly status: "committed"; readonly outcome: PawnOutcome }
  | {
      readonly status: "prepared";
      readonly prepared: PawnPrepared;
      readonly availableToday: boolean;
    };
export type PawnResult<T> =
  | { readonly ok: true; readonly value: T }
  | {
      readonly ok: false;
      readonly error: PawnErrorCode;
      readonly field: string;
    };
export interface PawnDeskApi {
  status(): Promise<{
    readonly enabled: boolean;
    readonly date: string;
    readonly locked: boolean;
  }>;
  list(search: string, passphrase: string): Promise<PawnResult<PawnWorkspace>>;
  detail(id: string, passphrase: string): Promise<PawnResult<PawnDetail>>;
  review(
    command: PawnCommand,
    passphrase: string,
  ): Promise<PawnResult<PawnPlan>>;
  prepare(
    command: PawnCommand,
    passphrase: string,
  ): Promise<PawnResult<PawnPrepared>>;
  pending(passphrase: string): Promise<PawnResult<readonly PawnPrepared[]>>;
  recover(id: string, passphrase: string): Promise<PawnResult<PawnRecovery>>;
  commit(
    id: string,
    reviewed: boolean,
    passphrase: string,
  ): Promise<PawnResult<PawnOutcome>>;
  abandon(
    id: string,
    passphrase: string,
  ): Promise<PawnResult<{ readonly abandoned: true }>>;
  print(
    id: string,
    language: "en" | "my",
    passphrase: string,
  ): Promise<PawnResult<{ readonly printed: boolean }>>;
}
declare global {
  interface Window {
    readonly pawnDesk?: PawnDeskApi;
  }
}
