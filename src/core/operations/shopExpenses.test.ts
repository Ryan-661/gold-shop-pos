import { describe, expect, it, vi } from "vitest";
import expensePolicy from "../../config/expense-categories.json";
import type { SavedExpense } from "../../services/shopExpenses";
import {
  expectedBookCash,
  totalBookTransactions,
  type BookTransaction,
} from "./dailyBooks";
import { expenseVoucherHtml, expenseVoucherSections } from "./expenseVoucher";
import {
  buildOperationsInspection,
  type OperationsBookDayInput,
} from "./operationsDesk";
import {
  captureCorrectionCommand,
  correctionOriginalText,
  planOwnerCorrection,
  type CorrectionContext,
} from "./ownerCorrections";
import {
  captureExpenseCommand,
  captureExpensePayment,
  EXPENSE_CATEGORIES,
  EXPENSE_POLICY_VERSION,
  ExpenseError,
  isExpenseCategory,
  type ExpenseCommand,
} from "./shopExpenses";

const randomUUID = () => crypto.randomUUID();
const VALID_DATE = "2026-12-11";
const VALID_UTC = "2026-12-11T04:30:00.000Z";
const BASIS_HASH = "a".repeat(64);

function makeCommand(overrides: Record<string, unknown> = {}): ExpenseCommand {
  return captureExpenseCommand({
    policyVersion: EXPENSE_POLICY_VERSION,
    categoryPolicyVersion: expensePolicy.version,
    retryId: randomUUID(),
    date: VALID_DATE,
    category: "utilities",
    payee: "TEST YESC ရန်ကုန်လျှပ်စစ်",
    description: "TEST December shop electricity bill",
    totalMmk: "125000",
    payment: {
      cash: "125000",
      mmqr: "0",
      bank: "0",
      provider: null,
      electronicVerified: false,
    },
    ...overrides,
  });
}

function makeSavedExpense(
  commandOverrides: Record<string, unknown> = {},
): SavedExpense {
  const command = makeCommand(commandOverrides);
  return {
    id: randomUUID(),
    reference: "EXP-000001",
    counter: "1",
    prepared: {
      id: command.retryId,
      command,
      actorId: "owner-1",
      branchId: "branch-1",
      deviceId: "device-1",
      preparedAtUtc: VALID_UTC,
    },
    atUtc: VALID_UTC,
  };
}

describe("shopExpenses domain validation", () => {
  it("accepts all 6 configured expense categories and Myanmar digit amounts", () => {
    for (const cat of EXPENSE_CATEGORIES) {
      expect(isExpenseCategory(cat)).toBe(true);
      const cmd = makeCommand({
        category: cat,
        totalMmk: "၁၂၅၀၀၀",
        payment: {
          cash: "၇၅၀၀၀",
          mmqr: "၂၅၀၀၀",
          bank: "၂၅၀၀၀",
          provider: "TEST KBZPay + AYA Bank",
          electronicVerified: true,
        },
      });
      expect(cmd.category).toBe(cat);
      expect(cmd.totalMmk).toBe("125000");
      expect(cmd.payment).toEqual({
        cash: "75000",
        mmqr: "25000",
        bank: "25000",
        provider: "TEST KBZPay + AYA Bank",
        electronicVerified: true,
      });
      expect(Object.isFrozen(cmd)).toBe(true);
      expect(Object.isFrozen(cmd.payment)).toBe(true);
    }
  });

  it("rejects zero, negative, fractional, or mismatched payment allocations", () => {
    expect(() => makeCommand({ totalMmk: "0" })).toThrow(ExpenseError);
    expect(() => makeCommand({ totalMmk: "-1000" })).toThrow(ExpenseError);
    expect(() => makeCommand({ totalMmk: "1000.5" })).toThrow(ExpenseError);
    expect(() =>
      captureExpensePayment(
        {
          cash: "50000",
          mmqr: "20000",
          bank: "0",
          provider: "KBZPay",
          electronicVerified: true,
        },
        "100000",
      ),
    ).toThrow("invalid_expense");
  });

  it("enforces electronicVerified and provider rules strictly", () => {
    // Electronic allocation without verification is rejected
    expect(() =>
      captureExpensePayment(
        {
          cash: "0",
          mmqr: "50000",
          bank: "0",
          provider: "KBZPay",
          electronicVerified: false,
        },
        "50000",
      ),
    ).toThrow("invalid_expense");

    // Pure cash with electronicVerified=true or non-empty provider is rejected
    expect(() =>
      captureExpensePayment(
        {
          cash: "50000",
          mmqr: "0",
          bank: "0",
          provider: null,
          electronicVerified: true,
        },
        "50000",
      ),
    ).toThrow("invalid_expense");

    expect(() =>
      captureExpensePayment(
        {
          cash: "50000",
          mmqr: "0",
          bank: "0",
          provider: "KBZPay",
          electronicVerified: false,
        },
        "50000",
      ),
    ).toThrow("invalid_expense");
  });

  it("rejects unknown categories, blank payee/description, control characters, and hostile getters", () => {
    expect(isExpenseCategory("marketing")).toBe(false);
    expect(() => makeCommand({ category: "marketing" })).toThrow(
      "invalid_expense",
    );
    expect(() => makeCommand({ payee: "   " })).toThrow("invalid_expense");
    expect(() => makeCommand({ description: "" })).toThrow("invalid_expense");
    expect(() => makeCommand({ payee: "Vendor\u0000" })).toThrow(
      "invalid_expense",
    );
    expect(() => makeCommand({ payee: "x".repeat(161) })).toThrow(
      "invalid_expense",
    );
    expect(() => makeCommand({ description: "x".repeat(301) })).toThrow(
      "invalid_expense",
    );

    const getter = vi.fn(() => "utilities");
    const hostile = {};
    Object.defineProperty(hostile, "category", {
      get: getter,
      enumerable: true,
    });
    expect(() => captureExpenseCommand(hostile)).toThrow("invalid_expense");
    expect(getter).not.toHaveBeenCalled();
  });
});

