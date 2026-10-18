// Synthetic UI fixtures only. Never imported by the application.
import { exactDecimal } from "../core/common";
import {
  fixtureGrade,
  fixturePurposeRate,
} from "../core/gold/purityRate.test-support";
import { planShopRatePublication } from "../core/gold/shopRatePublicationPlan";
import type { RateBoard } from "../services/goldRateManagement";
export function fixtureRateBoard(amount = "8000000", suffix = "1"): RateBoard {
  const quote = {
    ...fixturePurposeRate("SHOP_SELL", amount),
    id: `quote-${suffix}`,
    purity: fixtureGrade("15-pae"),
    mmkPerKyattha: exactDecimal(amount),
  };
  const result = planShopRatePublication(
    {
      operation: "publish_shop_rate",
      retryId: `retry-${suffix}`,
      publicationId: `publication-${suffix}`,
      actorId: "synthetic-owner",
      branchId: quote.branchId,
      deviceId: "synthetic-device",
      quote,
      expectedCurrent: null,
      confirmationIntent: { confirm: true, rateDate: "2026-10-15" },
    },
    { current: null, recordedRetry: null },
    "2026-10-15T00:30:00Z",
  );
  if (result.kind !== "new_plan") throw new Error("invalid_fixture");
  const r = result.retryResult.records;
  return {
    enrolled: true,
    branchId: quote.branchId,
    deviceId: "synthetic-device",
    rateDate: "2026-10-15",
    atUtc: "2026-10-15T00:30:00Z",
    clockBlocked: false,
    rates: [
      {
        purityGradeId: "15-pae",
        purpose: "SHOP_SELL",
        current: r.nextCurrentReference,
        publication: r.publication,
        confirmation: r.confirmation,
        valid: true,
      },
    ],
  };
}
