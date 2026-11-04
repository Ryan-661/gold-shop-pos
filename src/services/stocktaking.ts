import type { CountCommand, StockCount } from "../core/stocktaking";
export interface CountOutcome {
  readonly countId: string;
  readonly eventId: string;
  readonly replayed: boolean;
}
export type CountResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: string };
export interface StocktakingApi {
  recover(
    command: CountCommand,
  ): Promise<
    CountResult<
      | { readonly status: "committed"; readonly outcome: CountOutcome }
      | { readonly status: "uncommitted"; readonly count: StockCount | null }
    >
  >;
  list(): Promise<
    CountResult<
      readonly { id: string; startedAtUtc: string; finalized: boolean }[]
    >
  >;
  detail(id: string): Promise<CountResult<StockCount>>;
  write(command: CountCommand): Promise<CountResult<CountOutcome>>;
  print(id: string, language: "en" | "my"): Promise<CountResult<boolean>>;
}
declare global {
  interface Window {
    readonly stocktaking?: StocktakingApi;
  }
}
