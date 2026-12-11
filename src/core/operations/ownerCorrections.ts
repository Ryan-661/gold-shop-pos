import { freezeInventory } from "../gold/inventoryRegistration";
import { myanmarRateDate } from "../gold/shopRateDay";
import {
  bookFields,
  bookId,
  bookMoney,
  bookText,
  bookDate,
} from "./dailyBooks";
import { assessPawn, pawnMoney, type PawnState } from "../pawn/desk";
import type { PawnEvent } from "../../services/pawnDesk";
import type { SavedJewelrySale } from "../../services/jewelrySale";
import type { SavedExpense } from "../../services/shopExpenses";

export type CorrectionCode =
  | "invalid_correction"
  | "correction_unavailable"
  | "correction_stale"
  | "correction_storage_unavailable"
  | "authorization_denied";
export class CorrectionError extends Error {
  constructor(readonly code: CorrectionCode = "invalid_correction") {
    super(code);
  }
}
export function correctionFail(
  code: CorrectionCode = "invalid_correction",
): never {
  throw new CorrectionError(code);
}
export type CorrectionKind = "sale" | "pawn" | "expense";
export type CorrectionField =
  "customer_name" | "customer_address" | "customer_phone" | "item_description";
export interface CorrectionCommand {
  readonly retryId: string;
  readonly kind: CorrectionKind;
  readonly targetId: string;
  readonly date: string;
  readonly expectedBasis: string;
  readonly operation: "describe" | "reverse";
  readonly reason: string;
  readonly field: CorrectionField | null;
  readonly replacement: string | null;
  readonly sameCustomer: boolean;
  readonly cashHandedOver: boolean;
  readonly originalItemReceived: boolean;
}
export function captureCorrectionCommand(value: unknown): CorrectionCommand {
  try {
    const d = bookFields(value, [
      "retryId",
      "kind",
      "targetId",
      "date",
      "expectedBasis",
      "operation",
      "reason",
      "field",
      "replacement",
      "sameCustomer",
      "cashHandedOver",
      "originalItemReceived",
    ]);
    if (
      (d.kind !== "sale" && d.kind !== "pawn" && d.kind !== "expense") ||
      (d.operation !== "describe" && d.operation !== "reverse") ||
      typeof d.expectedBasis !== "string" ||
      !/^[a-f0-9]{64}$/.test(d.expectedBasis) ||
      [d.sameCustomer, d.cashHandedOver, d.originalItemReceived].some(
        (v) => typeof v !== "boolean",
      )
    )
      return correctionFail();
    const descriptive = d.operation === "describe";
    const allowedFields =
      d.kind === "expense"
        ? ["customer_name", "item_description"]
        : [
            "customer_name",
            "customer_address",
            "customer_phone",
            "item_description",
          ];
    if (
      descriptive
        ? !allowedFields.includes(d.field as string) ||
          typeof d.field !== "string" ||
          typeof d.replacement !== "string" ||
          d.sameCustomer !== true ||
          d.cashHandedOver ||
          d.originalItemReceived
        : d.field !== null ||
          d.replacement !== null ||
          d.sameCustomer ||
          d.cashHandedOver !== true ||
          d.originalItemReceived !== (d.kind === "sale")
    )
      return correctionFail();
    return freezeInventory({
      retryId: bookId(d.retryId),
      kind: d.kind,
      targetId: bookId(d.targetId),
      date: bookDate(d.date),
      expectedBasis: d.expectedBasis,
      operation: d.operation,
      reason: bookText(d.reason, 300),
      field: d.field,
      replacement: descriptive
        ? bookText(
            d.replacement,
            d.field === "customer_phone"
              ? 80
              : d.field === "customer_name"
                ? 160
                : 500,
          )
        : null,
      sameCustomer: d.sameCustomer,
      cashHandedOver: d.cashHandedOver,
      originalItemReceived: d.originalItemReceived,
    } as CorrectionCommand);
  } catch (e) {
    if (e instanceof CorrectionError) throw e;
    return correctionFail();
  }
}
export type CorrectionContext =
  | {
      readonly kind: "sale";
      readonly targetId: string;
      readonly reference: string;
      readonly revision: string;
      readonly lastCorrectionId: string | null;
      readonly sale: SavedJewelrySale;
      readonly reversed: boolean;
    }
  | {
      readonly kind: "pawn";
      readonly targetId: string;
      readonly reference: string;
      readonly revision: string;
      readonly state: PawnState;
      readonly lastEvent: PawnEvent;
      readonly beforePayment: PawnState | null;
    }
  | {
      readonly kind: "expense";
      readonly targetId: string;
      readonly reference: string;
      readonly revision: string;
      readonly lastCorrectionId: string | null;
      readonly expense: SavedExpense;
      readonly reversed: boolean;
    };
