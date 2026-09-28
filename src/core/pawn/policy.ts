import {
  exactRational,
  isLocalBusinessDate,
  validateRecordedBy,
  type ExactRational,
  type LocalBusinessDate,
  type RecordId,
  type RecordedBy,
} from "../common";

export interface PawnPolicyTerms {
  /** Fraction of principal per month: 2% is 1/50, not 2. */
  readonly monthlyInterestRate: ExactRational;
  readonly interestMethod: "simple";
  readonly termMonths: number;
  readonly extensionMonths: number;
  readonly extensionMethod: "fixed_cycle";
  readonly paymentAllocation: "interest_then_principal";
}

/** Rounding, grace, loan limits and approval thresholds remain unconfirmed. */
export interface PawnPolicy extends PawnPolicyTerms {
  readonly id: RecordId;
  readonly version: string;
  readonly name: string;
  readonly effectiveDate: LocalBusinessDate;
  readonly active: boolean;
}

/** JSON/settings input; unsupported methods fail before a policy is returned. */
export type PawnPolicyConfiguration = Omit<
  PawnPolicy,
  "interestMethod" | "extensionMethod" | "paymentAllocation"
> & {
  readonly interestMethod: string;
  readonly extensionMethod: string;
  readonly paymentAllocation: string;
};

export function createPawnPolicy(
  configuration: PawnPolicyConfiguration,
): PawnPolicy {
  const { interestMethod, extensionMethod, paymentAllocation } = configuration;
  if (
    interestMethod !== "simple" ||
    extensionMethod !== "fixed_cycle" ||
    paymentAllocation !== "interest_then_principal"
  ) {
    throw new Error("unsupported_pawn_policy_method");
  }
  const policy: PawnPolicy = {
    id: configuration.id,
    version: configuration.version,
    name: configuration.name,
    effectiveDate: configuration.effectiveDate,
    active: configuration.active,
    termMonths: configuration.termMonths,
    extensionMonths: configuration.extensionMonths,
    interestMethod,
    extensionMethod,
    paymentAllocation,
    monthlyInterestRate: exactRational(
      configuration.monthlyInterestRate.numerator,
      configuration.monthlyInterestRate.denominator,
    ),
  };
  validatePawnPolicy(policy);
  return Object.freeze(policy);
}

export interface PawnPolicySnapshot extends PawnPolicyTerms {
  readonly policyId: RecordId;
  readonly policyVersion: string;
  readonly policyName: string;
  readonly effectiveDate: LocalBusinessDate;
  readonly capturedBy: RecordedBy;
  readonly customTerms?: {
    readonly reason: string;
    readonly approvalId?: RecordId;
  };
}

export function validateWholeMonths(months: number, allowZero = true): void {
  if (!Number.isSafeInteger(months) || months < (allowZero ? 0 : 1)) {
    throw new Error("invalid_pawn_whole_months");
  }
}

function validateTerms(terms: PawnPolicyTerms): void {
  const rate = exactRational(
    terms.monthlyInterestRate.numerator,
    terms.monthlyInterestRate.denominator,
  );
  if (BigInt(rate.numerator) < 0n) throw new Error("invalid_pawn_rate");
  validateWholeMonths(terms.termMonths, false);
  validateWholeMonths(terms.extensionMonths, false);
  if (
    terms.interestMethod !== "simple" ||
    terms.extensionMethod !== "fixed_cycle" ||
    terms.paymentAllocation !== "interest_then_principal"
  ) {
    throw new Error("unsupported_pawn_policy_method");
  }
}

export function validatePawnPolicy(policy: PawnPolicy): void {
  validateTerms(policy);
  if (
    !policy.id.trim() ||
    !policy.version.trim() ||
    !policy.name.trim() ||
    !isLocalBusinessDate(policy.effectiveDate) ||
    typeof policy.active !== "boolean"
  ) {
    throw new Error("invalid_pawn_policy");
  }
}

export function validatePawnPolicySnapshot(snapshot: PawnPolicySnapshot): void {
  validateTerms(snapshot);
  validateRecordedBy(snapshot.capturedBy);
  if (
    !snapshot.policyId.trim() ||
    !snapshot.policyVersion.trim() ||
    !snapshot.policyName.trim() ||
    !isLocalBusinessDate(snapshot.effectiveDate) ||
    snapshot.effectiveDate > snapshot.capturedBy.businessDate ||
    (snapshot.customTerms !== undefined &&
      (!snapshot.customTerms.reason.trim() ||
        snapshot.customTerms.approvalId?.trim() === ""))
  ) {
    throw new Error("invalid_pawn_policy_snapshot");
  }
}

/** Copies every field, including nested evidence, so current settings cannot mutate history. */
export function copyPawnPolicySnapshot(
  snapshot: PawnPolicySnapshot,
): PawnPolicySnapshot {
  validatePawnPolicySnapshot(snapshot);
  return Object.freeze({
    policyId: snapshot.policyId,
    policyVersion: snapshot.policyVersion,
    policyName: snapshot.policyName,
    effectiveDate: snapshot.effectiveDate,
    monthlyInterestRate: exactRational(
      snapshot.monthlyInterestRate.numerator,
      snapshot.monthlyInterestRate.denominator,
    ),
    interestMethod: snapshot.interestMethod,
    termMonths: snapshot.termMonths,
    extensionMonths: snapshot.extensionMonths,
    extensionMethod: snapshot.extensionMethod,
    paymentAllocation: snapshot.paymentAllocation,
    capturedBy: Object.freeze({
      actorId: snapshot.capturedBy.actorId,
      deviceId: snapshot.capturedBy.deviceId,
      branchId: snapshot.capturedBy.branchId,
      occurredAtUtc: snapshot.capturedBy.occurredAtUtc,
      businessDate: snapshot.capturedBy.businessDate,
      timeZone: snapshot.capturedBy.timeZone,
    }),
    ...(snapshot.customTerms
      ? {
          customTerms: Object.freeze({
            reason: snapshot.customTerms.reason,
            ...(snapshot.customTerms.approvalId !== undefined
              ? { approvalId: snapshot.customTerms.approvalId }
              : {}),
          }),
        }
      : {}),
  });
}

export function createPawnPolicySnapshot(
  policy: PawnPolicy,
  capturedBy: RecordedBy,
  customTerms?: PawnPolicySnapshot["customTerms"],
): PawnPolicySnapshot {
  validatePawnPolicy(policy);
  if (!policy.active) throw new Error("inactive_pawn_policy");
  return copyPawnPolicySnapshot({
    policyId: policy.id,
    policyVersion: policy.version,
    policyName: policy.name,
    effectiveDate: policy.effectiveDate,
    monthlyInterestRate: policy.monthlyInterestRate,
    interestMethod: policy.interestMethod,
    termMonths: policy.termMonths,
    extensionMonths: policy.extensionMonths,
    extensionMethod: policy.extensionMethod,
    paymentAllocation: policy.paymentAllocation,
    capturedBy,
    ...(customTerms ? { customTerms } : {}),
  });
}
