import { describe, expect, it } from "vitest";
import { mmkDecimal, signedMmkToDecimal } from "../money/money";
import type { CompletedSale } from "./sale";
import type { CompletedGoldPurchase } from "./buyback";
import { validateExchangeLink, type CompletedExchange } from "./exchange";

const recordedBy = {
  actorId: "staff-1",
  deviceId: "device-1",
  branchId: "branch-1",
  occurredAtUtc: "2026-09-25T00:00:00Z",
  businessDate: "2026-09-25",
  timeZone: "Asia/Yangon",
};

const sale: CompletedSale = {
  id: "sale-1",
  receiptNumber: "test-sale",
  lines: [],
  totalMmk: mmkDecimal("100"),
  paymentLines: [],
  state: "completed",
  recordedBy,
};

const purchase: CompletedGoldPurchase = {
  id: "purchase-1",
  receiptNumber: "test-purchase",
  customerId: "customer-1",
  lines: [],
  payoutMmk: mmkDecimal("80"),
  paymentLines: [],
  state: "completed",
  recordedBy,
};

const exchange: CompletedExchange = {
  id: "exchange-1",
  saleId: sale.id,
  purchaseId: purchase.id,
  signedSettlementMmk: signedMmkToDecimal(20n),
  state: "completed",
  recordedBy,
};

describe("exchange links", () => {
  it("requires the exact sale and purchase legs in the same branch", () => {
    expect(() => validateExchangeLink(exchange, sale, purchase)).not.toThrow();
    expect(() =>
      validateExchangeLink(exchange, sale, {
        ...purchase,
        recordedBy: { ...recordedBy, branchId: "branch-2" },
      }),
    ).toThrow("invalid_exchange_link");
    expect(() =>
      validateExchangeLink(
        { ...exchange, purchaseId: "wrong-id" },
        sale,
        purchase,
      ),
    ).toThrow("invalid_exchange_link");
  });
});
