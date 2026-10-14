import { afterEach, describe, expect, it, vi } from "vitest";
import { exactDecimal, exactRational } from "../common";
import { fixtureGrade, fixturePurposeRate } from "./purityRate.test-support";
import { createPurityPurposeRateMatrix } from "./rateMatrix";
import {
  checkShopRateDay,
  myanmarRateDate,
  type ShopRateQuote,
  type SyntheticShopRateConfirmation,
} from "./shopRateDay";

const atUtc = "2026-10-14T02:00:00Z";
const atOpening = "2026-10-14T00:30:00Z";
function evidence(
  quote: ShopRateQuote,
  confirmedAtUtc = atOpening,
): SyntheticShopRateConfirmation {
  return { quote, confirmedAtUtc, rateDate: myanmarRateDate(confirmedAtUtc) };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("Myanmar rate calendar from an explicit UTC instant", () => {
  it.each([
    ["2026-10-14T17:29:59.999999999Z", "2026-10-14"],
    ["2026-10-14T17:30:00Z", "2026-10-15"],
    ["2026-10-31T17:29:59.999Z", "2026-10-31"],
    ["2026-10-31T17:30:00Z", "2026-11-01"],
    ["2026-12-31T17:29:59.999Z", "2026-12-31"],
    ["2026-12-31T17:30:00Z", "2027-01-01"],
    ["2028-02-28T17:30:00Z", "2028-02-29"],
    ["2028-02-29T17:29:59.999Z", "2028-02-29"],
    ["2028-02-29T17:30:00Z", "2028-03-01"],
    ["2000-02-29T00:00:00Z", "2000-02-29"],
  ])("maps %s to %s", (instant, day) => {
    expect(myanmarRateDate(instant)).toBe(day);
  });

  it("has identical results under different real ambient timezones and clocks", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2040-01-01T00:00:00Z"));
    const defaults = new Set<string>();
    const quote = fixturePurposeRate("SHOP_SELL");
    const confirmation = evidence(quote);
    for (const zone of [
      "UTC",
      "America/Los_Angeles",
      "Asia/Tokyo",
      "Asia/Yangon",
    ]) {
      vi.stubEnv("TZ", zone);
      defaults.add(new Intl.DateTimeFormat().resolvedOptions().timeZone);
      expect(myanmarRateDate("2026-10-14T17:30:00Z")).toBe("2026-10-15");
      expect(checkShopRateDay(quote, confirmation, atUtc).rateDate).toBe(
        "2026-10-14",
      );
    }
    expect(defaults.size).toBe(4);
  });

  it.each([
    "",
    "2026-02-30T00:00:00Z",
    "2026-02-29T00:00:00Z",
    "2100-02-29T00:00:00Z",
    "2026-04-31T00:00:00Z",
    "2026-13-01T00:00:00Z",
    "2026-01-00T00:00:00Z",
    "2026-10-14T24:00:00Z",
    "2026-10-14T00:60:00Z",
    "2026-10-14T00:00:60Z",
    "2026-10-14",
    "2026-10-14T08:00:00+06:30",
    "2026-10-14T02:00:00Z\n",
  ])("rejects malformed/calendar-invalid UTC text %s", (input) => {
    expect(() => myanmarRateDate(input)).toThrow("invalid_shop_rate_instant");
  });
});

