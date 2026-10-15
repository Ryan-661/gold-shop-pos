import type { LocalBusinessDate, RecordId, UtcTimestamp } from "../common";
import {
  resolveCurrentShopRate,
  type SyntheticShopRatePublication,
  type SyntheticPublishedShopRateConfirmation,
} from "./shopRateCurrent";
import { myanmarRateDate } from "./shopRateDay";
import {
  copyData,
  instant,
  later,
  record,
  sameContent,
} from "./shopRateEvidence";
import {
  identity,
  keys,
  planQuote,
  referenceBinding,
  referenceCopy,
  type SyntheticPublicationPlanQuote,
  type SyntheticPublicationPlanReference,
} from "./shopRatePlanEvidence";

/** Synthetic claims only: no authenticated actor, owner or device authority. */
export interface SyntheticShopRateReconfirmationCommand {
  readonly operation: "reconfirm_shop_rate";
  readonly retryId: RecordId;
  readonly actorId: RecordId;
  readonly branchId: RecordId;
  readonly deviceId: RecordId;
  readonly expectedCurrent: SyntheticPublicationPlanReference;
  readonly confirmationIntent: {
    readonly confirm: true;
    readonly rateDate: LocalBusinessDate;
  };
  readonly audit?: { readonly reason?: string; readonly note?: string };
}

/** Preserved original context, never a proposed publication write. */
export interface SyntheticReconfirmationPublicationContext extends SyntheticShopRatePublication {
  readonly quote: SyntheticPublicationPlanQuote;
}

export interface SyntheticShopRateReconfirmationRecords {
  readonly confirmation: SyntheticPublishedShopRateConfirmation & {
    readonly quote: SyntheticPublicationPlanQuote;
  };
  readonly audit: {
    readonly command: SyntheticShopRateReconfirmationCommand;
    readonly occurredAtUtc: UtcTimestamp;
    readonly rateDate: LocalBusinessDate;
  };
}

export interface SyntheticShopRateReconfirmationRetryResult {
  readonly command: SyntheticShopRateReconfirmationCommand;
  readonly publicationContext: SyntheticReconfirmationPublicationContext;
  readonly plannedAtUtc: UtcTimestamp;
  readonly records: SyntheticShopRateReconfirmationRecords;
}

export interface SyntheticShopRateReconfirmationState {
  readonly current: SyntheticPublicationPlanReference | null;
  readonly publication: SyntheticReconfirmationPublicationContext | null;
  /** Supplied retry lookup result, not trusted storage or proof of commit. */
  readonly recordedRetry: SyntheticShopRateReconfirmationRetryResult | null;
}

export type ShopRateReconfirmationPlan =
  | {
      readonly scope: "reconfirmation_plan_only";
      readonly kind: "new_plan";
      readonly retryResult: SyntheticShopRateReconfirmationRetryResult;
    }
  | {
      readonly scope: "reconfirmation_plan_only";
      readonly kind: "historical_replay";
      readonly historicalResult: SyntheticShopRateReconfirmationRetryResult;
    };

function commandCopy(value: unknown): SyntheticShopRateReconfirmationCommand {
  try {
    const data = record(copyData(value));
    keys(
      data,
      [
        "operation",
        "retryId",
        "actorId",
        "branchId",
        "deviceId",
        "expectedCurrent",
        "confirmationIntent",
      ],
      ["audit"],
    );
    if (data.operation !== "reconfirm_shop_rate")
      throw new Error("invalid_shop_rate_plan_data");
    const expectedCurrent = referenceCopy(data.expectedCurrent),
      branchId = identity(data.branchId);
    if (expectedCurrent === null || expectedCurrent.quote.branchId !== branchId)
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
    let audit: SyntheticShopRateReconfirmationCommand["audit"];
    if (Object.hasOwn(data, "audit")) {
      const metadata = record(data.audit);
      keys(metadata, [], ["reason", "note"]);
      for (const key of Object.keys(metadata))
        if (typeof metadata[key] !== "string")
          throw new Error("invalid_shop_rate_plan_data");
      audit = Object.freeze({ ...metadata }) as NonNullable<typeof audit>;
    }
    return Object.freeze({
      operation: "reconfirm_shop_rate",
      retryId: identity(data.retryId),
      actorId: identity(data.actorId),
      branchId,
      deviceId: identity(data.deviceId),
      expectedCurrent,
      confirmationIntent: Object.freeze({
        confirm: true,
        rateDate: intent.rateDate,
      }),
      ...(audit !== undefined ? { audit } : {}),
    });
  } catch {
    throw new Error("invalid_shop_rate_reconfirmation_command");
  }
}

function publicationCopy(
  value: unknown,
): SyntheticReconfirmationPublicationContext | null {
  if (value === null) return null;
  const data = record(value);
  keys(data, ["id", "quote", "publishedAtUtc"]);
  instant(data.publishedAtUtc);
  return Object.freeze({
    id: identity(data.id),
    quote: planQuote(data.quote),
    publishedAtUtc: data.publishedAtUtc as string,
  });
}

