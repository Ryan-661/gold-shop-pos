import { isLocalBusinessDate } from "../common";
import {
  inventoryData,
  inventoryFields,
  freezeInventory,
} from "../gold/inventoryRegistration";
import { normalizeWeightDigits } from "../gold/manualWeightInput";
import { instant } from "../gold/shopRateEvidence";

export type BookErrorCode =
  | "invalid_book_input"
  | "book_disabled"
  | "book_stale"
  | "book_pending"
  | "book_date_changed"
  | "book_unavailable"
  | "book_storage_unavailable"
  | "book_clock_blocked"
  | "authorization_denied";
export class BookError extends Error {
  constructor(readonly code: BookErrorCode = "invalid_book_input") {
    super(code);
  }
}
export function bookFail(code: BookErrorCode = "invalid_book_input"): never {
  throw new BookError(code);
}
export function bookFields(value: unknown, keys: readonly string[]) {
  try {
    return inventoryFields(inventoryData(value), keys);
  } catch {
    return bookFail();
  }
}
export function bookText(v: unknown, limit = 300, empty = false): string {
  if (
    typeof v !== "string" ||
    v.length > limit ||
    (!empty && !v.trim()) ||
    [...v].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)
  )
    return bookFail();
  return v;
}
export function bookMoney(v: unknown, positive = false): string {
  if (typeof v !== "string" || v.length > 64) return bookFail();
  const s = normalizeWeightDigits(v).trim();
  if (!/^(0|[1-9][0-9]*)$/.test(s) || (positive && s === "0"))
    return bookFail();
  return s;
}
export function bookDate(v: unknown): string {
  if (typeof v !== "string" || !isLocalBusinessDate(v) || v < "0001-01-01")
    return bookFail();
  return v;
}
export function bookId(v: unknown): string {
  if (
    typeof v !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)
  )
    return bookFail();
  return v;
}
export interface BookTransaction {
  readonly exchangeOffset?: string;
  readonly exchangeId?: string;
  readonly id: string;
  readonly recordId: string;
  readonly reference: string;
  readonly atUtc: string;
  readonly customer: string;
  readonly item: string;
  readonly kind:
    | "sale"
    | "pawn_out"
    | "pawn_in"
    | "sale_refund"
    | "pawn_refund"
    | "buyback_out"
    | "expense_out"
    | "expense_reversal";
  readonly cash: string;
  readonly mmqr: string;
  readonly bank: string;
  readonly total: string;
  readonly principal: string;
  readonly interest: string;
}
export interface BookTotals {
  readonly exchangeOffset?: string;
  readonly buybackPurchases?: string;
  readonly cashBuybackPayouts?: string;
  readonly buybackPayouts?: string;
  readonly cashExpensePayouts?: string;
  readonly expensePayouts?: string;
  readonly cashExpenseReversals?: string;
  readonly cashSaleRefunds?: string;
  readonly cashPawnRefunds?: string;
  readonly principalRefunded?: string;
  readonly interestRefunded?: string;
  readonly cashSales: string;
  readonly cashPawnRepayments: string;
  readonly cashLoanPayouts: string;
  readonly sales: string;
  readonly loanPayouts: string;
  readonly principalRepaid: string;
  readonly interestReceived: string;
  readonly mmqrIn: string;
  readonly mmqrOut: string;
  readonly bankIn: string;
  readonly bankOut: string;
}
/** Saved, validated applied allocations only. Tender/change and loan principal are never income. */
export function totalBookTransactions(
  entries: readonly BookTransaction[],
): BookTotals {
  const sums = {
    cashSales: 0n,
    cashPawnRepayments: 0n,
    cashLoanPayouts: 0n,
    sales: 0n,
    loanPayouts: 0n,
    principalRepaid: 0n,
    interestReceived: 0n,
    mmqrIn: 0n,
    mmqrOut: 0n,
    bankIn: 0n,
    bankOut: 0n,
  };
  const ids = new Set<string>();
  const exchanges = new Map<
    string,
    { sale?: BookTransaction; buyback?: BookTransaction }
  >();
  let exchangeOffset = 0n,
    buybackPurchases = 0n,
    hasExchange = false;
  let cashBuybackPayouts = 0n,
    buybackPayouts = 0n,
    hasBuyback = false;
  let cashExpensePayouts = 0n,
    expensePayouts = 0n,
    cashExpenseReversals = 0n,
    hasExpense = false,
    hasExpenseReversal = false;
  let saleRefunds = 0n,
    pawnRefunds = 0n,
    principalRefunded = 0n,
    interestRefunded = 0n,
    hasRefund = false;
  for (const e of entries) {
    if (ids.has(e.id)) return bookFail("book_storage_unavailable");
    ids.add(e.id);
    instant(e.atUtc);
    const cash = BigInt(bookMoney(e.cash)),
      mmqr = BigInt(bookMoney(e.mmqr)),
      bank = BigInt(bookMoney(e.bank)),
      total = BigInt(bookMoney(e.total)),
      principal = BigInt(bookMoney(e.principal)),
      interest = BigInt(bookMoney(e.interest));
    const offset =
      e.exchangeOffset === undefined
        ? 0n
        : BigInt(bookMoney(e.exchangeOffset, true));
    if (offset > 0n) {
      const id = bookId(e.exchangeId);
      if (e.kind !== "sale" && e.kind !== "buyback_out")
        return bookFail("book_storage_unavailable");
      const pair = exchanges.get(id) ?? {},
        key = e.kind === "sale" ? "sale" : "buyback";
      if (pair[key]) return bookFail("book_storage_unavailable");
      pair[key] = e;
      exchanges.set(id, pair);
      hasExchange = true;
      if (e.kind === "sale") exchangeOffset += offset;
    }
    if (cash + mmqr + bank + offset !== total)
      return bookFail("book_storage_unavailable");
    if (e.kind === "sale_refund" || e.kind === "pawn_refund") {
      if (
        mmqr ||
        bank ||
        cash !== total ||
        total <= 0n ||
        (e.kind === "sale_refund"
          ? principal !== 0n || interest !== 0n
          : principal + interest !== total)
      )
        return bookFail("book_storage_unavailable");
      hasRefund = true;
      if (e.kind === "sale_refund") saleRefunds += cash;
      else {
        pawnRefunds += cash;
        principalRefunded += principal;
        interestRefunded += interest;
      }
      continue;
    } else if (e.kind === "sale") {
      if (principal || interest) return bookFail("book_storage_unavailable");
      sums.cashSales += cash;
      sums.sales += total;
    } else if (e.kind === "buyback_out") {
      if (principal || interest || total <= 0n)
        return bookFail("book_storage_unavailable");
      hasBuyback = true;
      cashBuybackPayouts += cash;
      buybackPayouts += cash + mmqr + bank;
      buybackPurchases += total;
    } else if (e.kind === "expense_out") {
      if (principal || interest || total <= 0n)
        return bookFail("book_storage_unavailable");
      hasExpense = true;
      cashExpensePayouts += cash;
      expensePayouts += total;
    } else if (e.kind === "expense_reversal") {
      if (
        mmqr ||
        bank ||
        principal ||
        interest ||
        cash !== total ||
        total <= 0n
      )
        return bookFail("book_storage_unavailable");
      hasExpenseReversal = true;
      cashExpenseReversals += cash;
      continue;
    } else if (e.kind === "pawn_out") {
      if (total !== principal || interest)
        return bookFail("book_storage_unavailable");
      sums.cashLoanPayouts += cash;
      sums.loanPayouts += total;
    } else if (e.kind === "pawn_in") {
      if (principal + interest !== total)
        return bookFail("book_storage_unavailable");
      sums.cashPawnRepayments += cash;
      sums.principalRepaid += principal;
      sums.interestReceived += interest;
    } else return bookFail("book_storage_unavailable");
    if (
      e.kind === "pawn_out" ||
      e.kind === "buyback_out" ||
      e.kind === "expense_out"
    ) {
      sums.mmqrOut += mmqr;
      sums.bankOut += bank;
    } else {
      sums.mmqrIn += mmqr;
      sums.bankIn += bank;
    }
  }
  for (const pair of exchanges.values()) {
    const { sale, buyback } = pair;
    if (
      !sale ||
      !buyback ||
      sale.atUtc !== buyback.atUtc ||
      sale.exchangeOffset !== buyback.exchangeOffset
    )
      return bookFail("book_storage_unavailable");
    const s = BigInt(sale.total),
      b = BigInt(buyback.total);
    if (BigInt(sale.exchangeOffset!) !== (s < b ? s : b))
      return bookFail("book_storage_unavailable");
  }
  return freezeInventory({
    ...(hasExchange
      ? {
          exchangeOffset: exchangeOffset.toString(),
          buybackPurchases: buybackPurchases.toString(),
        }
      : {}),
    ...Object.fromEntries(
      Object.entries(sums).map(([k, v]) => [k, v.toString()]),
    ),
    ...(hasBuyback
      ? {
          cashBuybackPayouts: cashBuybackPayouts.toString(),
          buybackPayouts: buybackPayouts.toString(),
        }
      : {}),
    ...(hasExpense
      ? {
          cashExpensePayouts: cashExpensePayouts.toString(),
          expensePayouts: expensePayouts.toString(),
        }
      : {}),
    ...(hasExpenseReversal
      ? {
          cashExpenseReversals: cashExpenseReversals.toString(),
        }
      : {}),
    ...(hasRefund
      ? {
          cashSaleRefunds: saleRefunds.toString(),
          cashPawnRefunds: pawnRefunds.toString(),
          principalRefunded: principalRefunded.toString(),
          interestRefunded: interestRefunded.toString(),
        }
      : {}),
  } as unknown as BookTotals);
}
export function expectedBookCash(
  opening: string,
  totals: BookTotals,
  cashIn: string,
  cashOut: string,
): string {
  return (
    BigInt(bookMoney(opening)) +
    BigInt(totals.cashSales) +
    BigInt(totals.cashPawnRepayments) -
    BigInt(totals.cashLoanPayouts) +
    BigInt(cashIn) -
    BigInt(cashOut) -
    BigInt(totals.cashSaleRefunds ?? "0") -
    BigInt(totals.cashPawnRefunds ?? "0") -
    BigInt(totals.cashBuybackPayouts ?? "0") -
    BigInt(totals.cashExpensePayouts ?? "0") +
    BigInt(totals.cashExpenseReversals ?? "0")
  ).toString();
}
export function bookDiscrepancy(actual: string, expected: string): string {
  return (BigInt(bookMoney(actual)) - BigInt(expected)).toString();
}
export interface BookCommand {
  readonly retryId: string;
  readonly date: string;
  readonly operation: "open" | "cash_in" | "cash_out" | "close";
  readonly amount: string;
  readonly reason: string;
  readonly expectedBasis: string;
  readonly expectedRevision: string;
}
export function captureBookCommand(v: unknown): BookCommand {
  const d = bookFields(v, [
    "retryId",
    "date",
    "operation",
    "amount",
    "reason",
    "expectedBasis",
    "expectedRevision",
  ]);
  if (
    !["open", "cash_in", "cash_out", "close"].includes(d.operation as string) ||
    typeof d.expectedBasis !== "string" ||
    !/^[a-f0-9]{64}$/.test(d.expectedBasis)
  )
    return bookFail();
  const movement = d.operation === "cash_in" || d.operation === "cash_out";
  return freezeInventory({
    retryId: bookId(d.retryId),
    date: bookDate(d.date),
    operation: d.operation,
    amount: bookMoney(d.amount, movement),
    reason: bookText(d.reason, 300, !movement),
    expectedBasis: d.expectedBasis,
    expectedRevision: bookMoney(d.expectedRevision),
  } as BookCommand);
}
