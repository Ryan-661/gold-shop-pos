import {
  compareExact,
  exactRational,
  isUtcTimestamp,
  type ExactRational,
  type UtcTimestamp,
} from "../common";
import { capturePurityGradeSnapshot, type PurityGradeSnapshot } from "./purity";
import {
  positiveGoldRate,
  validateGoldRateMetadata,
  type GoldRateMetadata,
} from "./rate";
import { isWeightUnit, type WeightUnit } from "./weight";
import {
  captureWeightStandard,
  MY_GOLD_WEIGHT_STANDARD,
  type WeightStandardSnapshot,
} from "./weightStandard";

export interface GoldRateBasis {
  readonly quantity: ExactRational;
  readonly unit: WeightUnit;
  readonly weightStandard: WeightStandardSnapshot;
}

export const NORMAL_GOLD_RATE_BASIS: GoldRateBasis = Object.freeze({
  quantity: exactRational("1", "1"),
  unit: "kyattha",
  weightStandard: MY_GOLD_WEIGHT_STANDARD,
});

/** Amounts are MMK per complete basis quantity, not final transaction totals. */
export interface GoldRateRecord extends GoldRateMetadata {
  readonly version: string;
  readonly kind: "base" | "purity_specific";
  readonly purity: PurityGradeSnapshot;
  readonly basis: GoldRateBasis;
  readonly buyRateMmk: ExactRational;
  readonly sellRateMmk: ExactRational;
}

export interface GoldRateRecordSnapshot extends GoldRateRecord {
  readonly capturedAtUtc: UtcTimestamp;
}

export function captureGoldRateBasis(basis: GoldRateBasis): GoldRateBasis {
  if (!isWeightUnit(basis.unit)) throw new Error("invalid_rate_basis");
  return Object.freeze({
    quantity: positiveGoldRate(basis.quantity),
    unit: basis.unit,
    weightStandard: captureWeightStandard(basis.weightStandard),
  });
}

function copyGoldRateRecord(record: GoldRateRecord): GoldRateRecord {
  validateGoldRateMetadata(record);
  if (
    !record.version.trim() ||
    (record.kind !== "base" && record.kind !== "purity_specific")
  )
    throw new Error("invalid_gold_rate_record");
  const purity = capturePurityGradeSnapshot(
    record.purity,
    record.purity.capturedAtUtc,
  );
  if (
    record.kind === "base" &&
    compareExact(purity.nominalFraction, exactRational("1", "1")) !== 0
  )
    throw new Error("base_rate_requires_full_nominal_purity");
  return Object.freeze({
    id: record.id,
    version: record.version,
    kind: record.kind,
    purity,
    basis: captureGoldRateBasis(record.basis),
    buyRateMmk: positiveGoldRate(record.buyRateMmk),
    sellRateMmk: positiveGoldRate(record.sellRateMmk),
    effectiveAtUtc: record.effectiveAtUtc,
    createdAtUtc: record.createdAtUtc,
    branchId: record.branchId,
    source: record.source,
    createdBy: record.createdBy,
    ...(record.approvedBy !== undefined
      ? { approvedBy: record.approvedBy }
      : {}),
    ...(record.note !== undefined ? { note: record.note } : {}),
  });
}

export type GoldRateRecordInput = Omit<GoldRateRecord, "kind" | "basis"> & {
  readonly basis?: GoldRateBasis;
};

/** Normal base: full 16-Pae nominal purity and one Kyattha under the confirmed weight standard. */
export function createBaseGoldRate(input: GoldRateRecordInput): GoldRateRecord {
  return copyGoldRateRecord({
    ...input,
    kind: "base",
    basis: input.basis ?? NORMAL_GOLD_RATE_BASIS,
  });
}

export function createPuritySpecificGoldRate(
  input: GoldRateRecordInput,
): GoldRateRecord {
  return copyGoldRateRecord({
    ...input,
    kind: "purity_specific",
    basis: input.basis ?? NORMAL_GOLD_RATE_BASIS,
  });
}

export function captureGoldRateRecordSnapshot(
  record: GoldRateRecord,
  capturedAtUtc: UtcTimestamp,
): GoldRateRecordSnapshot {
  if (!isUtcTimestamp(capturedAtUtc))
    throw new Error("invalid_rate_snapshot_time");
  return Object.freeze({ ...copyGoldRateRecord(record), capturedAtUtc });
}