describe("expenseVoucher A5 formatting & CSP", () => {
  it("renders bilingual A5 HTML with strict CSP, escaped fields, and exact MMK totals", () => {
    const saved = makeSavedExpense({
      category: "packaging_supplies",
      payee: "TEST <Box & Velvet> 'Co'",
      description: 'TEST "A5" ring boxes & pouches',
      totalMmk: "180000",
      payment: {
        cash: "80000",
        mmqr: "100000",
        bank: "0",
        provider: "KBZPay <Merchant>",
        electronicVerified: true,
      },
    });

    for (const lang of ["en", "my"] as const) {
      const sections = expenseVoucherSections(
        saved.prepared.command,
        lang,
        saved.reference,
        saved.atUtc,
      );
      expect(sections).toHaveLength(2);
      expect(sections[0]!.rows[0]![1]).toBe("EXP-000001");

      const html = expenseVoucherHtml(
        saved,
        lang,
        "data:font/woff2;base64,AAAA",
      );
      expect(html).toContain(`lang="${lang}"`);
      expect(html).toContain("default-src 'none'");
      expect(html).toContain("@page{size:A5;");
      expect(html).toContain("EXP-000001");
      expect(html).toContain("180,000");
      expect(html).toContain("80,000");
      expect(html).toContain("100,000");
      expect(html).toContain("&lt;Box &amp; Velvet&gt; &#39;Co&#39;");
      expect(html).not.toContain("<Merchant>");
      expect(html).toContain("KBZPay &lt;Merchant&gt;");
    }
  });
});

