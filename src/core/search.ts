export type SearchScope =
  | "inventory"
  | "customers"
  | "invoices"
  | "pawns"
  | "repairs"
  | "suppliers"
  | "workshops";

/** Query planning only; no global search or sensitive-ID exposure exists yet. */
export interface SearchRequest {
  readonly text: string;
  readonly scope: SearchScope;
  readonly limit: number;
}
