import type { SyntheticPublicationPlanReference } from "../core/gold/shopRatePlanEvidence";
import type {
  SyntheticShopRatePublication,
  SyntheticPublishedShopRateConfirmation,
} from "../core/gold/shopRateCurrent";

export type RatePurityId = "15-pae" | "16-pae";
export type RatePurpose = "SHOP_BUY" | "SHOP_SELL";
export interface RateSlot {
  readonly purityGradeId: RatePurityId;
  readonly purpose: RatePurpose;
}
export interface RateEntry extends RateSlot {
  readonly current: SyntheticPublicationPlanReference | null;
  readonly publication: SyntheticShopRatePublication | null;
  readonly confirmation: SyntheticPublishedShopRateConfirmation | null;
  readonly valid: boolean;
}
export interface RateBoard {
  readonly enrolled: boolean;
  readonly branchId: string;
  readonly deviceId: string;
  readonly rateDate: string;
  readonly atUtc: string;
  readonly clockBlocked: boolean;
  readonly rates: readonly RateEntry[];
}
/** All fields form the durable retry payload. Credentials are separate/transient. */
export interface RateWriteRequest extends RateSlot {
  readonly operation: "publish_shop_rate" | "reconfirm_shop_rate";
  readonly retryId: string;
  readonly expectedCurrent: SyntheticPublicationPlanReference | null;
  readonly confirmDate: string;
  readonly confirm: true;
  readonly amountText?: string;
}
export interface CommittedRateOutcome {
  readonly scope: "committed_rate_write";
  readonly replayed: boolean;
  readonly retryId: string;
  readonly publicationId: string;
  readonly confirmedAtUtc: string;
  readonly rateDate: string;
}
export interface RateHistoryEntry extends RateSlot {
  readonly publication: SyntheticShopRatePublication;
  readonly confirmations: readonly SyntheticPublishedShopRateConfirmation[];
}
export type RateApiError =
  | "authorization_denied"
  | "invalid_rate_request"
  | "rate_not_enrolled"
  | "rate_conflict"
  | "rate_day_changed"
  | "rate_clock_blocked"
  | "rate_unavailable"
  | "rate_storage_unavailable";
export type RateApiResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: RateApiError };
/** One method per channel. No SQL, paths, generic invoke, owner claims or tokens. */
export interface GoldRateApi {
  read(): Promise<RateApiResult<RateBoard>>;
  history(slot: RateSlot): Promise<RateApiResult<readonly RateHistoryEntry[]>>;
  write(
    request: RateWriteRequest,
    passphrase: string,
  ): Promise<RateApiResult<CommittedRateOutcome>>;
  onChanged(listener: () => void): () => void;
}
declare global {
  interface Window {
    readonly goldRates?: GoldRateApi;
  }
}
