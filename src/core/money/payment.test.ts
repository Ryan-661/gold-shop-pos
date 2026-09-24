import { describe, expect, it } from "vitest";
import { mmkDecimal, signedMmkToDecimal } from "./money";
import {
  paymentLinesMatchExpected,
  sumSignedPaymentLines,
  type PaymentLine,
} from "./payment";

describe("payment lines", () => {
  it("sums mixed payment directions exactly", () => {
    const lines: PaymentLine[] = [
      {
        id: "cash-1",
        method: { kind: "cash" },
        direction: "in",
        amountMmk: mmkDecimal("9007199254740993"),
      },
      {
        id: "qr-1",
        method: { kind: "mmqr" },
        direction: "in",
        amountMmk: mmkDecimal("7"),
      },
      {
        id: "refund-1",
        method: { kind: "cash" },
        direction: "out",
        amountMmk: mmkDecimal("3"),
      },
    ];
    expect(sumSignedPaymentLines(lines).toString()).toBe("9007199254740997");
    expect(
      paymentLinesMatchExpected(lines, signedMmkToDecimal(9007199254740997n)),
    ).toBe(true);
    expect(
      paymentLinesMatchExpected(lines, signedMmkToDecimal(9007199254740998n)),
    ).toBe(false);
  });

  it("rejects duplicate IDs, zero amounts and unnamed configurable methods", () => {
    const cash: PaymentLine = {
      id: "line-1",
      method: { kind: "cash" },
      direction: "in",
      amountMmk: mmkDecimal("1"),
    };
    expect(() => sumSignedPaymentLines([cash, cash])).toThrow(
      "invalid_payment_line_id",
    );
    expect(() =>
      sumSignedPaymentLines([{ ...cash, amountMmk: mmkDecimal("0") }]),
    ).toThrow("zero_payment_line");
    expect(() =>
      sumSignedPaymentLines([
        { ...cash, method: { kind: "other", code: " " } },
      ]),
    ).toThrow("invalid_payment_method");
  });
});
