import { describe, expect, it } from "vitest";
import { exactDecimal, exactRational } from "../core/common";
import {
  convertWeightValue,
  traditionalToTotalYway,
} from "../core/gold/weightConversion";
import {
  calculateJewelryPreview,
  type JewelryPreviewFields,
} from "./jewelryPreviewModel";
import {
  manualWeightDecimal,
  normalizePreviewDigits,
  previewWeightInputPolicy,
} from "./previewWeightInput";

function fields(
  overrides: Partial<JewelryPreviewFields> = {},
): JewelryPreviewFields {
  return {
    purityGradeId: "15-pae",
    shopSellRateMmkPerKyattha: "8000000",
    physicalSource: "traditional",
    physicalGrams: "1.403",
    physicalKyattha: "0",
    physicalPae: "1",
    physicalYway: "3",
    workshopMakingYway: "3",
    shopProfitYway: "1",
    ...overrides,
  };
}
const digits = [
  (text: string) => text,
  (text: string) =>
    text.replace(/[0-9]/g, (digit) =>
      String.fromCharCode(0x1040 + digit.charCodeAt(0) - 48),
    ),
  (text: string) =>
    text.replace(/[02468]/g, (digit) =>
      String.fromCharCode(0x1040 + digit.charCodeAt(0) - 48),
    ),
];

