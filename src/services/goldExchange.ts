import type {
  ExchangeCommand,
  ExchangeCode,
  ExchangeReview,
} from "../core/gold/goldExchange";
import type { BuybackEntry } from "../core/gold/customerBuyback";
import type { SalePricingInput } from "../core/gold/jewelryCheckout";
export interface PreparedExchange {
  readonly id: string;
  readonly command: ExchangeCommand;
  readonly actorId: string;
  readonly branchId: string;
  readonly deviceId: string;
  readonly preparedAtUtc: string;
}
export interface SavedExchange {
  readonly id: string;
  readonly prepared: PreparedExchange;
  readonly saleId: string;
  readonly buybackId: string;
  readonly saleReference: string;
  readonly buybackReference: string;
  readonly atUtc: string;
}
export type ExchangeRecovery =
  | { readonly status: "not_prepared"; readonly id: string }
  | {
      readonly status: "prepared";
      readonly prepared: PreparedExchange;
      readonly available: boolean;
    }
  | { readonly status: "committed"; readonly record: SavedExchange }
  | { readonly status: "abandoned" };
export interface ExchangeWorkspace {
  readonly enabled: boolean;
  readonly locked: boolean;
  readonly records: readonly SavedExchange[];
  readonly pending: ExchangeRecovery | null;
  readonly nextAfter: string | null;
}
export type ExchangeResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: ExchangeCode };
export interface GoldExchangeApi {
  review(input: {
    readonly itemId: string;
    readonly pricing: SalePricingInput;
    readonly entry: BuybackEntry;
  }): Promise<ExchangeResult<ExchangeReview>>;
  read(
    input: {
      readonly search: string;
      readonly after: string | null;
      readonly pendingId?: string | null;
    },
    credential: string,
  ): Promise<ExchangeResult<ExchangeWorkspace>>;
  prepare(
    command: ExchangeCommand,
    credential: string,
  ): Promise<ExchangeResult<PreparedExchange>>;
  commit(
    id: string,
    reviewed: boolean,
    credential: string,
  ): Promise<ExchangeResult<SavedExchange>>;
  recover(
    id: string,
    credential: string,
  ): Promise<ExchangeResult<ExchangeRecovery>>;
  abandon(id: string, credential: string): Promise<ExchangeResult<void>>;
  print(
    id: string,
    language: "en" | "my",
    credential: string,
  ): Promise<ExchangeResult<"printed" | "cancelled">>;
}
declare global {
  interface Window {
    readonly goldExchange?: GoldExchangeApi;
  }
}
