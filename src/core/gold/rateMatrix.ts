import type { BranchId } from "../common";
import { compareExact } from "../common";
import { capturePurityGradeSnapshot, type PurityGradeSnapshot } from "./purity";
import {
  capturePurposeRateSnapshot,
  type GoldRatePurpose,
  type PurposeGoldRateSnapshot,
} from "./purposeRate";

/** An explicitly supplied set of quotes, not a current-rate or expiry policy. */
export interface PurityPurposeRateMatrix {
  readonly rates: readonly PurposeGoldRateSnapshot[];
}

export interface RateMatrixSelection<P extends GoldRatePurpose> {
  readonly branchId: BranchId;
  readonly purity: PurityGradeSnapshot;
  readonly purpose: P;
}

function samePurityIdentity(
  left: PurityGradeSnapshot,
  right: PurityGradeSnapshot,
): boolean {
  return (
    left.id === right.id && left.definitionVersion === right.definitionVersion
  );
}

function samePurityDefinition(
  left: PurityGradeSnapshot,
  right: PurityGradeSnapshot,
): boolean {
  return (
    samePurityIdentity(left, right) &&
    left.purityScaleId === right.purityScaleId &&
    left.nominalPaeYway.pae === right.nominalPaeYway.pae &&
    left.nominalPaeYway.yway === right.nominalPaeYway.yway &&
    compareExact(left.nominalFraction, right.nominalFraction) === 0
  );
}

/** Duplicate branch/purity/purpose quotes need an explicit external selection. */
export function createPurityPurposeRateMatrix(
  rates: readonly PurposeGoldRateSnapshot[],
): PurityPurposeRateMatrix {
  const snapshots = rates.map((rate) =>
    capturePurposeRateSnapshot(rate, rate.capturedAtUtc),
  );
  for (let index = 0; index < snapshots.length; index += 1) {
    const rate = snapshots[index];
    if (!rate) throw new Error("invalid_rate_matrix");
    if (
      snapshots
        .slice(0, index)
        .some(
          (previous) =>
            previous.branchId === rate.branchId &&
            previous.rateType === rate.rateType &&
            samePurityIdentity(previous.purity, rate.purity),
        )
    ) {
      throw new Error("duplicate_rate_matrix_entry");
    }
  }
  return Object.freeze({ rates: Object.freeze(snapshots) });
}

/** Selects only an entered quote. It never derives one from another purity or purpose. */
export function selectPurityPurposeRate<P extends GoldRatePurpose>(
  matrix: PurityPurposeRateMatrix,
  selection: RateMatrixSelection<P>,
): PurposeGoldRateSnapshot<P> {
  if (
    !selection.branchId.trim() ||
    (selection.purpose !== "REFERENCE" &&
      selection.purpose !== "SHOP_SELL" &&
      selection.purpose !== "SHOP_BUY")
  ) {
    throw new Error("invalid_rate_matrix_selection");
  }
  const purity = capturePurityGradeSnapshot(
    selection.purity,
    selection.purity.capturedAtUtc,
  );
  const snapshots = createPurityPurposeRateMatrix(matrix.rates);
  const rate = snapshots.rates.find(
    (candidate) =>
      candidate.branchId === selection.branchId &&
      candidate.rateType === selection.purpose &&
      samePurityIdentity(candidate.purity, purity),
  );
  if (!rate) throw new Error("rate_matrix_entry_unavailable");
  if (!samePurityDefinition(rate.purity, purity))
    throw new Error("rate_purity_definition_mismatch");
  return rate as PurposeGoldRateSnapshot<P>;
}
