/** Stable IDs are opaque; human ticket numbers are separate. */
export type RecordId = string;
export type BranchId = RecordId;
export type StaffId = RecordId;
export type CustomerId = RecordId;
export type DeviceId = RecordId;

/** Store UTC timestamps and a separate branch-local business date. */
export type UtcTimestamp = string;
export type LocalBusinessDate = string;

export function isUtcTimestamp(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(value)) {
    return false;
  }
  const timestamp = Date.parse(value);
  return (
    Number.isFinite(timestamp) &&
    new Date(timestamp).toISOString().startsWith(value.slice(0, 19))
  );
}

export function isLocalBusinessDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const timestamp = Date.parse(`${value}T00:00:00Z`);
  return (
    Number.isFinite(timestamp) &&
    new Date(timestamp).toISOString().startsWith(value)
  );
}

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
  if (
    typeof numerator !== "string" ||
    typeof denominator !== "string" ||
    !signedInteger.test(numerator) ||
    !positiveInteger.test(denominator)
  ) {
    throw new Error("invalid_exact_rational");
  }
  let top = BigInt(numerator);
  let bottom = BigInt(denominator);
  let divisor = top < 0n ? -top : top;
  let remainder = bottom;
  while (remainder !== 0n) {
    const next = divisor % remainder;
    divisor = remainder;
    remainder = next;
  }
  top /= divisor;
  bottom /= divisor;
  return Object.freeze({
    numerator: top.toString(),
    denominator: bottom.toString(),
  });
}

/** Parses an exact decimal without passing through a JavaScript number. */
export function exactDecimal(value: string): ExactRational {
  if (
    typeof value !== "string" ||
    !/^-?(0|[1-9][0-9]*)(\.[0-9]+)?$/.test(value)
  ) {
    throw new Error("invalid_exact_decimal");
  }
  const negative = value.startsWith("-");
  const unsigned = negative ? value.slice(1) : value;
  const [whole = "0", fraction = ""] = unsigned.split(".");
  const denominator = 10n ** BigInt(fraction.length);
  const numerator = BigInt(whole) * denominator + BigInt(fraction || "0");
  return exactRational(
    (negative ? -numerator : numerator).toString(),
    denominator.toString(),
  );
}

export function multiplyExact(
  left: ExactRational,
  right: ExactRational,
): ExactRational {
  return exactRational(
    (BigInt(left.numerator) * BigInt(right.numerator)).toString(),
    (BigInt(left.denominator) * BigInt(right.denominator)).toString(),
  );
}

export function addExact(
  left: ExactRational,
  right: ExactRational,
): ExactRational {
  return exactRational(
    (
      BigInt(left.numerator) * BigInt(right.denominator) +
      BigInt(right.numerator) * BigInt(left.denominator)
    ).toString(),
    (BigInt(left.denominator) * BigInt(right.denominator)).toString(),
  );
}

export function compareExact(
  left: ExactRational,
  right: ExactRational,
): -1 | 0 | 1 {
  const difference =
    BigInt(left.numerator) * BigInt(right.denominator) -
    BigInt(right.numerator) * BigInt(left.denominator);
  return difference < 0n ? -1 : difference > 0n ? 1 : 0;
}

export interface RecordedBy {
  readonly actorId: StaffId;
  readonly deviceId: DeviceId;
  readonly branchId: BranchId;
  readonly occurredAtUtc: UtcTimestamp;
  readonly businessDate: LocalBusinessDate;
  readonly timeZone: string;
}

export function validateRecordedBy(value: RecordedBy): void {
  if (
    !value.actorId.trim() ||
    !value.deviceId.trim() ||
    !value.branchId.trim() ||
    !value.timeZone.trim() ||
    !isUtcTimestamp(value.occurredAtUtc) ||
    !isLocalBusinessDate(value.businessDate)
  ) {
    throw new Error("invalid_recorded_by");
  }
}

export type CompletedRecordState = "completed" | "voided" | "reversed";
