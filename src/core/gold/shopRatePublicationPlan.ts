import type { LocalBusinessDate, RecordId, UtcTimestamp } from "../common";
import type {
  SyntheticCurrentShopRateReference,
  SyntheticPublishedShopRateConfirmation,
  SyntheticShopRatePublication,
} from "./shopRateCurrent";
import { myanmarRateDate, type ShopRateQuote } from "./shopRateDay";
import {
  copyData,
  definition,
  instant,
  later,
  quoteCopy,
  record,
  sameContent,
} from "./shopRateEvidence";

/** Retain optional original capture context; it is not quote revision identity. */
export type SyntheticPublicationPlanQuote = ShopRateQuote & {
  readonly capturedAtUtc?: UtcTimestamp;
};
export interface SyntheticPublicationPlanReference extends SyntheticCurrentShopRateReference {
  readonly quote: SyntheticPublicationPlanQuote;
}

/** Claims only, not authenticated actor/device identity or owner authority. */
export interface SyntheticShopRatePublicationCommand {
  readonly operation: "publish_shop_rate";
  readonly retryId: RecordId;
  readonly publicationId: RecordId;
  readonly actorId: RecordId;
  readonly branchId: RecordId;
  readonly deviceId: RecordId;
  readonly quote: SyntheticPublicationPlanQuote;
  readonly expectedCurrent: SyntheticPublicationPlanReference | null;
  readonly confirmationIntent: {
    readonly confirm: true;
    readonly rateDate: LocalBusinessDate;
  };
  readonly audit?: { readonly reason?: string; readonly note?: string };
}

export interface SyntheticShopRatePublicationRecords {
  readonly publication: SyntheticShopRatePublication & {
    readonly quote: SyntheticPublicationPlanQuote;
  };
  readonly confirmation: SyntheticPublishedShopRateConfirmation & {
    readonly quote: SyntheticPublicationPlanQuote;
  };
  readonly nextCurrentReference: SyntheticPublicationPlanReference;
  /** Complete supported payload bound to the proposed action, not an audit write. */
  readonly audit: {
    readonly command: SyntheticShopRatePublicationCommand;
    readonly occurredAtUtc: UtcTimestamp;
    readonly rateDate: LocalBusinessDate;
  };
}

export interface SyntheticShopRatePublicationRetryResult {
  readonly command: SyntheticShopRatePublicationCommand;
  readonly plannedAtUtc: UtcTimestamp;
  readonly records: SyntheticShopRatePublicationRecords;
}

export interface SyntheticShopRatePublicationState {
  readonly current: SyntheticPublicationPlanReference | null;
  /** Only the supplied lookup result for this retry identity; no history scan. */
  readonly recordedRetry: SyntheticShopRatePublicationRetryResult | null;
}

export type ShopRatePublicationPlan =
  | {
      readonly scope: "publication_plan_only";
      readonly kind: "new_plan";
      readonly retryResult: SyntheticShopRatePublicationRetryResult;
    }
  | {
      readonly scope: "publication_plan_only";
      readonly kind: "historical_replay";
      readonly historicalResult: SyntheticShopRatePublicationRetryResult;
    };

function keys(
  data: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[] = [],
): void {
  if (
    required.some((key) => !Object.hasOwn(data, key)) ||
    Object.keys(data).some(
      (key) => !required.includes(key) && !optional.includes(key),
    )
  )
    throw new Error("invalid_shop_rate_plan_data");
}

function identity(value: unknown): string {
  if (typeof value !== "string" || !value.trim())
    throw new Error("invalid_shop_rate_plan_data");
  return value;
}

