import { describe, expect, it } from "vitest";
import { exactRational } from "../common";
import { mmkDecimal } from "../money/money";
import { calculateFutureInterest } from "./calculations";
import {
  actor,
  ledger,
  payment,
  policy,
  snapshot,
} from "./fixtures.test-support";
import {
  appendPawnExtension,
  appendPawnPayment,
  summarizePawnLedger,
  type PawnExtensionInput,
  type PawnLedger,
  type PawnPaymentEvent,
} from "./ledger";
import { createPawnPolicySnapshot } from "./policy";

function extension(
  id = "extension-1",
  paymentId = "payment-1",
  date = "2027-03-28",
): PawnExtensionInput {
  return {
    id,
    paymentId,
    newPolicySnapshot: snapshot(),
    recordedBy: actor(date),
    approvalId: "approval-1",
    reason: "Customer requests another period",
  };
}

function paidLedger() {
  return appendPawnPayment(ledger(), payment("payment-1", "480000"));
}

describe("append-only pawn calculation ledger", () => {
  it("preserves the original contract and multiple partial payments", () => {
    const original = ledger();
    const first = appendPawnPayment(original, payment("payment-1", "1000000"));
    const savedFirst = JSON.stringify(first);
    const second = appendPawnPayment(first, payment("payment-2", "100000", 6));
    expect(original.events).toHaveLength(0);
    expect(JSON.stringify(first)).toBe(savedFirst);
    expect(second.events).toHaveLength(2);
    expect(summarizePawnLedger(second)).toMatchObject({
      originalPrincipalMmk: "4000000",
      outstandingPrincipalMmk: "3380000",
      principalPaidMmk: "620000",
      interestPaidMmk: "480000",
      unpaidAccruedInterestMmk: "0",
      originalDueDate: "2027-03-23",
      currentDueDate: "2027-03-23",
    });
    expect(second.events[1]).toMatchObject({
      principalBeforeMmk: "3480000",
      principalAfterMmk: "3380000",
      interestPaidMmk: "0",
      additionalAccruedMonths: 0,
    });
    const firstBalance = summarizePawnLedger(first);
    expect(
      calculateFutureInterest(
        firstBalance.outstandingPrincipalMmk,
        firstBalance.currentPolicySnapshot,
        1,
      ),
    ).toEqual(exactRational("69600", "1"));
    expect(Object.isFrozen(second.events)).toBe(true);
    expect(Object.isFrozen(second.events[0])).toBe(true);
    expect(Reflect.set(second.contract, "principalMmk", "0")).toBe(false);
  });

  it("accrues only additional months on the remaining principal", () => {
    const first = appendPawnPayment(
      ledger(),
      payment("payment-1", "1080000", 1, "2026-10-23"),
    );
    const second = appendPawnPayment(
      first,
      payment("payment-2", "60000", 2, "2026-11-23"),
    );
    expect(second.events[1]).toMatchObject({
      principalBeforeMmk: "3000000",
      accruedInterestBeforeMmk: "60000",
      additionalAccruedMonths: 1,
    });
    expect(summarizePawnLedger(second)).toMatchObject({
      outstandingPrincipalMmk: "3000000",
      principalPaidMmk: "1000000",
      interestPaidMmk: "140000",
      unpaidAccruedInterestMmk: "0",
    });
  });

  it("carries unpaid interest across multiple payments without compounding or double charging", () => {
    const first = appendPawnPayment(
      ledger(),
      payment("payment-1", "50000", 1, "2026-10-23"),
    );
    const second = appendPawnPayment(
      first,
      payment("payment-2", "30000", 1, "2026-10-23"),
    );
    const third = appendPawnPayment(
      second,
      payment("payment-3", "80000", 2, "2026-11-23"),
    );
    expect(second.events[1]).toMatchObject({
      accruedInterestBeforeMmk: "30000",
      additionalAccruedMonths: 0,
      principalPaidMmk: "0",
    });
    expect(summarizePawnLedger(third)).toMatchObject({
      interestPaidMmk: "160000",
      outstandingPrincipalMmk: "4000000",
      unpaidAccruedInterestMmk: "0",
    });
    expect(first.events).toHaveLength(1);
  });

  it("records full repayment without releasing collateral or changing lifecycle status", () => {
    const result = appendPawnPayment(ledger(), payment("payment-1", "4480000"));
    expect(summarizePawnLedger(result)).toMatchObject({
      outstandingPrincipalMmk: "0",
      principalPaidMmk: "4000000",
      interestPaidMmk: "480000",
      unpaidAccruedInterestMmk: "0",
    });
    expect(result.events.map((event) => event.kind)).toEqual([
      "payment_recorded",
    ]);
    expect(() => appendPawnExtension(result, extension())).toThrow(
      "pawn_no_outstanding_principal",
    );
  });

  it("extends from 23 March to 23 September even when paid on 28 March", () => {
    const paid = paidLedger();
    const extended = appendPawnExtension(paid, extension());
    expect(extended.events[1]).toMatchObject({
      oldDueDate: "2027-03-23",
      newDueDate: "2027-09-23",
      paymentId: "payment-1",
      recordedBy: { businessDate: "2027-03-28" },
    });
    expect(paid.contract.dueDate).toBe("2027-03-23");
    expect(paid.events).toHaveLength(1);
  });

  it("preserves successive due dates and each extension's rate snapshot", () => {
    const laterPolicy = createPawnPolicySnapshot(
      policy({ version: "2", monthlyInterestRate: exactRational("1", "40") }),
      actor("2027-03-28"),
    );
    const first = appendPawnExtension(paidLedger(), {
      ...extension(),
      newPolicySnapshot: laterPolicy,
    });
    const paidAgain = appendPawnPayment(
      first,
      payment("payment-2", "600000", 6, "2027-09-28"),
    );
    const second = appendPawnExtension(
      paidAgain,
      extension("extension-2", "payment-2", "2027-09-28"),
    );
    expect(
      second.events
        .filter((event) => event.kind === "extension_recorded")
        .map((event) => [
          event.oldDueDate,
          event.newDueDate,
          event.newPolicySnapshot.monthlyInterestRate,
        ]),
    ).toEqual([
      ["2027-03-23", "2027-09-23", exactRational("1", "40")],
      ["2027-09-23", "2028-03-23", exactRational("1", "50")],
    ]);
    expect(second.events[2]).toMatchObject({
      interestPaidMmk: "600000",
      policySnapshot: { policyVersion: "2" },
    });
    expect(second.contract.policySnapshot.monthlyInterestRate).toEqual(
      exactRational("1", "50"),
    );
    expect(summarizePawnLedger(second)).toMatchObject({
      originalDueDate: "2027-03-23",
      currentDueDate: "2028-03-23",
      interestPaidMmk: "1080000",
    });
  });

  it("uses custom extension lengths for the next accrual period", () => {
    const next = snapshot({
      monthlyInterestRate: exactRational("9", "500"),
      termMonths: 4,
      extensionMonths: 3,
    });
    const extended = appendPawnExtension(paidLedger(), {
      ...extension(),
      newPolicySnapshot: next,
    });
    expect(summarizePawnLedger(extended)).toMatchObject({
      currentDueDate: "2027-06-23",
      periodMonths: 3,
      applicableMonthsInPeriod: 0,
    });
    const result = appendPawnPayment(
      extended,
      payment("payment-2", "216000", 3, "2027-06-23"),
    );
    expect(result.events[2]).toMatchObject({
      interestPaidMmk: "216000",
      principalPaidMmk: "0",
    });
  });

  it("requires full current-period interest, associated payment and approval reference for extensions", () => {
    expect(() => appendPawnExtension(ledger(), extension())).toThrow(
      "pawn_period_interest_not_paid",
    );
    expect(() =>
      appendPawnExtension(
        appendPawnPayment(ledger(), payment("payment-1", "100000")),
        extension(),
      ),
    ).toThrow("pawn_period_interest_not_paid");
    expect(() =>
      appendPawnExtension(
        paidLedger(),
        extension("extension-1", "other-payment"),
      ),
    ).toThrow("pawn_extension_payment_mismatch");
    expect(() =>
      appendPawnExtension(paidLedger(), { ...extension(), approvalId: "" }),
    ).toThrow("pawn_extension_approval_reference_required");
    const extended = appendPawnExtension(paidLedger(), extension());
    expect(() =>
      appendPawnExtension(extended, extension("extension-2")),
    ).toThrow("pawn_period_interest_not_paid");
  });

  it("rejects duplicate IDs, cross-pawn events, cross-branch actors and altered allocations", () => {
    const paid = paidLedger();
    expect(() => appendPawnPayment(paid, payment("payment-1", "100"))).toThrow(
      "duplicate_or_invalid_pawn_event_id",
    );
    expect(() =>
      appendPawnPayment(ledger(), {
        ...payment("payment-1", "480000"),
        recordedBy: { ...actor(), branchId: "other" },
      }),
    ).toThrow("pawn_event_branch_mismatch");
    const original = paid.events[0];
    if (original?.kind !== "payment_recorded")
      throw new Error("missing fixture payment");
    const tampered = (changes: Partial<PawnPaymentEvent>): PawnLedger => ({
      ...paid,
      events: [{ ...original, ...changes }],
    });
    expect(() => summarizePawnLedger(tampered({ pawnId: "other" }))).toThrow(
      "invalid_pawn_event_chain",
    );
    expect(() => summarizePawnLedger(tampered({ sequence: 2 }))).toThrow(
      "invalid_pawn_event_chain",
    );
    expect(() =>
      summarizePawnLedger(tampered({ principalPaidMmk: mmkDecimal("1") })),
    ).toThrow("invalid_pawn_payment_snapshot");
    expect(() =>
      summarizePawnLedger(
        tampered({
          policySnapshot: snapshot({
            monthlyInterestRate: exactRational("1", "40"),
          }),
        }),
      ),
    ).toThrow("invalid_pawn_payment_snapshot");
  });

  it("validates extension date chains and supports JSON round trips", () => {
    const extended = appendPawnExtension(paidLedger(), extension());
    const original = extended.events[1];
    if (original?.kind !== "extension_recorded")
      throw new Error("missing fixture extension");
    expect(() =>
      summarizePawnLedger({
        ...extended,
        events: [
          extended.events[0]!,
          { ...original, newDueDate: "2027-09-28" },
        ],
      }),
    ).toThrow("invalid_pawn_extension_snapshot");
    // Deserialization still requires a future structural parser; replay checks financial consistency.
    const restored = JSON.parse(JSON.stringify(extended)) as PawnLedger;
    expect(summarizePawnLedger(restored)).toEqual(
      summarizePawnLedger(extended),
    );
  });

  it("checks split payment totals and copies mutable input evidence", () => {
    const input = payment("payment-1", "480000");
    expect(() =>
      appendPawnPayment(ledger(), { ...input, paymentLines: [] }),
    ).toThrow("pawn_payment_lines_mismatch");
    const method = { kind: "other" as const, code: "test-method" };
    const lines = [
      {
        id: "cash",
        amountMmk: mmkDecimal("200000"),
        direction: "in" as const,
        method: { kind: "cash" as const },
      },
      {
        id: "other",
        amountMmk: mmkDecimal("280000"),
        direction: "in" as const,
        method,
      },
    ];
    const result = appendPawnPayment(ledger(), {
      ...input,
      paymentLines: lines,
    });
    method.code = "changed";
    expect(result.events[0]).toMatchObject({
      paymentLines: [
        { amountMmk: "200000" },
        { amountMmk: "280000", method: { code: "test-method" } },
      ],
    });
    expect(() =>
      appendPawnPayment(ledger(), {
        ...input,
        paymentLines: [{ ...lines[0]!, direction: "out" }],
      }),
    ).toThrow();
  });

  it("blocks regressions, overdue accrual and unconfirmed fractional settlement", () => {
    expect(() =>
      appendPawnPayment(paidLedger(), payment("payment-2", "100", 5)),
    ).toThrow("pawn_accrual_period_regression");
    expect(() =>
      appendPawnPayment(ledger(), payment("payment-1", "100", 7)),
    ).toThrow("pawn_late_interest_rule_required");
    expect(() =>
      appendPawnPayment(ledger(), payment("payment-1", "100", 1.5)),
    ).toThrow("invalid_pawn_whole_months");
    expect(() =>
      appendPawnPayment(ledger(snapshot(), "1"), payment("payment-1", "1", 1)),
    ).toThrow("pawn_rounding_rule_required");
  });
});
