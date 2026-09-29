import {
  compareExact,
  validateRecordedBy,
  type ExactRational,
  type RecordId,
  type RecordedBy,
} from "../common";
import { capturePurityGradeSnapshot, type PurityGradeSnapshot } from "./purity";
import { derivePurityRate, positiveGoldRate, type RateDirection } from "./rate";
import {
  captureGoldRateRecordSnapshot,
  type GoldRateRecordSnapshot,
  type GoldRateBasis,
} from "./rateBook";

export type PurityRateMethod =
  "derived" | "manual" | "derived_with_approved_override";

export interface PurityRatePolicy {
  readonly id: RecordId;
  readonly version: string;
  readonly method: PurityRateMethod;
}

/** Evidence supplied by a caller. A future trusted service must verify it against protected approvals. */
export interface RateOverrideApproval {
  readonly id: RecordId;
  readonly sourceRateId: RecordId;
  readonly sourceRateVersion: string;
  readonly purityGradeId: RecordId;
  readonly purityGradeVersion: string;
  readonly direction: RateDirection;
  readonly approvedAmountMmk: ExactRational;
  readonly reason: string;
  readonly approvedBy: RecordedBy;
}

interface RateChoiceBase {
  readonly sourceRate: GoldRateRecordSnapshot;
  readonly targetPurity: PurityGradeSnapshot;
  readonly direction: RateDirection;
}

export type PurityRateChoice = RateChoiceBase &
  (
    | { readonly method: "derived" }
    | { readonly method: "manual" }
    | {
        readonly method: "derived_with_approved_override";
        readonly overrideRateMmk: ExactRational;
        readonly approval: RateOverrideApproval;
      }
  );

interface RatePreviewBase {
  readonly kind: "calculation_preview";
  readonly policy: PurityRatePolicy;
  readonly sourceRate: GoldRateRecordSnapshot;
  readonly targetPurity: PurityGradeSnapshot;
  readonly direction: RateDirection;
  readonly basis: GoldRateBasis;
  readonly selectedRateMmk: ExactRational;
  readonly recordedBy: RecordedBy;
}

export type PurityRatePreview = RatePreviewBase &
  (
    | { readonly method: "derived"; readonly derivedRateMmk: ExactRational }
    | { readonly method: "manual" }
    | {
        readonly method: "derived_with_approved_override";
        readonly derivedRateMmk: ExactRational;
        readonly providedApproval: RateOverrideApproval;
        readonly approvalVerification: "required";
      }
  );

/** Pure calculation/evidence preview only. No implicit pricing mode, authorization or settlement. */
export function previewPurityRate(
  policy: PurityRatePolicy,
  choice: PurityRateChoice,
  recordedBy: RecordedBy,
): PurityRatePreview {
  if (
    !policy.id.trim() ||
    !policy.version.trim() ||
    policy.method !== choice.method ||
    !["derived", "manual", "derived_with_approved_override"].includes(
      policy.method,
    )
  )
    throw new Error("invalid_purity_rate_policy");
  validateRecordedBy(recordedBy);
  if (choice.direction !== "buy" && choice.direction !== "sell")
    throw new Error("invalid_rate_direction");
  const sourceRate = captureGoldRateRecordSnapshot(
    choice.sourceRate,
    choice.sourceRate.capturedAtUtc,
  );
  const targetPurity = capturePurityGradeSnapshot(
    choice.targetPurity,
    choice.targetPurity.capturedAtUtc,
  );
  if (sourceRate.branchId !== recordedBy.branchId)
    throw new Error("rate_branch_mismatch");
  const quotedRate =
    choice.direction === "buy" ? sourceRate.buyRateMmk : sourceRate.sellRateMmk;
  const common = {
    kind: "calculation_preview" as const,
    policy: Object.freeze({
      id: policy.id,
      version: policy.version,
      method: policy.method,
    }),
    sourceRate,
    targetPurity,
    direction: choice.direction,
    basis: sourceRate.basis,
    recordedBy: Object.freeze({ ...recordedBy }),
  };
  if (choice.method === "manual") {
    if (
      sourceRate.kind !== "purity_specific" ||
      sourceRate.purity.id !== targetPurity.id ||
      sourceRate.purity.definitionVersion !== targetPurity.definitionVersion ||
      compareExact(
        sourceRate.purity.nominalFraction,
        targetPurity.nominalFraction,
      ) !== 0
    )
      throw new Error("manual_rate_purity_mismatch");
    return Object.freeze({
      ...common,
      method: "manual",
      selectedRateMmk: quotedRate,
    });
  }
  if (sourceRate.kind !== "base")
    throw new Error("derived_rate_requires_base_quote");
  const derivedRateMmk = derivePurityRate(
    quotedRate,
    targetPurity.nominalFraction,
  );
  if (choice.method === "derived")
    return Object.freeze({
      ...common,
      method: "derived",
      selectedRateMmk: derivedRateMmk,
      derivedRateMmk,
    });
  const approval = choice.approval;
  if (!approval || !approval.id.trim() || !approval.reason.trim())
    throw new Error("rate_override_approval_required");
  validateRecordedBy(approval.approvedBy);
  const selectedRateMmk = positiveGoldRate(choice.overrideRateMmk);
  const approvedAmountMmk = positiveGoldRate(approval.approvedAmountMmk);
  if (
    approval.sourceRateId !== sourceRate.id ||
    approval.sourceRateVersion !== sourceRate.version ||
    approval.purityGradeId !== targetPurity.id ||
    approval.purityGradeVersion !== targetPurity.definitionVersion ||
    approval.direction !== choice.direction ||
    approval.approvedBy.branchId !== recordedBy.branchId ||
    compareExact(approvedAmountMmk, selectedRateMmk) !== 0
  )
    throw new Error("rate_override_approval_scope_mismatch");
  return Object.freeze({
    ...common,
    method: "derived_with_approved_override",
    selectedRateMmk,
    derivedRateMmk,
    approvalVerification: "required",
    providedApproval: Object.freeze({
      id: approval.id,
      sourceRateId: approval.sourceRateId,
      sourceRateVersion: approval.sourceRateVersion,
      purityGradeId: approval.purityGradeId,
      purityGradeVersion: approval.purityGradeVersion,
      direction: approval.direction,
      approvedAmountMmk,
      reason: approval.reason,
      approvedBy: Object.freeze({ ...approval.approvedBy }),
    }),
  });
}
