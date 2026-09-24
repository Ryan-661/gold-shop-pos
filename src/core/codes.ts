import type { BranchId, RecordId } from "./common";

export type ScannableCodeKind =
  "inventory_barcode" | "inventory_qr" | "pawn_bag_qr" | "repair_qr";

/** Code allocation and scanner/printer adapters are still pending. */
export interface ScannableCode {
  readonly id: RecordId;
  readonly kind: ScannableCodeKind;
  readonly value: string;
  readonly subjectId: RecordId;
  readonly branchId: BranchId;
}