describe.each(["SHOP_BUY", "SHOP_SELL"] as const)(
  "%s daily confirmation condition",
  (purpose) => {
    const quote = fixturePurposeRate(purpose);

    it.each(["2026-10-14T00:30:00Z", "2026-10-14T01:30:00Z"])(
      "accepts explicit confirmation at opening %s (7 or 8 AM Myanmar)",
      (opening) => {
        const result = checkShopRateDay(quote, evidence(quote, opening), atUtc);
        expect(result).toMatchObject({
          scope: "date_and_quote_binding_only",
          timeZone: "Asia/Yangon",
          rateDate: "2026-10-14",
          quote: { rateType: purpose },
        });
      },
    );

    it("rejects missing evidence and does not promote prior-day confirmation at exact midnight", () => {
      expect(() => checkShopRateDay(quote, undefined, atUtc)).toThrow(
        "missing_shop_rate_confirmation",
      );
      const previous = evidence(quote);
      expect(
        checkShopRateDay(quote, previous, "2026-10-14T17:29:59.999999Z")
          .rateDate,
      ).toBe("2026-10-14");
      expect(() =>
        checkShopRateDay(quote, previous, "2026-10-14T17:30:00Z"),
      ).toThrow("shop_rate_confirmation_day_mismatch");
      const reconfirmed = evidence(quote, "2026-10-15T01:30:00Z");
      expect(
        checkShopRateDay(quote, reconfirmed, "2026-10-15T02:00:00Z").rateDate,
      ).toBe("2026-10-15");
      expect(previous.rateDate).toBe("2026-10-14");
      expect(reconfirmed.quote).toBe(quote);
    });

    it("rejects future evidence even within the same fractional second", () => {
      const confirmation = evidence(quote, "2026-10-14T02:00:00.123456789Z");
      expect(() =>
        checkShopRateDay(quote, confirmation, "2026-10-14T02:00:00.123456788Z"),
      ).toThrow("future_shop_rate_confirmation");
      expect(
        checkShopRateDay(quote, confirmation, confirmation.confirmedAtUtc)
          .rateDate,
      ).toBe("2026-10-14");
      expect(
        checkShopRateDay(
          quote,
          evidence(quote, "2026-10-14T02:00:00.1000Z"),
          "2026-10-14T02:00:00.1Z",
        ).rateDate,
      ).toBe("2026-10-14");
      expect(() =>
        checkShopRateDay(quote, evidence(quote, "2026-10-15T01:00:00Z"), atUtc),
      ).toThrow("future_shop_rate_confirmation");
    });

    it.each([
      "2026-10-13",
      "2026-10-15",
      "2026-02-30",
      "2026-10-14T00:00:00Z",
      "",
    ])("rejects inconsistent confirmation date %s", (rateDate) => {
      expect(() =>
        checkShopRateDay(quote, { ...evidence(quote), rateDate }, atUtc),
      ).toThrow("invalid_shop_rate_confirmation");
    });

    it.each([
      ["revision ID", { id: "another-rate" }],
      ["version", { version: "2" }],
      ["branch", { branchId: "branch-2" }],
      [
        "purpose",
        { rateType: purpose === "SHOP_BUY" ? "SHOP_SELL" : "SHOP_BUY" },
      ],
      ["purity", { purity: fixtureGrade("15-pae") }],
      [
        "purity definition version",
        { purity: { ...quote.purity, definitionVersion: "2" } },
      ],
      [
        "same-ID purity definition",
        {
          purity: {
            ...quote.purity,
            nominalPaeYway: { pae: "15", yway: "0" },
            nominalFraction: exactRational("15", "16"),
          },
        },
      ],
      ["amount with same identity", { mmkPerKyattha: exactDecimal("9000000") }],
      [
        "standard ID",
        { weightStandard: { ...quote.weightStandard, id: "other-standard" } },
      ],
      [
        "same-ID standard factors",
        {
          weightStandard: {
            ...quote.weightStandard,
            gramsPerKyattha: exactDecimal("32"),
          },
        },
      ],
      [
        "same-ID standard version",
        { weightStandard: { ...quote.weightStandard, version: "2" } },
      ],
      ["source metadata", { source: "different-source" }],
      ["effective timestamp", { effectiveAtUtc: "2026-10-01T00:00:00Z" }],
    ])("rejects changed %s in the confirmation's quote", (_name, changes) => {
      const altered = { ...quote, ...changes } as ShopRateQuote;
      expect(() => checkShopRateDay(quote, evidence(altered), atUtc)).toThrow(
        "shop_rate_confirmation_quote_mismatch",
      );
      expect(() => checkShopRateDay(altered, evidence(quote), atUtc)).toThrow(
        "shop_rate_confirmation_quote_mismatch",
      );
    });

    it("retains exact fractional/large amounts and returns deeply immutable independent copies", () => {
      const input = structuredClone({
        ...quote,
        mmkPerKyattha: exactRational("9007199254740993123456789", "7"),
      });
      const confirmation = { ...structuredClone(evidence(input)) };
      const before = structuredClone({ input, confirmation });
      const result = checkShopRateDay(input, confirmation, atUtc);
      expect({ input, confirmation }).toEqual(before);
      expect(Object.isFrozen(input)).toBe(false);
      expect(result.quote.mmkPerKyattha).toEqual(
        exactRational("9007199254740993123456789", "7"),
      );
      expect(result.quote).not.toBe(input);
      expect(result.confirmation).not.toBe(confirmation);
      expect(result.confirmation.quote).not.toBe(confirmation.quote);
      expect(result.confirmation.quote).not.toBe(result.quote);
      for (const item of [
        result,
        result.quote,
        result.quote.purity,
        result.quote.purity.names,
        result.quote.weightStandard,
        result.quote.mmkPerKyattha,
        result.confirmation,
        result.confirmation.quote.weightStandard.gramsPerKyattha,
      ])
        expect(Object.isFrozen(item)).toBe(true);
      input.mmkPerKyattha = exactDecimal("1");
      Object.assign(input.weightStandard.gramsPerKyattha, { numerator: "1" });
      confirmation.quote = { ...confirmation.quote, version: "changed" };
      expect(result).toMatchObject({
        quote: { mmkPerKyattha: before.input.mmkPerKyattha },
        confirmation: { quote: { version: "1" } },
      });
      expect(quote.version).toBe("1");
      expect(result.quote.weightStandard).toEqual(before.input.weightStandard);
    });

    it("compares normalized exact content, accepting equivalent unreduced fractions", () => {
      const original = { ...quote, mmkPerKyattha: exactRational("1", "3") };
      const equivalent = {
        ...original,
        mmkPerKyattha: { numerator: "2", denominator: "6" },
      };
      expect(
        checkShopRateDay(original, evidence(equivalent), atUtc).quote
          .mmkPerKyattha,
      ).toEqual(exactRational("1", "3"));
    });
  },
);

