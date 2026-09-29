import { describe, expect, it } from "vitest";
import {
  resolvePurityDefinition,
  validatePurityGrade,
  type PurityGrade,
} from "./purity";
import { MY_PURITY_SCALE } from "./purityConversion";

const grades: PurityGrade[] = [
  {
    id: "grade-a",
    displayCode: "A",
    names: { en: "Test grade", my: "စမ်းသပ်" },
    definitionVersion: "v1",
    purityScaleId: MY_PURITY_SCALE.id,
    nominalPaeYway: { pae: "16", yway: "0" },
    nominalFraction: { numerator: "128", denominator: "128" },
    active: true,
    sortOrder: 0,
    createdAtUtc: "2026-09-25T00:00:00Z",
    updatedAtUtc: "2026-09-25T00:00:00Z",
  },
];

describe("purity observations", () => {
  it("resolves only the exact definition version recorded with an item", () => {
    expect(
      resolvePurityDefinition(
        { gradeId: "grade-a", recordedDefinitionVersion: "v1" },
        grades,
      ),
    ).toBe(grades[0]);
    expect(() =>
      resolvePurityDefinition(
        { gradeId: "grade-a", recordedDefinitionVersion: "v2" },
        grades,
      ),
    ).toThrow("purity_definition_unavailable");
  });

  it("rejects invalid configurable grade metadata", () => {
    expect(() => validatePurityGrade({ ...grades[0]!, sortOrder: -1 })).toThrow(
      "invalid_purity_grade",
    );
    expect(() =>
      validatePurityGrade({
        ...grades[0]!,
        nominalFraction: { numerator: "3", denominator: "2" },
      }),
    ).toThrow("invalid_purity_fraction");
  });
});
