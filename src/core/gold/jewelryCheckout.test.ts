import { describe, expect, it, vi } from "vitest";
import { exactDecimal, exactRational } from "../common";
import {
  calculateSaleCheckout,
  captureSaleCommand,
  roundJewelrySubtotal,
  validateSalePayment,
} from "./jewelryCheckout";
import {
  fixtureSaleCommand,
  fixtureSaleReview,
  salePricing,
} from "./jewelryCheckout.test-support";
import { saleVoucherHtml, saleVoucherRows } from "./saleVoucher";

describe("exact one-piece jewelry checkout", () => {
  it.each(["cash", "tender", "mmqr", "bank"] as const)(
    "rejects fractional %s without changing its source",
    (field) => {
      const c = fixtureSaleCommand();
      const payment = { ...c.payment, [field]: "0.5" };
      const before = structuredClone(payment);
      expect(() =>
        validateSalePayment(payment, c.review.checkout.payable),
      ).toThrow("invalid_sale_input");
      expect(payment).toEqual(before);
    },
  );
  it("accepts exact nonnegative whole payments with Myanmar digits and preserves original text", () => {
    const c = fixtureSaleCommand();
    const payment = { ...c.payment, cash: "၉၃၇၅၀၀", tender: "1000000.000" };
    expect(
      validateSalePayment(payment, c.review.checkout.payable).change,
    ).toEqual(exactDecimal("62500"));
    expect(payment.cash).toBe("၉၃၇၅၀၀");
  });
  it("retains an arbitrary whole-MMK negotiated final without rerounding and rejects invalid finals", () => {
    const review = fixtureSaleReview(
      { ...salePricing, negotiated: "996051" },
      "8500000",
    );
    expect(review.checkout).toMatchObject({
      defaultRounded: exactDecimal("996100"),
      roundingDifference: exactDecimal("6.25"),
      negotiatedAdjustment: exactDecimal("-49"),
      payable: exactDecimal("996051"),
    });
    for (const pricing of [
      { ...salePricing, negotiated: "-1" },
      { ...salePricing, negotiated: "1.5" },
      { ...salePricing, discount: "1000000" },
    ])
      expect(() => fixtureSaleReview(pricing)).toThrow();
  });
  it("rejects balanced fractional settled payments without rounding them", () => {
    expect(() =>
      validateSalePayment(
        {
          cash: "0.5",
          tender: "1",
          mmqr: "0.25",
          bank: "0.25",
          provider: null,
          electronicReceived: true,
        },
        exactDecimal("1"),
      ),
    ).toThrow("invalid_sale_input");
  });
  it.each([
    ["996093.75", "996100"],
    ["996050", "996100"],
    ["996049.999999999999999999", "996000"],
    ["0", "0"],
    ["50", "100"],
    ["49.999", "0"],
    ["900719925474099350", "900719925474099400"],
    ["-50", "0"],
  ])("rounds %s once to %s with exact upward ties", (amount, expected) =>
    expect(roundJewelrySubtotal(exactDecimal(amount))).toEqual(
      exactDecimal(expected),
    ),
  );
  it("preserves the existing exact price/physical weight and unknown internal split", () => {
    const review = fixtureSaleReview(),
      original = structuredClone(review);
    expect(review.checkout).toMatchObject({
      physicalYway: exactDecimal("11"),
      sellingYway: exactDecimal("15"),
      goldMmk: exactDecimal("937500"),
      payable: exactDecimal("937500"),
    });
    const combined = captureSaleCommand(fixtureSaleCommand(review));
    expect(combined.review.pricing.making).toBeNull();
    expect(combined.review.item.workshopCostMmk).toBeNull();
    expect(review).toEqual(original);
    expect(Object.isFrozen(combined.review.item)).toBe(true);
    const separate = fixtureSaleReview({
      ...salePricing,
      mode: "separate",
      making: "၃",
      profit: "1",
      combined: null,
    });
    expect(separate.checkout).toEqual(review.checkout);
  });
  it("records subtotal, default rounding and negotiated adjustment without double counting", () => {
    const review = fixtureSaleReview(
      {
        ...salePricing,
        stoneCharge: "100",
        extraCharge: "50.25",
        discount: "43.75",
        negotiated: "996000",
      },
      "8500000",
    );
    expect(review.checkout).toMatchObject({
      goldMmk: exactDecimal("996093.75"),
      subtotal: exactDecimal("996200.25"),
      defaultRounded: exactDecimal("996200"),
      roundingDifference: exactDecimal("-0.25"),
      negotiatedAdjustment: exactDecimal("-200"),
      payable: exactDecimal("996000"),
    });
  });
  it("accepts a combined exact decimal beyond separate input grids without inventing splits", () => {
    const review = fixtureSaleReview({ ...salePricing, combined: "၀.၀၀၁" });
    expect(review.checkout.allowanceYway).toEqual(exactDecimal("0.001"));
    for (const pricing of [
      {
        ...salePricing,
        mode: "separate" as const,
        combined: null,
        making: "3.251",
        profit: "1",
      },
      {
        ...salePricing,
        mode: "separate" as const,
        combined: null,
        making: "3.25",
        profit: "1.25",
      },
    ])
      expect(() => fixtureSaleReview(pricing)).toThrow();
  });
  it("retains a gram conversion's nonterminating exact physical value", () => {
    const r = fixtureSaleReview();
    const grams = {
      ...r.item.draft,
      measurements: {
        gross: null,
        stone: null,
        netGold: { unit: "gram" as const, enteredText: "1.403" },
      },
    };
    // Rebuild the registered evidence instead of forging a conversion.
    const item = createItem(grams, r.item);
    const result = calculateSaleCheckout(item, r.rate, r.pricing, r.atUtc);
    expect(result.physicalYway).toEqual(exactRational("7183360", "653173"));
    expect(result.goldMmk).toEqual(exactRational("612253250000", "653173"));
  });
  it.each(["net", "purity", "standard", "purpose"])(
    "rejects unavailable or conflicting %s evidence",
    (kind) => {
      const r = fixtureSaleReview();
      const item =
        kind === "net"
          ? createItem(
              {
                ...r.item.draft,
                measurements: {
                  gross: { unit: "gram", enteredText: "5" },
                  stone: null,
                  netGold: null,
                },
              },
              r.item,
            )
          : kind === "purity"
            ? createItem({ ...r.item.draft, purityId: null }, r.item)
            : r.item;
      const rate =
        kind === "standard"
          ? {
              ...r.rate,
              current: {
                ...r.rate.current!,
                quote: {
                  ...r.rate.current!.quote,
                  weightStandard: { ...r.item.weightStandard, id: "different" },
                },
              },
            }
          : kind === "purpose"
            ? {
                ...r.rate,
                current: {
                  ...r.rate.current!,
                  quote: {
                    ...r.rate.current!.quote,
                    rateType: "SHOP_BUY" as const,
                  },
                },
              }
            : r.rate;
      expect(() =>
        calculateSaleCheckout(item, rate, r.pricing, r.atUtc),
      ).toThrow();
    },
  );
  it("checks cash change and mixed received electronic allocations exactly", () => {
    const payment = {
      cash: "500000",
      tender: "600000",
      mmqr: "300000",
      bank: "137500",
      provider: "KBZPay / Wave",
      electronicReceived: true,
    };
    expect(validateSalePayment(payment, exactDecimal("937500")).change).toEqual(
      exactDecimal("100000"),
    );
    for (const changed of [
      { ...payment, cash: "500001" },
      { ...payment, tender: "499999" },
      { ...payment, electronicReceived: false },
      { ...payment, mmqr: "300000.1" },
    ])
      expect(() =>
        validateSalePayment(changed, exactDecimal("937500")),
      ).toThrow();
  });
  it.each([0, 1n, null, undefined, [], new String("4"), NaN, Infinity])(
    "rejects non-string amounts without coercion (%s)",
    (value) => {
      expect(() =>
        fixtureSaleReview({ ...salePricing, combined: value as never }),
      ).toThrow();
    },
  );
  it("rejects missing customer, unsupported fields, conflicting totals and accessor/coercion data without calling hooks", () => {
    const command = fixtureSaleCommand(),
      hook = vi.fn(() => {
        throw new Error("synthetic-sensitive-input");
      });
    for (const invalid of [
      { ...command, customer: { ...command.customer, name: "" } },
      { ...command, customer: { ...command.customer, address: "" } },
      { ...command, unknown: true },
      {
        ...command,
        review: {
          ...command.review,
          checkout: { ...command.review.checkout, payable: exactDecimal("1") },
        },
      },
      { ...command, customer: Object.create(command.customer) },
      Object.defineProperty({}, "operation", { get: hook }),
      {
        ...command,
        customer: {
          ...command.customer,
          name: { toString: hook, valueOf: hook },
        },
      },
    ])
      expect(() => captureSaleCommand(invalid)).toThrow();
    expect(hook).not.toHaveBeenCalled();
  });
  it("does not expose supplier/workshop/internal split in either saved voucher", () => {
    const command = fixtureSaleCommand(
      fixtureSaleReview({
        ...salePricing,
        mode: "separate",
        making: "3",
        profit: "1",
        combined: null,
      }),
    );
    const saved = {
      version: "JEWELRY-SALE-V1" as const,
      id: command.retryId,
      reference: "SALE-000001",
      counter: "1",
      actorId: "owner",
      branchId: "branch-1",
      deviceId: "device",
      atUtc: command.review.atUtc,
      command,
      checkout: command.review.checkout,
    };
    for (const lang of ["en", "my"] as const) {
      expect(saleVoucherRows(saved, lang)).toContainEqual([
        lang === "en"
          ? "Combined retail allowance (Yway)"
          : "စုစုပေါင်း အလျော့တွက် (ရွေး)",
        "4",
      ]);
      const html = saleVoucherHtml(saved, lang, "data:font/woff2;base64,AA==");
      expect(html).toContain("SALE-000001");
      expect(html).not.toContain("workshopCostMmk");
      expect(html).not.toContain("supplierNote");
      expect(html).not.toContain("Shop-profit equivalent");
    }
  });
});
import {
  createInventoryRegistration,
  type InventoryDraft,
  type InventoryRegistration,
} from "./inventoryRegistration";
function createItem(draft: InventoryDraft, item: InventoryRegistration) {
  return createInventoryRegistration(draft, {
    id: item.id,
    actorId: item.actorId,
    branchId: item.branchId,
    deviceId: item.deviceId,
    atUtc: item.registeredAtUtc,
  });
}
