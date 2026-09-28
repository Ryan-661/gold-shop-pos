import {
  isLocalBusinessDate,
  validateRecordedBy,
  type BranchId,
  type LocalBusinessDate,
  type RecordId,
  type RecordedBy,
} from "../common";
import { mmkDecimal, mmkFromDecimal, type MmkDecimal } from "../money/money";
import { sumSignedPaymentLines, type PaymentLine } from "../money/payment";
import {
  allocatePawnPayment,
  calculateAccruedInterest,
  calculateFixedCycleExtension,
  calculateOutstandingPrincipal,
  type PawnPaymentAllocation,
} from "./calculations";
import {
  copyPawnPolicySnapshot,
  validateWholeMonths,
  type PawnPolicySnapshot,
} from "./policy";

/** Original contract facts only. Constructing this ledger never submits a new pawn. */
export interface PawnCalculationBasis {
  readonly id: RecordId;
  readonly branchId: BranchId;
  readonly principalMmk: MmkDecimal;
  readonly dueDate: LocalBusinessDate;
  readonly policySnapshot: PawnPolicySnapshot;
}

interface EventInput {
  readonly id: RecordId;
  readonly recordedBy: RecordedBy;
  readonly note?: string;
}

export interface PawnPaymentInput extends EventInput {
  readonly amountMmk: MmkDecimal;
  /** Cumulative applicable whole months in the current contractual period, not elapsed days. */
  readonly applicableMonthsInPeriod: number;
  readonly paymentLines: readonly PaymentLine[];
  readonly approvalId?: RecordId;
}

export interface PawnExtensionInput extends EventInput {
  readonly paymentId: RecordId;
  readonly newPolicySnapshot: PawnPolicySnapshot;
  readonly approvalId: RecordId;
  readonly reason: string;
}

export interface PawnPaymentEvent
  extends PawnPaymentInput, PawnPaymentAllocation {
  readonly kind: "payment_recorded";
  readonly pawnId: RecordId;
  readonly sequence: number;
  readonly additionalAccruedMonths: number;
  readonly policySnapshot: PawnPolicySnapshot;
}

export interface PawnExtensionEvent extends PawnExtensionInput {
  readonly kind: "extension_recorded";
  readonly pawnId: RecordId;
  readonly sequence: number;
  readonly oldDueDate: LocalBusinessDate;
  readonly newDueDate: LocalBusinessDate;
}

export type PawnFinancialEvent = PawnPaymentEvent | PawnExtensionEvent;

export interface PawnLedger {
  readonly contract: PawnCalculationBasis;
  readonly events: readonly PawnFinancialEvent[];
}

export interface PawnBalance {
  readonly originalPrincipalMmk: MmkDecimal;
  readonly outstandingPrincipalMmk: MmkDecimal;
  readonly principalPaidMmk: MmkDecimal;
  readonly interestPaidMmk: MmkDecimal;
  /** Only interest evaluated through applicableMonthsInPeriod, not interest as of today. */
  readonly unpaidAccruedInterestMmk: MmkDecimal;
  readonly originalDueDate: LocalBusinessDate;
  readonly currentDueDate: LocalBusinessDate;
  readonly currentPolicySnapshot: PawnPolicySnapshot;
  readonly periodMonths: number;
  readonly applicableMonthsInPeriod: number;
  readonly lastPaymentId: RecordId | undefined;
}

function copyContract(contract: PawnCalculationBasis): PawnCalculationBasis {
  if (
    !contract.id.trim() ||
    !contract.branchId.trim() ||
    !isLocalBusinessDate(contract.dueDate)
  )
    throw new Error("invalid_pawn_calculation_basis");
  const policySnapshot = copyPawnPolicySnapshot(contract.policySnapshot);
  if (policySnapshot.capturedBy.branchId !== contract.branchId)
    throw new Error("pawn_policy_branch_mismatch");
  return Object.freeze({
    id: contract.id,
    branchId: contract.branchId,
    principalMmk: mmkDecimal(contract.principalMmk),
    dueDate: contract.dueDate,
    policySnapshot,
  });
}

export function createPawnLedger(contract: PawnCalculationBasis): PawnLedger {
  return Object.freeze({
    contract: copyContract(contract),
    events: Object.freeze([]),
  });
}

