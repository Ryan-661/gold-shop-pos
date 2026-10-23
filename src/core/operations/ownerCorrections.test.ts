import { expect, it, vi } from "vitest";
import {
  captureCorrectionCommand,
  planOwnerCorrection,
  type CorrectionCommand,
  type CorrectionContext,
} from "./ownerCorrections";
import {
  fixtureSaleCommand,
  saleFixtureId,
} from "../gold/jewelryCheckout.test-support";
import {
  pawnFixtureState,
  pawnFixtureCommand,
  pawnFixtureAt,
} from "../pawn/desk.test-support";
import { planPawnAction, assessPawn } from "../pawn/desk";
const command = (
  patch: Partial<CorrectionCommand> = {},
): CorrectionCommand => ({
  retryId: saleFixtureId,
  targetId: saleFixtureId,
  kind: "sale",
  date: "2026-01-01",
  expectedBasis: "a".repeat(64),
  operation: "reverse",
  reason: "TEST mistaken sale",
  field: null,
  replacement: null,
  sameCustomer: false,
  cashHandedOver: true,
  originalItemReceived: true,
  ...patch,
});
function saleContext(): Extract<CorrectionContext, { kind: "sale" }> {
  const c = fixtureSaleCommand();
  return {
    kind: "sale",
    targetId: saleFixtureId,
    reference: "SALE-000001",
    revision: "0",
    lastCorrectionId: null,
    reversed: false,
    sale: {
      version: "JEWELRY-SALE-V1",
      id: saleFixtureId,
      reference: "SALE-000001",
      counter: "1",
      actorId: "owner",
      branchId: "branch",
      deviceId: "device",
      atUtc: "2026-01-01T05:00:00Z",
      command: { ...c, payment: { ...c.payment, tender: "1000000" } },
      checkout: c.review.checkout,
    },
  };
}
it("refunds 937500 applied MMK, excluding 1000000 tender/change, without changing exact evidence", () => {
  const context = saleContext(),
    before = JSON.stringify(context),
    plan = planOwnerCorrection(context, command(), "2026-01-01T05:00:00Z");
  expect(plan).toMatchObject({
    refund: "937500",
    stockRestored: true,
    pawnAfter: null,
  });
  expect(JSON.stringify(context)).toBe(before);
  expect(Object.isFrozen(plan)).toBe(true);
});
it.each([
  { cashHandedOver: false },
  { originalItemReceived: false },
  { reason: "" },
  { operation: "create" },
  { field: "principal" },
  { unexpected: true },
  { replacement: 123 },
])("rejects incomplete/unsupported runtime command %j", (patch) => {
  expect(() => captureCorrectionCommand({ ...command(), ...patch })).toThrow(
    "invalid_correction",
  );
});
it.each([null, undefined, 1, 1n, [], new String("sale"), () => "sale"])(
  "rejects unintended runtime commands",
  (value) => {
    expect(() => captureCorrectionCommand(value)).toThrow("invalid_correction");
  },
);
it("does not invoke inherited/accessor/coercion hooks", () => {
  const getter = vi.fn(() => true),
    hook = vi.fn(() => "sale");
  const accessor = Object.defineProperty({ ...command() }, "cashHandedOver", {
    get: getter,
  });
  for (const c of [
    accessor,
    { ...command(), kind: { toString: hook } },
    Object.create(command()),
  ])
    expect(() => captureCorrectionCommand(c)).toThrow("invalid_correction");
  expect(getter).not.toHaveBeenCalled();
  expect(hook).not.toHaveBeenCalled();
});
it.each(["mmqr", "bank"] as const)(
  "rejects %s/mixed original sale payments",
  (method) => {
    const c = saleContext();
    const context = {
      ...c,
      sale: {
        ...c.sale,
        command: {
          ...c.sale.command,
          payment: {
            ...c.sale.command.payment,
            cash: "937499",
            [method]: "1",
            electronicReceived: true,
          },
        },
      },
    };
    expect(() =>
      planOwnerCorrection(context, command(), "2026-01-01T05:00:00Z"),
    ).toThrow("correction_unavailable");
  },
);
it("restores Day-35 principal/bracket state and original issue-date clock, including saved rounding effects", () => {
  const before = pawnFixtureState("1005000"),
    c = {
      ...pawnFixtureCommand("payment", 35, "1", "231200"),
      principalIntent: "201000",
    },
    paid = planPawnAction(before, c, pawnFixtureAt(35));
  expect(paid.financial).toMatchObject({
    exactInterest: { numerator: "30150", denominator: "1" },
    roundedInterest: "30200",
    roundingAdjustment: { numerator: "50", denominator: "1" },
    interestApplied: "30200",
    principalApplied: "201000",
  });
  const context: CorrectionContext = {
    kind: "pawn",
    targetId: c.contractId,
    reference: before.contract.reference,
    revision: paid.state.revision,
    state: paid.state,
    beforePayment: before,
    lastEvent: {
      id: saleFixtureId,
      contractId: c.contractId,
      revision: paid.state.revision,
      actorId: saleFixtureId,
      branchId: saleFixtureId,
      deviceId: saleFixtureId,
      atUtc: pawnFixtureAt(35),
      command: c,
      financial: paid.financial,
      dueDateAfter: paid.state.dueDate,
      principalAfter: paid.state.principal,
    },
  };
  const plan = planOwnerCorrection(
    context,
    command({
      kind: "pawn",
      targetId: c.contractId,
      date: "2026-02-16",
      originalItemReceived: false,
    }),
    pawnFixtureAt(46),
  );
  expect(plan).toMatchObject({
    refund: "231200",
    interest: "30200",
    principal: "201000",
    debtAfter: { principal: "1005000", interest: "40200" },
    stockRestored: false,
  });
  expect({ ...plan.pawnAfter, revision: before.revision }).toEqual(before);
  expect(assessPawn(plan.pawnAfter!, "2026-02-16").elapsedDays).toBe(46);
  for (const changed of [
    { ...context, revision: "3" },
    { ...context, beforePayment: null },
    {
      ...context,
      state: { ...context.state, returnedAtUtc: pawnFixtureAt(40) },
    },
  ])
    expect(() =>
      planOwnerCorrection(
        changed,
        command({
          kind: "pawn",
          targetId: c.contractId,
          date: "2026-02-16",
          originalItemReceived: false,
        }),
        pawnFixtureAt(46),
      ),
    ).toThrow("correction_unavailable");
});
it("same-customer annotations retain original text and cannot impersonate a financial edit", () => {
  const context = saleContext(),
    c = command({
      operation: "describe",
      field: "customer_name",
      replacement: "TEST corrected spelling",
      sameCustomer: true,
      cashHandedOver: false,
      originalItemReceived: false,
    });
  const p = planOwnerCorrection(context, c, "2026-01-01T05:00:00Z");
  expect(p).toMatchObject({
    refund: "0",
    stockRestored: false,
    previousText: context.sale.command.customer.name,
  });
  expect(() => captureCorrectionCommand({ ...c, sameCustomer: false })).toThrow(
    "invalid_correction",
  );
});
