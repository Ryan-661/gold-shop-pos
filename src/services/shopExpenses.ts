import type {
  ExpenseCommand,
  ExpenseErrorCode,
} from "../core/operations/shopExpenses";

export interface PreparedExpense {
  readonly id: string;
  readonly command: ExpenseCommand;
  readonly actorId: string;
  readonly branchId: string;
  readonly deviceId: string;
  readonly preparedAtUtc: string;
}

export interface SavedExpense {
  readonly id: string;
  readonly reference: string;
  readonly counter: string;
  readonly prepared: PreparedExpense;
  readonly atUtc: string;
}

export interface ExpenseViewItem {
  readonly record: SavedExpense;
  readonly effectivePayee: string;
  readonly effectiveDescription: string;
  readonly hasDescriptiveCorrection: boolean;
  readonly reversed: boolean;
  readonly reversedAtUtc: string | null;
  readonly refundMmk: string;
}

export type ExpenseRecovery =
  | {
      readonly status: "prepared";
      readonly prepared: PreparedExpense;
      readonly available: boolean;
    }
  | {
      readonly status: "committed";
      readonly record: SavedExpense;
    }
  | {
      readonly status: "abandoned";
    };

export interface ExpenseReadRequest {
  readonly search: string;
  readonly category: string;
  readonly pendingId: string | null;
}

export interface ExpenseWorkspace {
  readonly today: string;
  readonly postingEnabled: boolean;
  readonly locked: boolean;
  readonly totalCount: number;
  readonly activeTotalMmk: string;
  readonly todayActiveTotalMmk: string;
  readonly records: readonly ExpenseViewItem[];
  readonly pending: ExpenseRecovery | null;
}

export type ExpenseResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: ExpenseErrorCode };

export interface ShopExpensesApi {
  read(
    request: ExpenseReadRequest,
    passphrase: string,
  ): Promise<ExpenseResult<ExpenseWorkspace>>;
  prepare(
    command: ExpenseCommand,
    passphrase: string,
  ): Promise<ExpenseResult<PreparedExpense>>;
  commit(
    id: string,
    reviewed: boolean,
    passphrase: string,
  ): Promise<ExpenseResult<SavedExpense>>;
  recover(
    id: string,
    passphrase: string,
  ): Promise<ExpenseResult<ExpenseRecovery>>;
  abandon(
    id: string,
    passphrase: string,
  ): Promise<ExpenseResult<{ readonly abandoned: true }>>;
  print(
    id: string,
    language: "en" | "my",
    passphrase: string,
  ): Promise<ExpenseResult<"printed" | "cancelled">>;
}

declare global {
  interface Window {
    readonly shopExpenses?: ShopExpensesApi;
  }
}
