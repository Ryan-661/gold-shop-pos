import type { RecordId } from "./common";

/** Protected local attachment metadata; file bytes and access remain adapter concerns. */
export interface PhotoReference {
  readonly id: RecordId;
  readonly contentHash: string;
  readonly mediaType: string;
}
