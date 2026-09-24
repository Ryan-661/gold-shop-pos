/** Stable IDs are opaque; human ticket numbers are separate. */
export type RecordId = string;
export type BranchId = RecordId;
export type StaffId = RecordId;
export type CustomerId = RecordId;
export type DeviceId = RecordId;

/** Store UTC timestamps and a separate branch-local business date. */
export type UtcTimestamp = string;
export type LocalBusinessDate = string;

/** Decimal integer strings keep exact values serializable through JSON and SQLite. */
export interface ExactRational {
  readonly numerator: string;
  readonly denominator: string;
}

const signedInteger = /^-?(0|[1-9][0-9]*)$/;
const positiveInteger = /^[1-9][0-9]*$/;

export function exactRational(
  numerator: string,
  denominator: string,
): ExactRational {
  if (!signedInteger.test(numerator) || !positiveInteger.test(denominator)) {
    throw new Error("invalid_exact_rational");
  }
  return Object.freeze({ numerator, denominator });
}

export interface RecordedBy {
  readonly actorId: StaffId;
  readonly deviceId: DeviceId;
  readonly branchId: BranchId;
  readonly occurredAtUtc: UtcTimestamp;
  readonly businessDate: LocalBusinessDate;
  readonly timeZone: string;
}

export type CompletedRecordState = "completed" | "voided" | "reversed";
