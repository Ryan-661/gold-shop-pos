import { describe, it, expect, vi } from "vitest";
import { fixtureExchangeCommand } from "./goldExchange.test-support";
import {
  captureExchangeCommand,
  exchangeAmounts,
  exchangeChange,
  exchangeLegs,
} from "./goldExchange";
import { captureSaleCommand } from "./jewelryCheckout";
import { captureBuybackCommand } from "./customerBuyback";
import { exactRational } from "../common";
describe("explicit non-cash exchange settlement", () => {
  it.each([
    [null, "937500", "640000", "297500", "0"],
    ["640000", "640000", "640000", "0", "0"],
    ["600000", "600000", "600000", "0", "40000"],
  ] as const)(
    "keeps both gross legs and actual difference %s",
    (final, sale, offset, incoming, outgoing) => {
      const c = fixtureExchangeCommand(final),
        a = c.review.amounts;
      expect(a).toMatchObject({
        sale,
        buyback: "640000",
        offset,
        customerPays: incoming,
        shopPays: outgoing,
      });
      const legs = exchangeLegs(c);
      expect(legs.sale.payment.cash).toBe(incoming);
      expect(legs.buyback.payment.cash).toBe(outgoing);
      expect(legs.buyback.payment.payoutCompleted).toBe(outgoing !== "0");
      expect(() => captureSaleCommand(legs.sale)).toThrow();
      expect(() => captureBuybackCommand(legs.buyback)).toThrow();
      expect(captureSaleCommand(legs.sale, legs.binding)).toEqual(legs.sale);
      expect(captureBuybackCommand(legs.buyback, legs.binding)).toEqual(
        legs.buyback,
      );
    },
  );
  it("retains exact calculation/adjustment and does not round a negotiated net", () => {
    const c = fixtureExchangeCommand("937501");
    expect(c.review.amounts.net).toBe("297501");
    expect(c.review.buyback.calculation.goldMmk).toEqual(
      exactRational("2578125", "4"),
    );
    expect(c.review.buyback.calculation.roundingAdjustmentMmk).toEqual(
      exactRational("-125", "4"),
    );
  });
  it("supports exact mixed incoming payment and change", () => {
    const c = fixtureExchangeCommand();
    const r = captureExchangeCommand({
      ...c,
      payment: {
        ...c.payment,
        cash: "97500",
        tender: "100000",
        mmqr: "100000",
        bank: "100000",
        electronicVerified: true,
      },
    });
    expect(exchangeChange(r)).toBe("2500");
    expect(exchangeLegs(r).sale.payment.mmqr).toBe("100000");
  });
  it("retains fully returned incoming cash tender with an electronic allocation", () => {
    const c = fixtureExchangeCommand();
    const r = captureExchangeCommand({
      ...c,
      payment: {
        ...c.payment,
        cash: "0",
        tender: "1000",
        mmqr: "297500",
        electronicVerified: true,
      },
    });
    expect(exchangeChange(r)).toBe("1000");
    expect(exchangeLegs(r).sale.payment.tender).toBe("1000");
  });
  it.each(["0.5", "၁.၅"])(
    "rejects balanced fractional allocations %s",
    (fraction) => {
      const c = fixtureExchangeCommand();
      expect(() =>
        captureExchangeCommand({
          ...c,
          payment: {
            ...c.payment,
            cash: fraction,
            mmqr: "297499.5",
            tender: "297500",
            electronicVerified: true,
          },
        }),
      ).toThrow("invalid_exchange");
    },
  );
  it("rejects outgoing overpayment/tender and invented zero settlement confirmation", () => {
    const c = fixtureExchangeCommand("600000");
    expect(() =>
      captureExchangeCommand({
        ...c,
        payment: { ...c.payment, tender: "40001" },
      }),
    ).toThrow();
    const z = fixtureExchangeCommand("640000");
    expect(() =>
      captureExchangeCommand({
        ...z,
        payment: { ...z.payment, electronicVerified: true },
      }),
    ).toThrow();
    expect(() =>
      captureExchangeCommand({
        ...z,
        payment: { ...z.payment, completed: true },
      }),
    ).toThrow();
  });
  it("never accepts an altered calculation, a zero leg or a net override", () => {
    const c = fixtureExchangeCommand();
    expect(() =>
      captureExchangeCommand({
        ...c,
        review: { ...c.review, amounts: { ...c.review.amounts, offset: "1" } },
      }),
    ).toThrow();
    expect(() => fixtureExchangeCommand("0")).toThrow();
    expect(() =>
      captureExchangeCommand({ ...c, negotiatedNet: "1" }),
    ).toThrow();
  });
  it("copies and freezes the complete supported command", () => {
    const original = fixtureExchangeCommand();
    const c = {
        ...structuredClone(original),
        customer: { ...original.customer },
      },
      r = captureExchangeCommand(c);
    c.customer.name = "CHANGED";
    expect(r.customer.name).toBe("TEST customer");
    expect(Object.isFrozen(r.review.sale.checkout)).toBe(true);
    expect(Object.isFrozen(r.payment)).toBe(true);
  });
  it("rejects ordinary accessors/coercible values without invoking hooks", () => {
    const hook = vi.fn(() => {
      throw Error("must not run");
    });
    const c = fixtureExchangeCommand(),
      bad = { ...c };
    Object.defineProperty(bad, "customer", { get: hook, enumerable: true });
    expect(() => captureExchangeCommand(bad)).toThrow();
    const amount = {
      get numerator() {
        return hook();
      },
      denominator: "1",
    };
    expect(() => exchangeAmounts(amount, exactRational("1", "1"))).toThrow();
    expect(hook).not.toHaveBeenCalled();
  });
  it("preserves every integer beyond Number precision", () => {
    const a = exchangeAmounts(
      exactRational("900719925474099312345", "1"),
      exactRational("640000", "1"),
    );
    expect(a.net).toBe("900719925474098672345");
  });
});
