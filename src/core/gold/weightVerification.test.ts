import { describe, expect, it, vi } from "vitest";
import {
  addExact,
  exactDecimal,
  exactRational,
  multiplyExact,
} from "../common";
import {
  validateCustomerCollateralItem,
  validateShopInventoryItem,
  type CustomerCollateralItem,
  type ShopInventoryItem,
} from "./inventory";
import {
  normalizeWeight,
  parseMeasuredWeight,
  type ConvertedWeight,
  type MeasuredWeight,
  type WeightNormalizationRule,
  type WeightUnit,
} from "./weight";
import { convertMeasuredWeight } from "./weightConversion";
import {
  captureWeightStandard,
  MY_GOLD_WEIGHT_STANDARD,
} from "./weightStandard";
import { verifyConvertedWeight } from "./weightVerification";

// Fictional historical evidence, deliberately different from the current default.
const historicalStandard = captureWeightStandard({
  id: "TEST-HISTORICAL-STANDARD",
  version: "historical-test-v1",
  paePerKyattha: "10",
  ywayPerPae: "6",
  gramsPerKyattha: exactRational("61", "3"),
  paePerHalfPae: exactRational("1", "2"),
});

function historicalRecord(
  text = "2",
  from: WeightUnit = "kyattha",
  to: WeightUnit = "gram",
): ConvertedWeight {
  return convertMeasuredWeight(
    parseMeasuredWeight(text, from, "precision-policy-pending"),
    to,
    historicalStandard,
  );
}

const legacyContext: WeightNormalizationRule = Object.freeze({
  version: "legacy-test-v1",
  canonicalUnit: "yway",
  convertExactly: (original: MeasuredWeight) =>
    multiplyExact(original.value, exactRational("3", "7")),
});

function legacyRecord(text = "2.5"): ConvertedWeight {
  return normalizeWeight(parseMeasuredWeight(text, "gram"), legacyContext);
}

function freezeRecord(value: unknown): void {
  if (value !== null && typeof value === "object") {
    Object.values(value).forEach(freezeRecord);
    Object.freeze(value);
  }
}

function checkUnchanged(
  record: ConvertedWeight,
  context?: WeightNormalizationRule,
  error?: string,
): void {
  const before = structuredClone(record);
  freezeRecord(record);
  if (error === undefined) {
    expect(() => verifyConvertedWeight(record, context)).not.toThrow();
  } else {
    expect(() => verifyConvertedWeight(record, context)).toThrow(error);
  }
  expect(record).toEqual(before);
}

