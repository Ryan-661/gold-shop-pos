import type { BranchId, RecordId, UtcTimestamp } from "./common";

export type ReceiptKind =
  | "sale"
  | "buyback"
  | "exchange"
  | "pawn_ticket"
  | "pawn_payment"
  | "pawn_redemption"
  | "repair";

export type ReceiptLanguageMode = "en" | "my" | "bilingual";

/** Values come from immutable transaction snapshots; labels are translation keys. */
export interface ReceiptField {
  readonly labelKey: string;
  readonly value: string;
}

export interface ReceiptViewModel {
  readonly kind: ReceiptKind;
  readonly sourceRecordId: RecordId;
  readonly humanNumber: string;
  readonly branchId: BranchId;
  readonly issuedAtUtc: UtcTimestamp;
  readonly languageMode: ReceiptLanguageMode;
  readonly fields: readonly ReceiptField[];
  readonly reprint: boolean;
  readonly templateVersion: string;
}
