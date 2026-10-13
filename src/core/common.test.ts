import { describe, expect, it, vi } from "vitest";
import {
  compareExact,
  exactDecimal,
  exactRational,
  isLocalBusinessDate,
  isUtcTimestamp,
  multiplyExact,
} from "./common";

describe("exact values", () => {
  it("preserves a ratio without floating-point conversion", () => {
    expect(exactRational("1", "3")).toEqual({
      numerator: "1",
      denominator: "3",
    });
    expect(exactRational("2", "4")).toEqual({
      numerator: "1",
      denominator: "2",
    });
    expect(exactDecimal("0.125")).toEqual({ numerator: "1", denominator: "8" });
    expect(multiplyExact(exactDecimal("0.1"), exactDecimal("0.2"))).toEqual({
      numerator: "1",
      denominator: "50",
    });
    expect(compareExact(exactRational("1", "3"), exactRational("2", "5"))).toBe(
      -1,
    );
  });

  it.each([
    ["1.5", "2"],
    ["1", "0"],
    ["1", "-2"],
    ["1e3", "2"],
  ])("rejects invalid ratio %s/%s", (numerator, denominator) => {
    expect(() => exactRational(numerator, denominator)).toThrow(
      "invalid_exact_rational",
    );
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
    "rejects a runtime %s in each string constructor argument",
    (_label, value) => {
      const input = value as string;
      expect(() => exactRational(input, "1")).toThrow("invalid_exact_rational");
      expect(() => exactRational("1", input)).toThrow("invalid_exact_rational");
      expect(() => exactDecimal(input)).toThrow("invalid_exact_decimal");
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
          startsWith: { get: getter },
        },
      ),
    ];
    for (const value of objects) {
      const input = value as string;
      expect(() => exactRational(input, "1")).toThrow("invalid_exact_rational");
      expect(() => exactRational("1", input)).toThrow("invalid_exact_rational");
      expect(() => exactRational(input, input)).toThrow(
        "invalid_exact_rational",
      );
      expect(() => exactDecimal(input)).toThrow("invalid_exact_decimal");
    }
    expect(hook).not.toHaveBeenCalled();
    expect(getter).not.toHaveBeenCalled();
  });

  it("preserves large canonical strings, signs, zero and fraction reduction", () => {
    const large = "9007199254740993";
    expect(String(Number(large))).toBe("9007199254740992");
    expect(exactRational(large, "1")).toEqual({
      numerator: large,
      denominator: "1",
    });
    expect(exactRational("1", large)).toEqual({
      numerator: "1",
      denominator: large,
    });
    expect(exactRational("-18014398509481986", "2")).toEqual({
      numerator: `-${large}`,
      denominator: "1",
    });
    expect(exactRational("-0", "5")).toEqual({
      numerator: "0",
      denominator: "1",
    });
    expect(exactDecimal(`${large}.125`)).toEqual({
      numerator: "72057594037927945",
      denominator: "8",
    });
    expect(exactDecimal("-0.125")).toEqual({
      numerator: "-1",
      denominator: "8",
    });
    expect(exactDecimal("-0.000")).toEqual({
      numerator: "0",
      denominator: "1",
    });
  });

  it.each(["", "01", "+1", " 1", "1 ", "1e3", ".5", "1.", "NaN", "1/2"])(
    "preserves malformed decimal rejection for %s",
    (value) => {
      expect(() => exactDecimal(value)).toThrow("invalid_exact_decimal");
    },
  );

  it("rejects calendar-invalid UTC timestamps and business dates", () => {
    expect(isUtcTimestamp("2026-02-30T00:00:00Z")).toBe(false);
    expect(isLocalBusinessDate("2026-02-30")).toBe(false);
    expect(isUtcTimestamp("2026-09-25T00:00:00Z")).toBe(true);
  });
});
