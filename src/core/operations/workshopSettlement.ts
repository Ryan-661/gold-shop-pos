import {
  multiplyExact,
  validateRecordedBy,
  type ExactRational,
  type RecordId,
  type RecordedBy,
} from "../common";
import {
  captureWorkshopMakingEquivalentWeight,
  type WorkshopMakingEquivalentWeight,
} from "../gold/jewelryWeight";
import {
  capturePurposeRateSnapshot,
  type ReferenceRateSnapshot,
} from "../gold/purposeRate";
import { convertWeightValue } from "../gold/weightConversion";
import { assertSameWeightStandard } from "../gold/weightStandard";

export interface WorkshopSettlementInput {
  readonly id: RecordId;
  readonly workshopId: RecordId;
  readonly jobId: RecordId;
  readonly itemId: RecordId;
  readonly workshopMakingEquivalentWeight: WorkshopMakingEquivalentWeight;
  /** Caller explicitly selects the reference rate applicable on the intended settlement day. */
  readonly referenceRate: ReferenceRateSnapshot;
  /** Intended settlement time, local business date/time zone, branch, staff and device. */
  readonly recordedBy: RecordedBy;
  readonly note?: string;
}

/** Calculation evidence only: no payment, payable, approval or completed settlement is created. */
export interface WorkshopSettlementCalculation extends WorkshopSettlementInput {
  readonly kind: "calculation_preview";
  readonly formulaVersion: "WORKSHOP-REFERENCE-YWAY-V1";
  readonly calculatedMmk: ExactRational;
}

export function calculateWorkshopSettlement(
  input: WorkshopSettlementInput,
): WorkshopSettlementCalculation {
  if (
    !input.id.trim() ||
    !input.workshopId.trim() ||
    !input.jobId.trim() ||
    !input.itemId.trim()
  )
    throw new Error("invalid_workshop_settlement_identity");
  validateRecordedBy(input.recordedBy);
  const rate = capturePurposeRateSnapshot(
    input.referenceRate,
    input.referenceRate.capturedAtUtc,
  );
  if (rate.rateType !== "REFERENCE")
    throw new Error("workshop_requires_reference_rate");
  if (rate.branchId !== input.recordedBy.branchId)
    throw new Error("settlement_rate_branch_mismatch");
  if (
    Date.parse(rate.effectiveAtUtc) > Date.parse(input.recordedBy.occurredAtUtc)
  )
    throw new Error("settlement_rate_not_yet_effective");
  const making = captureWorkshopMakingEquivalentWeight(
    input.workshopMakingEquivalentWeight,
  );
  assertSameWeightStandard(making.weightStandard, rate.weightStandard);
  // Reuse the captured weight engine: 3 Yway becomes exactly 3/128 Kyattha under V1.
  const kyatthaEquivalent = convertWeightValue(
    making.yway,
    "yway",
    "kyattha",
    rate.weightStandard,
  );
  return Object.freeze({
    kind: "calculation_preview",
    formulaVersion: "WORKSHOP-REFERENCE-YWAY-V1",
    id: input.id,
    workshopId: input.workshopId,
    jobId: input.jobId,
    itemId: input.itemId,
    workshopMakingEquivalentWeight: making,
    referenceRate: rate,
    recordedBy: Object.freeze({ ...input.recordedBy }),
    calculatedMmk: multiplyExact(rate.mmkPerKyattha, kyatthaEquivalent),
    ...(input.note !== undefined ? { note: input.note } : {}),
  });
}
