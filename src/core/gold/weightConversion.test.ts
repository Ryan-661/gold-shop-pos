import { describe, expect, it } from "vitest";
import { exactDecimal, exactRational } from "../common";
import { parseMeasuredWeight, type WeightUnit } from "./weight";
import {
  captureWeightStandard,
  MY_GOLD_WEIGHT_STANDARD,
  type WeightStandardSnapshot,
} from "./weightStandard";
import {
  convertMeasuredWeight,
  convertWeightValue,
  gramsToTraditional,
  halfPaeToGrams,
  halfPaeToPae,
  halfPaeToYway,
  kyatthaToGrams,
  normalizeTraditionalWeight,
  paeToGrams,
  totalYwayToTraditional,
  traditionalBreakdownToGrams,
  traditionalToGrams,
  traditionalToTotalYway,
  ywayToGrams,
  type ExactWeightInput,
  type TraditionalWeightInput,
} from "./weightConversion";

const zero = { kyattha: "0", pae: "0", yway: "0" };

describe("confirmed exact gold-weight conversions", () => {
  it.each<[WeightUnit, WeightUnit, string]>([
    ["kyattha", "pae", "16"],
    ["pae", "yway", "8"],
    ["kyattha", "yway", "128"],
  ])("converts 1 %s to %s exactly", (from, to, expected) => {
    expect(convertWeightValue("1", from, to)).toEqual(exactDecimal(expected));
  });

  it("converts Kyattha, Pae and Yway to the confirmed gram amounts", () => {
    expect(kyatthaToGrams("1")).toEqual(exactDecimal("16.329325"));
    expect(paeToGrams("1")).toEqual(exactDecimal("1.0205828125"));
    expect(ywayToGrams("1")).toEqual(exactDecimal("0.1275728515625"));
  });

  it("round-trips every supported pair of units with an exact fractional value", () => {
    const units: readonly WeightUnit[] = [
      "kyattha",
      "pae",
      "yway",
      "half_pae",
      "gram",
    ];
    const input = exactRational("7", "3");
    for (const from of units) {
      for (const to of units) {
        expect(
          convertWeightValue(convertWeightValue(input, from, to), to, from),
        ).toEqual(input);
      }
    }
  });

  it("represents ခြမ်း as exactly half a Pae or four Yway", () => {
    expect(halfPaeToPae("1")).toEqual(exactDecimal("0.5"));
    expect(halfPaeToYway("1")).toEqual(exactDecimal("4"));
    expect(halfPaeToGrams("1")).toEqual(exactDecimal("0.51029140625"));
    expect(convertWeightValue("4", "yway", "half_pae")).toEqual(
      exactDecimal("1"),
    );
    expect(totalYwayToTraditional("4").whole).toEqual({ ...zero, yway: "4" });
  });

  it("combines traditional components and half-pae input without double-counting", () => {
    const withYway = { kyattha: "1", pae: "2", yway: "4" };
    const withHalfPae = { kyattha: "1", pae: "2", yway: "0", halfPae: "1" };
    expect(traditionalToTotalYway(withYway)).toEqual(exactDecimal("148"));
    expect(traditionalToGrams(withYway)).toEqual(
      exactDecimal("18.88078203125"),
    );
    expect(traditionalToGrams(withHalfPae)).toEqual(
      traditionalToGrams(withYway),
    );
  });

  it.each([
    [
      { ...zero, pae: "16" },
      { kyattha: "1", pae: "0", yway: "0" },
    ],
    [
      { ...zero, yway: "8" },
      { kyattha: "0", pae: "1", yway: "0" },
    ],
    [
      { ...zero, halfPae: "2" },
      { kyattha: "0", pae: "1", yway: "0" },
    ],
    [
      { kyattha: "2", pae: "31", yway: "17", halfPae: "3" },
      { kyattha: "4", pae: "2", yway: "5" },
    ],
  ])("normalizes overflowing components %j", (input, expected) => {
    const normalized = normalizeTraditionalWeight(input);
    expect(normalized.whole).toEqual(expected);
    expect(normalized.remainderYway).toEqual(exactDecimal("0"));
    expect(traditionalBreakdownToGrams(normalized)).toEqual(
      traditionalToGrams(input),
    );
  });

  it.each<TraditionalWeightInput>([
    zero,
    { kyattha: "1", pae: "0", yway: "0" },
    { kyattha: "1", pae: "2", yway: "4" },
    { kyattha: "25", pae: "27", yway: "50", halfPae: "11" },
    { kyattha: "900719925474099312345678901234567890", pae: "15", yway: "7" },
  ])("round-trips traditional → grams → traditional for %j", (input) => {
    const grams = traditionalToGrams(input);
    const restored = gramsToTraditional(grams);
    expect(restored).toEqual(normalizeTraditionalWeight(input));
    expect(traditionalBreakdownToGrams(restored)).toEqual(grams);
  });

  it("returns zero without negative remainders or unit overflow", () => {
    expect(traditionalToTotalYway(zero)).toEqual(exactDecimal("0"));
    expect(gramsToTraditional("0")).toMatchObject({
      whole: zero,
      remainderYway: exactDecimal("0"),
    });
    for (const unit of [
      "kyattha",
      "pae",
      "yway",
      "half_pae",
      "gram",
    ] as const) {
      expect(convertWeightValue("0", unit, "gram")).toEqual(exactDecimal("0"));
    }
  });

  it("preserves integers larger than JavaScript Number precision", () => {
    const count = "900719925474099312345678901234567890";
    expect(traditionalToTotalYway({ ...zero, kyattha: count })).toEqual(
      exactRational((BigInt(count) * 128n).toString(), "1"),
    );
    expect(kyatthaToGrams(count)).toEqual(
      exactRational((BigInt(count) * 16329325n).toString(), "1000000"),
    );
    expect(
      totalYwayToTraditional((BigInt(count) * 128n + 127n).toString()).whole,
    ).toEqual({ kyattha: count, pae: "15", yway: "7" });
  });

  it("exposes the exact fractional Yway remainder for one gram", () => {
    const breakdown = gramsToTraditional("1");
    expect(breakdown.whole).toEqual({ ...zero, yway: "7" });
    expect(breakdown.remainderYway).toEqual(exactRational("547789", "653173"));
    expect(traditionalBreakdownToGrams(breakdown)).toEqual(exactDecimal("1"));
  });

  it.each(["0.000001", "0.1", "16.329326", "999.000000001"])(
    "preserves all of an arbitrary %s gram input without rounding",
    (input) => {
      const breakdown = gramsToTraditional(input);
      expect(BigInt(breakdown.remainderYway.numerator)).toBeGreaterThan(0n);
      expect(traditionalBreakdownToGrams(breakdown)).toEqual(
        exactDecimal(input),
      );
    },
  );

  it("preserves fractional scalar units while requiring whole mixed-unit components", () => {
    expect(paeToGrams("0.5")).toEqual(halfPaeToGrams("1"));
    const thirdYway = exactRational("1", "3");
    const breakdown = totalYwayToTraditional(thirdYway);
    expect(breakdown).toMatchObject({ whole: zero, remainderYway: thirdYway });
    expect(convertWeightValue(ywayToGrams(thirdYway), "gram", "yway")).toEqual(
      thirdYway,
    );
    expect(traditionalBreakdownToGrams(breakdown)).toEqual(
      ywayToGrams(thirdYway),
    );
    for (const field of ["kyattha", "pae", "yway", "halfPae"] as const) {
      expect(() => traditionalToTotalYway({ ...zero, [field]: "0.5" })).toThrow(
        "invalid_whole_weight_component",
      );
      expect(() => traditionalToTotalYway({ ...zero, [field]: "1.0" })).toThrow(
        "invalid_whole_weight_component",
      );
    }
  });

  it("rejects negative weights in every input representation", () => {
    expect(() => gramsToTraditional("-1")).toThrow("negative_weight");
    expect(() => totalYwayToTraditional(exactRational("-1", "2"))).toThrow(
      "negative_weight",
    );
    for (const unit of [
      "kyattha",
      "pae",
      "yway",
      "half_pae",
      "gram",
    ] as const) {
      expect(() => convertWeightValue("-0.1", unit, "gram")).toThrow(
        "negative_weight",
      );
    }
    for (const field of ["kyattha", "pae", "yway", "halfPae"] as const) {
      expect(() => traditionalToGrams({ ...zero, [field]: "-1" })).toThrow(
        "invalid_whole_weight_component",
      );
    }
  });

  it.each(["", "NaN", "Infinity", "1e3", "1,000", " 1 ", ".5"])(
    "rejects malformed scalar input %j",
    (input) => {
      expect(() => gramsToTraditional(input)).toThrow();
    },
  );

  it("rejects JS numbers and malformed fractions instead of silently accepting imprecise input", () => {
    for (const input of [
      0.1,
      9007199254740992,
      { numerator: 9007199254740992, denominator: "1" },
      { numerator: "1", denominator: "0" },
      { numerator: "1", denominator: "-2" },
    ]) {
      expect(() =>
        gramsToTraditional(input as unknown as ExactWeightInput),
      ).toThrow();
    }
    expect(() =>
      traditionalToGrams({ ...zero, yway: 1 as unknown as string }),
    ).toThrow();
    expect(() =>
      convertWeightValue("1", "unknown" as WeightUnit, "gram"),
    ).toThrow("invalid_weight_unit");
  });

  it("rejects malformed decompositions instead of treating them as normalized", () => {
    const breakdown = gramsToTraditional("1");
    expect(() =>
      traditionalBreakdownToGrams({
        ...breakdown,
        remainderYway: exactDecimal("1"),
      }),
    ).toThrow("invalid_traditional_weight_breakdown");
    expect(() =>
      traditionalBreakdownToGrams({
        ...breakdown,
        remainderYway: exactDecimal("-1"),
      }),
    ).toThrow("negative_weight");
    expect(() =>
      traditionalBreakdownToGrams({
        ...breakdown,
        whole: { ...zero, pae: "16" },
      }),
    ).toThrow("invalid_traditional_weight_breakdown");
  });
});

