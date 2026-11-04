// Test-only, isolated synthetic profiles. Never imported by application startup.
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { recoveryFixture, fixtureOwner } from "./recovery-fixtures.js";
import { CustomerBuybackStore } from "../buyback/store.js";
import { GoldExchangeStore } from "../exchange/store.js";
import type { SaleEvidenceProtection } from "../sales/store.js";
import { fixtureBuybackEntry } from "../../src/core/gold/customerBuyback.test-support.js";
import { salePricing } from "../../src/core/gold/jewelryCheckout.test-support.js";
import { captureExchangeCommand } from "../../src/core/gold/goldExchange.js";
export async function exchangeFixture(
  profile: string,
  protection: SaleEvidenceProtection,
  realTime = false,
) {
  const f = await recoveryFixture(profile, protection, realTime);
  for (const purityGradeId of ["15-pae", "16-pae"] as const) {
    if (realTime) await delay(1100);
    await f.rates.write(
      {
        operation: "publish_shop_rate",
        retryId: randomUUID(),
        purityGradeId,
        purpose: "SHOP_BUY",
        amountText: purityGradeId === "15-pae" ? "7500000" : "8000000",
        confirm: true,
        confirmDate: f.rates.read().rateDate,
        expectedCurrent: null,
      },
      fixtureOwner,
    );
  }
  const buybacks = new CustomerBuybackStore(
      f.db,
      f.rates.owner,
      f.rates,
      f.sales,
      protection,
      true,
    ),
    exchanges = new GoldExchangeStore(
      f.db,
      f.rates.owner,
      f.sales,
      buybacks,
      protection,
      true,
    );
  async function command(
    final: string | null = null,
    purity: "15-pae" | "16-pae" = "15-pae",
  ) {
    const original = await f.command(),
      review = exchanges.review({
        itemId: original.review.item.id,
        pricing: { ...salePricing, negotiated: final },
        entry: fixtureBuybackEntry({ purityId: purity }),
      });
    const amount = (
      BigInt(review.amounts.customerPays) + BigInt(review.amounts.shopPays)
    ).toString();
    return captureExchangeCommand({
      retryId: randomUUID(),
      review,
      customer: {
        name: "TEST exchange customer",
        address: "TEST village",
        phone: null,
      },
      sellerEntitled: true,
      newItemVerified: true,
      payment: {
        cash: amount,
        tender: amount,
        mmqr: "0",
        bank: "0",
        provider: null,
        electronicVerified: false,
        completed: amount !== "0",
      },
    });
  }
  return { ...f, buybacks, exchanges, exchangeCommand: command };
}
