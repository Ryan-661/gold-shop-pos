export type DocumentReferenceKind =
  "sale" | "pawn_ticket" | "gold_purchase" | "expense";

/** Formats a supplied counter; allocates nothing and maintains no sequence state. */
export function formatDocumentReference(
  kind: DocumentReferenceKind,
  counter: bigint,
): string {
  if (
    typeof kind !== "string" ||
    (kind !== "sale" &&
      kind !== "pawn_ticket" &&
      kind !== "gold_purchase" &&
      kind !== "expense") ||
    typeof counter !== "bigint" ||
    counter <= 0n
  ) {
    throw new Error("invalid_document_reference");
  }

  const prefix =
    kind === "sale"
      ? "SALE-"
      : kind === "pawn_ticket"
        ? "PAWN-"
        : kind === "gold_purchase"
          ? "BUY-"
          : "EXP-";
  return prefix + counter.toString(10).padStart(6, "0");
}