function recordsFor(
  command: SyntheticShopRateReconfirmationCommand,
  publication: SyntheticReconfirmationPublicationContext,
  atUtc: UtcTimestamp,
): SyntheticShopRateReconfirmationRecords {
  const rateDate = myanmarRateDate(atUtc);
  return Object.freeze({
    confirmation: Object.freeze({
      publicationId: publication.id,
      quote: planQuote(publication.quote),
      confirmedAtUtc: atUtc,
      rateDate,
    }),
    audit: Object.freeze({
      command: commandCopy(command),
      occurredAtUtc: atUtc,
      rateDate,
    }),
  });
}

/** Validate one original snapshot, including during replay; never require yesterday's confirmation. */
function assertContext(
  command: SyntheticShopRateReconfirmationCommand,
  publication: SyntheticReconfirmationPublicationContext,
  atUtc: UtcTimestamp,
  records: SyntheticShopRateReconfirmationRecords,
): void {
  if (command.confirmationIntent.rateDate !== myanmarRateDate(atUtc))
    throw new Error("shop_rate_reconfirmation_day_mismatch");
  const quote = command.expectedCurrent.quote;
  resolveCurrentShopRate(
    {
      branchId: command.branchId,
      purity: quote.purity,
      purpose: quote.rateType,
    },
    command.expectedCurrent,
    publication,
    records.confirmation,
    atUtc,
  );
}

function retryCopy(value: unknown): SyntheticShopRateReconfirmationRetryResult {
  try {
    const data = record(value);
    keys(data, ["command", "publicationContext", "plannedAtUtc", "records"]);
    const command = commandCopy(data.command),
      publicationContext = publicationCopy(data.publicationContext);
    if (publicationContext === null)
      throw new Error("invalid_shop_rate_plan_data");
    instant(data.plannedAtUtc);
    const plannedAtUtc = data.plannedAtUtc as string;
    const expected = recordsFor(command, publicationContext, plannedAtUtc);
    assertContext(command, publicationContext, plannedAtUtc, expected);
    const supplied = record(data.records),
      confirmation = record(supplied.confirmation),
      audit = record(supplied.audit);
    const normalized = {
      ...supplied,
      confirmation: { ...confirmation, quote: planQuote(confirmation.quote) },
      audit: { ...audit, command: commandCopy(audit.command) },
    };
    if (!sameContent(normalized, expected))
      throw new Error("invalid_shop_rate_plan_data");
    return Object.freeze({
      command,
      publicationContext,
      plannedAtUtc,
      records: expected,
    });
  } catch {
    throw new Error("invalid_shop_rate_reconfirmation_retry_result");
  }
}

function stateCopy(value: unknown): SyntheticShopRateReconfirmationState {
  const data = record(copyData(value));
  keys(data, ["current", "publication", "recordedRetry"]);
  return Object.freeze({
    current: referenceCopy(data.current),
    publication: publicationCopy(data.publication),
    recordedRetry:
      data.recordedRetry === null ? null : retryCopy(data.recordedRetry),
  });
}

/** Pure planning; a future service must authorize every attempt and bind final checks and writes atomically. */
export function planShopRateReconfirmation(
  command: SyntheticShopRateReconfirmationCommand,
  state: SyntheticShopRateReconfirmationState,
  atUtc: UtcTimestamp,
): ShopRateReconfirmationPlan {
  const checked = instant(atUtc),
    capturedCommand = commandCopy(command),
    capturedState = stateCopy(state),
    recorded = capturedState.recordedRetry;
  if (recorded !== null) {
    if (recorded.command.retryId !== capturedCommand.retryId)
      throw new Error("shop_rate_retry_identity_mismatch");
    if (!sameContent(recorded.command, capturedCommand))
      throw new Error("shop_rate_retry_payload_mismatch");
    if (later(instant(recorded.plannedAtUtc), checked))
      throw new Error("future_shop_rate_reconfirmation_retry_result");
    return Object.freeze({
      scope: "reconfirmation_plan_only",
      kind: "historical_replay",
      historicalResult: recorded,
    });
  }
  if (capturedState.current === null)
    throw new Error("missing_shop_rate_current_reference");
  if (capturedState.publication === null)
    throw new Error("missing_shop_rate_publication");
  if (
    !sameContent(
      referenceBinding(capturedCommand.expectedCurrent),
      referenceBinding(capturedState.current),
    )
  )
    throw new Error("shop_rate_expected_current_mismatch");
  const records = recordsFor(capturedCommand, capturedState.publication, atUtc);
  assertContext(capturedCommand, capturedState.publication, atUtc, records);
  return Object.freeze({
    scope: "reconfirmation_plan_only",
    kind: "new_plan",
    retryResult: Object.freeze({
      command: capturedCommand,
      publicationContext: capturedState.publication,
      plannedAtUtc: atUtc,
      records,
    }),
  });
}

/** Capture at a service boundary without changing the standalone planner. */
export {
  commandCopy as captureShopRateReconfirmationCommand,
  stateCopy as captureShopRateReconfirmationState,
};