/** Normalize through existing validators, rejecting unsupported fields rather than dropping them. */
function planQuote(value: unknown): SyntheticPublicationPlanQuote {
  const data = record(copyData(value));
  const quote = quoteCopy(data);
  const captured = Object.hasOwn(data, "capturedAtUtc")
    ? { capturedAtUtc: data.capturedAtUtc as string }
    : {};
  const canonical = Object.freeze({ ...quote, ...captured });
  const purity = record(data.purity),
    standard = record(data.weightStandard);
  const normalized = {
    ...data,
    mmkPerKyattha: quote.mmkPerKyattha,
    purity: { ...purity, nominalFraction: quote.purity.nominalFraction },
    weightStandard: {
      ...standard,
      gramsPerKyattha: quote.weightStandard.gramsPerKyattha,
      paePerHalfPae: quote.weightStandard.paePerHalfPae,
    },
  };
  // Rational input records must also contain only their supported two fields.
  for (const fraction of [
    data.mmkPerKyattha,
    purity.nominalFraction,
    standard.gramsPerKyattha,
    standard.paePerHalfPae,
  ])
    keys(record(fraction), ["numerator", "denominator"]);
  if (!sameContent(normalized, canonical))
    throw new Error("invalid_shop_rate_plan_data");
  return canonical;
}

function referenceCopy(
  value: unknown,
): SyntheticPublicationPlanReference | null {
  if (value === null) return null;
  const data = record(value);
  keys(data, ["publicationId", "quote"]);
  return Object.freeze({
    publicationId: identity(data.publicationId),
    quote: planQuote(data.quote),
  });
}

function commandCopy(value: unknown): SyntheticShopRatePublicationCommand {
  try {
    const data = record(copyData(value));
    keys(
      data,
      [
        "operation",
        "retryId",
        "publicationId",
        "actorId",
        "branchId",
        "deviceId",
        "quote",
        "expectedCurrent",
        "confirmationIntent",
      ],
      ["audit"],
    );
    if (data.operation !== "publish_shop_rate")
      throw new Error("invalid_shop_rate_plan_data");
    const quote = planQuote(data.quote),
      branchId = identity(data.branchId);
    if (branchId !== quote.branchId)
      throw new Error("invalid_shop_rate_plan_data");
    const intent = record(data.confirmationIntent);
    keys(intent, ["confirm", "rateDate"]);
    if (
      intent.confirm !== true ||
      typeof intent.rateDate !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(intent.rateDate)
    )
      throw new Error("invalid_shop_rate_plan_data");
    instant(`${intent.rateDate}T00:00:00Z`);
    let audit: SyntheticShopRatePublicationCommand["audit"];
    if (Object.hasOwn(data, "audit")) {
      const metadata = record(data.audit);
      keys(metadata, [], ["reason", "note"]);
      for (const key of Object.keys(metadata))
        if (typeof metadata[key] !== "string")
          throw new Error("invalid_shop_rate_plan_data");
      audit = Object.freeze({ ...metadata }) as NonNullable<typeof audit>;
    }
    return Object.freeze({
      operation: "publish_shop_rate",
      retryId: identity(data.retryId),
      publicationId: identity(data.publicationId),
      actorId: identity(data.actorId),
      branchId,
      deviceId: identity(data.deviceId),
      quote,
      expectedCurrent: referenceCopy(data.expectedCurrent),
      confirmationIntent: Object.freeze({
        confirm: true,
        rateDate: intent.rateDate,
      }),
      ...(audit !== undefined ? { audit } : {}),
    });
  } catch {
    throw new Error("invalid_shop_rate_publication_command");
  }
}

function recordsFor(
  command: SyntheticShopRatePublicationCommand,
  atUtc: UtcTimestamp,
): SyntheticShopRatePublicationRecords {
  const rateDate = myanmarRateDate(atUtc);
  return Object.freeze({
    publication: Object.freeze({
      id: command.publicationId,
      quote: planQuote(command.quote),
      publishedAtUtc: atUtc,
    }),
    confirmation: Object.freeze({
      publicationId: command.publicationId,
      quote: planQuote(command.quote),
      confirmedAtUtc: atUtc,
      rateDate,
    }),
    nextCurrentReference: Object.freeze({
      publicationId: command.publicationId,
      quote: planQuote(command.quote),
    }),
    audit: Object.freeze({
      command: commandCopy(command),
      occurredAtUtc: atUtc,
      rateDate,
    }),
  });
}