function validateEventInput(
  contract: PawnCalculationBasis,
  existing: readonly PawnFinancialEvent[],
  input: EventInput,
): void {
  validateRecordedBy(input.recordedBy);
  if (!input.id.trim() || existing.some((event) => event.id === input.id))
    throw new Error("duplicate_or_invalid_pawn_event_id");
  if (input.recordedBy.branchId !== contract.branchId)
    throw new Error("pawn_event_branch_mismatch");
}

function makePayment(
  contract: PawnCalculationBasis,
  existing: readonly PawnFinancialEvent[],
  balance: PawnBalance,
  input: PawnPaymentInput,
): PawnPaymentEvent {
  validateEventInput(contract, existing, input);
  validateWholeMonths(input.applicableMonthsInPeriod);
  if (input.applicableMonthsInPeriod < balance.applicableMonthsInPeriod)
    throw new Error("pawn_accrual_period_regression");
  if (input.applicableMonthsInPeriod > balance.periodMonths)
    throw new Error("pawn_late_interest_rule_required");
  if (input.approvalId?.trim() === "")
    throw new Error("invalid_pawn_approval_reference");
  const amount = mmkFromDecimal(input.amountMmk);
  if (
    input.paymentLines.some((line) => line.direction !== "in") ||
    sumSignedPaymentLines(input.paymentLines) !== amount
  )
    throw new Error("pawn_payment_lines_mismatch");
  const additionalAccruedMonths =
    input.applicableMonthsInPeriod - balance.applicableMonthsInPeriod;
  const interest = calculateAccruedInterest(
    balance.outstandingPrincipalMmk,
    balance.currentPolicySnapshot,
    additionalAccruedMonths,
    balance.unpaidAccruedInterestMmk,
  );
  const allocation = allocatePawnPayment(
    input.amountMmk,
    balance.outstandingPrincipalMmk,
    interest,
    balance.currentPolicySnapshot,
  );
  return Object.freeze({
    kind: "payment_recorded",
    id: input.id,
    pawnId: contract.id,
    sequence: existing.length + 1,
    ...allocation,
    applicableMonthsInPeriod: input.applicableMonthsInPeriod,
    additionalAccruedMonths,
    policySnapshot: copyPawnPolicySnapshot(balance.currentPolicySnapshot),
    paymentLines: Object.freeze(
      input.paymentLines.map((line) =>
        Object.freeze({ ...line, method: Object.freeze({ ...line.method }) }),
      ),
    ),
    recordedBy: Object.freeze({ ...input.recordedBy }),
    ...(input.note !== undefined ? { note: input.note } : {}),
    ...(input.approvalId !== undefined ? { approvalId: input.approvalId } : {}),
  });
}

function makeExtension(
  contract: PawnCalculationBasis,
  existing: readonly PawnFinancialEvent[],
  balance: PawnBalance,
  input: PawnExtensionInput,
): PawnExtensionEvent {
  validateEventInput(contract, existing, input);
  if (!input.approvalId.trim() || !input.reason.trim())
    throw new Error("pawn_extension_approval_reference_required");
  if (balance.outstandingPrincipalMmk === "0")
    throw new Error("pawn_no_outstanding_principal");
  if (
    balance.applicableMonthsInPeriod !== balance.periodMonths ||
    balance.unpaidAccruedInterestMmk !== "0"
  )
    throw new Error("pawn_period_interest_not_paid");
  if (input.paymentId !== balance.lastPaymentId)
    throw new Error("pawn_extension_payment_mismatch");
  const snapshot = copyPawnPolicySnapshot(input.newPolicySnapshot);
  if (snapshot.capturedBy.branchId !== contract.branchId)
    throw new Error("pawn_policy_branch_mismatch");
  if (snapshot.effectiveDate > input.recordedBy.businessDate)
    throw new Error("pawn_policy_not_effective");
  return Object.freeze({
    kind: "extension_recorded",
    id: input.id,
    pawnId: contract.id,
    sequence: existing.length + 1,
    oldDueDate: balance.currentDueDate,
    newDueDate: calculateFixedCycleExtension(balance.currentDueDate, snapshot),
    paymentId: input.paymentId,
    newPolicySnapshot: snapshot,
    approvalId: input.approvalId,
    reason: input.reason,
    recordedBy: Object.freeze({ ...input.recordedBy }),
    ...(input.note !== undefined ? { note: input.note } : {}),
  });
}

const allocationFields = [
  "amountMmk",
  "interestPaidMmk",
  "principalPaidMmk",
  "principalBeforeMmk",
  "principalAfterMmk",
  "accruedInterestBeforeMmk",
  "accruedInterestAfterMmk",
] as const;

