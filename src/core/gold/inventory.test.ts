import { describe, expect, it } from "vitest";
import { exactDecimal, exactRational } from "../common";
import {
  listShopOwnedItems,
  validateCustomerCollateralItem,
  validateShopInventoryItem,
  type CustomerCollateralItem,
  type ShopInventoryItem,
} from "./inventory";
import {
  calculateJewelryEquivalentWeights,
  createPhysicalNetGoldWeight,
  createShopProfitEquivalentWeight,
  createWorkshopMakingEquivalentWeight,
} from "./jewelryWeight";
import {
  normalizeWeight,
  parseMeasuredWeight,
  type ConvertedWeight,
  type ItemWeightMeasurements,
} from "./weight";
import { convertMeasuredWeight } from "./weightConversion";
import { MY_GOLD_WEIGHT_STANDARD } from "./weightStandard";

const weights = {
  gross: {
    value: { numerator: "5", denominator: "1" },
    unit: "gram",
    enteredValue: "5",
  },
} as const;

const purity = { gradeId: "grade-1", recordedDefinitionVersion: "draft" };

describe("inventory ownership", () => {
  it("rejects pricing equivalents in all inventory measurement slots even after unsafe casts", () => {
    const pricing = calculateJewelryEquivalentWeights({
      itemId: "item-1",
      physicalNetGoldWeight: createPhysicalNetGoldWeight("11"),
      workshopMakingEquivalentWeight: createWorkshopMakingEquivalentWeight("3"),
      shopProfitEquivalentWeight: createShopProfitEquivalentWeight("1"),
    });
    const item: ShopInventoryItem = {
      ownership: "shop",
      id: "item-1",
      itemCode: "TEST-001",
      category: "ring",
      purity,
      weights,
      storageLocationId: "case-1",
      status: "in_stock",
      photos: [],
      branchId: "branch-1",
      createdAtUtc: "2026-09-25T00:00:00Z",
      updatedAtUtc: "2026-09-25T00:00:00Z",
    };
    const collateral: CustomerCollateralItem = {
      ownership: "customer",
      id: "collateral-1",
      pawnContractId: "pawn-1",
      description: "ring",
      purity,
      weights,
      storageLocationId: "vault-1",
      photos: [],
      branchId: "branch-1",
    };
    for (const equivalent of [
      pricing.workshopMakingEquivalentWeight,
      pricing.shopProfitEquivalentWeight,
      pricing.sellingEquivalentWeight,
    ]) {
      for (const slot of ["gross", "stone", "otherMaterial", "netGold"]) {
        const invalid = {
          ...weights,
          [slot]: equivalent,
        } as unknown as ItemWeightMeasurements;
        expect(() =>
          validateShopInventoryItem({ ...item, weights: invalid }),
        ).toThrow("pricing_equivalent_is_not_inventory_weight");
        expect(() =>
          validateCustomerCollateralItem({ ...collateral, weights: invalid }),
        ).toThrow("pricing_equivalent_is_not_inventory_weight");
      }
    }
  });
  it("excludes customer pawn collateral from shop-owned stock", () => {
    const shopItem: ShopInventoryItem = {
      ownership: "shop",
      id: "item-1",
      itemCode: "TEST-001",
      category: "ring",
      purity,
      weights,
      storageLocationId: "case-1",
      status: "in_stock",
      photos: [],
      branchId: "branch-1",
      createdAtUtc: "2026-09-25T00:00:00Z",
      updatedAtUtc: "2026-09-25T00:00:00Z",
    };
    const collateral: CustomerCollateralItem = {
      ownership: "customer",
      id: "collateral-1",
      pawnContractId: "pawn-1",
      description: "ring",
      purity,
      weights,
      storageLocationId: "vault-1",
      photos: [],
      branchId: "branch-1",
    };

    expect(
      listShopOwnedItems([shopItem, collateral]).map((item) => item.id),
    ).toEqual(["item-1"]);
    expect(() => validateShopInventoryItem(shopItem)).not.toThrow();
    expect(() => validateCustomerCollateralItem(collateral)).not.toThrow();
    expect(() =>
      validateShopInventoryItem({ ...shopItem, itemCode: " " }),
    ).toThrow("invalid_shop_inventory_item");
    expect(() =>
      validateCustomerCollateralItem({
        ...collateral,
        weights: {
          gross: {
            ...collateral.weights.gross,
            value: { numerator: "0", denominator: "1" },
            enteredValue: "0",
          },
        },
      }),
    ).toThrow("invalid_gross_weight");
  });
});

function shopItem(itemWeights: ItemWeightMeasurements): ShopInventoryItem {
  return {
    ownership: "shop",
    id: "item-1",
    itemCode: "TEST-001",
    category: "ring",
    purity,
    weights: itemWeights,
    storageLocationId: "case-1",
    status: "in_stock",
    photos: [],
    branchId: "branch-1",
    createdAtUtc: "2026-09-25T00:00:00Z",
    updatedAtUtc: "2026-09-25T00:00:00Z",
  };
}

