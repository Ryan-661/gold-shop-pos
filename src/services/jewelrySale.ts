import type {
  SaleCheckout,
  SaleCommand,
  SaleErrorCode,
  SalePricingInput,
  SaleReview,
} from "../core/gold/jewelryCheckout";

export interface SavedJewelrySale {
  readonly version: "JEWELRY-SALE-V1";
  readonly id: string;
  readonly counter: string;
  readonly reference: string;
  readonly actorId: string;
  readonly branchId: string;
  readonly deviceId: string;
  readonly atUtc: string;
  readonly command: SaleCommand;
  readonly checkout: SaleCheckout;
}
export interface SaleOutcome {
  readonly scope: "committed_jewelry_sale";
  readonly replayed: boolean;
  readonly sale: SavedJewelrySale;
}
export type SaleRecovery =
  | { readonly status: "committed"; readonly sale: SavedJewelrySale }
  | { readonly status: "not_committed"; readonly command: SaleCommand };
export type SaleResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: SaleErrorCode };
export interface SaleHistoryPage {
  readonly items: readonly SavedJewelrySale[];
  readonly nextAfter: string | null;
}
/** Development-lab only. Routine read/write/print uses trusted owner-session verification; posting guards remain. */
export interface JewelrySaleApi {
  enabled(): Promise<boolean>;
  review(input: {
    readonly itemId: string;
    readonly pricing: SalePricingInput;
  }): Promise<SaleResult<SaleReview>>;
  protect(command: SaleCommand): Promise<SaleResult<string>>;
  recover(
    envelope: string,
    passphrase: string,
  ): Promise<SaleResult<SaleRecovery>>;
  finalize(
    envelope: string,
    passphrase: string,
  ): Promise<SaleResult<SaleOutcome>>;
  history(
    input: { readonly search: string; readonly after: string | null },
    passphrase: string,
  ): Promise<SaleResult<SaleHistoryPage>>;
  detail(id: string, passphrase: string): Promise<SaleResult<SavedJewelrySale>>;
  print(
    input: { readonly id: string; readonly language: "en" | "my" },
    passphrase: string,
  ): Promise<SaleResult<{ readonly printed: boolean }>>;
}
declare global {
  interface Window {
    readonly jewelrySales?: JewelrySaleApi;
  }
}
