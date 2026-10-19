import type {
  InventoryDraft,
  InventoryRegistration,
  InventoryTraditionalComponent,
} from "../core/gold/inventoryRegistration";
import type { inventoryPageTotals } from "../core/gold/inventoryRegistration";

export interface InventoryRegisterRequest {
  readonly operation: "register_inventory";
  readonly retryId: string;
  readonly draft: InventoryDraft;
}
export interface InventoryOutcome {
  readonly scope: "committed_inventory_registration";
  readonly itemId: string;
  readonly lookupCode: string;
  readonly retryId: string;
  readonly registeredAtUtc: string;
  readonly replayed: boolean;
}
export interface InventoryRegistrationEvent {
  readonly operation: "register_inventory";
  readonly itemId: string;
  readonly retryId: string;
  readonly actorId: string;
  readonly branchId: string;
  readonly deviceId: string;
  readonly atUtc: string;
  readonly source: InventoryDraft["source"];
}
export type InventoryErrorCode =
  | "invalid_inventory_input"
  | "authorization_denied"
  | "inventory_not_enrolled"
  | "inventory_conflict"
  | "inventory_not_found"
  | "inventory_clock_blocked"
  | "inventory_storage_unavailable";
export type InventoryResult<T> =
  | { readonly ok: true; readonly value: T }
  | {
      readonly ok: false;
      readonly error: InventoryErrorCode;
      readonly field?: string;
      readonly component?: InventoryTraditionalComponent;
    };
export interface InventoryListRequest {
  readonly search: string;
  readonly after: string | null;
}
export interface InventoryPage {
  readonly items: readonly InventoryRegistration[];
  readonly nextAfter: string | null;
  readonly totals: ReturnType<typeof inventoryPageTotals>;
}
export interface InventoryDetail {
  readonly item: InventoryRegistration;
  readonly history: readonly InventoryRegistrationEvent[];
  readonly sale?: Readonly<{
    readonly saleId: string;
    readonly reference: string;
    readonly atUtc: string;
  }> | null;
}
export interface InventoryApi {
  list(request: InventoryListRequest): Promise<InventoryResult<InventoryPage>>;
  detail(id: string): Promise<InventoryResult<InventoryDetail>>;
  register(
    request: InventoryRegisterRequest,
    passphrase: string,
  ): Promise<InventoryResult<InventoryOutcome>>;
}
declare global {
  interface Window {
    readonly inventory?: InventoryApi;
  }
}