function collateralItem(
  itemWeights: ItemWeightMeasurements,
): CustomerCollateralItem {
  return {
    ownership: "customer",
    id: "collateral-1",
    pawnContractId: "pawn-1",
    description: "ring",
    purity,
    weights: itemWeights,
    storageLocationId: "vault-1",
    photos: [],
    branchId: "branch-1",
  };
}

function freezeRecord(value: unknown): void {
  if (value !== null && typeof value === "object") {
    Object.values(value).forEach(freezeRecord);
    Object.freeze(value);
  }
}

function checkUnchanged<T>(record: T, validate: (input: T) => void): void {
  const before = structuredClone(record);
  freezeRecord(record);
  try {
    validate(record);
  } finally {
    expect(record).toEqual(before);
  }
}

function netGold(enteredValue = "1"): ConvertedWeight {
  return normalizeWeight(parseMeasuredWeight(enteredValue, "gram"), {
    version: "identity-test-only",
    canonicalUnit: "gram",
    convertExactly: (measurement) => measurement.value,
  });
}

type MeasurementSlot = "gross" | "stone" | "otherMaterial" | "netOriginal";

function replaceMeasurement(
  slot: MeasurementSlot,
  measurement: unknown,
): ItemWeightMeasurements {
  return (slot === "netOriginal"
    ? { ...weights, netGold: { ...netGold(), original: measurement } }
    : { ...weights, [slot]: measurement }) as unknown as ItemWeightMeasurements;
}

const measured = parseMeasuredWeight("1", "gram");
const invalidMeasurements = [
  {
    name: "negative value",
    measurement: { ...measured, value: exactDecimal("-1"), enteredValue: "-1" },
  },
  { name: "invalid unit", measurement: { ...measured, unit: "ounce" } },
  { name: "blank input", measurement: { ...measured, enteredValue: " " } },
  {
    name: "malformed input",
    measurement: { ...measured, enteredValue: "abc" },
  },
  {
    name: "input/value mismatch",
    measurement: { ...measured, enteredValue: "2" },
  },
  {
    name: "decimal input/value mismatch",
    measurement: { ...measured, enteredValue: "1.000000000000000001" },
  },
  {
    name: "zero denominator",
    measurement: { ...measured, value: { numerator: "1", denominator: "0" } },
  },
  {
    name: "negative denominator",
    measurement: { ...measured, value: { numerator: "1", denominator: "-1" } },
  },
  {
    name: "fractional numerator",
    measurement: { ...measured, value: { numerator: "1.5", denominator: "1" } },
  },
  {
    name: "malformed denominator",
    measurement: { ...measured, value: { numerator: "1", denominator: "abc" } },
  },
  {
    name: "numeric numerator",
    measurement: { ...measured, value: { numerator: 1, denominator: "1" } },
  },
  {
    name: "missing exact value",
    measurement: { ...measured, value: undefined },
  },
  {
    name: "missing input text",
    measurement: { ...measured, enteredValue: undefined },
  },
  { name: "numeric input text", measurement: { ...measured, enteredValue: 1 } },
  {
    name: "non-string precision metadata",
    measurement: { ...measured, scalePrecision: 2 },
  },
  { name: "null measurement", measurement: null },
  { name: "primitive measurement", measurement: "1" },
];

