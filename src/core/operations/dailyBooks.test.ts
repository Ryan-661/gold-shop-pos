import { describe, expect, it, vi } from "vitest";
import {
  bookDiscrepancy,
  bookMoney,
  captureBookCommand,
  expectedBookCash,
  totalBookTransactions,
  type BookTransaction,
} from "./dailyBooks";
const entry = (
  kind: BookTransaction["kind"],
  patch: Partial<BookTransaction> = {},
): BookTransaction => ({
  id: crypto.randomUUID(),
  recordId: crypto.randomUUID(),
  reference: "TEST",
  customer: "TEST",
  item: "TEST",
  atUtc: "2026-01-01T05:00:00Z",
  kind,
  cash: "100",
  mmqr: "20",
  bank: "30",
  total: "150",
  principal: kind === "sale" ? "0" : "150",
  interest: "0",
  ...patch,
});
describe("exact daily-book applied-cash accounting", () => {
  it("separates sales, loan principal, actual interest and electronic flows", () => {
    const sums = totalBookTransactions([
      entry("sale"),
      entry("pawn_out"),
      entry("pawn_in", { principal: "130", interest: "20" }),
    ]);
    expect(sums).toEqual({
      cashSales: "100",
      cashPawnRepayments: "100",
      cashLoanPayouts: "100",
      sales: "150",
      loanPayouts: "150",
      principalRepaid: "130",
      interestReceived: "20",
      mmqrIn: "40",
      mmqrOut: "20",
      bankIn: "60",
      bankOut: "30",
    });
    expect(expectedBookCash("1000", sums, "25", "10")).toBe("1115");
    expect(bookDiscrepancy("1100", "1115")).toBe("-15");
    expect(Object.isFrozen(sums)).toBe(true);
  });
  it("preserves large exact totals and negative expected cash", () => {
    const large = "9007199254740993123456789";
    const s = totalBookTransactions([
      entry("pawn_out", {
        cash: large,
        total: large,
        principal: large,
        mmqr: "0",
        bank: "0",
      }),
    ]);
    expect(expectedBookCash("0", s, "0", "0")).toBe("-" + large);
    expect(bookDiscrepancy("0", "-" + large)).toBe(large);
  });
  it("does not invent income or opening cash from an empty book", () => {
    const s = totalBookTransactions([]);
    expect(Object.values(s).every((v) => v === "0")).toBe(true);
    expect(expectedBookCash("0", s, "0", "0")).toBe("0");
  });
  it("rejects inconsistent allocations and duplicate transaction evidence", () => {
    const e = entry("sale");
    expect(() => totalBookTransactions([e, e])).toThrow(
      "book_storage_unavailable",
    );
    expect(() =>
      totalBookTransactions([entry("sale", { total: "200" })]),
    ).toThrow();
    expect(() =>
      totalBookTransactions([entry("pawn_in", { interest: "1" })]),
    ).toThrow();
  });
  it("accepts Myanmar/mixed digits without rounding or coercion", () => {
    expect(bookMoney("၁00၀")).toBe("1000");
    for (const v of [
      "1.5",
      "-1",
      "01",
      "NaN",
      1,
      1n,
      null,
      undefined,
      [],
      new String("1"),
    ])
      expect(() => bookMoney(v)).toThrow("invalid_book_input");
  });
  it("captures complete own-data commands without calling conversion hooks or accessors", () => {
    const command = {
      retryId: crypto.randomUUID(),
      date: "2026-01-01",
      operation: "cash_in",
      amount: "25",
      reason: "TEST reason",
      expectedBasis: "a".repeat(64),
      expectedRevision: "0",
    };
    const copy = captureBookCommand(command);
    expect(copy).toEqual(command);
    expect(copy).not.toBe(command);
    expect(Object.isFrozen(copy)).toBe(true);
    const hook = vi.fn(() => "25");
    expect(() =>
      captureBookCommand({ ...command, amount: { toString: hook } }),
    ).toThrow();
    expect(() =>
      captureBookCommand({
        ...command,
        get reason() {
          return hook();
        },
      }),
    ).toThrow();
    expect(hook).not.toHaveBeenCalled();
    for (const patch of [
      { reason: "" },
      { amount: "0" },
      { date: "2026-02-30" },
      { operation: "adjust_sale" },
      { extra: true },
    ])
      expect(() => captureBookCommand({ ...command, ...patch })).toThrow();
    expect(() => captureBookCommand(Object.create(command))).toThrow();
  });
});
