import configuredPolicy from "../../config/pawn-desk-policy.json";
import purityDefinitions from "../../config/purity-grades.json";
import {
  addExact,
  compareExact,
  exactRational,
  isLocalBusinessDate,
  multiplyExact,
  type ExactRational,
} from "../common";
import {
  capturePhysicalMeasurements,
  InventoryInputError,
  freezeInventory,
  inventoryData,
  inventoryFields,
  inventoryText,
  normalizePhysicalMeasurements,
  type ManualInventoryMeasurement,
  type InventoryMeasurementName,
} from "../gold/inventoryRegistration";
import { normalizeWeightDigits } from "../gold/manualWeightInput";
import {
  captureWeightStandard,
  MY_GOLD_WEIGHT_STANDARD,
  type WeightStandardSnapshot,
} from "../gold/weightStandard";
import {
  capturePurityGradeSnapshot,
  type PurityGradeSnapshot,
} from "../gold/purity";
import { createConfirmedPurityCatalog } from "../gold/purityCatalog";
import { myanmarRateDate } from "../gold/shopRateDay";
import { instant, later } from "../gold/shopRateEvidence";

export type PawnErrorCode =
  | "invalid_pawn_input"
  | "pawn_disabled"
  | "pawn_stale"
  | "pawn_date_changed"
  | "pawn_unavailable"
  | "pawn_payment_mismatch"
  | "pawn_pending_required"
  | "pawn_storage_unavailable"
  | "authorization_denied"
  | "pawn_clock_blocked"
  | "pawn_print_failed";
export class PawnError extends Error {
  constructor(
    readonly code: PawnErrorCode = "invalid_pawn_input",
    readonly field = "record",
  ) {
    super(code);
  }
}
export function pawnFail(
  code: PawnErrorCode = "invalid_pawn_input",
  field = "record",
): never {
  throw new PawnError(code, field);
}
export function pawnFields(value: unknown, names: readonly string[]) {
  try {
    return inventoryFields(inventoryData(value), names);
  } catch {
    return pawnFail();
  }
}
export function pawnId(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      value,
    )
  )
    return pawnFail();
  return value;
}
export function pawnMoney(value: unknown, positive = false): string {
  if (typeof value !== "string" || value.length > 64)
    return pawnFail("invalid_pawn_input", "amount");
  const normalized = normalizeWeightDigits(value).trim();
  if (
    !/^(0|[1-9][0-9]*)$/.test(normalized) ||
    (positive && BigInt(normalized) === 0n)
  )
    return pawnFail("invalid_pawn_input", "amount");
  return normalized;
}
export function pawnDate(value: unknown): string {
  if (
    typeof value !== "string" ||
    !isLocalBusinessDate(value) ||
    value < "0001-01-01"
  )
    return pawnFail("invalid_pawn_input", "date");
  return value;
}
// Date arithmetic only; no money/weight is converted through Number.
export function pawnElapsed(issue: string, at: string): number {
  const days =
    (Date.parse(pawnDate(at) + "T00:00:00Z") -
      Date.parse(pawnDate(issue) + "T00:00:00Z")) /
    86400000;
  if (!Number.isSafeInteger(days) || days < 0)
    return pawnFail("pawn_date_changed");
  return days;
}
export function pawnAddDays(date: string, days: number): string {
  if (!Number.isSafeInteger(days) || days < 0) return pawnFail();
  const result = new Date(
    Date.parse(pawnDate(date) + "T00:00:00Z") + days * 86400000,
  )
    .toISOString()
    .slice(0, 10);
  return pawnDate(result);
}
export function pawnPolicy(input: unknown = configuredPolicy) {
  const p = pawnFields(input, [
    "version",
    "monthlyInterestRate",
    "termDays",
    "extensionDays",
    "firstBracketDays",
    "nextBracketDays",
    "interestRoundingMmk",
    "timeZone",
  ]);
  const r = pawnFields(p.monthlyInterestRate, ["numerator", "denominator"]);
  if (
    typeof r.numerator !== "string" ||
    typeof r.denominator !== "string" ||
    r.numerator.length > 64 ||
    r.denominator.length > 64
  )
    return pawnFail();
  const rate = exactRational(r.numerator, r.denominator);
  if (
    BigInt(rate.numerator) <= 0n ||
    p.version !== "PAWN-DESK-POLICY-V1" ||
    p.termDays !== 180 ||
    p.extensionDays !== 180 ||
    p.firstBracketDays !== 30 ||
    p.nextBracketDays !== 15 ||
    p.interestRoundingMmk !== "100" ||
    p.timeZone !== "Asia/Yangon"
  )
    return pawnFail();
  return freezeInventory({
    version: p.version,
    monthlyInterestRate: rate,
    termDays: 180,
    extensionDays: 180,
    firstBracketDays: 30,
    nextBracketDays: 15,
    interestRoundingMmk: "100",
    timeZone: "Asia/Yangon",
  } as const);
}
export type PawnPolicy = ReturnType<typeof pawnPolicy>;
export interface PawnDraft {
  readonly customer: {
    readonly name: string;
    readonly address: string;
    readonly phone: string | null;
  };
  readonly description: string;
  readonly location: string;
  readonly purityId: string | null;
  readonly measurements: Readonly<
    Record<InventoryMeasurementName, ManualInventoryMeasurement | null>
  >;
  readonly principal: string;
}
export interface PawnPayment {
  readonly cash: string;
  readonly tender: string;
  readonly mmqr: string;
  readonly bank: string;
  readonly electronicVerified: boolean;
}
export type PawnOperation =
  "create" | "payment" | "extend" | "redeem" | "return";
