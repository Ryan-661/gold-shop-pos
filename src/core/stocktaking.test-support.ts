// Synthetic data only; never imported by application startup.
import { createInventoryRegistration } from "./gold/inventoryRegistration";
import { fixtureInventoryDraft } from "./gold/inventoryRegistration.test-support";
import type { StockCount } from "./stocktaking";
export function fixtureStockCount(): StockCount {
  const atUtc = "2026-11-04T01:00:00.000Z",
    id = "11111111-1111-4111-8111-111111111111";
  return {
    id,
    branchId: "test-branch",
    actorId: "test-owner",
    deviceId: "test-device",
    startedAtUtc: atUtc,
    finalizedAtUtc: null,
    stale: false,
    expected: [
      createInventoryRegistration(
        fixtureInventoryDraft({
          title: "TEST ring မြန်မာ",
          supplierNote: "PRIVATE supplier",
          workshopCostMmk: "10000",
          makingYway: "3",
          profitYway: "1",
          measurements: {
            gross: null,
            stone: null,
            netGold: { unit: "gram", enteredText: "1.403" },
          },
        }),
        {
          id: "22222222-2222-4222-8222-222222222222",
          branchId: "test-branch",
          actorId: "test-owner",
          deviceId: "test-device",
          atUtc,
        },
      ),
    ],
    observations: [],
  };
}
