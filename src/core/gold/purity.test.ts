import { describe, expect, it } from "vitest";
import { resolvePurityDefinition, type PurityGrade } from "./purity";

const grades: PurityGrade[] = [
  { id: "grade-a", displayCode: "A", definitionVersion: "v1" },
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
});