describe("confirmed manual preview source boundaries", () => {
  for (const transform of digits) {
    it.each([
      ["physicalGrams", "1.403", "1.4031", "physicalGramPrecision"],
      ["physicalYway", "11.1", "11.05", "physicalYwayStep"],
      ["workshopMakingYway", "3.25", "3.251", "makingStep"],
      ["shopProfitYway", "1.2", "1.25", "profitStep"],
    ] as const)(
      "accepts/rejects %s exactly with supported digits",
      (field, good, bad, error) => {
        const extra =
          field === "physicalGrams" ? { physicalSource: "gram" as const } : {};
        const valid = Object.freeze(
          fields({ ...extra, [field]: transform(good) }),
        );
        expect(calculateJewelryPreview(valid).ok).toBe(true);
        expect(valid[field]).toBe(transform(good));
        const invalid = Object.freeze(
          fields({ ...extra, [field]: transform(bad) }),
        );
        expect(calculateJewelryPreview(invalid)).toMatchObject({
          ok: false,
          errors: { [field]: error },
        });
        expect(invalid[field]).toBe(transform(bad));
      },
    );
  }
  it("retains both exact required fractional examples and frozen source evidence", () => {
    const traditional = calculateJewelryPreview(
      fields({
        physicalPae: "0",
        physicalYway: "11.1",
        workshopMakingYway: "3.25",
        shopProfitYway: "1.2",
      }),
    );
    expect(traditional.ok).toBe(true);
    if (!traditional.ok) throw new Error("invalid_fixture");
    expect(
      traditional.calculation.itemWeights.sellingEquivalentWeight.yway,
    ).toEqual(exactDecimal("15.55"));
    expect(traditional.calculation.goldBasedPriceMmk).toEqual(
      exactDecimal("971875"),
    );
    const raw = Object.freeze(
      fields({
        physicalSource: "gram",
        physicalGrams: " ၁.4၀3 ",
        physicalYway: "bad inactive",
        physicalPae: "bad inactive",
      }),
    );
    const gram = calculateJewelryPreview(raw);
    expect(gram.ok).toBe(true);
    if (!gram.ok) throw new Error("invalid_fixture");
    expect(gram.calculation.itemWeights.physicalNetGoldWeight.yway).toEqual(
      exactRational("7183360", "653173"),
    );
    expect(gram.calculation.goldBasedPriceMmk).toEqual(
      exactRational("612253250000", "653173"),
    );
    expect(gram.inputEvidence.source).toEqual({
      mode: "gram",
      unit: "gram",
      enteredText: " ၁.4၀3 ",
      exactValue: exactDecimal("1.403"),
    });
    expect(Object.isFrozen(gram.inputEvidence)).toBe(true);
    expect(Object.isFrozen(gram.inputEvidence.source)).toBe(true);
    expect(Object.isFrozen(gram.inputEvidence.weightStandard)).toBe(true);
    expect(gram.inputEvidence.policy.version).toBe("1");
    expect(
      convertWeightValue(
        gram.inputEvidence.convertedPhysicalYway,
        "yway",
        "gram",
        gram.inputEvidence.weightStandard,
      ),
    ).toEqual(exactDecimal("1.403"));
    expect(raw.physicalGrams).toBe(" ၁.4၀3 ");
  });
  it("preserves the old example, zero, overflow, signs and large exact source values", () => {
    const old = calculateJewelryPreview(
      fields({ physicalGrams: "bad inactive" }),
    );
    if (!old.ok) throw new Error("invalid_fixture");
    expect(old.calculation.goldBasedPriceMmk).toEqual(exactDecimal("937500"));
    expect(old.calculation.itemWeights.physicalNetGoldWeight.yway).toEqual(
      exactDecimal("11"),
    );
    expect(old.calculation.itemWeights.sellingEquivalentWeight.yway).toEqual(
      exactDecimal("15"),
    );
    for (const physicalSource of ["gram", "traditional"] as const) {
      const zero = calculateJewelryPreview(
        fields({
          physicalSource,
          physicalGrams: "0",
          physicalPae: "0",
          physicalYway: "0",
          workshopMakingYway: "-0",
          shopProfitYway: "-0",
        }),
      );
      if (!zero.ok) throw new Error("invalid_fixture");
      expect(zero.calculation.goldBasedPriceMmk).toEqual(exactDecimal("0"));
    }
    expect(
      calculateJewelryPreview(fields({ physicalYway: "-0" })),
    ).toMatchObject({
      ok: false,
      errors: { physicalYway: "physicalYwayStep" },
    });
    const huge = calculateJewelryPreview(
      fields({ physicalPae: "16", physicalYway: "900719925474099312345.1" }),
    );
    if (!huge.ok) throw new Error("invalid_fixture");
    expect(huge.calculation.itemWeights.physicalNetGoldWeight.yway).toEqual(
      exactDecimal("900719925474099312473.1"),
    );
    expect(Object.isFrozen(previewWeightInputPolicy)).toBe(true);
  });
  it.each([
    "",
    "-1",
    "+1",
    "01",
    ".1",
    "1.",
    "1e3",
    "1/2",
    "1,403",
    "1\0",
    "١٢",
  ])("rejects invalid source syntax %s", (value) => {
    expect(
      calculateJewelryPreview(
        fields({ physicalSource: "gram", physicalGrams: value }),
      ).ok,
    ).toBe(false);
    expect(calculateJewelryPreview(fields({ physicalYway: value })).ok).toBe(
      false,
    );
  });
  it("rejects non-string runtime data before hooks, including getters and inherited fields", () => {
    let invoked = 0;
    const coercible = {
      toString() {
        invoked++;
        return "1.403";
      },
      get valueOf() {
        invoked++;
        return () => 1;
      },
    };
    for (const value of [
      1,
      Number("9007199254740993"),
      1n,
      new String("1.403"),
      [],
      null,
      undefined,
      coercible,
    ]) {
      expect(() => manualWeightDecimal(value, "0.001", 3)).toThrow();
      expect(() => normalizePreviewDigits(value as string)).toThrow();
      for (const field of [
        "physicalGrams",
        "physicalYway",
        "physicalPae",
        "workshopMakingYway",
        "shopProfitYway",
        "shopSellRateMmkPerKyattha",
      ] as const) {
        expect(
          calculateJewelryPreview(
            fields({
              physicalSource:
                field === "physicalGrams" ? "gram" : "traditional",
              [field]: value as string,
            }),
          ).ok,
        ).toBe(false);
      }
    }
    const accessor = Object.defineProperty(fields(), "physicalYway", {
      get() {
        invoked++;
        return "3";
      },
    });
    expect(calculateJewelryPreview(accessor).ok).toBe(false);
    const inherited = Object.assign(
      Object.create({ physicalYway: "3" }),
      fields(),
    );
    delete inherited.physicalYway;
    expect(calculateJewelryPreview(inherited).ok).toBe(false);
    expect(invoked).toBe(0);
    expect(
      calculateJewelryPreview(fields({ physicalSource: "unknown" as "gram" })),
    ).toMatchObject({
      ok: false,
      errors: { physicalSource: "physicalSource" },
    });
  });
  it("leaves exact constructors and scalar/whole-component contracts unrestricted", () => {
    expect(exactDecimal("3.251")).toEqual(exactRational("3251", "1000"));
    expect(convertWeightValue(exactRational("1", "3"), "yway", "yway")).toEqual(
      exactRational("1", "3"),
    );
    expect(() =>
      traditionalToTotalYway({ kyattha: "0", pae: "0", yway: "11.1" }),
    ).toThrow("invalid_whole_weight_component");
  });
});
