import type { RecordId, UtcTimestamp } from "../common";
import { capturePurityGradeSnapshot, type PurityGradeSnapshot } from "./purity";
import type { RateMatrixSelection } from "./rateMatrix";
import {
  checkShopRateDay,
  type ShopRateDayCheck,
  type ShopRatePurpose,
  type ShopRateQuote,
  type SyntheticShopRateConfirmation,
} from "./shopRateDay";
import {
  copyData,
  instant,
  later,
  quoteCopy,
  record,
  sameContent,
} from "./shopRateEvidence";

/** Synthetic records cannot prove a commit, owner authority or actual currentness. */
export interface SyntheticCurrentShopRateReference {
  readonly publicationId: RecordId;
  readonly quote: ShopRateQuote;
}

export interface SyntheticShopRatePublication {
  readonly id: RecordId;
  readonly quote: ShopRateQuote;
  /** Distinct from the quote's effective/created timestamps and snapshot capture. */
  readonly publishedAtUtc: UtcTimestamp;
}

export interface SyntheticPublishedShopRateConfirmation extends SyntheticShopRateConfirmation {
  readonly publicationId: RecordId;
}

export interface ShopRateCurrentCheck extends Omit<
  ShopRateDayCheck,
  "scope" | "confirmation"
> {
  readonly scope: "current_reference_and_day_binding_only";
  readonly selection: RateMatrixSelection<ShopRatePurpose>;
  readonly reference: SyntheticCurrentShopRateReference;
  readonly publication: SyntheticShopRatePublication;
  readonly confirmation: SyntheticPublishedShopRateConfirmation;
}

function identity(value: unknown): string {
  if (typeof value !== "string" || !value.trim())
    throw new Error("invalid_shop_rate_identity");
  return value;
}

function selectionCopy(value: unknown): RateMatrixSelection<ShopRatePurpose> {
  try {
    const data = record(copyData(value));
    const branchId = identity(data.branchId);
    if (data.purpose !== "SHOP_BUY" && data.purpose !== "SHOP_SELL")
      throw new Error("invalid_shop_rate_selection");
    const purity = record(data.purity);
    instant(purity.createdAtUtc);
    instant(purity.updatedAtUtc);
    instant(purity.capturedAtUtc);
    return Object.freeze({
      branchId,
      purpose: data.purpose,
      purity: capturePurityGradeSnapshot(
        purity as unknown as PurityGradeSnapshot,
        purity.capturedAtUtc as string,
      ),
    });
  } catch {
    throw new Error("invalid_shop_rate_selection");
  }
}

/** Same identity/definition semantics as the supplied matrix; presentation is not identity. */
function definition(purity: PurityGradeSnapshot) {
  return {
    id: purity.id,
    definitionVersion: purity.definitionVersion,
    purityScaleId: purity.purityScaleId,
    nominalPaeYway: purity.nominalPaeYway,
    nominalFraction: purity.nominalFraction,
  };
}

/**
 * Resolve only a supplied synthetic reference. No history search, publication,
 * effective-time applicability, owner verification, approval or posting authority.
 */
export function resolveCurrentShopRate(
  selection: RateMatrixSelection<ShopRatePurpose>,
  reference: SyntheticCurrentShopRateReference | undefined,
  publication: SyntheticShopRatePublication | undefined,
  confirmation: SyntheticPublishedShopRateConfirmation | undefined,
  atUtc: UtcTimestamp,
): ShopRateCurrentCheck {
  const checked = instant(atUtc);
  const capturedSelection = selectionCopy(selection);
  if (reference === undefined)
    throw new Error("missing_shop_rate_current_reference");
  let capturedReference: SyntheticCurrentShopRateReference;
  try {
    const data = record(copyData(reference));
    capturedReference = Object.freeze({
      publicationId: identity(data.publicationId),
      quote: quoteCopy(data.quote),
    });
  } catch {
    throw new Error("invalid_shop_rate_current_reference");
  }
  if (publication === undefined)
    throw new Error("missing_shop_rate_publication");
  let capturedPublication: SyntheticShopRatePublication;
  try {
    const data = record(copyData(publication));
    instant(data.publishedAtUtc);
    capturedPublication = Object.freeze({
      id: identity(data.id),
      quote: quoteCopy(data.quote),
      publishedAtUtc: data.publishedAtUtc as string,
    });
  } catch {
    throw new Error("invalid_shop_rate_publication");
  }
  if (
    capturedReference.publicationId !== capturedPublication.id ||
    !sameContent(capturedReference.quote, capturedPublication.quote)
  )
    throw new Error("shop_rate_publication_reference_mismatch");
  const quote = capturedPublication.quote;
  if (
    capturedSelection.branchId !== quote.branchId ||
    capturedSelection.purpose !== quote.rateType ||
    !sameContent(definition(capturedSelection.purity), definition(quote.purity))
  )
    throw new Error("shop_rate_requested_slot_mismatch");
  const published = instant(capturedPublication.publishedAtUtc);
  if (later(published, checked))
    throw new Error("future_shop_rate_publication");
  if (confirmation === undefined)
    throw new Error("missing_shop_rate_confirmation");
  let confirmationData: Record<string, unknown>;
  let confirmationPublicationId: string;
  try {
    confirmationData = record(copyData(confirmation));
    confirmationPublicationId = identity(confirmationData.publicationId);
  } catch {
    throw new Error("invalid_shop_rate_confirmation");
  }
  if (confirmationPublicationId !== capturedPublication.id)
    throw new Error("shop_rate_confirmation_publication_mismatch");
  // Existing day validation/error contracts remain authoritative for this condition.
  const day = checkShopRateDay(
    quote,
    confirmationData as unknown as SyntheticShopRateConfirmation,
    atUtc,
  );
  if (later(published, instant(day.confirmation.confirmedAtUtc)))
    throw new Error("shop_rate_confirmation_before_publication");
  return Object.freeze({
    ...day,
    scope: "current_reference_and_day_binding_only",
    selection: capturedSelection,
    reference: capturedReference,
    publication: capturedPublication,
    confirmation: Object.freeze({
      ...day.confirmation,
      publicationId: confirmationPublicationId,
    }),
  });
}
