import { describe, expect, it } from "vitest";
import { exactDecimal, exactRational, type ExactRational } from "../common";
import {
  capturePurityAssay,
  capturePurityGradeSnapshot,
  createPurityGrade,
  resolvePurityDefinition,
  type PurityObservation,
} from "./purity";
import {
  createConfirmedPurityCatalog,
  createPurityCatalog,
} from "./purityCatalog";
import {
  formatPurityKarat,
  formatPurityPercentage,
  purityFraction,
  purityFromKarat,
  purityFromPaeYway,
  purityFromPaeYwayBreakdown,
  purityFromPercentage,
  purityToKarat,
  purityToPaeYway,
  purityToPercentage,
} from "./purityConversion";
import {
  fixtureActor,
  fixtureGrade,
  fixtureTime,
  gradeExamples,
} from "./purityRate.test-support";

describe("exact nominal purity", () => {
  it.each(gradeExamples)(
    "converts confirmed $id in both directions",
    (example) => {
      const fraction = exactRational(example.numerator, "128");
      const grade = fixtureGrade(example.id);
      expect(grade.nominalFraction).toEqual(fraction);
      expect(
        purityFromPaeYway({ pae: example.pae, yway: example.yway }),
      ).toEqual(fraction);
      expect(purityToPaeYway(fraction)).toEqual({
        pae: example.pae,
        yway: example.yway,
        remainderYway: exactDecimal("0"),
      });
      expect(purityToPercentage(fraction)).toEqual(
        exactDecimal(example.percentage),
      );
      expect(purityFromPercentage(example.percentage)).toEqual(fraction);
      expect(purityToKarat(fraction)).toEqual(exactDecimal(example.karat));
      expect(purityFromKarat(example.karat)).toEqual(fraction);
      expect(formatPurityPercentage(fraction)).toBe(example.percentage);
      expect(formatPurityKarat(fraction)).toBe(example.karat);
    },
  );

  it("preserves arbitrary fractions without rounding percentage, karat or purity Yway", () => {
    const fraction = exactRational("1", "7");
    expect(formatPurityPercentage(fraction)).toBe("100/7");
    expect(formatPurityKarat(fraction)).toBe("24/7");
    expect(purityFromPercentage(purityToPercentage(fraction))).toEqual(
      fraction,
    );
    expect(purityFromKarat(purityToKarat(fraction))).toEqual(fraction);
    const traditional = purityToPaeYway(fraction);
    expect(traditional.remainderYway).toEqual(exactRational("2", "7"));
    expect(purityFromPaeYwayBreakdown(traditional)).toEqual(fraction);
  });

  it("handles zero and exact component carries without a physical-weight conversion", () => {
    expect(purityFromPaeYway({ pae: "0", yway: "0" })).toEqual(
      exactDecimal("0"),
    );
    expect(purityFromPaeYway({ pae: "15", yway: "8" })).toEqual(
      exactDecimal("1"),
    );
    expect(formatPurityPercentage(exactDecimal("0"))).toBe("0");
    expect(
      purityFromPaeYwayBreakdown(purityToPaeYway(exactDecimal("1"))),
    ).toEqual(exactDecimal("1"));
  });

  it.each([
    { numerator: "-1", denominator: "128" },
    { numerator: "129", denominator: "128" },
    { numerator: "1", denominator: "0" },
    { numerator: "1.5", denominator: "128" },
  ])("rejects invalid fractions %j", (value) => {
    expect(() => purityFraction(value)).toThrow();
  });

  it("rejects fractional components, out-of-range displays and JS numeric canonical values", () => {
    expect(() => purityFromPaeYway({ pae: "16", yway: "1" })).toThrow();
    expect(() => purityFromPaeYway({ pae: "15.5", yway: "0" })).toThrow();
    expect(() => purityFromPaeYway({ pae: "-1", yway: "0" })).toThrow();
    expect(() => purityFromPercentage("100.1")).toThrow();
    expect(() => purityFromPercentage("-0.1")).toThrow();
    expect(() => purityFromKarat("24.1")).toThrow();
    expect(() =>
      purityFraction({
        numerator: 122,
        denominator: 128,
      } as unknown as ExactRational),
    ).toThrow();
    expect(() =>
      purityFromPaeYwayBreakdown({
        pae: "15",
        yway: "0",
        remainderYway: exactDecimal("1"),
      }),
    ).toThrow();
  });
});

describe("configurable grades and distinct actual assay", () => {
  it("allows a custom grade beyond the seven defaults and rejects inconsistent grade data", () => {
    expect(createConfirmedPurityCatalog(fixtureTime)).toHaveLength(7);
    const custom = createPurityGrade({
      ...fixtureGrade(),
      id: "custom-10",
      nominalPaeYway: { pae: "10", yway: "0" },
      nominalFraction: exactRational("80", "128"),
      active: false,
    });
    expect(custom.nominalFraction).toEqual(exactRational("5", "8"));
    expect(custom.active).toBe(false);
    expect(() =>
      createPurityGrade({ ...custom, nominalFraction: exactDecimal("1") }),
    ).toThrow("inconsistent_nominal_purity");
    expect(() => createPurityCatalog([custom, custom], fixtureTime)).toThrow(
      "duplicate_purity_grade_id",
    );
  });

  it("keeps a measured assay independent of nominal grade and copies its evidence", () => {
    const raw = {
      id: "assay-1",
      measuredFraction: { numerator: "91", denominator: "100" },
      methodReference: "test-method",
      recordedBy: { ...fixtureActor },
    };
    const assay = capturePurityAssay(raw);
    const grade = fixtureGrade("15-pae");
    const observation: PurityObservation = {
      gradeId: grade.id,
      recordedDefinitionVersion: grade.definitionVersion,
      actualAssay: assay,
    };
    raw.measuredFraction.numerator = "95";
    raw.recordedBy.actorId = "changed";
    expect(assay.measuredFraction).toEqual(exactDecimal("0.91"));
    expect(assay.recordedBy.actorId).toBe("staff-1");
    expect(
      resolvePurityDefinition(observation, [grade]).nominalFraction,
    ).toEqual(exactDecimal("0.9375"));
    expect(() => capturePurityAssay({ ...raw, methodReference: "" })).toThrow();
    expect(() =>
      capturePurityAssay({ ...raw, measuredFraction: exactDecimal("1.1") }),
    ).toThrow();
  });

  it("retains historical names and nominal terms when configured grades change", () => {
    const current = {
      ...fixtureGrade("15-pae"),
      names: { en: "15 Pae", my: "၁၅ ပဲ" },
      nominalFraction: { numerator: "120", denominator: "128" },
      nominalPaeYway: { pae: "15", yway: "0" },
    };
    const saved = capturePurityGradeSnapshot(current, fixtureTime);
    current.names.en = "Changed";
    current.nominalPaeYway.pae = "16";
    current.nominalFraction.numerator = "128";
    current.definitionVersion = "2";
    expect(saved.names.en).toBe("15 Pae");
    expect(saved.nominalFraction).toEqual(exactRational("15", "16"));
    expect(Object.isFrozen(saved.names)).toBe(true);
    expect(
      resolvePurityDefinition(
        { gradeId: saved.id, recordedDefinitionVersion: "1" },
        [current, saved],
      ),
    ).toBe(saved);
    expect(() => capturePurityGradeSnapshot(saved, "invalid")).toThrow();
  });
});
