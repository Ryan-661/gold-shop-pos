import {
  compareExact,
  exactRational,
  isUtcTimestamp,
  type ExactRational,
  type RecordId,
  type UtcTimestamp,
} from "../common";

/** Shop-approved grade metadata; no valuation percentage is assumed. */
export interface PurityGrade {
  readonly id: RecordId;
  readonly displayCode: string;
  readonly displayName: string;
  readonly definitionVersion: string;
  readonly assayFraction?: ExactRational;
  readonly active: boolean;
  readonly sortOrder: number;
  readonly createdAtUtc: UtcTimestamp;
  readonly updatedAtUtc: UtcTimestamp;
}

export function validatePurityGrade(grade: PurityGrade): void {
  if (
    !grade.id.trim() ||
    !grade.displayCode.trim() ||
    !grade.displayName.trim() ||
    !grade.definitionVersion.trim() ||
    !Number.isSafeInteger(grade.sortOrder) ||
    grade.sortOrder < 0 ||
    !isUtcTimestamp(grade.createdAtUtc) ||
    !isUtcTimestamp(grade.updatedAtUtc)
  ) {
    throw new Error("invalid_purity_grade");
  }
  if (grade.assayFraction) {
    const fraction = exactRational(
      grade.assayFraction.numerator,
      grade.assayFraction.denominator,
    );
    if (
      compareExact(fraction, exactRational("0", "1")) < 0 ||
      compareExact(fraction, exactRational("1", "1")) > 0
    ) {
      throw new Error("invalid_purity_fraction");
    }
  }
}

export interface PurityObservation {
  readonly gradeId: RecordId;
  readonly assayMethodReference?: string;
  readonly recordedDefinitionVersion: string;
}

/** Reject a grade whose definition no longer matches the recorded observation. */
export function resolvePurityDefinition(
  observation: PurityObservation,
  grades: readonly PurityGrade[],
): PurityGrade {
  const grade = grades.find(
    (candidate) => candidate.id === observation.gradeId,
  );
  if (
    !grade ||
    grade.definitionVersion !== observation.recordedDefinitionVersion
  ) {
    throw new Error("purity_definition_unavailable");
  }
  validatePurityGrade(grade);
  return grade;
}