describe("Daily Books, Operations Desk & Narrow Owner Corrections expense integration", () => {
  it("deducts cashExpensePayouts, adds cashExpenseReversals, and routes MMQR/bank outflows", () => {
    const entries: readonly BookTransaction[] = [
      {
        id: randomUUID(),
        recordId: randomUUID(),
        reference: "EXP-000001",
        atUtc: "2026-12-11T03:00:00.000Z",
        customer: "TEST Electric Office",
        item: "TEST Electricity",
        kind: "expense_out",
        cash: "120000",
        mmqr: "30000",
        bank: "50000",
        total: "200000",
        principal: "0",
        interest: "0",
      },
      {
        id: randomUUID(),
        recordId: randomUUID(),
        reference: "EXP-000002",
        atUtc: "2026-12-11T03:30:00.000Z",
        customer: "TEST Stationery",
        item: "TEST Paper rolls",
        kind: "expense_out",
        cash: "45000",
        mmqr: "0",
        bank: "0",
        total: "45000",
        principal: "0",
        interest: "0",
      },
      {
        id: randomUUID(),
        recordId: randomUUID(),
        reference: "EXP-000002",
        atUtc: "2026-12-11T04:00:00.000Z",
        customer: "TEST Stationery",
        item: "TEST Paper rolls",
        kind: "expense_reversal",
        cash: "45000",
        mmqr: "0",
        bank: "0",
        total: "45000",
        principal: "0",
        interest: "0",
      },
    ];

    const totals = totalBookTransactions(entries);
    expect(totals.cashExpensePayouts).toBe("165000");
    expect(totals.expensePayouts).toBe("245000");
    expect(totals.cashExpenseReversals).toBe("45000");
    expect(totals.mmqrOut).toBe("30000");
    expect(totals.bankOut).toBe("50000");

    // Net drawer impact: 500,000 - 165,000 + 45,000 = 380,000
    expect(expectedBookCash("500000", totals, "0", "0")).toBe("380000");

    const bookDay: OperationsBookDayInput = {
      date: VALID_DATE,
      entries,
      events: [],
      lastClose: null,
      closeStale: false,
      availableDates: [VALID_DATE],
      snapshot: {
        revision: "1",
        sourceIds: entries.map((e) => e.id),
        sourceDigest: BASIS_HASH,
        date: VALID_DATE,
        basis: BASIS_HASH,
        opening: "500000",
        cashIn: "0",
        cashOut: "0",
        expected: "380000",
        totals,
      },
    };

    const inspection = buildOperationsInspection({
      today: VALID_DATE,
      postingEnabled: true,
      recoveryLocked: false,
      request: { date: null, customerSearch: "", customerId: null },
      shopItems: [],
      sales: [],
      pawns: [],
      todayBook: bookDay,
      selectedBook: bookDay,
    });
    expect(inspection.todayActivity.expenseCount).toBe(2);
    expect(inspection.todayActivity.expenseReversalCount).toBe(1);
    expect(inspection.todayActivity.grossExpensesMmk).toBe("245000");
    expect(inspection.todayActivity.cashExpenseReversalsMmk).toBe("45000");
    expect(inspection.todayActivity.netExpensesMmk).toBe("200000");
    expect(inspection.todayPaymentChannels.cash.expensePayoutsOutMmk).toBe(
      "165000",
    );
    expect(inspection.todayPaymentChannels.cash.expenseReversalsInMmk).toBe(
      "45000",
    );
    expect(inspection.todayPaymentChannels.cash.netMovementMmk).toBe("-120000");
  });

  it("plans descriptive payee/description annotations and all-cash reversals while blocking non-cash expense reversals", () => {
    const cashExpense = makeSavedExpense();
    const context: CorrectionContext = {
      kind: "expense",
      targetId: cashExpense.id,
      reference: cashExpense.reference,
      revision: "0",
      lastCorrectionId: null,
      expense: cashExpense,
      reversed: false,
    };

    expect(correctionOriginalText(context, "customer_name")).toBe(
      cashExpense.prepared.command.payee,
    );
    expect(correctionOriginalText(context, "item_description")).toBe(
      cashExpense.prepared.command.description,
    );
    expect(() => correctionOriginalText(context, "customer_phone")).toThrow(
      "invalid_correction",
    );

    const describeCmd = captureCorrectionCommand({
      retryId: randomUUID(),
      kind: "expense",
      targetId: cashExpense.id,
      date: VALID_DATE,
      expectedBasis: BASIS_HASH,
      operation: "describe",
      reason: "TEST clarify vendor branch",
      field: "customer_name",
      replacement: "TEST YESC Pabedan Office",
      sameCustomer: true,
      cashHandedOver: false,
      originalItemReceived: false,
    });
    const describePlan = planOwnerCorrection(context, describeCmd, VALID_UTC);
    expect(describePlan).toMatchObject({
      revision: "1",
      refund: "0",
      stockRestored: false,
      previousText: cashExpense.prepared.command.payee,
    });

    const reverseCmd = captureCorrectionCommand({
      retryId: randomUUID(),
      kind: "expense",
      targetId: cashExpense.id,
      date: VALID_DATE,
      expectedBasis: BASIS_HASH,
      operation: "reverse",
      reason: "TEST vendor refunded cash duplicate bill",
      field: null,
      replacement: null,
      sameCustomer: false,
      cashHandedOver: true,
      originalItemReceived: false,
    });
    const reversePlan = planOwnerCorrection(context, reverseCmd, VALID_UTC);
    expect(reversePlan).toMatchObject({
      revision: "1",
      refund: "125000",
      stockRestored: false,
    });

    // Already reversed cannot be reversed again
    expect(() =>
      planOwnerCorrection(
        { ...context, reversed: true },
        reverseCmd,
        VALID_UTC,
      ),
    ).toThrow("correction_unavailable");

    // Mixed / electronic expenses cannot use cash reversal
    const mixedExpense = makeSavedExpense({
      totalMmk: "125000",
      payment: {
        cash: "25000",
        mmqr: "100000",
        bank: "0",
        provider: "KBZPay",
        electronicVerified: true,
      },
    });
    expect(() =>
      planOwnerCorrection(
        {
          ...context,
          targetId: mixedExpense.id,
          expense: mixedExpense,
        },
        { ...reverseCmd, targetId: mixedExpense.id },
        VALID_UTC,
      ),
    ).toThrow("correction_unavailable");
  });
});
