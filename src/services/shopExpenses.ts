import type {
  ExpenseCommand,
  ExpenseErrorCode,
  PreparedExpense,
  SavedExpense,
} from "../core/operations/shopExpenses";

export interface ExpenseWorkspace {
  readonly enabled: boolean;
  readonly today: string;
  readonly selectedDate: string;
  readonly pending: readonly PreparedExpense[];
  readonly records: readonly SavedExpense[];
  readonly totalMmk: string;
}

export type ExpenseRecovery =
  | { readonly status: "committed"; readonly record: SavedExpense }
  | { readonly status: "pending"; readonly prepared: PreparedExpense }
  | { readonly status: "abandoned" }
  | { readonly status: "missing" };

export type ExpenseResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: ExpenseErrorCode };

export interface ShopExpensesApi {
  read(
    request: { readonly date: string | null },
    passphrase: string,
  ): Promise<ExpenseResult<ExpenseWorkspace>>;
  prepare(
    command: ExpenseCommand,
    passphrase: string,
  ): Promise<ExpenseResult<PreparedExpense>>;
  commit(
    id: string,
    reviewed: true,
    passphrase: string,
  ): Promise<ExpenseResult<SavedExpense>>;
  recover(
    id: string,
    passphrase: string,
  ): Promise<ExpenseResult<ExpenseRecovery>>;
  abandon(id: string, passphrase: string): Promise<ExpenseResult<boolean>>;
}

declare global {
  interface Window {
    readonly shopExpenses?: ShopExpensesApi;
  }
}
