import categoryCatalog from "../../config/expense-categories.json";
import {
  bookDate,
  bookId,
  bookMoney,
  bookText,
  type BookTransaction,
} from "./dailyBooks";
import {
  freezeInventory,
  inventoryData,
  inventoryFields,
} from "../gold/inventoryRegistration";

export type ExpenseErrorCode =
  | "invalid_expense_input"
  | "expense_disabled"
  | "expense_pending"
  | "expense_conflict"
  | "expense_date_changed"
  | "expense_storage_unavailable"
  | "expense_clock_blocked"
  | "authorization_denied";

export class ExpenseError extends Error {
  constructor(readonly code: ExpenseErrorCode = "invalid_expense_input") {
    super(code);
  }
}

export interface ExpenseCategoryDefinition {
  readonly code: string;
  readonly en: string;
  readonly my: string;
}

export const EXPENSE_CATEGORY_VERSION = categoryCatalog.version;
export const EXPENSE_CATEGORIES: readonly ExpenseCategoryDefinition[] =
  Object.freeze(categoryCatalog.categories.map((c) => Object.freeze({ ...c })));

const CATEGORY_MAP = new Map<string, ExpenseCategoryDefinition>(
  EXPENSE_CATEGORIES.map((c) => [c.code, c]),
);

export function findExpenseCategory(
  code: string,
): ExpenseCategoryDefinition | undefined {
  return CATEGORY_MAP.get(code);
}

export interface ExpensePaymentInput {
  readonly cash: string;
  readonly mmqr: string;
  readonly bank: string;
  readonly provider: string | null;
}

export interface ExpenseCommand {
  readonly operation: "record_expense";
  readonly retryId: string;
  readonly date: string;
  readonly categoryCode: string;
  readonly categoryVersion: string;
  readonly categoryLabelEn: string;
  readonly categoryLabelMy: string;
  readonly payee: string;
  readonly note: string;
  readonly payment: ExpensePaymentInput;
  readonly totalMmk: string;
}

export interface PreparedExpense {
  readonly id: string;
  readonly command: ExpenseCommand;
  readonly atUtc: string;
  readonly actorId: string;
  readonly deviceId: string;
  readonly branchId: string;
}

export interface SavedExpense {
  readonly id: string;
  readonly retryId: string;
  readonly reference: string;
  readonly counter: string;
  readonly date: string;
  readonly atUtc: string;
  readonly actorId: string;
  readonly deviceId: string;
  readonly branchId: string;
  readonly command: ExpenseCommand;
}

export function formatExpenseReference(counter: string | bigint): string {
  const value = typeof counter === "bigint" ? counter : BigInt(counter);
  if (value <= 0n) throw new ExpenseError();
  return `EXP-${value.toString()}`;
}

export function captureExpenseCommand(input: unknown): ExpenseCommand {
  try {
    const copied = inventoryData(input);
    const obj =
      typeof copied === "object" && copied !== null && !Array.isArray(copied)
        ? (copied as Record<string, unknown>)
        : null;
    if (!obj) throw new ExpenseError();
    const isFull = Object.hasOwn(obj, "totalMmk");
    const raw = inventoryFields(
      copied,
      isFull
        ? [
            "operation",
            "retryId",
            "date",
            "categoryCode",
            "categoryVersion",
            "categoryLabelEn",
            "categoryLabelMy",
            "payee",
            "note",
            "payment",
            "totalMmk",
          ]
        : [
            "operation",
            "retryId",
            "date",
            "categoryCode",
            "payee",
            "note",
            "payment",
          ],
    );
    if (raw.operation !== "record_expense") throw new ExpenseError();
    const retryId = bookId(raw.retryId);
    const date = bookDate(raw.date);
    if (typeof raw.categoryCode !== "string") throw new ExpenseError();
    const category = findExpenseCategory(raw.categoryCode.trim());
    if (!category) throw new ExpenseError();
    const payee = bookText(raw.payee, 160, true).trim();
    const note = bookText(raw.note, 300, false).trim();
    const payRaw = inventoryFields(inventoryData(raw.payment), [
      "cash",
      "mmqr",
      "bank",
      "provider",
    ]);
    const cash = bookMoney(payRaw.cash);
    const mmqr = bookMoney(payRaw.mmqr);
    const bank = bookMoney(payRaw.bank);
    const total = BigInt(cash) + BigInt(mmqr) + BigInt(bank);
    if (total <= 0n) throw new ExpenseError();
    const provider =
      payRaw.provider === null
        ? null
        : bookText(payRaw.provider, 100, true).trim() || null;
    if ((BigInt(mmqr) > 0n || BigInt(bank) > 0n) && !provider)
      throw new ExpenseError();
    if (
      isFull &&
      (raw.categoryVersion !== EXPENSE_CATEGORY_VERSION ||
        raw.categoryLabelEn !== category.en ||
        raw.categoryLabelMy !== category.my ||
        raw.totalMmk !== total.toString())
    ) {
      throw new ExpenseError();
    }

    return freezeInventory({
      operation: "record_expense",
      retryId,
      date,
      categoryCode: category.code,
      categoryVersion: EXPENSE_CATEGORY_VERSION,
      categoryLabelEn: category.en,
      categoryLabelMy: category.my,
      payee,
      note,
      payment: { cash, mmqr, bank, provider },
      totalMmk: total.toString(),
    });
  } catch (error) {
    if (error instanceof ExpenseError) throw error;
    throw new ExpenseError("invalid_expense_input");
  }
}

export function expenseToBookTransaction(
  expense: SavedExpense,
): BookTransaction {
  return freezeInventory({
    id: `expense:${expense.id}`,
    recordId: expense.id,
    reference: expense.reference,
    atUtc: expense.atUtc,
    customer: expense.command.payee || expense.command.categoryLabelEn,
    item: `${expense.command.categoryLabelEn} — ${expense.command.note}`,
    kind: "expense_out",
    cash: expense.command.payment.cash,
    mmqr: expense.command.payment.mmqr,
    bank: expense.command.payment.bank,
    total: expense.command.totalMmk,
    principal: "0",
    interest: "0",
  });
}
