import {
  captureInventoryDraft,
  inventoryData,
  inventoryFields,
  freezeInventory,
} from "../core/gold/inventoryRegistration";
import type { InventoryRegisterRequest } from "../services/inventory";

const key = "gold-shop-pos:inventory-pending-v1";
export function capturePendingInventory(
  value: unknown,
): InventoryRegisterRequest {
  const data = inventoryFields(inventoryData(value), [
    "operation",
    "retryId",
    "draft",
  ]);
  if (
    data.operation !== "register_inventory" ||
    typeof data.retryId !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(
      data.retryId,
    )
  )
    throw new Error("invalid_pending_inventory");
  return freezeInventory({
    operation: "register_inventory",
    retryId: data.retryId,
    draft: captureInventoryDraft(data.draft),
  });
}
export function readPendingInventory(): {
  request: InventoryRegisterRequest | null;
  blocked: boolean;
} {
  try {
    const text = window.localStorage.getItem(key);
    if (text === null) return { request: null, blocked: false };
    if (text.length > 32768) throw new Error("invalid_pending_inventory");
    return {
      request: capturePendingInventory(JSON.parse(text)),
      blocked: false,
    };
  } catch {
    return { request: null, blocked: true };
  }
}
export function savePendingInventory(request: InventoryRegisterRequest): void {
  const text = JSON.stringify(capturePendingInventory(request));
  if (new TextEncoder().encode(text).length > 32768)
    throw new Error("invalid_pending_inventory");
  window.localStorage.setItem(key, text);
  if (window.localStorage.getItem(key) !== text)
    throw new Error("inventory_retry_storage_unavailable");
}
export function clearPendingInventory(): void {
  window.localStorage.removeItem(key);
  if (window.localStorage.getItem(key) !== null)
    throw new Error("inventory_retry_storage_unavailable");
}
