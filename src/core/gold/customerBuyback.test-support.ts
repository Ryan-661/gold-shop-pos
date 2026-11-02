// Isolated synthetic fixtures only; never application enrollment or production defaults.
import {
  fixtureGrade,
  fixturePurposeRate,
  fixtureTime,
} from "./purityRate.test-support";
import { myanmarRateDate } from "./shopRateDay";
import {
  calculateBuyback,
  type BuybackEntry,
  type BuybackCommand,
} from "./customerBuyback";
import type { RateEntry } from "../../services/goldRateManagement";
export function fixtureBuybackEntry(
  changes: Partial<BuybackEntry> = {},
): BuybackEntry {
  return {
    source: "outside",
    description: "TEST used ring",
    purityId: "15-pae",
    measurements: {
      gross: null,
      stone: null,
      netGold: {
        unit: "traditional",
        components: { kyattha: "0", pae: "1", yway: "3" },
      },
    },
    gradeAndNetVerified: true,
    originalReference: null,
    voucherVerified: false,
    stoneTreatment: "none",
    stoneTransferAgreed: false,
    deductionMmk: "4500",
    deductionReason: "TEST agreed deduction",
    zeroDeductionConfirmed: false,
    negotiatedMmk: null,
    ...changes,
  };
}
export function fixtureBuybackRate(
  amount = "7500000",
  purityId: "15-pae" | "16-pae" = "15-pae",
): RateEntry {
  const quote = {
    ...fixturePurposeRate("SHOP_BUY", amount),
    purity: fixtureGrade(purityId),
  };
  return {
    purityGradeId: purityId,
    purpose: "SHOP_BUY",
    valid: true,
    current: { publicationId: "synthetic-buy-publication", quote },
    publication: {
      id: "synthetic-buy-publication",
      quote,
      publishedAtUtc: fixtureTime,
    },
    confirmation: {
      publicationId: "synthetic-buy-publication",
      quote,
      confirmedAtUtc: fixtureTime,
      rateDate: myanmarRateDate(fixtureTime),
    },
  };
}
export function fixtureBuybackCommand(
  entry = fixtureBuybackEntry(),
): BuybackCommand {
  const review = calculateBuyback(
    entry,
    fixtureBuybackRate("7500000", entry.purityId),
    fixtureTime,
  );
  return {
    retryId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    review,
    customer: { name: "TEST seller", address: "TEST village", phone: null },
    sellerEntitled: true,
    payment: {
      cash: review.calculation.payableMmk.numerator,
      mmqr: "0",
      bank: "0",
      provider: null,
      electronicVerified: false,
      payoutCompleted: true,
    },
  };
}