describe("captured conversion verification", () => {
  it.each<[string, WeightUnit, WeightUnit, string, string]>([
    ["2", "kyattha", "gram", "122", "3"],
    ["0.1", "gram", "yway", "18", "61"],
    ["1", "pae", "gram", "61", "30"],
    ["1", "half_pae", "yway", "3", "1"],
    ["3", "yway", "gram", "61", "60"],
  ])("verifies %s %s → %s against captured factors", (text, from, to, n, d) => {
    const record = historicalRecord(text, from, to);
    expect(record.exactValue).toEqual(exactRational(n, d));
    checkUnchanged(record);
  });

  it("accepts zero and exact equivalent unreduced fractions without rewriting them", () => {
    checkUnchanged(historicalRecord("0"));
    const record = historicalRecord();
    checkUnchanged({
      ...record,
      exactValue: { numerator: "244", denominator: "6" },
      original: {
        ...record.original,
        value: { numerator: "4", denominator: "2" },
        enteredValue: "2.00",
      },
    });
  });

  it("verifies large exact values and rejects an arbitrarily small altered amount", () => {
    const record = historicalRecord(
      "9007199254740993123456789.000000000000000001",
    );
    checkUnchanged(record);
    checkUnchanged(
      {
        ...record,
        exactValue: addExact(
          record.exactValue,
          exactRational("1", "1000000000000000000000000000000"),
        ),
      },
      undefined,
      "weight_conversion_amount_mismatch",
    );
  });

  it.each([
    {
      name: "gram factor",
      record: historicalRecord(),
      factors: { gramsPerKyattha: exactDecimal("20") },
    },
    {
      name: "Pae count",
      record: historicalRecord("1", "kyattha", "yway"),
      factors: { paePerKyattha: "16" },
    },
    {
      name: "Yway count",
      record: historicalRecord("1", "kyattha", "yway"),
      factors: { ywayPerPae: "8" },
    },
    {
      name: "half-Pae factor",
      record: historicalRecord("1", "half_pae", "yway"),
      factors: { paePerHalfPae: exactRational("3", "4") },
    },
  ])(
    "rejects a forged $name with an unchanged amount",
    ({ record, factors }) => {
      checkUnchanged(
        { ...record, weightStandard: { ...historicalStandard, ...factors } },
        undefined,
        "weight_conversion_amount_mismatch",
      );
    },
  );

  it.each([
    { id: " " },
    { version: " " },
    { paePerKyattha: "0" },
    { ywayPerPae: "1.5" },
    { gramsPerKyattha: exactDecimal("-1") },
    { paePerHalfPae: exactDecimal("0") },
    { gramsPerKyattha: { numerator: "1", denominator: "0" } },
  ])("rejects invalid standard metadata %j", (fields) => {
    const record = {
      ...historicalRecord(),
      weightStandard: { ...historicalStandard, ...fields },
    };
    const before = structuredClone(record);
    freezeRecord(record);
    expect(() => verifyConvertedWeight(record)).toThrow();
    expect(record).toEqual(before);
  });

  it("requires conversion version to match the captured standard version", () => {
    checkUnchanged(
      { ...historicalRecord(), conversionRuleVersion: "different-version" },
      undefined,
      "weight_conversion_version_mismatch",
    );
    checkUnchanged(
      {
        ...historicalRecord(),
        weightStandard: { ...historicalStandard, version: "different-version" },
      },
      undefined,
      "weight_conversion_version_mismatch",
    );
  });

  it("rejects a conflicting output unit even when both units are valid", () => {
    checkUnchanged(
      { ...historicalRecord(), canonicalUnit: "yway" },
      undefined,
      "weight_conversion_amount_mismatch",
    );
  });

  it("never substitutes a supplied legacy rule for captured evidence", () => {
    const record = historicalRecord();
    const convertExactly = vi.fn(() => exactDecimal("999"));
    const substitute: WeightNormalizationRule = {
      version: record.conversionRuleVersion,
      canonicalUnit: record.canonicalUnit,
      convertExactly,
    };
    checkUnchanged(record, substitute);
    checkUnchanged(
      { ...record, exactValue: exactDecimal("999") },
      substitute,
      "weight_conversion_amount_mismatch",
    );
    expect(convertExactly).not.toHaveBeenCalled();
  });

  it("remains independent of changed current defaults", async () => {
    const record = historicalRecord();
    const changedDefault = captureWeightStandard({
      ...MY_GOLD_WEIGHT_STANDARD,
      id: "TEST-CHANGED-DEFAULT",
      version: "changed-default-test-v2",
      gramsPerKyattha: exactDecimal("25"),
    });
    vi.resetModules();
    vi.doMock("./weightStandard", async (importOriginal) => {
      const actual = await importOriginal<typeof import("./weightStandard")>();
      return { ...actual, MY_GOLD_WEIGHT_STANDARD: changedDefault };
    });
    try {
      const { verifyConvertedWeight: verifyHistorical } =
        await import("./weightVerification");
      const { convertMeasuredWeight: convertWithNewDefault } =
        await import("./weightConversion");
      const current = convertWithNewDefault(
        record.original,
        record.canonicalUnit,
      );
      expect(current.weightStandard).toEqual(changedDefault);
      expect(current.exactValue).not.toEqual(record.exactValue);
      const before = structuredClone(record);
      freezeRecord(record);
      expect(() => verifyHistorical(record)).not.toThrow();
      expect(() =>
        verifyHistorical({ ...record, exactValue: current.exactValue }),
      ).toThrow("weight_conversion_amount_mismatch");
      expect(record).toEqual(before);
    } finally {
      vi.doUnmock("./weightStandard");
      vi.resetModules();
    }
  });
});

