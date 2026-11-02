import type {
  BuybackCode,
  BuybackCommand,
  BuybackReview,
} from "../core/gold/customerBuyback";
export interface PreparedBuyback {
  readonly id: string;
  readonly command: BuybackCommand;
  readonly linkedSale: {
    readonly id: string;
    readonly reference: string;
    readonly digest: string;
  } | null;
  readonly actorId: string;
  readonly branchId: string;
  readonly deviceId: string;
  readonly preparedAtUtc: string;
}
export interface SavedBuyback {
  readonly id: string;
  readonly holdingId: string;
  readonly reference: string;
  readonly counter: string;
  readonly prepared: PreparedBuyback;
  readonly atUtc: string;
}
export type BuybackRecovery =
  | {
      readonly status: "prepared";
      readonly prepared: PreparedBuyback;
      readonly available: boolean;
    }
  | { readonly status: "committed"; readonly record: SavedBuyback }
  | { readonly status: "abandoned" };
export interface BuybackWorkspace {
  readonly today: string;
  readonly enabled: boolean;
  readonly locked: boolean;
  readonly records: readonly SavedBuyback[];
  readonly count: number;
  readonly nextAfter: string | null;
  readonly pending: BuybackRecovery | null;
}
export type BuybackResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: BuybackCode };
export interface CustomerBuybackApi {
  review(entry: unknown): Promise<BuybackResult<BuybackReview>>;
  read(
    request: {
      readonly search: string;
      readonly after: string | null;
      readonly pendingId: string | null;
    },
    passphrase: string,
  ): Promise<BuybackResult<BuybackWorkspace>>;
  prepare(
    command: BuybackCommand,
    passphrase: string,
  ): Promise<BuybackResult<PreparedBuyback>>;
  commit(
    id: string,
    reviewed: boolean,
    passphrase: string,
  ): Promise<BuybackResult<SavedBuyback>>;
  recover(
    id: string,
    passphrase: string,
  ): Promise<BuybackResult<BuybackRecovery>>;
  abandon(id: string, passphrase: string): Promise<BuybackResult<void>>;
  print(
    id: string,
    language: "en" | "my",
    passphrase: string,
  ): Promise<BuybackResult<"printed" | "cancelled">>;
}
declare global {
  interface Window {
    readonly customerBuyback?: CustomerBuybackApi;
  }
}
