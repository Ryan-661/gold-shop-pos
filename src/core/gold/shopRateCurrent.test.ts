import { afterEach, describe, expect, it, vi } from "vitest";
import { exactDecimal, exactRational } from "../common";
import { calculateJewelryGoldBasedPrice } from "./jewelrySalePricing";
import {
  createPhysicalNetGoldWeight,
  createShopProfitEquivalentWeight,
  createWorkshopMakingEquivalentWeight,
} from "./jewelryWeight";
import { capturePurposeRateSnapshot } from "./purposeRate";
import { fixtureGrade, fixturePurposeRate } from "./purityRate.test-support";
import { createPurityPurposeRateMatrix } from "./rateMatrix";
import { resolveCurrentShopRate } from "./shopRateCurrent";
import { myanmarRateDate, type ShopRatePurpose } from "./shopRateDay";

const atUtc = "2026-10-14T02:00:00Z";
const publishedAtUtc = "2026-10-14T00:30:00Z";

function fixture(
  purpose: ShopRatePurpose = "SHOP_SELL",
  purityId = "15-pae",
  branchId = "branch-1",
  amount = "8000000",
) {
  const quote = {
    ...fixturePurposeRate(purpose, amount),
    purity: fixtureGrade(purityId),
    branchId,
  };
  return {
    selection: { branchId, purity: fixtureGrade(purityId), purpose },
    reference: {
      publicationId: "publication-1",
      quote: structuredClone(quote),
    },
    publication: {
      id: "publication-1",
      quote: structuredClone(quote),
      publishedAtUtc,
    },
    confirmation: {
      publicationId: "publication-1",
      quote: structuredClone(quote),
      confirmedAtUtc: publishedAtUtc,
      rateDate: myanmarRateDate(publishedAtUtc),
    },
    atUtc,
  };
}

type Fixture = ReturnType<typeof fixture>;
function run(input: Fixture) {
  return resolveCurrentShopRate(
    input.selection,
    input.reference,
    input.publication,
    input.confirmation,
    input.atUtc,
  );
}

