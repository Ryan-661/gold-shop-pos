import { describe, expect, it, vi } from "vitest";
import { exactDecimal } from "../common";
import {
  addMmk,
  compareMmk,
  formatMmk,
  mmkDecimal,
  mmkFromDecimal,
  mmkToDecimal,
  multiplyMmkByRational,
  signedDifferenceMmk,
  signedMmkToDecimal,
} from "./money";

describe("integer MMK handling", () => {
  it("keeps large totals exact beyond JavaScript safe integers", () => {
    const total = addMmk(
      mmkFromDecimal("9007199254740993"),
      mmkFromDecimal("9007199254740993"),
    );
    expect(mmkToDecimal(total)).toBe("18014398509481986");
  });

  it("represents an exchange payout as a signed exact difference", () => {
    const settlement = signedDifferenceMmk(
      mmkFromDecimal("120000"),
      mmkFromDecimal("130001"),
    );
    expect(signedMmkToDecimal(settlement)).toBe("-10001");
    expect(formatMmk(settlement)).toBe("-10,001");
  });

  it("compares and formats exact MMK amounts", () => {
    expect(compareMmk(mmkFromDecimal("1"), mmkFromDecimal("1000"))).toBe(-1);
    expect(compareMmk(mmkFromDecimal("1000"), mmkFromDecimal("1000"))).toBe(0);
    expect(formatMmk(mmkFromDecimal("10000000"))).toBe("10,000,000");
  });

  it("keeps fractional multiplication exact until a rounding rule is approved", () => {
    expect(
      multiplyMmkByRational(mmkFromDecimal("1"), exactDecimal("0.3")),
    ).toEqual({
      numerator: "3",
      denominator: "10",
    });
  });

  it.each(["1.5", "-1", "1e3", "01", " 1", ""])(
    "rejects invalid MMK input %s",
    (value) => {
      expect(() => mmkFromDecimal(value)).toThrow("invalid_mmk_decimal");
      expect(() => mmkDecimal(value)).toThrow("invalid_mmk_decimal");
    },
  );

  it.each([
    ["safe number", 1],
    ["zero number", 0],
    ["negative number", -1],
    ["fractional number", 1.25],
    ["already-rounded unsafe number", Number("9007199254740993")],
    ["NaN", NaN],
    ["positive infinity", Infinity],
    ["negative infinity", -Infinity],
    ["bigint", 1n],
    ["large bigint", 9007199254740993n],
    ["boxed string", new String("1")],
    ["boxed number", new Number(1)],
    ["boxed boolean", new Boolean(true)],
    ["boxed bigint", Object(1n)],
    ["array", ["1"]],
    ["empty array", []],
    ["plain object", {}],
    ["null", null],
    ["undefined", undefined],
    ["boolean", true],
    ["false boolean", false],
    ["symbol", Symbol("1")],
  ] satisfies readonly (readonly [string, unknown])[])(
    "rejects a runtime %s in both MMK string constructors",
    (_label, value) => {
      expect(() => mmkFromDecimal(value as string)).toThrow(
        "invalid_mmk_decimal",
      );
      expect(() => mmkDecimal(value as string)).toThrow("invalid_mmk_decimal");
    },
  );

  it("rejects coercible objects without invoking conversion hooks or getters", () => {
    const hook = vi.fn(() => "1");
    const getter = vi.fn(() => hook);
    const objects: readonly unknown[] = [
      { [Symbol.toPrimitive]: hook, toString: hook, valueOf: hook },
      { toString: hook, valueOf: hook },
      Object.defineProperties(
        {},
        {
          [Symbol.toPrimitive]: { get: getter },
          toString: { get: getter },
          valueOf: { get: getter },
        },
      ),
    ];
    for (const value of objects) {
      expect(() => mmkFromDecimal(value as string)).toThrow(
        "invalid_mmk_decimal",
      );
      expect(() => mmkDecimal(value as string)).toThrow("invalid_mmk_decimal");
    }
    expect(hook).not.toHaveBeenCalled();
    expect(getter).not.toHaveBeenCalled();
  });

  it("retains canonical large strings and APIs designed for bigint", () => {
    const large = "9007199254740993";
    expect(String(Number(large))).toBe("9007199254740992");
    expect(mmkFromDecimal(large)).toBe(9007199254740993n);
    expect(mmkDecimal(large)).toBe(large);
    expect(mmkToDecimal(mmkFromDecimal(large))).toBe(large);
    expect(mmkFromDecimal("0")).toBe(0n);
    expect(mmkDecimal("0")).toBe("0");
    expect(mmkToDecimal(mmkFromDecimal("0"))).toBe("0");
    expect(signedMmkToDecimal(0n)).toBe("0");
    expect(signedMmkToDecimal(9007199254740993n)).toBe(large);
    expect(formatMmk(9007199254740993n)).toBe("9,007,199,254,740,993");
    expect(signedMmkToDecimal(-9007199254740993n)).toBe(`-${large}`);
  });

  it.each([
    ["safe number", 1],
    ["zero number", 0],
    ["negative number", -1],
    ["fractional number", 1.25],
    ["already-rounded unsafe number", Number("9007199254740993")],
    ["NaN", NaN],
    ["positive infinity", Infinity],
    ["negative infinity", -Infinity],
    ["boolean", true],
    ["false boolean", false],
    ["string", "1"],
    ["boxed string", new String("1")],
    ["boxed number", new Number(1)],
    ["boxed boolean", new Boolean(true)],
    ["boxed bigint", Object(1n)],
    ["array", ["1"]],
    ["empty array", []],
    ["plain object", {}],
    ["null", null],
    ["undefined", undefined],
    ["symbol", Symbol("1")],
  ] satisfies readonly (readonly [string, unknown])[])(
    "rejects a runtime %s before creating either MMK string from bigint",
    (_label, value) => {
      expect(() =>
        mmkToDecimal(value as Parameters<typeof mmkToDecimal>[0]),
      ).toThrow("invalid_mmk_value");
      expect(() =>
        signedMmkToDecimal(value as Parameters<typeof signedMmkToDecimal>[0]),
      ).toThrow("invalid_signed_mmk_value");
    },
  );

  it("rejects serializer objects without accessing or invoking conversion hooks", () => {
    const hook = vi.fn(() => "9007199254740993");
    const getter = vi.fn(() => hook);
    const objects: readonly unknown[] = [
      { [Symbol.toPrimitive]: hook, toString: hook, valueOf: hook },
      { toString: hook, valueOf: hook },
      Object.defineProperties(
        {},
        {
          [Symbol.toPrimitive]: { get: getter },
          toString: { get: getter },
          valueOf: { get: getter },
        },
      ),
    ];
    for (const value of objects) {
      expect(() =>
        mmkToDecimal(value as Parameters<typeof mmkToDecimal>[0]),
      ).toThrow("invalid_mmk_value");
      expect(() =>
        signedMmkToDecimal(value as Parameters<typeof signedMmkToDecimal>[0]),
      ).toThrow("invalid_signed_mmk_value");
    }
    expect(hook).not.toHaveBeenCalled();
    expect(getter).not.toHaveBeenCalled();
  });
});
