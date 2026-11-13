import type { TFunction } from "i18next";
import { addExact, exactRational, type ExactRational } from "../core/common";
import { normalizeWeightDigits } from "../core/gold/manualWeightInput";
import {
  gramsToTraditional,
  type TraditionalWeightBreakdown,
} from "../core/gold/weightConversion";
import {
  MY_GOLD_WEIGHT_STANDARD,
  type WeightStandardSnapshot,
} from "../core/gold/weightStandard";
import type { PhysicalGoldPoolSummary } from "../core/operations/operationsDesk";
import { formatExactPreviewValue } from "./jewelryPreviewModel";

export function formatOperationsMmk(t: TFunction, value: string): string {
  const normalized = normalizeWeightDigits(value).trim();
  const negative = normalized.startsWith("-");
  const unsigned = negative ? normalized.slice(1) : normalized;
  const formatted = formatExactPreviewValue(exactRational(unsigned, "1"));
  return t("operations.mmk", {
    amount: negative && unsigned !== "0" ? `-${formatted}` : formatted,
  });
}

export function formatOperationsRationalMmk(
  t: TFunction,
  value: ExactRational,
): string {
  return t("operations.mmk", { amount: formatExactPreviewValue(value) });
}

export function formatTraditionalBreakdown(
  t: TFunction,
  breakdown: TraditionalWeightBreakdown,
  grams: ExactRational,
  showPhysicalGrams: boolean,
): string {
  const exactYway = addExact(
    exactRational(breakdown.whole.yway, "1"),
    breakdown.remainderYway,
  );
  const traditional = t("operations.traditionalWeight", {
    kyattha: breakdown.whole.kyattha,
    pae: breakdown.whole.pae,
    yway: formatExactPreviewValue(exactYway),
  });
  if (!showPhysicalGrams) return traditional;
  return t("operations.withGramEquivalent", {
    traditional,
    grams: formatExactPreviewValue(grams),
  });
}

export function formatExactGoldGrams(
  t: TFunction,
  grams: ExactRational,
  showPhysicalGrams: boolean,
  weightStandard: WeightStandardSnapshot = MY_GOLD_WEIGHT_STANDARD,
): string {
  return formatTraditionalBreakdown(
    t,
    gramsToTraditional(grams, weightStandard),
    grams,
    showPhysicalGrams,
  );
}

export function formatGoldPoolPrimary(
  t: TFunction,
  pool: PhysicalGoldPoolSummary,
  showPhysicalGrams: boolean,
): string {
  if (pool.itemCount === 0) return t("operations.noItemsInPool");
  return formatTraditionalBreakdown(
    t,
    pool.knownNetGoldTraditional,
    pool.knownNetGoldGrams,
    showPhysicalGrams,
  );
}
