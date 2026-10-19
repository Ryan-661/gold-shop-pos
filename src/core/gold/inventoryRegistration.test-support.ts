// Synthetic fixture only. Never imported by normal startup or application UI.
import type { InventoryDraft } from "./inventoryRegistration";
export function fixtureInventoryDraft(
  changes: Partial<InventoryDraft> = {},
): InventoryDraft {
  return {
    source: "EXISTING_STOCK",
    title: "စမ်းသပ် လက်စွပ်",
    purityId: "15-pae",
    location: null,
    supplierNote: null,
    note: null,
    measurements: { gross: null, stone: null, netGold: null },
    workshopCostMmk: null,
    makingYway: null,
    profitYway: null,
    ...changes,
  };
}
