import type {
  BookCommand,
  BookErrorCode,
  BookTotals,
  BookTransaction,
} from "../core/operations/dailyBooks";
export interface BookSnapshot {
  readonly revision: string;
  readonly sourceIds: readonly string[];
  readonly sourceDigest: string;
  readonly date: string;
  readonly basis: string;
  readonly opening: string | null;
  readonly cashIn: string;
  readonly cashOut: string;
  readonly expected: string | null;
  readonly totals: BookTotals;
}
export interface BookEvent {
  readonly id: string;
  readonly revision: string;
  readonly command: BookCommand;
  readonly actorId: string;
  readonly deviceId: string;
  readonly branchId: string;
  readonly atUtc: string;
  readonly before: BookSnapshot;
  readonly discrepancy: string | null;
}
export interface BookPrepared {
  readonly id: string;
  readonly command: BookCommand;
  readonly snapshot: BookSnapshot;
}
export interface BookDay {
  readonly snapshot: BookSnapshot;
  readonly events: readonly BookEvent[];
  readonly entries: readonly BookTransaction[];
  readonly entryCount: number;
  readonly lastClose: BookEvent | null;
  readonly closeStale: boolean;
}
export interface BookOutcome {
  readonly replayed: boolean;
  readonly event: BookEvent;
}
export type BookRecovery =
  | { readonly status: "committed"; readonly outcome: BookOutcome }
  | { readonly status: "abandoned" }
  | {
      readonly status: "prepared";
      readonly prepared: BookPrepared;
      readonly available: boolean;
    };
export interface BookWorkspace {
  readonly today: string;
  readonly locked: boolean;
  readonly postingEnabled?: boolean;
  readonly day: BookDay;
  readonly dates: readonly string[];
  readonly pending: BookRecovery | null;
}
export type BookResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: BookErrorCode };
export interface DailyBooksApi {
  read(
    input: {
      readonly date: string | null;
      readonly search: string;
      readonly pendingId: string | null;
    },
    passphrase: string,
  ): Promise<BookResult<BookWorkspace>>;
  prepare(
    command: BookCommand,
    passphrase: string,
  ): Promise<BookResult<BookPrepared>>;
  commit(
    id: string,
    reviewed: boolean,
    passphrase: string,
  ): Promise<BookResult<BookOutcome>>;
  recover(id: string, passphrase: string): Promise<BookResult<BookRecovery>>;
  abandon(
    id: string,
    passphrase: string,
  ): Promise<BookResult<{ readonly abandoned: true }>>;
}
declare global {
  interface Window {
    readonly dailyBooks?: DailyBooksApi;
  }
}
