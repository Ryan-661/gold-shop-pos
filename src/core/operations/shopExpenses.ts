import expensePolicy from "../../config/expense-categories.json";
import { freezeInventory } from "../gold/inventoryRegistration";
import {
  bookDate,
  bookFields,
  bookId,
  bookMoney,
  bookText,
} from "./dailyBooks";

export const EXPENSE_POLICY_VERSION = "SHOP-EXPENSE-V1";

export const EXPENSE_CATEGORIES = [
  "utilities",
  "rent_maintenance",
  "packaging_supplies",
  "transport",
  "staff_refreshments",
  "other",
] as const;

export type ExpenseCategoryId = (typeof EXPENSE_CATEGORIES)[number];

export type ExpenseErrorCode =
  | "invalid_expense"
  | "expense_disabled"
  | "expense_conflict"
  | "expense_stale"
  | "expense_storage_unavailable"
  | "authorization_denied";

export class ExpenseError extends Error {
  constructor(readonly code: ExpenseErrorCode = "invalid_expense") {
    super(code);
  }
}

export function expenseFail(code: ExpenseErrorCode = "invalid_expense"): never {
  throw new ExpenseError(code);
}

export interface ExpensePaymentAllocation {
  readonly cash: string;
  readonly mmqr: string;
  readonly bank: string;
  readonly provider: string | null;
  readonly electronicVerified: boolean;
}

export interface ExpenseCommand {
  readonly policyVersion: typeof EXPENSE_POLICY_VERSION;
  readonly categoryPolicyVersion: string;
  readonly retryId: string;
  readonly date: string;
  readonly category: ExpenseCategoryId;
  readonly payee: string;
  readonly description: string;
  readonly totalMmk: string;
  readonly payment: ExpensePaymentAllocation;
}

function assertCategoryConfig() {
  if (
    expensePolicy.version !== "SHOP-EXPENSE-CATEGORIES-V1" ||
    !Array.isArray(expensePolicy.categories) ||
    !EXPENSE_CATEGORIES.every((c) => expensePolicy.categories.includes(c))
  ) {
    return expenseFail("expense_storage_unavailable");
  }
}

export function isExpenseCategory(v: unknown): v is ExpenseCategoryId {
  assertCategoryConfig();
  return (
    typeof v === "string" &&
    (EXPENSE_CATEGORIES as readonly string[]).includes(v)
  );
}

function expenseFields(value: unknown, keys: readonly string[]) {
  try {
    return bookFields(value, keys);
  } catch {
    return expenseFail();
  }
}

function expenseText(v: unknown, limit: number, empty = false): string {
  try {
    return bookText(v, limit, empty).trim();
  } catch {
    return expenseFail();
  }
}

function expenseMoney(v: unknown, positive = false): string {
  try {
    return bookMoney(v, positive);
  } catch {
    return expenseFail();
  }
}

export function captureExpensePayment(
  input: unknown,
  totalMmk: string,
): ExpensePaymentAllocation {
  const d = expenseFields(input, [
    "cash",
    "mmqr",
    "bank",
    "provider",
    "electronicVerified",
  ]);
  if (typeof d.electronicVerified !== "boolean") return expenseFail();
  const cash = expenseMoney(d.cash);
  const mmqr = expenseMoney(d.mmqr);
  const bank = expenseMoney(d.bank);
  const total = BigInt(expenseMoney(totalMmk, true));
  if (BigInt(cash) + BigInt(mmqr) + BigInt(bank) !== total) {
    return expenseFail();
  }
  const hasElectronic = BigInt(mmqr) > 0n || BigInt(bank) > 0n;
  if (hasElectronic && !d.electronicVerified) return expenseFail();
  if (!hasElectronic && d.electronicVerified) return expenseFail();
  const rawProvider =
    d.provider === null || d.provider === ""
      ? null
      : expenseText(d.provider, 160);
  if (!hasElectronic && rawProvider !== null) return expenseFail();
  return freezeInventory({
    cash,
    mmqr,
    bank,
    provider: rawProvider,
    electronicVerified: d.electronicVerified,
  });
}

export function captureExpenseCommand(input: unknown): ExpenseCommand {
  assertCategoryConfig();
  const d = expenseFields(input, [
    "policyVersion",
    "categoryPolicyVersion",
    "retryId",
    "date",
    "category",
    "payee",
    "description",
    "totalMmk",
    "payment",
  ]);
  if (
    d.policyVersion !== EXPENSE_POLICY_VERSION ||
    d.categoryPolicyVersion !== expensePolicy.version ||
    !isExpenseCategory(d.category)
  ) {
    return expenseFail();
  }
  let retryId: string;
  let date: string;
  try {
    retryId = bookId(d.retryId);
    date = bookDate(d.date);
  } catch {
    return expenseFail();
  }
  const payee = expenseText(d.payee, 160);
  const description = expenseText(d.description, 300);
  const totalMmk = expenseMoney(d.totalMmk, true);
  const payment = captureExpensePayment(d.payment, totalMmk);
  return freezeInventory({
    policyVersion: EXPENSE_POLICY_VERSION,
    categoryPolicyVersion: expensePolicy.version,
    retryId,
    date,
    category: d.category,
    payee,
    description,
    totalMmk,
    payment,
  });
}
