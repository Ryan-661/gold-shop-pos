import definitions from "../../config/purity-grades.json";
import type { UtcTimestamp } from "../common";
import { createPurityGrade, type PurityGrade } from "./purity";
import { MY_PURITY_SCALE } from "./purityConversion";

export type PurityGradeDefinition = Omit<
  PurityGrade,
  "createdAtUtc" | "updatedAtUtc" | "purityScaleId"
>;

/** Configurable data, not a fixed UI enum. Timestamps come from the future settings service. */
export function createPurityCatalog(
  configured: readonly PurityGradeDefinition[],
  recordedAtUtc: UtcTimestamp,
): readonly PurityGrade[] {
  const ids = new Set<string>();
  return Object.freeze(
    configured.map((definition) => {
      if (ids.has(definition.id)) throw new Error("duplicate_purity_grade_id");
      ids.add(definition.id);
      return createPurityGrade({
        ...definition,
        purityScaleId: MY_PURITY_SCALE.id,
        createdAtUtc: recordedAtUtc,
        updatedAtUtc: recordedAtUtc,
      });
    }),
  );
}

export function createConfirmedPurityCatalog(
  recordedAtUtc: UtcTimestamp,
): readonly PurityGrade[] {
  return createPurityCatalog(definitions, recordedAtUtc);
}