/** Locally checkable transition only; no currentness, date or commit claim. */
function assertPublicationInvariants(
  command: SyntheticShopRatePublicationCommand,
  current: SyntheticPublicationPlanReference | null,
): void {
  if (current !== null) {
    const previous = quoteCopy(current.quote),
      target = quoteCopy(command.quote);
    if (
      previous.branchId !== target.branchId ||
      previous.rateType !== target.rateType ||
      !sameContent(definition(previous.purity), definition(target.purity))
    )
      throw new Error("shop_rate_publication_slot_mismatch");
    if (current.publicationId === command.publicationId)
      throw new Error("shop_rate_publication_identity_conflict");
    if (
      previous.id === target.id &&
      previous.version === target.version &&
      !sameContent(previous, target)
    )
      throw new Error("shop_rate_quote_revision_conflict");
  }
}

/** Validate historical records against their original payload/time without claiming they committed. */
function retryCopy(value: unknown): SyntheticShopRatePublicationRetryResult {
  try {
    const data = record(value);
    keys(data, ["command", "plannedAtUtc", "records"]);
    const command = commandCopy(data.command);
    assertPublicationInvariants(command, command.expectedCurrent);
    instant(data.plannedAtUtc);
    const plannedAtUtc = data.plannedAtUtc as string;
    if (command.confirmationIntent.rateDate !== myanmarRateDate(plannedAtUtc))
      throw new Error("invalid_shop_rate_plan_data");
    const expected = recordsFor(command, plannedAtUtc);
    const supplied = record(data.records);
    const publication = record(supplied.publication),
      confirmation = record(supplied.confirmation),
      audit = record(supplied.audit);
    const normalized = {
      ...supplied,
      publication: { ...publication, quote: planQuote(publication.quote) },
      confirmation: { ...confirmation, quote: planQuote(confirmation.quote) },
      nextCurrentReference: referenceCopy(supplied.nextCurrentReference),
      audit: { ...audit, command: commandCopy(audit.command) },
    };
    if (!sameContent(normalized, expected))
      throw new Error("invalid_shop_rate_plan_data");
    return Object.freeze({ command, plannedAtUtc, records: expected });
  } catch {
    throw new Error("invalid_shop_rate_publication_retry_result");
  }
}

function stateCopy(value: unknown): SyntheticShopRatePublicationState {
  const data = record(copyData(value));
  keys(data, ["current", "recordedRetry"]);
  return Object.freeze({
    current: referenceCopy(data.current),
    recordedRetry:
      data.recordedRetry === null ? null : retryCopy(data.recordedRetry),
  });
}

/** Outer snapshot capture is payload context, not existing quote revision identity. */
function referenceBinding(value: SyntheticPublicationPlanReference | null) {
  return value === null
    ? null
    : { publicationId: value.publicationId, quote: quoteCopy(value.quote) };
}

/**
 * Pure snapshot planning only. Future services must authorize every attempt and
 * atomically bind retry lookup, expected-current validation and actual writes.
 */
export function planShopRatePublication(
  command: SyntheticShopRatePublicationCommand,
  state: SyntheticShopRatePublicationState,
  atUtc: UtcTimestamp,
): ShopRatePublicationPlan {
  const checked = instant(atUtc);
  const capturedCommand = commandCopy(command);
  const capturedState = stateCopy(state);
  const recorded = capturedState.recordedRetry;
  if (recorded !== null) {
    if (recorded.command.retryId !== capturedCommand.retryId)
      throw new Error("shop_rate_retry_identity_mismatch");
    if (!sameContent(recorded.command, capturedCommand))
      throw new Error("shop_rate_retry_payload_mismatch");
    if (later(instant(recorded.plannedAtUtc), checked))
      throw new Error("future_shop_rate_publication_retry_result");
    return Object.freeze({
      scope: "publication_plan_only",
      kind: "historical_replay",
      historicalResult: recorded,
    });
  }
  if (
    !sameContent(
      referenceBinding(capturedCommand.expectedCurrent),
      referenceBinding(capturedState.current),
    )
  )
    throw new Error("shop_rate_expected_current_mismatch");
  assertPublicationInvariants(capturedCommand, capturedState.current);
  if (capturedCommand.confirmationIntent.rateDate !== myanmarRateDate(atUtc))
    throw new Error("shop_rate_publication_confirmation_day_mismatch");
  const retryResult = Object.freeze({
    command: capturedCommand,
    plannedAtUtc: atUtc,
    records: recordsFor(capturedCommand, atUtc),
  });
  return Object.freeze({
    scope: "publication_plan_only",
    kind: "new_plan",
    retryResult,
  });
}