export interface CorrectionPlan {
  readonly revision: string;
  readonly refund: string;
  readonly principal: string;
  readonly interest: string;
  readonly stockRestored: boolean;
  readonly pawnAfter: PawnState | null;
  readonly debtAfter: {
    readonly principal: string;
    readonly interest: string;
  } | null;
  readonly previousText: string | null;
}
export function correctionOriginalText(
  c: CorrectionContext,
  field: CorrectionField,
): string {
  if (c.kind === "expense") {
    const cmd = c.expense.prepared.command;
    if (field === "customer_name") return cmd.payee;
    if (field === "item_description") return cmd.description;
    return correctionFail();
  }
  const customer =
    c.kind === "sale"
      ? c.sale.command.customer
      : c.state.contract.draft.customer;
  return field === "customer_name"
    ? customer.name
    : field === "customer_address"
      ? customer.address
      : field === "customer_phone"
        ? (customer.phone ?? "")
        : c.kind === "sale"
          ? c.sale.command.review.item.draft.title
          : c.state.contract.draft.description;
}
/** Appending a correction never mutates original customer identity, pricing or captured measurements. */
export function planOwnerCorrection(
  context: CorrectionContext,
  input: CorrectionCommand,
  atUtc: string,
): CorrectionPlan {
  const c = captureCorrectionCommand(input);
  if (
    c.date !== myanmarRateDate(atUtc) ||
    c.kind !== context.kind ||
    c.targetId !== context.targetId
  )
    return correctionFail("correction_stale");
  const revision = (BigInt(context.revision) + 1n).toString();
  if (BigInt(revision) > 10000n)
    return correctionFail("correction_unavailable");
  let refund = "0",
    principal = "0",
    interest = "0",
    pawnAfter =
      context.kind === "pawn"
        ? freezeInventory({ ...context.state, revision })
        : null;
  if (c.operation === "reverse") {
    if (context.kind === "sale") {
      const p = context.sale.command.payment;
      if (
        context.reversed ||
        bookMoney(p.mmqr) !== "0" ||
        bookMoney(p.bank) !== "0" ||
        BigInt(bookMoney(p.cash)) *
          BigInt(context.sale.checkout.payable.denominator) !==
          BigInt(context.sale.checkout.payable.numerator)
      )
        return correctionFail("correction_unavailable");
      refund = bookMoney(p.cash);
    } else if (context.kind === "expense") {
      const cmd = context.expense.prepared.command;
      const p = cmd.payment;
      if (
        context.reversed ||
        bookMoney(p.mmqr) !== "0" ||
        bookMoney(p.bank) !== "0" ||
        bookMoney(p.cash) !== bookMoney(cmd.totalMmk, true)
      )
        return correctionFail("correction_unavailable");
      refund = bookMoney(p.cash);
    } else {
      const e = context.lastEvent,
        p = e.command.payment;
      if (
        !context.beforePayment ||
        context.state.returnedAtUtc ||
        context.revision !== e.revision ||
        !["payment", "redeem"].includes(e.command.operation) ||
        !p ||
        pawnMoney(p.mmqr) !== "0" ||
        pawnMoney(p.bank) !== "0" ||
        pawnMoney(p.cash) !== e.financial.totalApplied
      )
        return correctionFail("correction_unavailable");
      refund = e.financial.totalApplied;
      principal = e.financial.principalApplied;
      interest = e.financial.interestApplied;
      // Restore the exact pre-payment financial/rounding/bracket state, advancing only the event revision.
      pawnAfter = freezeInventory({ ...context.beforePayment, revision });
    }
    if (BigInt(refund) <= 0n) return correctionFail("correction_unavailable");
  }
  const assessment = pawnAfter ? assessPawn(pawnAfter, c.date) : null;
  return freezeInventory({
    revision,
    refund,
    principal,
    interest,
    stockRestored: c.operation === "reverse" && c.kind === "sale",
    pawnAfter,
    debtAfter:
      pawnAfter && assessment
        ? {
            principal: pawnAfter.principal,
            interest: assessment.roundedInterest,
          }
        : null,
    previousText: c.field ? correctionOriginalText(context, c.field) : null,
  });
}
export interface CorrectionRecord {
  readonly id: string;
  readonly command: CorrectionCommand;
  readonly context: CorrectionContext;
  readonly plan: CorrectionPlan;
  readonly actorId: string;
  readonly branchId: string;
  readonly deviceId: string;
  readonly atUtc: string;
}
