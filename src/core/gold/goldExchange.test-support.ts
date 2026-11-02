// Synthetic fixtures only, never application defaults or enrollment.
import { fixtureSaleReview, salePricing } from "./jewelryCheckout.test-support";
import { fixtureBuybackCommand } from "./customerBuyback.test-support";
import { fixtureTime } from "./purityRate.test-support";
import {
  exchangeReview,
  captureExchangeCommand,
  type ExchangeCommand,
} from "./goldExchange";
export function fixtureExchangeCommand(
  saleFinal: string | null = null,
): ExchangeCommand {
  const review = exchangeReview(
    fixtureSaleReview({ ...salePricing, negotiated: saleFinal }),
    fixtureBuybackCommand().review,
    fixtureTime,
  );
  const due = (
    BigInt(review.amounts.customerPays) + BigInt(review.amounts.shopPays)
  ).toString();
  return captureExchangeCommand({
    retryId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    review,
    customer: { name: "TEST customer", address: "TEST village", phone: null },
    sellerEntitled: true,
    newItemVerified: true,
    payment: {
      cash: due,
      tender: due,
      mmqr: "0",
      bank: "0",
      provider: null,
      electronicVerified: false,
      completed: due !== "0",
    },
  });
}