// Deliberate runtime-corruption fixtures; no hooks are used to obtain data.
function changed(input: Fixture, path: string, replacement: unknown): Fixture {
  const copy = structuredClone(input);
  const parts = path.split(".");
  let target = copy as unknown as Record<string, unknown>;
  for (const key of parts.slice(0, -1))
    target = target[key] as Record<string, unknown>;
  target[parts.at(-1)!] = replacement;
  return copy;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe.each(["SHOP_BUY", "SHOP_SELL"] as const)(
  "%s supplied current-reference binding",
  (purpose) => {
    it.each([
      ["15-pae", "branch-1", "8000000"],
      ["16-pae", "branch-1", "9000000"],
      ["15-pae", "branch-2", "8500000"],
    ])(
      "resolves independent %s / %s at exactly %s",
      (purity, branch, amount) => {
        const result = run(fixture(purpose, purity, branch, amount));
        expect(result).toMatchObject({
          scope: "current_reference_and_day_binding_only",
          timeZone: "Asia/Yangon",
          rateDate: "2026-10-14",
          quote: {
            branchId: branch,
            rateType: purpose,
            purity: { id: purity },
            mmkPerKyattha: exactDecimal(amount),
          },
        });
        expect(result).not.toHaveProperty("official");
        expect(result).not.toHaveProperty("authorized");
        expect(result).not.toHaveProperty("postingEligible");
      },
    );

    it.each([
      ["selection.branchId", "branch-2"],
      ["selection.purpose", purpose === "SHOP_BUY" ? "SHOP_SELL" : "SHOP_BUY"],
      ["selection.purity", fixtureGrade("16-pae")],
      ["selection.purity.definitionVersion", "changed"],
      ["selection.purity.nominalPaeYway", { pae: "14", yway: "0" }],
    ])("rejects wrong/invalid requested slot %s", (path, replacement) => {
      expect(() => run(changed(fixture(purpose), path, replacement))).toThrow(
        path.endsWith("nominalPaeYway")
          ? "invalid_shop_rate_selection"
          : "shop_rate_requested_slot_mismatch",
      );
    });

    it("rejects same-ID requested purity with a different consistent definition", () => {
      const input = fixture(purpose);
      input.selection.purity = {
        ...input.selection.purity,
        nominalPaeYway: { pae: "14", yway: "0" },
        nominalFraction: exactRational("14", "16"),
      };
      expect(() => run(input)).toThrow("shop_rate_requested_slot_mismatch");
    });

    it("matches the matrix's purity identity/definition without making labels identity", () => {
      const input = fixture(purpose);
      input.selection.purity = {
        ...input.selection.purity,
        names: { en: "Renamed presentation", my: "အမည်" },
        nominalFraction: { numerator: "120", denominator: "128" },
      };
      expect(run(input).quote.purity.id).toBe("15-pae");
    });

    it.each(["reference", "publication", "confirmation"] as const)(
      "rejects altered content at %s despite identical IDs/amounts",
      (position) => {
        const input = fixture(purpose);
        const alterations: [string, unknown][] = [
          ["id", "different-quote"],
          ["version", "2"],
          ["branchId", "branch-2"],
          ["rateType", purpose === "SHOP_BUY" ? "SHOP_SELL" : "SHOP_BUY"],
          ["purity", fixtureGrade("16-pae")],
          ["purity.definitionVersion", "2"],
          ["purity.names.en", "Different captured name"],
          ["mmkPerKyattha", exactDecimal("8500000")],
          ["weightStandard.id", "different-standard"],
          ["weightStandard.version", "2"],
          ["weightStandard.gramsPerKyattha", exactDecimal("32")],
          ["weightStandard.paePerKyattha", "32"],
          ["weightStandard.ywayPerPae", "16"],
          ["weightStandard.paePerHalfPae", exactRational("1", "4")],
          ["createdAtUtc", "2026-10-01T00:00:00Z"],
          ["effectiveAtUtc", "2026-10-01T00:00:00Z"],
          ["source", "changed-source"],
          ["createdBy", "changed-creator"],
          ["approvedBy", "synthetic-owner"],
          ["note", "Changed revision note"],
        ];
        const error =
          position === "confirmation"
            ? "shop_rate_confirmation_quote_mismatch"
            : "shop_rate_publication_reference_mismatch";
        for (const [path, value] of alterations) {
          expect(
            () => run(changed(input, `${position}.quote.${path}`, value)),
            path,
          ).toThrow(error);
        }
      },
    );

    it.each([
      "reference.publicationId",
      "publication.id",
      "confirmation.publicationId",
    ])(
      "rejects another publication identity at %s even with the identical quote",
      (path) => {
        expect(() =>
          run(changed(fixture(purpose), path, "another-publication")),
        ).toThrow(
          path.startsWith("confirmation")
            ? "shop_rate_confirmation_publication_mismatch"
            : "shop_rate_publication_reference_mismatch",
        );
      },
    );

    it("does not reuse confirmation for a different publication of unchanged prices", () => {
      const input = fixture(purpose);
      input.reference.publicationId = "publication-2";
      input.publication.id = "publication-2";
      expect(() => run(input)).toThrow(
        "shop_rate_confirmation_publication_mismatch",
      );
    });

    it.each([
      [
        "2026-10-14T02:00:00.123456788Z",
        "2026-10-14T02:00:00.123456789Z",
        "2026-10-14T02:00:00.123456789Z",
      ],
      [
        "2026-10-14T02:00:00.123456789Z",
        "2026-10-14T02:00:00.123456789Z",
        "2026-10-14T02:00:00.123456789Z",
      ],
      [
        "2026-10-14T02:00:00.1Z",
        "2026-10-14T02:00:00.1000Z",
        "2026-10-14T02:00:00.100Z",
      ],
      [
        "2026-10-14T02:00:00Z",
        "2026-10-14T02:00:00.000000Z",
        "2026-10-14T02:00:00Z",
      ],
    ])(
      "allows publication/confirmation equality and exact ordering %s / %s / %s",
      (published, confirmed, evaluated) => {
        const input = fixture(purpose);
        input.publication.publishedAtUtc = published;
        input.confirmation.confirmedAtUtc = confirmed;
        input.atUtc = evaluated;
        expect(run(input).scope).toBe("current_reference_and_day_binding_only");
      },
    );

    it("rejects future publication, future confirmation and pre-publication confirmation with exact fractions", () => {
      const input = fixture(purpose);
      input.atUtc = "2026-10-14T02:00:00.123456789Z";
      expect(() =>
        run(
          changed(
            input,
            "publication.publishedAtUtc",
            "2026-10-14T02:00:00.123456790Z",
          ),
        ),
      ).toThrow("future_shop_rate_publication");
      expect(() =>
        run(
          changed(
            input,
            "confirmation.confirmedAtUtc",
            "2026-10-14T02:00:00.123456790Z",
          ),
        ),
      ).toThrow("future_shop_rate_confirmation");
      input.publication.publishedAtUtc = "2026-10-14T02:00:00.123456789Z";
      input.confirmation.confirmedAtUtc = "2026-10-14T02:00:00.123456788Z";
      expect(() => run(input)).toThrow(
        "shop_rate_confirmation_before_publication",
      );
    });

    it("expires yesterday's confirmation at Myanmar midnight and accepts later reconfirmation of the same publication", () => {
      const input = fixture(purpose);
      input.publication.publishedAtUtc = "2026-10-14T17:00:00Z";
      input.confirmation.confirmedAtUtc = input.publication.publishedAtUtc;
      input.atUtc = "2026-10-14T17:29:59.999999999Z";
      const yesterday = run(input);
      input.atUtc = "2026-10-14T17:30:00Z";
      expect(() => run(input)).toThrow("shop_rate_confirmation_day_mismatch");
      input.confirmation.confirmedAtUtc = input.atUtc;
      input.confirmation.rateDate = "2026-10-15";
      const today = run(input);
      expect(today.publication).toEqual(yesterday.publication);
      expect(today.rateDate).toBe("2026-10-15");
      expect(yesterday.confirmation.rateDate).toBe("2026-10-14");
      expect(() =>
        run(changed(input, "confirmation.rateDate", "2026-10-14")),
      ).toThrow("invalid_shop_rate_confirmation");
    });
  },
);

describe("runtime, immutable evidence and limited authority", () => {
  it.each([
    ["reference", "missing_shop_rate_current_reference"],
    ["publication", "missing_shop_rate_publication"],
    ["confirmation", "missing_shop_rate_confirmation"],
  ])("rejects missing %s without fallback", (field, error) => {
    expect(() => run(changed(fixture(), field, undefined))).toThrow(error);
  });

  it.each([null, undefined, 1, 1n, true, [], new String("text"), {}])(
    "rejects malformed runtime records #%#",
    (value) => {
      for (const field of [
        "selection",
        "reference",
        "publication",
        "confirmation",
      ]) {
        expect(() => run(changed(fixture(), field, value))).toThrow();
      }
    },
  );

  it.each(["", " ", 1, true, {}, ["publication-1"]])(
    "rejects malformed publication identities #%#",
    (value) => {
      for (const path of [
        "reference.publicationId",
        "publication.id",
        "confirmation.publicationId",
      ]) {
        expect(() => run(changed(fixture(), path, value))).toThrow();
      }
    },
  );

  it.each([
    null,
    undefined,
    1,
    1n,
    true,
    [],
    new String(atUtc),
    new Date(atUtc),
    "2026-02-30T00:00:00Z",
    "2026-10-14T24:00:00Z",
    "2026-10-14T02:00:00+00:00",
    `${atUtc}\n`,
  ])("rejects malformed/coercible timestamp #%#", (value) => {
    expect(() => run(changed(fixture(), "atUtc", value))).toThrow(
      "invalid_shop_rate_instant",
    );
    expect(() =>
      run(changed(fixture(), "publication.publishedAtUtc", value)),
    ).toThrow("invalid_shop_rate_publication");
    expect(() =>
      run(changed(fixture(), "confirmation.confirmedAtUtc", value)),
    ).toThrow("invalid_shop_rate_confirmation");
  });

  it.each([
    ["selection.purpose", "REFERENCE"],
    ["reference.quote.rateType", "REFERENCE"],
    ["publication.quote.rateType", "REFERENCE"],
    ["confirmation.quote.rateType", "REFERENCE"],
    ["selection.branchId", ""],
    ["selection.purity.createdAtUtc", "2026-02-30T00:00:00Z"],
    ["selection.purity.capturedAtUtc", "2026-02-30T00:00:00Z"],
    ["publication.quote.mmkPerKyattha", { numerator: "1", denominator: "0" }],
    [
      "publication.quote.weightStandard.gramsPerKyattha",
      { numerator: 1, denominator: "1" },
    ],
  ])("rejects invalid request/quote data at %s", (path, replacement) => {
    expect(() => run(changed(fixture(), path, replacement))).toThrow();
  });

  it("rejects inherited records and required fields without accessing getters", () => {
    const getter = vi.fn(() => "publication-1");
    for (const field of [
      "selection",
      "reference",
      "publication",
      "confirmation",
    ] as const) {
      const input = fixture();
      const prototype = Object.defineProperty({}, "publicationId", {
        get: getter,
      });
      Object.setPrototypeOf(input[field], prototype);
      expect(() => run(input)).toThrow();
    }
    const input = fixture();
    const saved = Object.getOwnPropertyDescriptor(
      Object.prototype,
      "publicationId",
    );
    try {
      Object.defineProperty(Object.prototype, "publicationId", {
        value: "publication-1",
        configurable: true,
      });
      expect(() =>
        run(changed(input, "reference", { quote: input.reference.quote })),
      ).toThrow("invalid_shop_rate_current_reference");
      expect(() =>
        run(
          changed(input, "confirmation", {
            quote: input.confirmation.quote,
            confirmedAtUtc: publishedAtUtc,
            rateDate: "2026-10-14",
          }),
        ),
      ).toThrow("invalid_shop_rate_confirmation");
    } finally {
      if (saved)
        Object.defineProperty(Object.prototype, "publicationId", saved);
      else Reflect.deleteProperty(Object.prototype, "publicationId");
    }
    expect(getter).not.toHaveBeenCalled();
  });

  it("never invokes ordinary accessor or coercion hooks", () => {
    const hook = vi.fn(() => atUtc);
    const getter = vi.fn(() => hook);
    const malformed = [
      { [Symbol.toPrimitive]: hook, toString: hook, valueOf: hook },
      Object.defineProperties(
        {},
        {
          [Symbol.toPrimitive]: { get: getter },
          toString: { get: getter },
          valueOf: { get: getter },
        },
      ),
    ];
    for (const value of malformed) {
      for (const path of [
        "atUtc",
        "publication.publishedAtUtc",
        "confirmation.confirmedAtUtc",
        "reference.publicationId",
        "selection.purity.createdAtUtc",
        "publication.quote.effectiveAtUtc",
      ]) {
        expect(() => run(changed(fixture(), path, value))).toThrow();
      }
    }
    for (const field of [
      "selection",
      "reference",
      "publication",
      "confirmation",
    ] as const) {
      const input = fixture();
      Object.defineProperty(
        input[field],
        field === "selection"
          ? "branchId"
          : field === "publication"
            ? "publishedAtUtc"
            : "publicationId",
        { get: getter },
      );
      expect(() => run(input)).toThrow();
    }
    const input = fixture();
    const rawQuote = structuredClone(input.publication.quote);
    Object.defineProperty(rawQuote.weightStandard, "gramsPerKyattha", {
      get: getter,
    });
    input.publication.quote = rawQuote;
    expect(() => run(input)).toThrow("invalid_shop_rate_publication");
    expect(hook).not.toHaveBeenCalled();
    expect(getter).not.toHaveBeenCalled();
  });

  it("accepts own data on null-prototype records and normalized unreduced exact amounts", () => {
    const input = fixture();
    for (const field of [
      "selection",
      "reference",
      "publication",
      "confirmation",
    ] as const)
      Object.setPrototypeOf(input[field], null);
    for (const field of ["reference", "publication", "confirmation"] as const)
      input[field].quote = {
        ...input[field].quote,
        mmkPerKyattha: { numerator: "2", denominator: "6" },
      };
    expect(run(input).quote.mmkPerKyattha).toEqual(exactRational("1", "3"));
  });

  it("returns deeply frozen independent evidence without freezing/mutating caller data", () => {
    let input = fixture();
    const amount = exactRational("900719925474099312345678901234567890", "7");
    for (const field of ["reference", "publication", "confirmation"])
      input = changed(input, `${field}.quote.mmkPerKyattha`, amount);
    input = structuredClone(input);
    const before = structuredClone(input);
    const result = run(input);
    expect(input).toEqual(before);
    expect(result.quote.mmkPerKyattha).toEqual(amount);
    for (const field of [
      "selection",
      "reference",
      "publication",
      "confirmation",
    ] as const) {
      expect(result[field]).not.toBe(input[field]);
      expect(Object.isFrozen(input[field])).toBe(false);
    }
    function frozen(value: unknown) {
      if (value !== null && typeof value === "object") {
        expect(Object.isFrozen(value)).toBe(true);
        for (const nested of Object.values(value)) frozen(nested);
      }
    }
    frozen(result);
    const captured = structuredClone(result);
    Object.assign(input.publication.quote.mmkPerKyattha, { numerator: "1" });
    Object.assign(input.reference.quote.weightStandard.gramsPerKyattha, {
      numerator: "1",
    });
    input.confirmation.publicationId = "changed";
    Object.assign(input.selection.purity.names, { en: "changed" });
    expect(result).toEqual(captured);
    expect(Reflect.set(result.publication, "id", "changed")).toBe(false);
  });

  it("does not select history, manufacture confirmation or certify supplied reference currentness", () => {
    const older = fixture();
    const newer = fixture("SHOP_SELL", "15-pae", "branch-1", "8500000");
    newer.reference.publicationId =
      newer.publication.id =
      newer.confirmation.publicationId =
        "publication-2";
    newer.publication.publishedAtUtc = newer.confirmation.confirmedAtUtc =
      "2026-10-14T01:30:00Z";
    expect(run(older).scope).toBe("current_reference_and_day_binding_only");
    expect(run(newer).quote.mmkPerKyattha).toEqual(exactDecimal("8500000"));
    expect(() => run({ ...newer, publication: older.publication })).toThrow(
      "shop_rate_publication_reference_mismatch",
    );
    expect(() => run(changed(newer, "confirmation", undefined))).toThrow(
      "missing_shop_rate_confirmation",
    );
    expect(() => run({ ...newer, confirmation: older.confirmation })).toThrow(
      "shop_rate_confirmation_publication_mismatch",
    );
  });

  it("does not reinterpret quote effective/created or outer snapshot capture timestamps as publication time", () => {
    const input = fixture();
    const quote = {
      ...input.reference.quote,
      effectiveAtUtc: "2027-01-01T00:00:00Z",
      createdAtUtc: "2026-11-01T00:00:00Z",
      capturedAtUtc: "2027-02-01T00:00:00Z",
    };
    input.reference.quote =
      input.publication.quote =
      input.confirmation.quote =
        quote;
    const result = run(input);
    expect(result.publication.publishedAtUtc).toBe(publishedAtUtc);
    expect(result.quote.effectiveAtUtc).toBe(quote.effectiveAtUtc);
    expect(result.quote.createdAtUtc).toBe(quote.createdAtUtc);
    expect(result.quote).not.toHaveProperty("capturedAtUtc");
    expect(() =>
      run(
        changed(input, "reference.quote.capturedAtUtc", "2026-02-30T00:00:00Z"),
      ),
    ).toThrow("invalid_shop_rate_current_reference");
  });

  it("depends only on explicit evaluation time, not ambient timezone/clock", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2040-01-01T00:00:00Z"));
    const input = fixture();
    vi.stubEnv("TZ", "America/Los_Angeles");
    const first = run(input);
    vi.stubEnv("TZ", "Asia/Tokyo");
    expect(run(input)).toEqual(first);
  });
});