export interface PawnCommand {
  readonly retryId: string;
  readonly contractId: string;
  readonly operation: PawnOperation;
  readonly expectedRevision: string;
  readonly date: string;
  readonly draft: PawnDraft | null;
  readonly payment: PawnPayment | null;
  readonly principalIntent: string;
  readonly settleInterest: boolean;
  readonly originalTicketVerified: boolean;
  readonly customerVerified: boolean;
}
export function capturePawnDraft(value: unknown): PawnDraft {
  const d = pawnFields(value, [
      "customer",
      "description",
      "location",
      "purityId",
      "measurements",
      "principal",
    ]),
    c = pawnFields(d.customer, ["name", "address", "phone"]);
  if (
    d.purityId !== null &&
    (typeof d.purityId !== "string" ||
      !purityDefinitions.some((p) => p.id === d.purityId))
  )
    return pawnFail("invalid_pawn_input", "purityId");
  const sources = capturePhysicalMeasurements(d.measurements);
  const text = (v: unknown, f: string, max = 160) => {
    try {
      return inventoryText(v, f, max);
    } catch {
      return pawnFail("invalid_pawn_input", f);
    }
  };
  pawnMoney(d.principal, true);
  return freezeInventory({
    customer: {
      name: text(c.name, "name"),
      address: text(c.address, "address", 300),
      phone: c.phone === null ? null : text(c.phone, "phone", 80),
    },
    description: text(d.description, "description", 500),
    location: text(d.location, "location"),
    purityId: d.purityId as string | null,
    measurements: sources,
    principal: d.principal as string,
  });
}
export function capturePawnCommand(value: unknown): PawnCommand {
  try {
    const d = pawnFields(value, [
      "retryId",
      "contractId",
      "operation",
      "expectedRevision",
      "date",
      "draft",
      "payment",
      "principalIntent",
      "settleInterest",
      "originalTicketVerified",
      "customerVerified",
    ]);
    if (
      !["create", "payment", "extend", "redeem", "return"].includes(
        d.operation as string,
      ) ||
      typeof d.operation !== "string" ||
      typeof d.expectedRevision !== "string" ||
      !/^(0|[1-9][0-9]{0,5})$/.test(d.expectedRevision) ||
      typeof d.settleInterest !== "boolean" ||
      typeof d.originalTicketVerified !== "boolean" ||
      typeof d.customerVerified !== "boolean"
    )
      return pawnFail();
    const draft = d.draft === null ? null : capturePawnDraft(d.draft);
    let payment: PawnPayment | null = null;
    if (d.payment !== null) {
      const p = pawnFields(d.payment, [
        "cash",
        "tender",
        "mmqr",
        "bank",
        "electronicVerified",
      ]);
      for (const k of ["cash", "tender", "mmqr", "bank"]) pawnMoney(p[k]);
      if (typeof p.electronicVerified !== "boolean") return pawnFail();
      payment = p as unknown as PawnPayment;
    }
    pawnMoney(d.principalIntent);
    if (
      (d.operation === "create") !== (draft !== null) ||
      (d.operation === "create"
        ? d.expectedRevision !== "0"
        : d.expectedRevision === "0") ||
      (d.operation === "return") !== (payment === null) ||
      (d.operation !== "return" &&
        (d.originalTicketVerified || d.customerVerified)) ||
      (d.operation !== "payment" && pawnMoney(d.principalIntent) !== "0") ||
      (d.operation !== "payment" && !d.settleInterest)
    )
      return pawnFail();
    return freezeInventory({
      retryId: pawnId(d.retryId),
      contractId: pawnId(d.contractId),
      operation: d.operation as PawnOperation,
      expectedRevision: d.expectedRevision,
      date: pawnDate(d.date),
      draft,
      payment,
      principalIntent: d.principalIntent as string,
      settleInterest: d.settleInterest,
      originalTicketVerified: d.originalTicketVerified,
      customerVerified: d.customerVerified,
    });
  } catch (error) {
    if (error instanceof PawnError) throw error;
    if (error instanceof InventoryInputError)
      return pawnFail(
        "invalid_pawn_input",
        error.component ? `${error.field}.${error.component}` : error.field,
      );
    return pawnFail();
  }
}
export interface PawnContract {
  readonly id: string;
  readonly reference: string;
  readonly counter: string;
  readonly branchId: string;
  readonly deviceId: string;
  readonly actorId: string;
  readonly atUtc: string;
  readonly issueDate: string;
  readonly policy: PawnPolicy;
  readonly draft: PawnDraft;
  readonly ownership: "customer";
  readonly weightStandard: WeightStandardSnapshot;
  readonly measurements: ReturnType<typeof normalizePhysicalMeasurements>;
  readonly purity: ReturnType<typeof capturePurityGradeSnapshot> | null;
}
export interface PawnBracket {
  readonly index: number;
  readonly principal: string;
  readonly interest: ExactRational;
  readonly settled: boolean;
}
export function pawnMeasurements(
  input: unknown,
  standard: WeightStandardSnapshot = MY_GOLD_WEIGHT_STANDARD,
) {
  try {
    return normalizePhysicalMeasurements(input, standard);
  } catch (error) {
    if (error instanceof InventoryInputError)
      return pawnFail(
        "invalid_pawn_input",
        error.component ? `${error.field}.${error.component}` : error.field,
      );
    return pawnFail("invalid_pawn_input", "measurements");
  }
}
export function createPawnContract(
  draftInput: unknown,
  metadata: {
    id: string;
    reference: string;
    counter: string;
    branchId: string;
    deviceId: string;
    actorId: string;
    atUtc: string;
  },
  policyInput: unknown = configuredPolicy,
  standardInput: WeightStandardSnapshot = MY_GOLD_WEIGHT_STANDARD,
  capturedPurity?: PurityGradeSnapshot | null,
): PawnContract {
  const draft = capturePawnDraft(draftInput),
    policy = pawnPolicy(policyInput),
    weightStandard = captureWeightStandard(standardInput);
  for (const id of [
    metadata.id,
    metadata.branchId,
    metadata.deviceId,
    metadata.actorId,
  ])
    pawnId(id);
  const purity =
    capturedPurity !== undefined
      ? capturedPurity === null
        ? null
        : capturePurityGradeSnapshot(
            capturedPurity,
            capturedPurity.capturedAtUtc,
          )
      : draft.purityId === null
        ? null
        : capturePurityGradeSnapshot(
            createConfirmedPurityCatalog(metadata.atUtc).find(
              (p) => p.id === draft.purityId,
            )!,
            metadata.atUtc,
          );
  if (
    (purity?.id ?? null) !== draft.purityId ||
    (purity && later(instant(purity.capturedAtUtc), instant(metadata.atUtc)))
  )
    pawnFail("invalid_pawn_input", "purityId");
  return freezeInventory({
    ...metadata,
    issueDate: myanmarRateDate(metadata.atUtc),
    policy,
    draft,
    ownership: "customer",
    weightStandard,
    measurements: pawnMeasurements(draft.measurements, weightStandard),
    purity,
  });
}
export type PawnStatus =
  "active" | "overdue" | "paid_awaiting_return" | "redeemed";
