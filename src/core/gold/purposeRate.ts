import {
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
import {
  captureWeightStandard,
  type WeightStandardSnapshot,
} from "./weightStandard";

export type GoldRatePurpose = "REFERENCE" | "SHOP_SELL" | "SHOP_BUY";

/** One explicitly supplied rate per purpose. Never inferred from a different purpose or purity. */
export interface PurposeGoldRate<
  P extends GoldRatePurpose = GoldRatePurpose,
> extends GoldRateMetadata {
  readonly rateType: P;
  readonly version: string;
  readonly purity: PurityGradeSnapshot;
  readonly weightStandard: WeightStandardSnapshot;
  readonly unit: "kyattha";
  /** Exact MMK for one Kyattha; fractional quoted amounts remain exact. */
  readonly mmkPerKyattha: ExactRational;
}

export interface PurposeGoldRateSnapshot<
  P extends GoldRatePurpose = GoldRatePurpose,
> extends PurposeGoldRate<P> {
  readonly capturedAtUtc: UtcTimestamp;
}

export type ReferenceRateSnapshot = PurposeGoldRateSnapshot<"REFERENCE">;
export type ShopSellRateSnapshot = PurposeGoldRateSnapshot<"SHOP_SELL">;
export type ShopBuyRateSnapshot = PurposeGoldRateSnapshot<"SHOP_BUY">;

export function createPurposeGoldRate<P extends GoldRatePurpose>(
  rate: PurposeGoldRate<P>,
): PurposeGoldRate<P> {
  validateGoldRateMetadata(rate);
  if (
    !rate.version.trim() ||
    rate.unit !== "kyattha" ||
    (rate.rateType !== "REFERENCE" &&
      rate.rateType !== "SHOP_SELL" &&
      rate.rateType !== "SHOP_BUY")
  )
    throw new Error("invalid_purpose_gold_rate");
  return Object.freeze({
    id: rate.id,
    version: rate.version,
    rateType: rate.rateType,
    purity: capturePurityGradeSnapshot(rate.purity, rate.purity.capturedAtUtc),
    weightStandard: captureWeightStandard(rate.weightStandard),
    unit: rate.unit,
    mmkPerKyattha: positiveGoldRate(rate.mmkPerKyattha),
    effectiveAtUtc: rate.effectiveAtUtc,
    createdAtUtc: rate.createdAtUtc,
    branchId: rate.branchId,
    source: rate.source,
    createdBy: rate.createdBy,
    ...(rate.approvedBy !== undefined ? { approvedBy: rate.approvedBy } : {}),
    ...(rate.note !== undefined ? { note: rate.note } : {}),
  });
}

export function capturePurposeRateSnapshot<P extends GoldRatePurpose>(
  rate: PurposeGoldRate<P>,
  capturedAtUtc: UtcTimestamp,
): PurposeGoldRateSnapshot<P> {
  if (!isUtcTimestamp(capturedAtUtc))
    throw new Error("invalid_rate_snapshot_time");
  return Object.freeze({ ...createPurposeGoldRate(rate), capturedAtUtc });
}