describe("pure pricing regression using resolved synthetic SHOP_SELL quotes", () => {
  it.each([
    ["8000000", "937500"],
    ["8500000", "996093.75"],
  ])(
    "preserves exact %s rate => %s MMK and 11 physical / 15 equivalent Yway",
    (amount, expected) => {
      const selected = run(fixture("SHOP_SELL", "15-pae", "branch-1", amount));
      if (selected.quote.rateType !== "SHOP_SELL")
        throw new Error("invalid_test_purpose");
      const snapshot = capturePurposeRateSnapshot(
        { ...selected.quote, rateType: selected.quote.rateType },
        atUtc,
      );
      const calculated = calculateJewelryGoldBasedPrice({
        branchId: "branch-1",
        itemPurity: fixtureGrade("15-pae"),
        rateMatrix: createPurityPurposeRateMatrix([snapshot]),
        itemWeights: {
          itemId: "synthetic-ring",
          physicalNetGoldWeight: createPhysicalNetGoldWeight("11"),
          workshopMakingEquivalentWeight:
            createWorkshopMakingEquivalentWeight("3"),
          shopProfitEquivalentWeight: createShopProfitEquivalentWeight("1"),
        },
      });
      expect(calculated.goldBasedPriceMmk).toEqual(exactDecimal(expected));
      expect(calculated.itemWeights.physicalNetGoldWeight.yway).toEqual(
        exactDecimal("11"),
      );
      expect(calculated.itemWeights.sellingEquivalentWeight.yway).toEqual(
        exactDecimal("15"),
      );
      expect(calculated.kind).toBe("calculation_preview");
    },
  );
});
