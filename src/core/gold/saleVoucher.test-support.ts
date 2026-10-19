// Synthetic saved evidence for presentation tests only; never an authorization or save path.
import { createInventoryRegistration } from "./inventoryRegistration";
import { calculateSaleCheckout, captureSaleCommand } from "./jewelryCheckout";
import {
  fixtureSaleCommand,
  fixtureSaleReview,
  salePricing,
} from "./jewelryCheckout.test-support";
import type { SavedJewelrySale } from "../../services/jewelrySale";

export function fixtureVoucher(
  kind: "ordinary" | "mixed" | "long" = "ordinary",
): SavedJewelrySale {
  const original = fixtureSaleReview({
    ...salePricing,
    mode: "separate",
    making: "3",
    profit: "1",
    combined: null,
  });
  const item = createInventoryRegistration(
    {
      ...original.item.draft,
      title:
        kind === "long"
          ? "စမ်းသပ် ပစ္စည်း ".repeat(20).slice(0, 160)
          : "TEST ring",
      supplierNote: "PRIVATE_SUPPLIER_SYNTHETIC",
      workshopCostMmk: "12345",
    },
    {
      id: original.item.id,
      actorId: original.item.actorId,
      branchId: original.item.branchId,
      deviceId: original.item.deviceId,
      atUtc: original.item.registeredAtUtc,
    },
  );
  const review = {
    ...original,
    item,
    checkout: calculateSaleCheckout(
      item,
      original.rate,
      original.pricing,
      original.atUtc,
    ),
  };
  const command = captureSaleCommand({
    ...fixtureSaleCommand(review),
    customer:
      kind === "long"
        ? {
            name: "စမ်းသပ်ဝယ်သူ ".repeat(30).slice(0, 160),
            address: "စမ်းသပ်လိပ်စာရွာ ".repeat(30).slice(0, 300),
            phone: "P".repeat(80),
          }
        : { name: "Test Customer", address: "Test Village", phone: null },
    payment:
      kind === "ordinary"
        ? {
            cash: "937500",
            tender: "1000000",
            mmqr: "0",
            bank: "0",
            provider: null,
            electronicReceived: false,
          }
        : {
            cash: "500000",
            tender: "600000",
            mmqr: "300000",
            bank: "137500",
            provider:
              kind === "long"
                ? "SYNTHETIC PAYMENT ".repeat(7).slice(0, 100)
                : "KBZPay / Wave",
            electronicReceived: true,
          },
  });
  return {
    version: "JEWELRY-SALE-V1",
    id: command.retryId,
    counter: "1",
    reference: "SALE-000001",
    actorId: item.actorId,
    branchId: item.branchId,
    deviceId: item.deviceId,
    atUtc: review.atUtc,
    command,
    checkout: review.checkout,
  };
}
