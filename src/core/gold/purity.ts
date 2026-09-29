import {
  compareExact,
  isUtcTimestamp,
  validateRecordedBy,
  type ExactRational,
  type RecordId,
  type RecordedBy,
  type UtcTimestamp,
} from "../common";
import {
  MY_PURITY_SCALE,
  purityFraction,
  purityFromPaeYway,
  type PaeYwayPurity,
} from "./purityConversion";

/** Configurable nominal grade. Actual measured assays belong to individual observations. */
export interface PurityGrade {
  readonly id: RecordId;
  readonly displayCode: string;
  readonly names: { readonly en: string; readonly my: string };
  readonly definitionVersion: string;
  readonly purityScaleId: typeof MY_PURITY_SCALE.id;
  readonly nominalPaeYway: PaeYwayPurity;
  readonly nominalFraction: ExactRational;
  readonly active: boolean;
  readonly sortOrder: number;
  readonly createdAtUtc: UtcTimestamp;
  readonly updatedAtUtc: UtcTimestamp;
}

export function validatePurityGrade(grade: PurityGrade): void {
  if (
    !grade.id.trim() ||
    !grade.displayCode.trim() ||
    !grade.names.en.trim() ||
    !grade.names.my.trim() ||
    !grade.definitionVersion.trim() ||
    grade.purityScaleId !== MY_PURITY_SCALE.id ||
    typeof grade.active !== "boolean" ||
    !Number.isSafeInteger(grade.sortOrder) ||
    grade.sortOrder < 0 ||
    !isUtcTimestamp(grade.createdAtUtc) ||
    !isUtcTimestamp(grade.updatedAtUtc)
  ) {
    throw new Error("invalid_purity_grade");
  }
  const nominal = purityFraction(grade.nominalFraction);
  if (compareExact(nominal, purityFromPaeYway(grade.nominalPaeYway)) !== 0)
    throw new Error("inconsistent_nominal_purity");
}

export function createPurityGrade(grade: PurityGrade): PurityGrade {
  validatePurityGrade(grade);
  return Object.freeze({
    id: grade.id,
    displayCode: grade.displayCode,
    names: Object.freeze({ en: grade.names.en, my: grade.names.my }),
    definitionVersion: grade.definitionVersion,
    purityScaleId: grade.purityScaleId,
    nominalPaeYway: Object.freeze({
      pae: grade.nominalPaeYway.pae,
      yway: grade.nominalPaeYway.yway,
    }),
    nominalFraction: purityFraction(grade.nominalFraction),
    active: grade.active,
    sortOrder: grade.sortOrder,
    createdAtUtc: grade.createdAtUtc,
    updatedAtUtc: grade.updatedAtUtc,
  });
}

export interface PurityGradeSnapshot extends PurityGrade {
  readonly capturedAtUtc: UtcTimestamp;
}

export function capturePurityGradeSnapshot(
  grade: PurityGrade,
  capturedAtUtc: UtcTimestamp,
): PurityGradeSnapshot {
  if (!isUtcTimestamp(capturedAtUtc))
    throw new Error("invalid_purity_snapshot_time");
  return Object.freeze({ ...createPurityGrade(grade), capturedAtUtc });
}

export interface PurityAssay {
  readonly id: RecordId;
  readonly measuredFraction: ExactRational;
  readonly methodReference: string;
  readonly sampleReference?: string;
  readonly recordedBy: RecordedBy;
}

export function capturePurityAssay(assay: PurityAssay): PurityAssay {
  if (!assay.id.trim() || !assay.methodReference.trim())
    throw new Error("invalid_purity_assay");
  validateRecordedBy(assay.recordedBy);
  return Object.freeze({
    id: assay.id,
    measuredFraction: purityFraction(assay.measuredFraction),
    methodReference: assay.methodReference,
    ...(assay.sampleReference !== undefined
      ? { sampleReference: assay.sampleReference }
      : {}),
    recordedBy: Object.freeze({ ...assay.recordedBy }),
  });
}

export interface PurityObservation {
  readonly gradeId: RecordId;
  readonly actualAssay?: PurityAssay;
  readonly recordedDefinitionVersion: string;
}

/** Reject a grade whose definition no longer matches the recorded observation. */
export function resolvePurityDefinition(
  observation: PurityObservation,
  grades: readonly PurityGrade[],
): PurityGrade {
  const grade = grades.find(
    (candidate) =>
      candidate.id === observation.gradeId &&
      candidate.definitionVersion === observation.recordedDefinitionVersion,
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
