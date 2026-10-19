// Synthetic fixtures only; never imported by application startup/UI.
import { createInventoryRegistration } from "./inventoryRegistration";
import { fixtureInventoryDraft } from "./inventoryRegistration.test-support";
import {
  fixtureGrade,
  fixturePurposeRate,
  fixtureTime,
} from "./purityRate.test-support";
import {
  calculateSaleCheckout,
  type SaleCommand,
  type SalePricingInput,
  type SaleReview,
} from "./jewelryCheckout";
import { myanmarRateDate } from "./shopRateDay";
import type { RateEntry } from "../../services/goldRateManagement";

export const saleFixtureId = "11111111-1111-4111-8111-111111111111";
export const salePricing: SalePricingInput = {
  mode: "combined",
  making: null,
  profit: null,
  combined: "4",
  stoneCharge: "0",
  extraCharge: "0",
  discount: "0",
  negotiated: null,
};
export function fixtureSaleReview(
  pricing = salePricing,
  amount = "8000000",
): SaleReview {
  const item = createInventoryRegistration(
    fixtureInventoryDraft({
      measurements: {
        gross: null,
        stone: null,
        netGold: {
          unit: "traditional",
          components: { kyattha: "0", pae: "1", yway: "3" },
        },
      },
    }),
    {
      id: saleFixtureId,
      actorId: "owner",
      branchId: "branch-1",
      deviceId: "device",
      atUtc: fixtureTime,
    },
  );
  const quote = {
    ...fixturePurposeRate("SHOP_SELL", amount),
    purity: fixtureGrade("15-pae"),
  };
  const rate: RateEntry = {
    purityGradeId: "15-pae",
    purpose: "SHOP_SELL",
    valid: true,
    current: { publicationId: "publication", quote },
    publication: { id: "publication", quote, publishedAtUtc: fixtureTime },
    confirmation: {
      publicationId: "publication",
      quote,
      confirmedAtUtc: fixtureTime,
      rateDate: myanmarRateDate(fixtureTime),
    },
  };
  return {
    item,
    rate,
    pricing,
    checkout: calculateSaleCheckout(item, rate, pricing, fixtureTime),
    atUtc: fixtureTime,
  };
}
export function fixtureSaleCommand(review = fixtureSaleReview()): SaleCommand {
  return {
    operation: "finalize_jewelry_sale",
    retryId: saleFixtureId,
    review,
    customer: { name: "စမ်းသပ် ဝယ်သူ", address: "စမ်းသပ် ရွာ", phone: null },
    payment: {
      cash: review.checkout.payable.numerator,
      tender: review.checkout.payable.numerator,
      mmqr: "0",
      bank: "0",
      provider: null,
      electronicReceived: false,
    },
  };
}
