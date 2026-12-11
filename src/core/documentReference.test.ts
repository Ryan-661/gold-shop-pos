import { describe, expect, it, vi } from "vitest";
import {
  formatDocumentReference,
  type DocumentReferenceKind,
} from "./documentReference";

const kinds = ["sale", "pawn_ticket", "gold_purchase", "expense"] as const;

const invalidRuntimeValues = [
  ["safe number", 1],
  ["already-rounded unsafe number", Number("9007199254740993")],
  ["fractional number", 1.5],
  ["NaN", NaN],
  ["positive infinity", Infinity],
  ["negative infinity", -Infinity],
  ["numeric string", "1"],
  ["empty string", ""],
  ["true", true],
  ["false", false],
  ["null", null],
  ["undefined", undefined],
  ["empty array", []],
  ["array", [1n]],
  ["plain object", {}],
  ["null-prototype object", Object.create(null)],
  ["function", () => 1n],
  ["symbol", Symbol("synthetic_invalid_input")],
  ["boxed number", new Number(1)],
  ["boxed string", new String("1")],
  ["boxed boolean", new Boolean(true)],
  ["boxed bigint", Object(1n)],
  ["boxed symbol", Object(Symbol("synthetic_invalid_input"))],
] satisfies readonly (readonly [string, unknown])[];

describe("formatDocumentReference", () => {
  it.each([
    [1n, "SALE-000001", "PAWN-000001", "BUY-000001", "EXP-000001"],
    [2n, "SALE-000002", "PAWN-000002", "BUY-000002", "EXP-000002"],
    [999999n, "SALE-999999", "PAWN-999999", "BUY-999999", "EXP-999999"],
    [1000000n, "SALE-1000000", "PAWN-1000000", "BUY-1000000", "EXP-1000000"],
  ] as const)(
    "formats all document kinds at counter %s",
    (counter, sale, pawn, buyback, expense) => {
      expect(formatDocumentReference("sale", counter)).toBe(sale);
      expect(formatDocumentReference("pawn_ticket", counter)).toBe(pawn);
      expect(formatDocumentReference("gold_purchase", counter)).toBe(buyback);
      expect(formatDocumentReference("expense", counter)).toBe(expense);
    },
  );

  it.each([
    "9007199254740993",
    "123456789012345678901234567890123456789012345678901234567890",
  ])("preserves every digit of the large exact counter %s", (digits) => {
    const counter = BigInt(digits);
    expect(counter > BigInt(Number.MAX_SAFE_INTEGER)).toBe(true);
    expect(formatDocumentReference("sale", counter)).toBe(`SALE-${digits}`);
    expect(formatDocumentReference("pawn_ticket", counter)).toBe(
      `PAWN-${digits}`,
    );
    expect(formatDocumentReference("gold_purchase", counter)).toBe(
      `BUY-${digits}`,
    );
    expect(formatDocumentReference("expense", counter)).toBe(`EXP-${digits}`);
  });

  it("is repeatable without advancing or sharing sequence state", () => {
    const counter = 1n;
    expect(formatDocumentReference("sale", counter)).toBe("SALE-000001");
    expect(formatDocumentReference("pawn_ticket", counter)).toBe("PAWN-000001");
    expect(formatDocumentReference("gold_purchase", counter)).toBe(
      "BUY-000001",
    );
    expect(formatDocumentReference("expense", counter)).toBe("EXP-000001");
    expect(formatDocumentReference("sale", 1000000n)).toBe("SALE-1000000");
    expect(formatDocumentReference("sale", counter)).toBe("SALE-000001");
    expect(formatDocumentReference("pawn_ticket", counter)).toBe("PAWN-000001");
    expect(formatDocumentReference("gold_purchase", counter)).toBe(
      "BUY-000001",
    );
    expect(formatDocumentReference("expense", counter)).toBe("EXP-000001");
    expect(counter).toBe(1n);
  });

  it.each([
    ...invalidRuntimeValues,
    ["zero bigint", 0n],
    ["negative bigint", -1n],
    ["large negative bigint", -9007199254740993n],
    ["sale string", "sale"],
    ["pawn-ticket string", "pawn_ticket"],
  ] satisfies readonly (readonly [string, unknown])[])(
    "rejects a runtime %s counter for either kind",
    (_label, value) => {
      for (const kind of kinds) {
        expect(() => formatDocumentReference(kind, value as bigint)).toThrow(
          new Error("invalid_document_reference"),
        );
      }
    },
  );

  it.each([
    ...invalidRuntimeValues,
    ["bigint", 1n],
    ["unsupported kind", "receipt"],
    ["case mismatch", "SALE"],
    ["leading whitespace", " sale"],
    ["trailing whitespace", "pawn_ticket "],
    ["object-property name", "toString"],
    ["prototype-property name", "__proto__"],
    ["boxed sale kind", new String("sale")],
    ["boxed pawn-ticket kind", new String("pawn_ticket")],
    ["array containing a kind", ["sale"]],
  ] satisfies readonly (readonly [string, unknown])[])(
    "rejects a runtime %s kind without falling back to another prefix",
    (_label, value) => {
      expect(() =>
        formatDocumentReference(value as DocumentReferenceKind, 1n),
      ).toThrow(new Error("invalid_document_reference"));
    },
  );

  it("rejects objects without invoking throwing getters or conversion hooks", () => {
    const hook = vi.fn((): never => {
      throw new Error("synthetic_secret_from_conversion_hook");
    });
    const getter = vi.fn((): never => {
      throw new Error("synthetic_secret_from_getter");
    });
    const inputs: readonly unknown[] = [
      { [Symbol.toPrimitive]: hook, toString: hook, valueOf: hook },
      { toString: hook, valueOf: hook },
      Object.defineProperties(
        {},
        {
          [Symbol.toPrimitive]: { get: getter },
          toString: { get: getter },
          valueOf: { get: getter },
          kind: { get: getter },
          counter: { get: getter },
        },
      ),
    ];
    for (const value of inputs) {
      expect(() =>
        formatDocumentReference(value as DocumentReferenceKind, 1n),
      ).toThrow(new Error("invalid_document_reference"));
      for (const kind of kinds) {
        expect(() => formatDocumentReference(kind, value as bigint)).toThrow(
          new Error("invalid_document_reference"),
        );
      }
      expect(() =>
        formatDocumentReference(
          value as DocumentReferenceKind,
          value as bigint,
        ),
      ).toThrow(new Error("invalid_document_reference"));
    }
    expect(hook).not.toHaveBeenCalled();
    expect(getter).not.toHaveBeenCalled();
  });
});