export interface PawnState {
  readonly contract: PawnContract;
  readonly revision: string;
  readonly principal: string;
  readonly dueDate: string;
  readonly brackets: readonly PawnBracket[];
  readonly partialInterestPaid: string;
  readonly returnedAtUtc: string | null;
  readonly paid: boolean;
}
export interface PawnAssessment {
  readonly elapsedDays: number;
  readonly chargeableMonths: ExactRational;
  readonly exactInterest: ExactRational;
  readonly roundedInterest: string;
  readonly adjustment: ExactRational;
  readonly status: PawnStatus;
  readonly brackets: readonly PawnBracket[];
}
export function roundPawnInterest(
  amount: ExactRational,
  increment = "100",
): string {
  const r = exactRational(amount.numerator, amount.denominator),
    step = BigInt(pawnMoney(increment, true));
  if (BigInt(r.numerator) < 0n) return pawnFail("pawn_storage_unavailable");
  const d = BigInt(r.denominator) * step;
  return (((BigInt(r.numerator) * 2n + d) / (d * 2n)) * step).toString();
}
const sub = (a: ExactRational, b: ExactRational) =>
  addExact(a, exactRational((-BigInt(b.numerator)).toString(), b.denominator));
export function assessPawn(state: PawnState, atDate: string): PawnAssessment {
  const elapsedDays = pawnElapsed(state.contract.issueDate, atDate),
    p = state.contract.policy;
  const bracketCount =
    elapsedDays <= p.firstBracketDays
      ? 1
      : 1 + Math.ceil((elapsedDays - p.firstBracketDays) / p.nextBracketDays);
  if (bracketCount > 10000) return pawnFail("pawn_storage_unavailable"); // bounded evidence, not a contractual maturity cap
  const brackets = [...state.brackets];
  if (!state.paid)
    for (let i = brackets.length; i < bracketCount; i++)
      brackets.push({
        index: i,
        principal: state.principal,
        interest: multiplyExact(
          multiplyExact(
            exactRational(state.principal, "1"),
            p.monthlyInterestRate,
          ),
          exactRational(i === 0 ? "1" : "1", i === 0 ? "1" : "2"),
        ),
        settled: false,
      });
  let exactInterest = brackets
    .filter((b) => !b.settled)
    .reduce((sum, b) => addExact(sum, b.interest), exactRational("0", "1"));
  exactInterest = sub(
    exactInterest,
    exactRational(state.partialInterestPaid, "1"),
  );
  const roundedInterest = roundPawnInterest(
    exactInterest,
    p.interestRoundingMmk,
  );
  return freezeInventory({
    elapsedDays,
    chargeableMonths: exactRational(
      (BigInt(brackets.length) + 1n).toString(),
      "2",
    ),
    exactInterest,
    roundedInterest,
    adjustment: sub(exactRational(roundedInterest, "1"), exactInterest),
    brackets,
    status: state.returnedAtUtc
      ? "redeemed"
      : state.paid
        ? "paid_awaiting_return"
        : atDate > state.dueDate
          ? "overdue"
          : "active",
  });
}
export interface PawnFinancial {
  readonly direction: "out" | "in" | "none";
  readonly exactInterest: ExactRational;
  readonly roundedInterest: string;
  readonly roundingAdjustment: ExactRational;
  readonly adjustmentFinal: boolean;
  readonly interestApplied: string;
  readonly principalApplied: string;
  readonly totalApplied: string;
  readonly cashChange: string;
}
export interface PawnPlan {
  readonly state: PawnState;
  readonly financial: PawnFinancial;
  readonly assessment: PawnAssessment;
}
function paymentTotal(payment: PawnPayment, payout = false) {
  const cash = BigInt(pawnMoney(payment.cash)),
    tender = BigInt(pawnMoney(payment.tender)),
    electronic =
      BigInt(pawnMoney(payment.mmqr)) + BigInt(pawnMoney(payment.bank));
  if (
    (electronic > 0n && !payment.electronicVerified) ||
    (payout ? tender !== cash : tender < cash || (cash === 0n && tender !== 0n))
  )
    return pawnFail("pawn_payment_mismatch");
  return { amount: cash + electronic, change: payout ? 0n : tender - cash };
}
export function initialPawnState(contract: PawnContract): PawnState {
  return freezeInventory({
    contract,
    revision: "0",
    principal: pawnMoney(contract.draft.principal, true),
    dueDate: pawnAddDays(contract.issueDate, contract.policy.termDays),
    brackets: [],
    partialInterestPaid: "0",
    returnedAtUtc: null,
    paid: false,
  });
}
/** Pure exact operation; trusted service supplies captured contract/date and commits the result. */
export function planPawnAction(
  stateInput: PawnState,
  commandInput: PawnCommand,
  atUtc: string,
): PawnPlan {
  const c = capturePawnCommand(commandInput),
    s = stateInput;
  if (myanmarRateDate(atUtc) !== c.date) return pawnFail("pawn_date_changed");
  if (c.contractId !== s.contract.id || c.expectedRevision !== s.revision)
    return pawnFail("pawn_stale");
  const a = assessPawn(s, c.date),
    zero = exactRational("0", "1");
  let principal = BigInt(s.principal),
    dueDate = s.dueDate,
    brackets = [...a.brackets],
    partial = BigInt(s.partialInterestPaid),
    returned = s.returnedAtUtc;
  let interestApplied = 0n,
    principalApplied = 0n,
    amount = 0n,
    change = 0n,
    finalized = false;
  if (c.operation === "create") {
    if (s.revision !== "0" || c.draft === null) return pawnFail();
    ({ amount, change } = paymentTotal(c.payment!, true));
    if (amount !== principal) return pawnFail("pawn_payment_mismatch");
    principalApplied = principal;
  } else if (c.operation === "return") {
    if (!s.paid || returned || !c.originalTicketVerified || !c.customerVerified)
      return pawnFail("pawn_unavailable");
    returned = atUtc;
  } else {
    if (s.paid || returned) return pawnFail("pawn_unavailable");
    ({ amount, change } = paymentTotal(c.payment!));
    principalApplied =
      c.operation === "redeem"
        ? principal
        : c.operation === "payment"
          ? BigInt(pawnMoney(c.principalIntent))
          : 0n;
    if (principalApplied > principal) return pawnFail("pawn_payment_mismatch");
    if (c.settleInterest) {
      interestApplied = BigInt(a.roundedInterest);
      if (amount !== interestApplied + principalApplied)
        return pawnFail("pawn_payment_mismatch");
      finalized = true;
      brackets = brackets.map((b) => ({ ...b, settled: true }));
      partial = 0n;
    } else {
      if (
        c.operation !== "payment" ||
        principalApplied !== 0n ||
        amount <= 0n ||
        compareExact(exactRational(amount.toString(), "1"), a.exactInterest) >=
          0 ||
        amount >= BigInt(a.roundedInterest)
      )
        return pawnFail("pawn_payment_mismatch");
      interestApplied = amount;
      partial += amount;
    }
    principal -= principalApplied;
    if (c.operation === "extend")
      dueDate = pawnAddDays(s.dueDate, s.contract.policy.extensionDays);
  }
  const state = freezeInventory({
    ...s,
    revision: (BigInt(s.revision) + 1n).toString(),
    principal: principal.toString(),
    dueDate,
    brackets,
    partialInterestPaid: partial.toString(),
    returnedAtUtc: returned,
    paid: c.operation === "create" ? false : s.paid || principal === 0n,
  });
  return freezeInventory({
    state,
    assessment: a,
    financial: {
      direction:
        c.operation === "create"
          ? "out"
          : c.operation === "return"
            ? "none"
            : "in",
      exactInterest: a.exactInterest,
      roundedInterest: a.roundedInterest,
      roundingAdjustment: finalized ? a.adjustment : zero,
      adjustmentFinal: finalized,
      interestApplied: interestApplied.toString(),
      principalApplied: principalApplied.toString(),
      totalApplied: amount.toString(),
      cashChange: change.toString(),
    },
  });
}
