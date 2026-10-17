export type DocumentReferenceKind = "sale" | "pawn_ticket";

/** Formats a supplied counter; allocates nothing and maintains no sequence state. */
export function formatDocumentReference(
  kind: DocumentReferenceKind,
  counter: bigint,
): string {
  if (
    typeof kind !== "string" ||
    (kind !== "sale" && kind !== "pawn_ticket") ||
    typeof counter !== "bigint" ||
    counter <= 0n
  ) {
    throw new Error("invalid_document_reference");
  }

  const prefix = kind === "sale" ? "SALE-" : "PAWN-";
  return prefix + counter.toString(10).padStart(6, "0");
}
