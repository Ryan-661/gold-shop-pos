import { describe, expect, it } from "vitest";
import { exactDecimal, exactRational } from "../common";
import {
  capturePurposeRateSnapshot,
  type GoldRatePurpose,
} from "./purposeRate";
import {
  fixtureGrade,
  fixturePurposeRate,
  fixtureTime,
} from "./purityRate.test-support";
import {
  createPurityPurposeRateMatrix,
  selectPurityPurposeRate,
} from "./rateMatrix";

function quote(
  purityId: "15-pae" | "16-pae",
  purpose: GoldRatePurpose,
  amount: string,
  branchId = "branch-1",
) {
  return capturePurposeRateSnapshot(
    {
      ...fixturePurposeRate(purpose, amount),
      id: `${branchId}-${purityId}-${purpose}`,
      branchId,
      purity: fixtureGrade(purityId),
    },
    fixtureTime,
  );
}

describe("purity and purpose rate matrix", () => {
  it("keeps 15-Pae and 16-Pae quotes independent for all three purposes", () => {
    const amounts = [
      ["15-pae", "REFERENCE", "7723456"],
      ["15-pae", "SHOP_SELL", "7900123"],
      ["15-pae", "SHOP_BUY", "7456789"],
      ["16-pae", "REFERENCE", "8000000"],
      ["16-pae", "SHOP_SELL", "8100000"],
      ["16-pae", "SHOP_BUY", "7700000"],
    ] as const;
    const matrix = createPurityPurposeRateMatrix(
      amounts.map(([purity, purpose, amount]) =>
        quote(purity, purpose, amount),
      ),
    );
    for (const [purity, purpose, amount] of amounts) {
      const selected = selectPurityPurposeRate(matrix, {
        branchId: "branch-1",
        purity: fixtureGrade(purity),
        purpose,
      });
      expect(selected.rateType).toBe(purpose);
      expect(selected.purity.id).toBe(purity);
      expect(selected.mmkPerKyattha).toEqual(exactDecimal(amount));
    }
    expect(
      selectPurityPurposeRate(matrix, {
        branchId: "branch-1",
        purity: fixtureGrade("15-pae"),
        purpose: "SHOP_SELL",
      }).mmkPerKyattha,
    ).not.toEqual(exactDecimal("7593750")); // 15/16 of the fictional 16-Pae SHOP_SELL quote.
  });

  it("rejects a missing purity, purpose or branch instead of deriving a rate", () => {
    const matrix = createPurityPurposeRateMatrix([
      quote("16-pae", "SHOP_SELL", "8100000"),
      quote("15-pae", "SHOP_BUY", "7456789"),
    ]);
    for (const selection of [
      {
        branchId: "branch-1",
        purity: fixtureGrade("15-pae"),
        purpose: "SHOP_SELL" as const,
      },
      {
        branchId: "branch-1",
        purity: fixtureGrade("15-pae"),
        purpose: "REFERENCE" as const,
      },
      {
        branchId: "branch-2",
        purity: fixtureGrade("16-pae"),
        purpose: "SHOP_SELL" as const,
      },
    ]) {
      expect(() => selectPurityPurposeRate(matrix, selection)).toThrow(
        "rate_matrix_entry_unavailable",
      );
    }
    expect(() =>
      selectPurityPurposeRate(matrix, {
        branchId: "",
        purity: fixtureGrade("16-pae"),
        purpose: "SHOP_SELL",
      }),
    ).toThrow("invalid_rate_matrix_selection");
  });

  it("rejects ambiguous quotes and purity definitions that change without a version", () => {
    const first = quote("15-pae", "SHOP_SELL", "7900123");
    expect(() =>
      createPurityPurposeRateMatrix([
        first,
        { ...first, id: "another-id", mmkPerKyattha: exactDecimal("7999999") },
      ]),
    ).toThrow("duplicate_rate_matrix_entry");
    const matrix = createPurityPurposeRateMatrix([first]);
    expect(() =>
      selectPurityPurposeRate(matrix, {
        branchId: "branch-1",
        purity: { ...fixtureGrade("15-pae"), definitionVersion: "2" },
        purpose: "SHOP_SELL",
      }),
    ).toThrow("rate_matrix_entry_unavailable");
    expect(() =>
      selectPurityPurposeRate(matrix, {
        branchId: "branch-1",
        purity: {
          ...fixtureGrade("15-pae"),
          nominalPaeYway: { pae: "16", yway: "0" },
          nominalFraction: exactRational("1", "1"),
        },
        purpose: "SHOP_SELL",
      }),
    ).toThrow("rate_purity_definition_mismatch");
  });

  it("copies and freezes rate snapshots independently of mutable inputs", () => {
    const original = quote("15-pae", "SHOP_SELL", "7900123");
    const current = {
      ...original,
      mmkPerKyattha: { numerator: "7900123", denominator: "1" },
      purity: { ...original.purity, names: { ...original.purity.names } },
    };
    const matrix = createPurityPurposeRateMatrix([current]);
    current.mmkPerKyattha.numerator = "9999999";
    current.purity.names.en = "Changed";
    current.version = "2";
    const saved = selectPurityPurposeRate(matrix, {
      branchId: "branch-1",
      purity: fixtureGrade("15-pae"),
      purpose: "SHOP_SELL",
    });
    expect(saved.mmkPerKyattha).toEqual(exactDecimal("7900123"));
    expect(saved.version).toBe("1");
    expect(saved.purity.names.en).not.toBe("Changed");
    expect(saved.capturedAtUtc).toBe(fixtureTime);
    for (const value of [
      matrix,
      matrix.rates,
      saved,
      saved.purity,
      saved.mmkPerKyattha,
    ]) {
      expect(Object.isFrozen(value)).toBe(true);
    }
  });
});