describe.each([
  {
    name: "shop inventory",
    validate: (itemWeights: ItemWeightMeasurements) =>
      checkUnchanged(shopItem(itemWeights), validateShopInventoryItem),
  },
  {
    name: "customer collateral",
    validate: (itemWeights: ItemWeightMeasurements) =>
      checkUnchanged(
        collateralItem(itemWeights),
        validateCustomerCollateralItem,
      ),
  },
])("$name physical measurements", ({ validate }) => {
  describe.each<MeasurementSlot>([
    "gross",
    "stone",
    "otherMaterial",
    "netOriginal",
  ])("%s", (slot) => {
    it.each(invalidMeasurements)(
      "rejects $name without modifying the record",
      ({ measurement }) => {
        expect(() => validate(replaceMeasurement(slot, measurement))).toThrow();
      },
    );
  });

  it("requires positive gross and accepts zero optional weights", () => {
    expect(() => validate({ gross: parseMeasuredWeight("0", "gram") })).toThrow(
      "invalid_gross_weight",
    );
    expect(() =>
      validate({
        ...weights,
        stone: parseMeasuredWeight("0", "gram"),
        otherMaterial: parseMeasuredWeight("0", "gram"),
        netGold: netGold("0"),
      }),
    ).not.toThrow();
  });

  it("accepts valid fractional, unreduced and large exact measurements without rewriting them", () => {
    const large = "9007199254740993.000000000000000001";
    expect(() =>
      validate({
        gross: parseMeasuredWeight(large, "gram", "precision-policy-pending"),
        stone: {
          value: { numerator: "2", denominator: "4" },
          unit: "gram",
          enteredValue: "0.5",
        },
        otherMaterial: parseMeasuredWeight("0.125", "gram"),
        netGold: netGold(large),
      }),
    ).not.toThrow();
    expect(() =>
      validate({
        ...weights,
        netGold: convertMeasuredWeight(
          parseMeasuredWeight("0.1", "gram"),
          "yway",
        ),
      }),
    ).not.toThrow();
  });

  it.each(["stone", "otherMaterial", "netGold"] as const)(
    "rejects %s exceeding gross in the same unit",
    (slot) => {
      expect(() =>
        validate({
          ...weights,
          [slot]:
            slot === "netGold"
              ? netGold("6")
              : parseMeasuredWeight("6", "gram"),
        }),
      ).toThrow("physical_component_exceeds_gross_weight");
    },
  );

  it("compares exact same-unit values beyond binary floating-point precision", () => {
    expect(() =>
      validate({
        gross: parseMeasuredWeight(
          "9007199254740993.000000000000000001",
          "gram",
        ),
        netGold: netGold("9007199254740993.000000000000000002"),
      }),
    ).toThrow("physical_component_exceeds_gross_weight");
  });

  it("checks a net original already sharing the gross unit even if its converted unit differs", () => {
    expect(() =>
      validate({
        ...weights,
        netGold: {
          ...netGold(),
          canonicalUnit: "yway",
          original: parseMeasuredWeight("6", "gram"),
        },
      }),
    ).toThrow("physical_component_exceeds_gross_weight");
  });

  it("does not infer conversions or impose a gross/net/component sum", () => {
    expect(() =>
      validate({
        ...weights,
        stone: parseMeasuredWeight("100", "pae"),
        otherMaterial: parseMeasuredWeight("100", "kyattha"),
        netGold: {
          exactValue: exactRational("100", "3"),
          canonicalUnit: "yway",
          conversionRuleVersion: "externally-supplied-test-only",
          original: parseMeasuredWeight("100", "pae"),
        },
      }),
    ).not.toThrow();
    expect(() =>
      validate({
        ...weights,
        stone: parseMeasuredWeight("2", "gram"),
        otherMaterial: parseMeasuredWeight("3", "gram"),
        netGold: netGold("4"),
      }),
    ).not.toThrow();
    expect(() => validate(weights)).not.toThrow();
  });

  it.each([
    {
      name: "invalid output unit",
      net: { ...netGold(), canonicalUnit: "ounce" },
    },
    {
      name: "blank conversion version",
      net: { ...netGold(), conversionRuleVersion: " " },
    },
    {
      name: "missing conversion version",
      net: { ...netGold(), conversionRuleVersion: undefined },
    },
    {
      name: "numeric conversion version",
      net: { ...netGold(), conversionRuleVersion: 1 },
    },
    {
      name: "negative converted value",
      net: { ...netGold(), exactValue: exactDecimal("-1") },
    },
    {
      name: "malformed converted fraction",
      net: { ...netGold(), exactValue: { numerator: "1", denominator: "0" } },
    },
    {
      name: "numeric converted numerator",
      net: { ...netGold(), exactValue: { numerator: 1, denominator: "1" } },
    },
    {
      name: "missing converted value",
      net: { ...netGold(), exactValue: undefined },
    },
    { name: "missing original", net: { ...netGold(), original: undefined } },
    { name: "null converted weight", net: null },
    {
      name: "invalid standard ID",
      net: {
        ...netGold(),
        weightStandard: { ...MY_GOLD_WEIGHT_STANDARD, id: " " },
      },
    },
    {
      name: "invalid standard fraction",
      net: {
        ...netGold(),
        weightStandard: {
          ...MY_GOLD_WEIGHT_STANDARD,
          gramsPerKyattha: { numerator: "1", denominator: "0" },
        },
      },
    },
    {
      name: "negative standard factor",
      net: {
        ...netGold(),
        weightStandard: {
          ...MY_GOLD_WEIGHT_STANDARD,
          gramsPerKyattha: exactDecimal("-1"),
        },
      },
    },
    {
      name: "invalid standard count",
      net: {
        ...netGold(),
        weightStandard: { ...MY_GOLD_WEIGHT_STANDARD, ywayPerPae: "0" },
      },
    },
    {
      name: "pricing-equivalent original",
      net: { ...netGold(), original: createShopProfitEquivalentWeight("1") },
    },
  ])("rejects $name", ({ net }) => {
    expect(() =>
      validate({
        ...weights,
        netGold: net,
      } as unknown as ItemWeightMeasurements),
    ).toThrow();
  });
});

it("rejects customer/shop ownership swaps", () => {
  expect(() =>
    validateShopInventoryItem({
      ...shopItem(weights),
      ownership: "customer",
    } as unknown as ShopInventoryItem),
  ).toThrow("invalid_shop_inventory_item");
  expect(() =>
    validateCustomerCollateralItem({
      ...collateralItem(weights),
      ownership: "shop",
    } as unknown as CustomerCollateralItem),
  ).toThrow("invalid_customer_collateral_item");
});