describe("legacy conversion verification", () => {
  it("uses the supplied context for fractional and large exact values without backfilling", () => {
    const record = legacyRecord();
    expect(record.exactValue).toEqual(exactRational("15", "14"));
    for (const candidate of [
      record,
      legacyRecord("0"),
      legacyRecord("9007199254740993123456789.000000000000000001"),
    ]) {
      checkUnchanged(candidate, legacyContext);
      expect(candidate).not.toHaveProperty("weightStandard");
    }
  });

  it("requires explicit context, including for same-unit identity conversions", () => {
    checkUnchanged(
      legacyRecord(),
      undefined,
      "missing_legacy_weight_conversion_context",
    );
    const identity = normalizeWeight(parseMeasuredWeight("1", "gram"), {
      version: MY_GOLD_WEIGHT_STANDARD.version,
      canonicalUnit: "gram",
      convertExactly: (measurement) => measurement.value,
    });
    checkUnchanged(
      identity,
      undefined,
      "missing_legacy_weight_conversion_context",
    );
  });

  it.each([
    {
      fields: { version: "different-version" },
      error: "weight_conversion_version_mismatch",
    },
    {
      fields: { canonicalUnit: "gram" as const },
      error: "weight_conversion_unit_mismatch",
    },
  ])(
    "rejects conflicting context metadata %j before calling the rule",
    ({ fields, error }) => {
      const convertExactly = vi.fn(legacyContext.convertExactly);
      checkUnchanged(
        legacyRecord(),
        { ...legacyContext, ...fields, convertExactly },
        error,
      );
      expect(convertExactly).not.toHaveBeenCalled();
    },
  );

  it.each([
    null,
    { ...legacyContext, version: " " },
    { ...legacyContext, canonicalUnit: "ounce" },
    { ...legacyContext, convertExactly: undefined },
  ])("rejects malformed context %j", (context) => {
    checkUnchanged(
      legacyRecord(),
      context as unknown as WeightNormalizationRule,
      "invalid_legacy_weight_conversion_context",
    );
  });

  it("rejects a changed rule output despite matching version and unit", () => {
    checkUnchanged(
      legacyRecord(),
      { ...legacyContext, convertExactly: () => exactDecimal("100") },
      "weight_conversion_amount_mismatch",
    );
  });

  it.each([
    exactDecimal("-1"),
    { numerator: "1", denominator: "0" },
    { numerator: "1.5", denominator: "1" },
    { numerator: 1, denominator: "1" },
  ])("rejects invalid exact rule output %j", (value) => {
    const record = legacyRecord();
    const before = structuredClone(record);
    freezeRecord(record);
    const context = {
      ...legacyContext,
      convertExactly: () => value,
    } as unknown as WeightNormalizationRule;
    expect(() => verifyConvertedWeight(record, context)).toThrow();
    expect(record).toEqual(before);
  });

  it("passes a detached frozen measurement to the supplied rule", () => {
    const record = legacyRecord();
    const convertExactly = vi.fn(legacyContext.convertExactly);
    const context = Object.freeze({ ...legacyContext, convertExactly });
    checkUnchanged(record, context);
    const supplied = convertExactly.mock.calls[0]?.[0];
    expect(supplied).toEqual(record.original);
    expect(supplied).not.toBe(record.original);
    expect(Object.isFrozen(supplied)).toBe(true);
    expect(Object.isFrozen(supplied?.value)).toBe(true);
    expect(context).toMatchObject({
      version: legacyContext.version,
      canonicalUnit: legacyContext.canonicalUnit,
    });
  });
});

