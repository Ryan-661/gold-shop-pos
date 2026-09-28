import {
  exactRational,
  isLocalBusinessDate,
  multiplyExact,
  type ExactRational,
  type LocalBusinessDate,
} from "../common";
import {
  mmkDecimal,
  mmkFromDecimal,
  multiplyMmkByRational,
  type MmkDecimal,
} from "../money/money";
import {
  validatePawnPolicySnapshot,
  validateWholeMonths,
  type PawnPolicySnapshot,
} from "./policy";

export function calculateSimpleInterest(
  outstandingPrincipalMmk: MmkDecimal,
  policy: PawnPolicySnapshot,
  applicableMonths: number,
): ExactRational {
  validatePawnPolicySnapshot(policy);
  validateWholeMonths(applicableMonths);
  return multiplyExact(
    multiplyMmkByRational(
      mmkFromDecimal(outstandingPrincipalMmk),
      policy.monthlyInterestRate,
    ),
    exactRational(applicableMonths.toString(), "1"),
  );
}

/** Additional whole months only. Unpaid interest is carried without compounding. */
export function calculateAccruedInterest(
  outstandingPrincipalMmk: MmkDecimal,
  policy: PawnPolicySnapshot,
  additionalMonths: number,
  unpaidInterestMmk: MmkDecimal,
): ExactRational {
  const interest = calculateSimpleInterest(
    outstandingPrincipalMmk,
    policy,
    additionalMonths,
  );
  return exactRational(
    (
      BigInt(interest.numerator) +
      mmkFromDecimal(unpaidInterestMmk) * BigInt(interest.denominator)
    ).toString(),
    interest.denominator,
  );
}

/** Forecast only; this does not decide elapsed months, fees, grace or late interest. */
export function calculateFutureInterest(
  outstandingPrincipalMmk: MmkDecimal,
  policy: PawnPolicySnapshot,
  months: number,
): ExactRational {
  return calculateSimpleInterest(outstandingPrincipalMmk, policy, months);
}

export function calculateOutstandingPrincipal(
  originalPrincipalMmk: MmkDecimal,
  principalPaymentsMmk: readonly MmkDecimal[],
): MmkDecimal {
  let outstanding = mmkFromDecimal(originalPrincipalMmk) as bigint;
  for (const payment of principalPaymentsMmk)
    outstanding -= mmkFromDecimal(payment);
  if (outstanding < 0n) throw new Error("pawn_principal_overpaid");
  return mmkDecimal(outstanding.toString());
}

/** Only exact whole MMK can be settled until the owner confirms rounding. */
export function requireWholeMmk(value: ExactRational): MmkDecimal {
  const normalized = exactRational(value.numerator, value.denominator);
  if (BigInt(normalized.numerator) < 0n)
    throw new Error("negative_pawn_interest");
  if (normalized.denominator !== "1")
    throw new Error("pawn_rounding_rule_required");
  return mmkDecimal(normalized.numerator);
}

export interface PawnPaymentAllocation {
  readonly amountMmk: MmkDecimal;
  readonly interestPaidMmk: MmkDecimal;
  readonly principalPaidMmk: MmkDecimal;
  readonly principalBeforeMmk: MmkDecimal;
  readonly principalAfterMmk: MmkDecimal;
  readonly accruedInterestBeforeMmk: MmkDecimal;
  readonly accruedInterestAfterMmk: MmkDecimal;
}

export function allocatePawnPayment(
  amountMmk: MmkDecimal,
  outstandingPrincipalMmk: MmkDecimal,
  accruedInterest: ExactRational,
  policy: PawnPolicySnapshot,
): PawnPaymentAllocation {
  validatePawnPolicySnapshot(policy);
  const amount = mmkFromDecimal(amountMmk);
  const principal = mmkFromDecimal(outstandingPrincipalMmk);
  const interestMmk = requireWholeMmk(accruedInterest);
  const interest = mmkFromDecimal(interestMmk);
  if (amount === 0n) throw new Error("zero_pawn_payment");
  // Excess cash/refund treatment is OPEN. Never silently discard or allocate it.
  if (amount > principal + interest)
    throw new Error("pawn_overpayment_rule_required");
  const interestPaid = amount < interest ? amount : interest;
  const principalPaid = amount - interestPaid;
  return Object.freeze({
    amountMmk: mmkDecimal(amount.toString()),
    interestPaidMmk: mmkDecimal(interestPaid.toString()),
    principalPaidMmk: mmkDecimal(principalPaid.toString()),
    principalBeforeMmk: mmkDecimal(principal.toString()),
    principalAfterMmk: calculateOutstandingPrincipal(outstandingPrincipalMmk, [
      mmkDecimal(principalPaid.toString()),
    ]),
    accruedInterestBeforeMmk: interestMmk,
    accruedInterestAfterMmk: mmkDecimal((interest - interestPaid).toString()),
  });
}

/** Keeps the contractual day. Ambiguous month ends are blocked, never clamped/rolled. */
export function calculateFixedCycleExtension(
  previousDueDate: LocalBusinessDate,
  newPeriodPolicy: PawnPolicySnapshot,
): LocalBusinessDate {
  validatePawnPolicySnapshot(newPeriodPolicy);
  if (!isLocalBusinessDate(previousDueDate))
    throw new Error("invalid_pawn_due_date");
  const previous = new Date(`${previousDueDate}T00:00:00Z`);
  const day = previous.getUTCDate();
  const following = new Date(previous.getTime());
  following.setUTCDate(day + 1);
  if (following.getUTCDate() === 1)
    throw new Error("pawn_month_end_rule_required");
  // Calendar integers only; financial arithmetic stays in BigInt/rational helpers.
  const monthIndex =
    previous.getUTCFullYear() * 12 +
    previous.getUTCMonth() +
    newPeriodPolicy.extensionMonths;
  if (!Number.isSafeInteger(monthIndex) || monthIndex >= 10000 * 12)
    throw new Error("invalid_pawn_due_date");
  const year = Math.floor(monthIndex / 12);
  const month = (monthIndex % 12) + 1;
  const result = `${year.toString().padStart(4, "0")}-${month.toString().padStart(2, "0")}-${day.toString().padStart(2, "0")}`;
  if (!isLocalBusinessDate(result))
    throw new Error("pawn_month_end_rule_required");
  return result;
}
