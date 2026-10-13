import { describe, expect, it } from "vitest";
import { exactDecimal, exactRational } from "../core/common";
import {
  createPhysicalNetGoldWeight,
  createShopProfitEquivalentWeight,
  type PhysicalNetGoldWeight,
} from "../core/gold/jewelryWeight";
import { MY_GOLD_WEIGHT_STANDARD } from "../core/gold/weightStandard";
import { physicalGramsDisplay } from "./physicalGramsDisplay";

describe("physical grams presentation", () => {
  it("uses only physical weight and preserves the exact ring conversion", () => {
    const weight = createPhysicalNetGoldWeight("11");
    const before = structuredClone(weight);
    expect(physicalGramsDisplay(weight)).toEqual({
      compact: "1.403",
      exact: "1.4033013671875",
    });
    expect(weight).toEqual(before);
    expect(Object.isFrozen(weight)).toBe(true);
    expect(() =>
      physicalGramsDisplay(
        createShopProfitEquivalentWeight(
          "11",
        ) as unknown as PhysicalNetGoldWeight,
      ),
    ).toThrow("incorrect_jewelry_weight_role");
  });

  it("rounds the owner's 20-Kyattha halfway example up", () => {
    expect(
      physicalGramsDisplay(createPhysicalNetGoldWeight("20", "kyattha")),
    ).toEqual({ compact: "326.587", exact: "326.5865" });
  });

  it.each([
    ["0", "0.000"],
    ["0.0004999999999999999999999", "0.000"],
    ["0.0005", "0.001"],
    ["0.0005000000000000000000001", "0.001"],
    ["1.4034999999999999999999999", "1.403"],
    ["1.4035", "1.404"],
    ["1.4035000000000000000000001", "1.404"],
    ["0.9995", "1.000"],
    ["999.9995", "1,000.000"],
    ["1000.001", "1,000.001"],
    ["9007199254740993123456789.9995", "9,007,199,254,740,993,123,456,790.000"],
  ])("formats %s g as %s without floating point", (grams, compact) => {
    expect(
      physicalGramsDisplay(createPhysicalNetGoldWeight(grams, "gram")),
    ).toHaveProperty("compact", compact);
  });

  it("retains repeating fractions and large exact decimals in the details", () => {
    expect(
      physicalGramsDisplay(
        createPhysicalNetGoldWeight(exactRational("1", "3"), "gram"),
      ),
    ).toEqual({ compact: "0.333", exact: "1/3" });
    expect(
      physicalGramsDisplay(
        createPhysicalNetGoldWeight("9007199254740993123456789.0005", "gram"),
      ),
    ).toEqual({
      compact: "9,007,199,254,740,993,123,456,789.001",
      exact: "9,007,199,254,740,993,123,456,789.0005",
    });
  });

  it("uses captured historical factors explicitly rather than the current default", () => {
    const historical = {
      ...MY_GOLD_WEIGHT_STANDARD,
      id: "synthetic-historical",
      version: "7",
      gramsPerKyattha: exactDecimal("32"),
    };
    const weight = createPhysicalNetGoldWeight("11", "yway", historical);
    historical.gramsPerKyattha = exactDecimal("64");
    expect(physicalGramsDisplay(weight)).toEqual({
      compact: "2.750",
      exact: "2.75",
    });
    expect(
      physicalGramsDisplay(createPhysicalNetGoldWeight("11")),
    ).toHaveProperty("compact", "1.403");
  });

  it.each([
    { numerator: "-1", denominator: "1" },
    { numerator: "1", denominator: "0" },
    { numerator: "1.5", denominator: "2" },
    { numerator: "01", denominator: "2" },
  ])("rejects malformed/nonphysical values %j", (yway) => {
    expect(() =>
      physicalGramsDisplay({
        role: "physical_net_gold",
        yway,
        weightStandard: MY_GOLD_WEIGHT_STANDARD,
      }),
    ).toThrow();
  });

  it("rejects an invalid captured standard instead of substituting a default", () => {
    expect(() =>
      physicalGramsDisplay({
        role: "physical_net_gold",
        yway: exactRational("11", "1"),
        weightStandard: { ...MY_GOLD_WEIGHT_STANDARD, version: "" },
      }),
    ).toThrow("invalid_weight_standard");
  });
});