describe("runtime and scope boundaries", () => {
  const quote = fixturePurposeRate("SHOP_SELL");
  it("rejects REFERENCE in either quote position without defining its validity", () => {
    const reference = fixturePurposeRate(
      "REFERENCE",
    ) as unknown as ShopRateQuote;
    expect(() =>
      checkShopRateDay(reference, evidence(reference), atUtc),
    ).toThrow("invalid_shop_rate_quote");
    expect(() => checkShopRateDay(quote, evidence(reference), atUtc)).toThrow(
      "invalid_shop_rate_confirmation",
    );
  });

  it.each([
    null,
    undefined,
    1,
    1n,
    true,
    [atUtc],
    new String(atUtc),
    new Date(atUtc),
  ])("rejects runtime timestamp input #%# without coercion", (input) => {
    expect(() => myanmarRateDate(input as unknown as string)).toThrow(
      "invalid_shop_rate_instant",
    );
    expect(() =>
      checkShopRateDay(quote, evidence(quote), input as unknown as string),
    ).toThrow("invalid_shop_rate_instant");
    expect(() =>
      checkShopRateDay(
        quote,
        { ...evidence(quote), confirmedAtUtc: input as unknown as string },
        atUtc,
      ),
    ).toThrow("invalid_shop_rate_confirmation");
    expect(() =>
      checkShopRateDay(
        { ...quote, createdAtUtc: input as unknown as string },
        evidence(quote),
        atUtc,
      ),
    ).toThrow("invalid_shop_rate_quote");
  });

  it("never invokes malformed timestamp objects' conversion hooks or accessors", () => {
    const hook = vi.fn(() => atUtc);
    const getter = vi.fn(() => hook);
    for (const input of [
      { [Symbol.toPrimitive]: hook, toString: hook, valueOf: hook },
      Object.defineProperties(
        {},
        {
          [Symbol.toPrimitive]: { get: getter },
          toString: { get: getter },
          valueOf: { get: getter },
        },
      ),
    ]) {
      expect(() => myanmarRateDate(input as unknown as string)).toThrow(
        "invalid_shop_rate_instant",
      );
      expect(() =>
        checkShopRateDay(
          quote,
          { ...evidence(quote), confirmedAtUtc: input as unknown as string },
          atUtc,
        ),
      ).toThrow("invalid_shop_rate_confirmation");
      expect(() =>
        checkShopRateDay(
          { ...quote, effectiveAtUtc: input as unknown as string },
          evidence(quote),
          atUtc,
        ),
      ).toThrow("invalid_shop_rate_quote");
    }
    const accessor = { ...evidence(quote) };
    Object.defineProperty(accessor, "confirmedAtUtc", { get: getter });
    expect(() => checkShopRateDay(quote, accessor, atUtc)).toThrow(
      "invalid_shop_rate_confirmation",
    );
    expect(hook).not.toHaveBeenCalled();
    expect(getter).not.toHaveBeenCalled();
  });

  it.each([null, {}, [], "confirmation", { ...evidence(quote), rateDate: 1 }])(
    "rejects malformed confirmation #%#",
    (input) => {
      expect(() =>
        checkShopRateDay(
          quote,
          input as unknown as SyntheticShopRateConfirmation,
          atUtc,
        ),
      ).toThrow("invalid_shop_rate_confirmation");
    },
  );

  it.each([
    { mmkPerKyattha: { numerator: "1", denominator: "0" } },
    { unit: "gram" },
    { note: 1 },
    { purity: { ...quote.purity, createdAtUtc: "2026-02-30T00:00:00Z" } },
    { createdAtUtc: "2026-02-30T00:00:00Z" },
    {
      weightStandard: {
        ...quote.weightStandard,
        gramsPerKyattha: { numerator: "1", denominator: "0" },
      },
    },
  ])("rejects malformed quote #%#", (changes) => {
    expect(() =>
      checkShopRateDay(
        { ...quote, ...changes } as unknown as ShopRateQuote,
        evidence(quote),
        atUtc,
      ),
    ).toThrow("invalid_shop_rate_quote");
  });

  it("does not select the latest quote, waive confirmation, or implement an earlier-rate override", () => {
    const newer = {
      ...quote,
      version: "2",
      mmkPerKyattha: exactDecimal("9000000"),
    };
    const olderResult = checkShopRateDay(quote, evidence(quote), atUtc);
    expect(olderResult.scope).toBe("date_and_quote_binding_only");
    expect(() => createPurityPurposeRateMatrix([quote, newer])).toThrow(
      "duplicate_rate_matrix_entry",
    );
    const forged = { ...newer, earlierRateApproved: true, owner: true };
    expect(() => checkShopRateDay(forged, undefined, atUtc)).toThrow(
      "missing_shop_rate_confirmation",
    );
    expect(() => checkShopRateDay(forged, evidence(quote), atUtc)).toThrow(
      "shop_rate_confirmation_quote_mismatch",
    );
    // Effective-time applicability is separate; a date/binding pass is not current-rate status.
    const futureEffective = {
      ...quote,
      effectiveAtUtc: "2027-01-01T00:00:00Z",
    };
    expect(
      checkShopRateDay(futureEffective, evidence(futureEffective), atUtc).scope,
    ).toBe("date_and_quote_binding_only");
  });
});