describe("versioned gold-weight snapshots", () => {
  it("records the approved standard and preserves original scale input without choosing precision", () => {
    const result = convertMeasuredWeight(
      parseMeasuredWeight("1.000", "kyattha", "0.001"),
      "gram",
    );
    expect(result).toMatchObject({
      canonicalUnit: "gram",
      exactValue: exactDecimal("16.329325"),
      conversionRuleVersion: "1",
      weightStandard: { id: "MY-GOLD-16.329325-V1", version: "1" },
      original: {
        unit: "kyattha",
        enteredValue: "1.000",
        scalePrecision: "0.001",
      },
    });
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.original)).toBe(true);
    expect(Object.isFrozen(result.weightStandard.gramsPerKyattha)).toBe(true);
  });

  it("isolates snapshots from later source mutations and uses historical factors to reverse a conversion", () => {
    const source = {
      ...MY_GOLD_WEIGHT_STANDARD,
      id: "test-standard-v1",
      gramsPerKyattha: { ...MY_GOLD_WEIGHT_STANDARD.gramsPerKyattha },
    };
    const measurement = {
      ...parseMeasuredWeight("1.000", "kyattha"),
      value: { numerator: "1", denominator: "1" },
    };
    const converted = convertMeasuredWeight(measurement, "gram", source);
    const historical = gramsToTraditional("16.329325", source);
    source.gramsPerKyattha.numerator = "1";
    source.paePerKyattha = "20";
    source.version = "2";
    measurement.enteredValue = "2.000";
    measurement.value.numerator = "2";
    expect(converted.original.enteredValue).toBe("1.000");
    expect(converted.original.value).toEqual(exactDecimal("1"));
    expect(converted.weightStandard.version).toBe("1");
    expect(converted.weightStandard.paePerKyattha).toBe("16");
    expect(traditionalBreakdownToGrams(historical)).toEqual(
      exactDecimal("16.329325"),
    );
    expect(Reflect.set(MY_GOLD_WEIGHT_STANDARD, "paePerKyattha", "20")).toBe(
      false,
    );
    expect(
      Reflect.set(converted.weightStandard.gramsPerKyattha, "numerator", "1"),
    ).toBe(false);
  });

  it("retains the complete standard and fractional remainder across a JSON round trip", () => {
    const original = gramsToTraditional("1");
    const restored = JSON.parse(JSON.stringify(original)) as typeof original;
    expect(restored.weightStandard).toEqual(MY_GOLD_WEIGHT_STANDARD);
    expect(traditionalBreakdownToGrams(restored)).toEqual(exactDecimal("1"));
  });

  it.each<Partial<WeightStandardSnapshot>>([
    { id: "" },
    { version: " " },
    { paePerKyattha: "0" },
    { ywayPerPae: "-8" },
    { paePerKyattha: "16.5" },
    { gramsPerKyattha: exactDecimal("0") },
    { gramsPerKyattha: { numerator: "1", denominator: "0" } },
    { paePerHalfPae: exactDecimal("-0.5") },
  ])("rejects invalid standard configuration %j", (invalid) => {
    expect(() =>
      captureWeightStandard({ ...MY_GOLD_WEIGHT_STANDARD, ...invalid }),
    ).toThrow();
  });

  it("rejects a measured value that disagrees with its preserved original entry", () => {
    const inconsistent = {
      ...parseMeasuredWeight("1", "kyattha"),
      value: exactDecimal("2"),
    };
    expect(() => convertMeasuredWeight(inconsistent, "gram")).toThrow(
      "inconsistent_weight_measurement",
    );
  });
});
