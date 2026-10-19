import { describe, expect, it, vi } from "vitest";
import {
  captureInventoryDraft,
  captureInventoryRegistration,
  createInventoryRegistration,
  inventoryPageTotals,
  normalizeInventoryDraft,
  requireInventoryNetGoldGrams,
  type ManualInventoryMeasurement,
} from "./inventoryRegistration";
import { fixtureInventoryDraft } from "./inventoryRegistration.test-support";
import { exactDecimal } from "../common";
import { MY_GOLD_WEIGHT_STANDARD } from "./weightStandard";
import { convertWeightValue } from "./weightConversion";

const metadata = {
  id: "00000000-0000-4000-8000-000000000001",
  actorId: "synthetic-owner",
  branchId: "synthetic-branch",
  deviceId: "synthetic-device",
  atUtc: "2026-10-19T01:00:00Z",
};
const gram = (enteredText: string): ManualInventoryMeasurement => ({
  unit: "gram",
  enteredText,
});
const traditional = (
  yway = "3",
  pae = "1",
  kyattha = "0",
): ManualInventoryMeasurement => ({
  unit: "traditional",
  components: { kyattha, pae, yway },
});
describe("inventory registration exact evidence", () => {
  it.each([
    ["gross", "kyattha", "1.5"],
    ["stone", "pae", "-1"],
    ["netGold", "yway", "11.05"],
    ["netGold", "kyattha", ""],
    ["netGold", "pae", ""],
    ["netGold", "yway", ""],
  ] as const)(
    "identifies the invalid %s %s component without changing its reading",
    (field, component, value) => {
      const source = {
        unit: "traditional" as const,
        components: { kyattha: "0", pae: "0", yway: "1", [component]: value },
      };
      const draft = fixtureInventoryDraft({
        measurements: {
          gross: null,
          stone: null,
          netGold: null,
          [field]: source,
        },
      });
      const original = structuredClone(draft);
      expect(() => normalizeInventoryDraft(draft)).toThrowError(
        expect.objectContaining({
          message: "invalid_inventory_input",
          field,
          component,
        }),
      );
      expect(draft).toEqual(original);
    },
  );
  it("reports the first invalid traditional component and retains measurement-level relationship errors", () => {
    const bad = fixtureInventoryDraft({
      measurements: {
        gross: null,
        stone: null,
        netGold: traditional("11.05", "1.5", "1.5"),
      },
    });
    expect(() => normalizeInventoryDraft(bad)).toThrowError(
      expect.objectContaining({ field: "netGold", component: "kyattha" }),
    );
    for (const [gross, stone, netGold, field] of [
      ["0", null, null, "gross"],
      ["5", "2", "4", "measurements"],
    ] as const) {
      expect(() =>
        normalizeInventoryDraft(
          fixtureInventoryDraft({
            measurements: {
              gross: gram(gross),
              stone: stone === null ? null : gram(stone),
              netGold: netGold === null ? null : gram(netGold),
            },
          }),
        ),
      ).toThrowError(expect.objectContaining({ field, component: undefined }));
    }
  });
  it.each(["EXISTING_STOCK", "NEW_INTAKE"] as const)(
    "preserves %s without implying purchase, delivery or payment",
    (source) => {
      const item = createInventoryRegistration(
        fixtureInventoryDraft({ source }),
        metadata,
      );
      expect(item.draft.source).toBe(source);
      expect(item.measurements).toEqual({
        gross: null,
        stone: null,
        netGold: null,
      });
      expect(item.workshopCostMmk).toBeNull();
      expect(item.draft.supplierNote).toBeNull();
      expect(item.state).toBe("registered");
      expect(item.lookupCode).toBe(`ITEM-${metadata.id.toUpperCase()}`);
      expect(
        captureInventoryRegistration(JSON.parse(JSON.stringify(item))),
      ).toEqual(item);
    },
  );
  it("accepts gross-only stone-set, net-only and unequal known gross/net/stone", () => {
    for (const measurements of [
      { gross: gram("5"), stone: null, netGold: null },
      { gross: null, stone: null, netGold: gram("1.403") },
      { gross: gram("5"), stone: gram("1"), netGold: gram("3") },
    ]) {
      const draft = fixtureInventoryDraft({ measurements });
      const before = structuredClone(draft);
      const item = captureInventoryRegistration(
        createInventoryRegistration(draft, metadata),
      );
      expect(item.draft.measurements).toEqual(measurements);
      expect(draft).toEqual(before);
    }
  });
  it.each([
    { gross: gram("0"), stone: null, netGold: null },
    { gross: null, stone: gram("-1"), netGold: null },
    { gross: null, stone: null, netGold: gram("-1") },
    { gross: gram("5"), stone: null, netGold: gram("6") },
    { gross: gram("1"), stone: traditional("1", "0"), netGold: gram("0.9") },
  ])(
    "rejects impossible known measurements on one exact captured basis",
    (measurements) => {
      expect(() =>
        normalizeInventoryDraft(fixtureInventoryDraft({ measurements })),
      ).toThrow("invalid_inventory_input");
    },
  );
  it("retains original Unicode/components and exact converted grams", () => {
    const input = fixtureInventoryDraft({
      measurements: {
        gross: null,
        stone: null,
        netGold: traditional(" ၃.၁ ", "၁", "၀"),
      },
    });
    const item = captureInventoryRegistration(
      createInventoryRegistration(input, metadata),
    );
    expect(item.draft.measurements).toEqual(input.measurements);
    expect(item.measurements.netGold!.source).toEqual(
      input.measurements.netGold,
    );
    expect(requireInventoryNetGoldGrams(item)).toEqual(
      convertWeightValue(
        exactDecimal("11.1"),
        "yway",
        "gram",
        MY_GOLD_WEIGHT_STANDARD,
      ),
    );
    expect(item.measurements.netGold!.conversion.weightStandard).toEqual(
      item.weightStandard,
    );
  });
  it.each([
    ["1.403", "1.4031", "gram"],
    ["၁.၄၀၃", "၁.၄၀၃၁", "gram"],
    ["၁.4၀၃", "1.၄၀၃၁", "gram"],
    ["11.1", "11.05", "traditional"],
    ["၁၁.၁", "၁၁.၀၅", "traditional"],
  ])(
    "validates manual precision without rounding %s",
    (accepted, rejected, unit) => {
      const draft = (value: string) =>
        fixtureInventoryDraft({
          measurements: {
            gross: null,
            stone: null,
            netGold: unit === "gram" ? gram(value) : traditional(value, "0"),
          },
        });
      expect(
        normalizeInventoryDraft(draft(accepted)).draft.measurements.netGold,
      ).toEqual(draft(accepted).measurements.netGold);
      expect(() => normalizeInventoryDraft(draft(rejected))).toThrow(
        "invalid_inventory_input",
      );
    },
  );
  it("keeps unknown and known-zero costs/equivalents/measurements separate", () => {
    const item = createInventoryRegistration(
      fixtureInventoryDraft({
        workshopCostMmk: "၀",
        makingYway: "0",
        profitYway: "၀.၀",
        measurements: {
          gross: gram("1"),
          stone: gram("၀"),
          netGold: gram("0"),
        },
      }),
      metadata,
    );
    for (const value of [
      item.workshopCostMmk,
      item.makingEquivalentYway,
      item.profitEquivalentYway,
      item.measurements.stone!.conversion.exactValue,
      item.measurements.netGold!.conversion.exactValue,
    ])
      expect(value).toEqual(exactDecimal("0"));
    expect(
      captureInventoryRegistration(JSON.parse(JSON.stringify(item))),
    ).toEqual(item);
    expect(
      normalizeInventoryDraft(fixtureInventoryDraft()).workshopCostMmk,
    ).toBeNull();
  });
  it.each([
    ["makingYway", "3.25", "3.251"],
    ["makingYway", "၃.၂5", "၃.၂၅၁"],
    ["profitYway", "1.2", "1.25"],
    ["profitYway", "၁.2", "၁.၂၅"],
  ])(
    "enforces %s independently of physical stock",
    (field, accepted, rejected) => {
      expect(() =>
        normalizeInventoryDraft(fixtureInventoryDraft({ [field]: accepted })),
      ).not.toThrow();
      expect(() =>
        normalizeInventoryDraft(fixtureInventoryDraft({ [field]: rejected })),
      ).toThrow("invalid_inventory_input");
    },
  );
  it("preserves large exact strings and historical conversion factors after JSON round trips", () => {
    const draft = fixtureInventoryDraft({
      measurements: {
        gross: null,
        stone: null,
        netGold: gram("9007199254740993.001"),
      },
    });
    const large = captureInventoryRegistration(
      JSON.parse(JSON.stringify(createInventoryRegistration(draft, metadata))),
    );
    expect(requireInventoryNetGoldGrams(large)).toEqual(
      exactDecimal("9007199254740993.001"),
    );
    const standard = {
      ...MY_GOLD_WEIGHT_STANDARD,
      id: "synthetic-historical-16g",
      gramsPerKyattha: exactDecimal("16"),
    };
    const source = fixtureInventoryDraft({
      measurements: { gross: null, stone: null, netGold: traditional() },
    });
    const historical = {
      ...createInventoryRegistration(source, metadata),
      ...normalizeInventoryDraft(source, standard),
    };
    expect(
      requireInventoryNetGoldGrams(captureInventoryRegistration(historical)),
    ).toEqual(exactDecimal("1.375"));
    expect(requireInventoryNetGoldGrams(historical)).not.toEqual(
      requireInventoryNetGoldGrams(
        createInventoryRegistration(source, metadata),
      ),
    );
  });
  it("rejects altered conversions, original values, customer ownership and pricing-equivalent inputs", () => {
    const item = createInventoryRegistration(
      fixtureInventoryDraft({
        measurements: { gross: gram("5"), stone: null, netGold: gram("1") },
      }),
      metadata,
    );
    const wrong = structuredClone(item);
    Object.assign(wrong.measurements.netGold!.conversion, {
      exactValue: exactDecimal("2"),
    });
    expect(() => captureInventoryRegistration(wrong)).toThrow();
    expect(() =>
      captureInventoryRegistration({ ...item, ownership: "customer" }),
    ).toThrow();
    expect(() =>
      normalizeInventoryDraft(
        fixtureInventoryDraft({
          measurements: {
            gross: {
              ...gram("5"),
              role: "selling_equivalent",
            } as unknown as ManualInventoryMeasurement,
            stone: null,
            netGold: null,
          },
        }),
      ),
    ).toThrow();
    const changedOriginal = structuredClone(item);
    Object.assign(changedOriginal.measurements.netGold!.conversion.original, {
      enteredValue: "2",
    });
    expect(() => captureInventoryRegistration(changedOriginal)).toThrow();
  });
  it("rejects accessors, inherited fields, coercible values and excessive resources without hooks", () => {
    const getter = vi.fn(() => "not called");
    const raw = fixtureInventoryDraft();
    Object.defineProperty(raw, "title", { get: getter });
    expect(() => captureInventoryDraft(raw)).toThrow();
    expect(() =>
      captureInventoryDraft(Object.create(fixtureInventoryDraft())),
    ).toThrow();
    expect(() =>
      normalizeInventoryDraft(
        fixtureInventoryDraft({
          workshopCostMmk: { toString: getter } as unknown as string,
        }),
      ),
    ).toThrow();
    expect(() =>
      normalizeInventoryDraft(
        fixtureInventoryDraft({ makingYway: "1".repeat(65) }),
      ),
    ).toThrow();
    expect(() =>
      captureInventoryDraft({ ...fixtureInventoryDraft(), owner: true }),
    ).toThrow();
    expect(getter).not.toHaveBeenCalled();
  });
  it("never falls back from absent net to gross and labels page totals incomplete", () => {
    const unknown = createInventoryRegistration(
      fixtureInventoryDraft({
        measurements: { gross: gram("5"), stone: null, netGold: null },
      }),
      metadata,
    );
    const known = createInventoryRegistration(
      fixtureInventoryDraft({
        measurements: { gross: null, stone: null, netGold: gram("1.403") },
      }),
      metadata,
    );
    expect(() => requireInventoryNetGoldGrams(unknown)).toThrow(
      "inventory_net_gold_unknown",
    );
    expect(inventoryPageTotals([unknown, known])).toEqual({
      knownNetGoldGrams: exactDecimal("1.403"),
      missingNetGold: 1,
      itemCount: 2,
    });
    expect(
      Object.isFrozen(known.measurements.netGold!.conversion.weightStandard),
    ).toBe(true);
    expect(Object.isFrozen(known.draft.measurements.netGold)).toBe(true);
  });
});
