import type {
  InventoryDraft,
  InventoryRegistration,
  InventoryTraditionalComponent,
} from "../core/gold/inventoryRegistration";
import type { inventoryPageTotals } from "../core/gold/inventoryRegistration";
import type { InventoryTag } from "../core/gold/inventoryTag";
import type {
  JewelryTagLayout,
  JewelryTagSymbology,
} from "../core/gold/jewelryTagPrint";

export interface InventoryRegisterRequest {
  readonly operation: "register_inventory";
  readonly retryId: string;
  readonly draft: InventoryDraft;
  readonly customTagCode?: string | null;
}
export interface InventoryOutcome {
  readonly scope: "committed_inventory_registration";
  readonly itemId: string;
  readonly lookupCode: string;
  readonly tagCode?: string;
  readonly retryId: string;
  readonly registeredAtUtc: string;
  readonly replayed: boolean;
}
export interface InventoryBulkRegisterOutcome {
  readonly batchRetryId: string;
  readonly count: number;
  readonly items: readonly {
    readonly itemId: string;
    readonly lookupCode: string;
    readonly tagCode: string;
  }[];
  readonly replayed: boolean;
}
export interface InventoryResolveResult {
  readonly status: "available" | "sold" | "not_found";
  readonly item: InventoryRegistration | null;
  readonly tag: InventoryTag | null;
  readonly sale?: Readonly<{
    readonly saleId: string;
    readonly reference: string;
    readonly atUtc: string;
  }> | null;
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
  readonly tags?: Readonly<Record<string, string>>;
  readonly nextAfter: string | null;
  readonly totals: ReturnType<typeof inventoryPageTotals>;
}
export interface InventoryDetail {
  readonly item: InventoryRegistration;
  readonly tag?: InventoryTag | null;
  readonly history: readonly InventoryRegistrationEvent[];
  readonly sale?: Readonly<{
    readonly saleId: string;
    readonly reference: string;
    readonly atUtc: string;
  }> | null;
}
export interface InventoryPrintTagsRequest {
  readonly itemIdsCsv: string;
  readonly layout: JewelryTagLayout;
  readonly symbology: JewelryTagSymbology;
  readonly language: "en" | "my";
  readonly startOffset?: number;
}
export interface InventoryApi {
  list(request: InventoryListRequest): Promise<InventoryResult<InventoryPage>>;
  detail(id: string): Promise<InventoryResult<InventoryDetail>>;
  resolve?(code: string): Promise<InventoryResult<InventoryResolveResult>>;
  register(
    request: InventoryRegisterRequest,
    passphrase: string,
  ): Promise<InventoryResult<InventoryOutcome>>;
  registerBulk?(
    request: { readonly batchRetryId: string; readonly csvText: string },
    passphrase: string,
  ): Promise<InventoryResult<InventoryBulkRegisterOutcome>>;
  saveImportTemplate?(): Promise<
    InventoryResult<{
      readonly status: "saved" | "cancelled";
      readonly fileName: string | null;
    }>
  >;
  printTags?(
    request: InventoryPrintTagsRequest,
  ): Promise<InventoryResult<{ readonly printed: boolean }>>;
}
declare global {
  interface Window {
    readonly inventory?: InventoryApi;
  }
}
