import type { ExactRational, RecordId } from "../common";

/** Shop-approved grade metadata; no valuation percentage is assumed. */
export interface PurityGrade {
  readonly id: RecordId;
  readonly displayCode: string;
  readonly definitionVersion: string;
  readonly assayFraction?: ExactRational;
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
  return grade;
}
