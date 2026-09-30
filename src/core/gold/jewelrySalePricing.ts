import { multiplyExact, type BranchId, type ExactRational } from "../common";
import {
  calculateJewelryEquivalentWeights,
  type JewelryEquivalentWeightSnapshot,
  type JewelryWeightInput,
} from "./jewelryWeight";
import { capturePurityGradeSnapshot, type PurityGradeSnapshot } from "./purity";
import type { ShopSellRateSnapshot } from "./purposeRate";
import {
  selectPurityPurposeRate,
  type PurityPurposeRateMatrix,
} from "./rateMatrix";
import { convertWeightValue } from "./weightConversion";
import { assertSameWeightStandard } from "./weightStandard";

export interface JewelryGoldBasedPricingInput {
  readonly branchId: BranchId;
  readonly itemPurity: PurityGradeSnapshot;
  readonly itemWeights: JewelryWeightInput;
  /** The caller supplies selected quotes; validity and approval are outside this preview. */
  readonly rateMatrix: PurityPurposeRateMatrix;
}

/** A pure component calculation, not a final checkout amount or payment. */
export interface JewelryGoldBasedPriceCalculation {
  readonly kind: "calculation_preview";
  readonly formulaVersion: "JEWELRY-GOLD-BASED-PRICE-V1";
  readonly branchId: BranchId;
  readonly itemPurity: PurityGradeSnapshot;
  readonly itemWeights: JewelryEquivalentWeightSnapshot;
  readonly shopSellRate: ShopSellRateSnapshot;
  readonly goldBasedPriceMmk: ExactRational;
}

export function calculateJewelryGoldBasedPrice(
  input: JewelryGoldBasedPricingInput,
): JewelryGoldBasedPriceCalculation {
  const itemPurity = capturePurityGradeSnapshot(
    input.itemPurity,
    input.itemPurity.capturedAtUtc,
  );
  const itemWeights = calculateJewelryEquivalentWeights(input.itemWeights);
  const shopSellRate = selectPurityPurposeRate(input.rateMatrix, {
    branchId: input.branchId,
    purity: itemPurity,
    purpose: "SHOP_SELL",
  });
  assertSameWeightStandard(
    itemWeights.sellingEquivalentWeight.weightStandard,
    shopSellRate.weightStandard,
  );
  const sellingEquivalentKyattha = convertWeightValue(
    itemWeights.sellingEquivalentWeight.yway,
    "yway",
    "kyattha",
    shopSellRate.weightStandard,
  );
  return Object.freeze({
    kind: "calculation_preview",
    formulaVersion: "JEWELRY-GOLD-BASED-PRICE-V1",
    branchId: input.branchId,
    itemPurity,
    itemWeights,
    shopSellRate,
    goldBasedPriceMmk: multiplyExact(
      shopSellRate.mmkPerKyattha,
      sellingEquivalentKyattha,
    ),
  });
}