describe.each([
  { name: "captured", record: historicalRecord(), context: undefined },
  { name: "legacy", record: legacyRecord(), context: legacyContext },
])("$name record validation", ({ record, context }) => {
  it("does not alter or freeze a caller's mutable record", () => {
    const mutable = structuredClone(record);
    const before = structuredClone(mutable);
    verifyConvertedWeight(mutable, context);
    expect(mutable).toEqual(before);
    expect(Object.isExtensible(mutable)).toBe(true);
    expect(Object.isExtensible(mutable.exactValue)).toBe(true);
    expect(Object.isExtensible(mutable.original)).toBe(true);
    expect(Object.isExtensible(mutable.original.value)).toBe(true);
    if (mutable.weightStandard) {
      expect(Object.isExtensible(mutable.weightStandard)).toBe(true);
      expect(Object.isExtensible(mutable.weightStandard.gramsPerKyattha)).toBe(
        true,
      );
    }
  });

  it.each([
    { name: "altered amount", fields: { exactValue: exactDecimal("123") } },
    { name: "negative amount", fields: { exactValue: exactDecimal("-1") } },
    {
      name: "zero denominator",
      fields: { exactValue: { numerator: "1", denominator: "0" } },
    },
    {
      name: "numeric numerator",
      fields: { exactValue: { numerator: 1, denominator: "1" } },
    },
    { name: "invalid output unit", fields: { canonicalUnit: "ounce" } },
    {
      name: "missing conversion version",
      fields: { conversionRuleVersion: " " },
    },
    {
      name: "inconsistent original",
      fields: { original: { ...record.original, enteredValue: "99" } },
    },
    {
      name: "malformed original text",
      fields: { original: { ...record.original, enteredValue: "1/2" } },
    },
    {
      name: "negative original",
      fields: {
        original: {
          ...record.original,
          enteredValue: "-1",
          value: exactDecimal("-1"),
        },
      },
    },
    {
      name: "malformed original fraction",
      fields: {
        original: {
          ...record.original,
          value: { numerator: "1", denominator: "-1" },
        },
      },
    },
    {
      name: "invalid original unit",
      fields: { original: { ...record.original, unit: "ounce" } },
    },
    {
      name: "numeric original text",
      fields: { original: { ...record.original, enteredValue: 2 } },
    },
    {
      name: "numeric precision metadata",
      fields: { original: { ...record.original, scalePrecision: 2 } },
    },
    { name: "missing original", fields: { original: undefined } },
  ])("rejects $name without modifying frozen records", ({ fields }) => {
    const candidate = { ...record, ...fields } as unknown as ConvertedWeight;
    const before = structuredClone(candidate);
    freezeRecord(candidate);
    expect(() => verifyConvertedWeight(candidate, context)).toThrow();
    expect(candidate).toEqual(before);
  });
});

it("keeps arithmetic verification separate from compatible structural inventory validation", () => {
  const netGold = historicalRecord();
  const shared = {
    id: "item-test",
    purity: { gradeId: "grade-test", recordedDefinitionVersion: "test-v1" },
    weights: { gross: parseMeasuredWeight("100", "gram"), netGold },
    storageLocationId: "test-location",
    photos: [],
    branchId: "test-branch",
  };
  const shop: ShopInventoryItem = {
    ...shared,
    ownership: "shop",
    itemCode: "TEST-001",
    category: "ring",
    status: "in_stock",
    createdAtUtc: "2026-10-13T00:00:00Z",
    updatedAtUtc: "2026-10-13T00:00:00Z",
  };
  const collateral: CustomerCollateralItem = {
    ...shared,
    ownership: "customer",
    pawnContractId: "pawn-test",
    description: "ring",
  };
  freezeRecord(shop);
  freezeRecord(collateral);
  expect(() => validateShopInventoryItem(shop)).not.toThrow();
  expect(() => validateCustomerCollateralItem(collateral)).not.toThrow();
  checkUnchanged(netGold);
  const inconsistentNet = { ...netGold, exactValue: exactDecimal("99") };
  const weights = { ...shared.weights, netGold: inconsistentNet };
  expect(() => validateShopInventoryItem({ ...shop, weights })).not.toThrow();
  expect(() =>
    validateCustomerCollateralItem({ ...collateral, weights }),
  ).not.toThrow();
  checkUnchanged(
    inconsistentNet,
    undefined,
    "weight_conversion_amount_mismatch",
  );
});
