import { describe, expect, expectTypeOf, it } from "vitest";
import { exactDecimal, exactRational } from "../common";
import {
  capturePurposeRateSnapshot,
  createPurposeGoldRate,
  type GoldRatePurpose,
  type ReferenceRateSnapshot,
  type ShopBuyRateSnapshot,
  type ShopSellRateSnapshot,
} from "./purposeRate";
import {
  fixtureGrade,
  fixturePurposeRate,
  fixtureTime,
} from "./purityRate.test-support";

describe("purpose-specific rate snapshots", () => {
  it("keeps reference, shop sell and shop buy as distinct types and independently quoted amounts", () => {
    const reference = fixturePurposeRate("REFERENCE", "8000000");
    const sell = fixturePurposeRate("SHOP_SELL", "8100000");
    const buy = fixturePurposeRate("SHOP_BUY", "7700000");
    expect([reference.rateType, sell.rateType, buy.rateType]).toEqual([
      "REFERENCE",
      "SHOP_SELL",
      "SHOP_BUY",
    ]);
    expect([
      reference.mmkPerKyattha,
      sell.mmkPerKyattha,
      buy.mmkPerKyattha,
    ]).toEqual([
      exactDecimal("8000000"),
      exactDecimal("8100000"),
      exactDecimal("7700000"),
    ]);
    expectTypeOf(reference).toEqualTypeOf<ReferenceRateSnapshot>();
    expectTypeOf(sell).toEqualTypeOf<ShopSellRateSnapshot>();
    expectTypeOf(buy).toEqualTypeOf<ShopBuyRateSnapshot>();
    expectTypeOf<ShopSellRateSnapshot>().not.toExtend<ReferenceRateSnapshot>();
    expectTypeOf<ShopBuyRateSnapshot>().not.toExtend<ReferenceRateSnapshot>();
    expectTypeOf<ShopBuyRateSnapshot>().not.toExtend<ShopSellRateSnapshot>();
  });

  it("preserves metadata and deeply isolates history from current input edits", () => {
    const current = {
      ...fixturePurposeRate("REFERENCE"),
      mmkPerKyattha: { numerator: "8000000", denominator: "1" },
      purity: { ...fixtureGrade(), names: { ...fixtureGrade().names } },
      weightStandard: {
        ...fixturePurposeRate("REFERENCE").weightStandard,
        gramsPerKyattha: { numerator: "653173", denominator: "40000" },
      },
      note: "test quote",
      approvedBy: "manager-1",
    };
    const old = capturePurposeRateSnapshot(current, fixtureTime);
    current.mmkPerKyattha.numerator = "9000000";
    current.version = "2";
    current.purity.names.en = "Changed name";
    current.weightStandard.gramsPerKyattha.numerator = "1";
    current.source = "Changed source";
    expect(old).toMatchObject({
      id: "rate-REFERENCE",
      rateType: "REFERENCE",
      version: "1",
      unit: "kyattha",
      mmkPerKyattha: exactDecimal("8000000"),
      branchId: "branch-1",
      source: "fictional-test-rate",
      createdBy: "staff-1",
      approvedBy: "manager-1",
      note: "test quote",
      effectiveAtUtc: fixtureTime,
      createdAtUtc: fixtureTime,
      capturedAtUtc: fixtureTime,
      weightStandard: {
        id: "MY-GOLD-16.329325-V1",
        version: "1",
        gramsPerKyattha: exactDecimal("16.329325"),
      },
    });
    expect(old.purity.names.en).not.toBe("Changed name");
    for (const value of [
      old,
      old.purity,
      old.purity.names,
      old.purity.nominalPaeYway,
      old.purity.nominalFraction,
      old.weightStandard,
      old.weightStandard.gramsPerKyattha,
      old.weightStandard.paePerHalfPae,
      old.mmkPerKyattha,
    ]) {
      expect(Object.isFrozen(value)).toBe(true);
    }
    expect(Reflect.set(old.mmkPerKyattha, "numerator", "1")).toBe(false);
  });

  it("accepts an explicit lower-purity sell quote without deriving from 16 Pae", () => {
    const rate = createPurposeGoldRate({
      ...fixturePurposeRate("SHOP_SELL", "7900123"),
      purity: fixtureGrade("15-pae"),
    });
    expect(rate.purity.nominalFraction).toEqual(exactRational("15", "16"));
    expect(rate.mmkPerKyattha).toEqual(exactDecimal("7900123"));
  });

  it("retains fractional MMK quotes without rounding", () => {
    const rate = createPurposeGoldRate({
      ...fixturePurposeRate("REFERENCE"),
      mmkPerKyattha: exactRational("1000000", "3"),
    });
    expect(rate.mmkPerKyattha).toEqual(exactRational("1000000", "3"));
  });

  it.each(["0", "-1"])("rejects a non-positive rate %s", (value) => {
    expect(() => fixturePurposeRate("REFERENCE", value)).toThrow(
      "invalid_rate_amount",
    );
  });

  it("rejects invalid purpose, basis, exact amount, metadata and snapshot time", () => {
    const rate = fixturePurposeRate("REFERENCE");
    expect(() =>
      createPurposeGoldRate({ ...rate, rateType: "OTHER" as GoldRatePurpose }),
    ).toThrow("invalid_purpose_gold_rate");
    expect(() =>
      createPurposeGoldRate({ ...rate, unit: "gram" as "kyattha" }),
    ).toThrow("invalid_purpose_gold_rate");
    expect(() => createPurposeGoldRate({ ...rate, version: "" })).toThrow(
      "invalid_purpose_gold_rate",
    );
    expect(() => createPurposeGoldRate({ ...rate, branchId: "" })).toThrow(
      "invalid_rate_quote",
    );
    expect(() =>
      createPurposeGoldRate({ ...rate, effectiveAtUtc: "not-a-date" }),
    ).toThrow("invalid_rate_quote");
    expect(() =>
      createPurposeGoldRate({
        ...rate,
        mmkPerKyattha: { numerator: 1 as unknown as string, denominator: "1" },
      }),
    ).toThrow();
    expect(() => capturePurposeRateSnapshot(rate, "not-a-date")).toThrow(
      "invalid_rate_snapshot_time",
    );
  });
});
