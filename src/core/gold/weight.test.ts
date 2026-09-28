import { describe, expect, it } from "vitest";
import { exactRational } from "../common";
import { normalizeWeight, parseMeasuredWeight } from "./weight";

describe("weight measurements", () => {
  it("parses all supported units without assuming a conversion", () => {
    for (const unit of [
      "kyattha",
      "pae",
      "yway",
      "half_pae",
      "gram",
    ] as const) {
      const measured = parseMeasuredWeight("1.25", unit);
      expect(measured).toMatchObject({
        unit,
        enteredValue: "1.25",
        value: { numerator: "5", denominator: "4" },
      });
    }
  });

  it("requires an explicit versioned normalization rule", () => {
    const measured = parseMeasuredWeight("1", "gram");
    expect(() =>
      normalizeWeight(measured, {
        version: "",
        canonicalUnit: "gram",
        convertExactly: () => exactRational("1", "1"),
      }),
    ).toThrow("missing_weight_rule_version");
    expect(
      normalizeWeight(measured, {
        version: "identity-test-only",
        canonicalUnit: "gram",
        convertExactly: (input) => input.value,
      }),
    ).toMatchObject({
      conversionRuleVersion: "identity-test-only",
      original: measured,
    });
  });

  it("rejects negative measurements and normalization results", () => {
    expect(() => parseMeasuredWeight("-0.1", "gram")).toThrow(
      "negative_weight",
    );
    expect(() =>
      normalizeWeight(parseMeasuredWeight("1", "gram"), {
        version: "test-only",
        canonicalUnit: "gram",
        convertExactly: () => exactRational("-1", "1"),
      }),
    ).toThrow("negative_weight");
  });
});