/** Replay validates stored calculation outputs; ordering is the append sequence, not device clocks. */
function replayPawnLedger(ledger: PawnLedger): {
  ledger: PawnLedger;
  balance: PawnBalance;
} {
  const contract = copyContract(ledger.contract);
  const events: PawnFinancialEvent[] = [];
  let balance: PawnBalance = {
    originalPrincipalMmk: contract.principalMmk,
    outstandingPrincipalMmk: contract.principalMmk,
    principalPaidMmk: mmkDecimal("0"),
    interestPaidMmk: mmkDecimal("0"),
    unpaidAccruedInterestMmk: mmkDecimal("0"),
    originalDueDate: contract.dueDate,
    currentDueDate: contract.dueDate,
    currentPolicySnapshot: contract.policySnapshot,
    periodMonths: contract.policySnapshot.termMonths,
    applicableMonthsInPeriod: 0,
    lastPaymentId: undefined,
  };
  for (const stored of ledger.events) {
    if (stored.pawnId !== contract.id || stored.sequence !== events.length + 1)
      throw new Error("invalid_pawn_event_chain");
    if (stored.kind === "payment_recorded") {
      const event = makePayment(contract, events, balance, stored);
      if (
        allocationFields.some((field) => event[field] !== stored[field]) ||
        event.additionalAccruedMonths !== stored.additionalAccruedMonths ||
        JSON.stringify(event.policySnapshot) !==
          JSON.stringify(copyPawnPolicySnapshot(stored.policySnapshot))
      )
        throw new Error("invalid_pawn_payment_snapshot");
      const principalPaid = mmkDecimal(
        (
          mmkFromDecimal(balance.principalPaidMmk) +
          mmkFromDecimal(event.principalPaidMmk)
        ).toString(),
      );
      balance = {
        ...balance,
        outstandingPrincipalMmk: calculateOutstandingPrincipal(
          contract.principalMmk,
          [principalPaid],
        ),
        principalPaidMmk: principalPaid,
        interestPaidMmk: mmkDecimal(
          (
            mmkFromDecimal(balance.interestPaidMmk) +
            mmkFromDecimal(event.interestPaidMmk)
          ).toString(),
        ),
        unpaidAccruedInterestMmk: event.accruedInterestAfterMmk,
        applicableMonthsInPeriod: event.applicableMonthsInPeriod,
        lastPaymentId: event.id,
      };
      events.push(event);
    } else if (stored.kind === "extension_recorded") {
      const event = makeExtension(contract, events, balance, stored);
      if (
        event.oldDueDate !== stored.oldDueDate ||
        event.newDueDate !== stored.newDueDate
      )
        throw new Error("invalid_pawn_extension_snapshot");
      balance = {
        ...balance,
        currentDueDate: event.newDueDate,
        currentPolicySnapshot: event.newPolicySnapshot,
        periodMonths: event.newPolicySnapshot.extensionMonths,
        applicableMonthsInPeriod: 0,
        lastPaymentId: undefined,
      };
      events.push(event);
    } else {
      throw new Error("unsupported_pawn_financial_event");
    }
  }
  return {
    ledger: Object.freeze({ contract, events: Object.freeze(events) }),
    balance: Object.freeze(balance),
  };
}

export function summarizePawnLedger(ledger: PawnLedger): PawnBalance {
  return replayPawnLedger(ledger).balance;
}

/** Pure candidate event only: references do not authenticate staff or verify approval. */
export function appendPawnPayment(
  ledger: PawnLedger,
  input: PawnPaymentInput,
): PawnLedger {
  const replayed = replayPawnLedger(ledger);
  const event = makePayment(
    replayed.ledger.contract,
    replayed.ledger.events,
    replayed.balance,
    input,
  );
  return Object.freeze({
    contract: replayed.ledger.contract,
    events: Object.freeze([...replayed.ledger.events, event]),
  });
}

/** Pure candidate event; a future trusted service must enforce extension approval atomically. */
export function appendPawnExtension(
  ledger: PawnLedger,
  input: PawnExtensionInput,
): PawnLedger {
  const replayed = replayPawnLedger(ledger);
  const event = makeExtension(
    replayed.ledger.contract,
    replayed.ledger.events,
    replayed.balance,
    input,
  );
  return Object.freeze({
    contract: replayed.ledger.contract,
    events: Object.freeze([...replayed.ledger.events, event]),
  });
}
