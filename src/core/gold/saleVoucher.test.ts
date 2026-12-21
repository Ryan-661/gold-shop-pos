import { describe, expect, it, vi } from "vitest";
import en from "../../locales/en.json";
import my from "../../locales/my.json";
import {
  saleVoucherHtml,
  saleVoucherRows,
  saleVoucherSections,
  formatSaleVoucherTime,
} from "./saleVoucher";
import { fixtureVoucher } from "./saleVoucher.test-support";
import { exactDecimal } from "../common";

describe("customer voucher presentation", () => {
  it.each(["en", "my"] as const)(
    "uses the captured rounding increment and preserves negotiated values in %s",
    (language) => {
      const original = structuredClone(fixtureVoucher());
      const sale = {
        ...original,
        checkout: {
          ...original.checkout,
          negotiatedAdjustment: exactDecimal("50"),
          payable: exactDecimal("937550"),
        },
        command: {
          ...original.command,
          payment: { ...original.command.payment, cash: "937550" },
        },
      };
      // Presentation-only historical fixture: this does not authorize a new checkout policy.
      Object.defineProperty(sale.checkout.policy, "roundMmk", { value: "500" });
      const before = structuredClone(sale);
      const amounts = saleVoucherSections(sale, language)[2]!;
      expect(amounts.rows[6]![0]).toContain("500");
      expect(amounts.rows[6]![0]).not.toContain("100");
      expect(amounts.rows[6]![1]).toBe("937,500");
      expect(amounts.rows[8]![0]).toBe(
        (language === "en" ? en : my).voucher.negotiatedAdjustment,
      );
      expect(amounts.rows[9]![0]).toBe(
        (language === "en" ? en : my).voucher.payable,
      );
      expect(amounts.rows[8]![1]).toBe("50");
      expect(amounts.rows[9]![1]).toBe("937,550");
      expect(sale).toEqual(before);
    },
  );
  it("formats Myanmar midnight/year/leap boundaries independently of ambient timezone", () => {
    try {
      for (const timezone of ["UTC", "America/New_York", "Asia/Tokyo"]) {
        vi.stubEnv("TZ", timezone);
        expect(formatSaleVoucherTime("2026-12-31T17:29:59.999Z", "en")).toBe(
          "31 Dec 2026, 23:59:59",
        );
        expect(formatSaleVoucherTime("2026-12-31T17:30:00Z", "en")).toBe(
          "01 Jan 2027, 00:00:00",
        );
        expect(formatSaleVoucherTime("2024-02-28T17:30:00Z", "en")).toBe(
          "29 Feb 2024, 00:00:00",
        );
        expect(formatSaleVoucherTime("2026-12-31T17:30:00Z", "my")).toBe(
          "01 ဇန်နဝါရီ 2027, 00:00:00",
        );
      }
    } finally {
      vi.unstubAllEnvs();
    }
  });
  it.each(["en", "my"] as const)(
    "shares readable local time across %s saved/printed projections without rewriting UTC",
    (language) => {
      const sale = fixtureVoucher();
      const original = sale.atUtc;
      const local = formatSaleVoucherTime(original, language);
      expect(saleVoucherRows(sale, language)).toContainEqual([
        (language === "en" ? en : my).voucher.at,
        local,
      ]);
      expect(
        saleVoucherHtml(sale, language, "data:font/woff2;base64,AA=="),
      ).toContain(local);
      expect(sale.atUtc).toBe(original);
      expect(local).toContain("14:30:00");
    },
  );
  it("rejects invalid or coercible timestamps without invoking conversion hooks", () => {
    const hook = () => {
      throw new Error("conversion hook invoked");
    };
    for (const value of [
      null,
      undefined,
      123,
      new String("2026-01-01T00:00:00Z"),
      { toString: hook, [Symbol.toPrimitive]: hook },
      "2026-02-30T00:00:00Z",
    ]) {
      expect(() => formatSaleVoucherTime(value as string, "en")).toThrow(
        "invalid_shop_rate_instant",
      );
    }
  });
  it.each(["en", "my"] as const)(
    "uses receipt-only %s wording without changing the entry form",
    (language) => {
      const catalog = language === "en" ? en : my;
      const rows = saleVoucherRows(fixtureVoucher("mixed"), language);
      const labels = rows.map(([label]) => label).join(" ");
      expect(labels).not.toMatch(
        /required|optional|only if|e\.g\.|လိုအပ်သည်|ရှိပါက|ဥပမာ/i,
      );
      expect(rows).toContainEqual([catalog.voucher.name, "Test Customer"]);
      expect(rows).toContainEqual([catalog.voucher.address, "Test Village"]);
      expect(catalog.checkout.name).toBe(
        language === "en"
          ? "Customer name (required)"
          : "ဝယ်သူအမည် (လိုအပ်သည်)",
      );
      expect(catalog.checkout.address).toContain(
        language === "en" ? "required" : "လိုအပ်သည်",
      );
      expect(catalog.checkout.provider).toContain(
        language === "en" ? "optional" : "ရှိမှသာ",
      );
    },
  );
  it.each(["en", "my"] as const)(
    "preserves every exact displayed value and separates weights in %s",
    (language) => {
      const sale = fixtureVoucher("mixed"),
        before = structuredClone(sale);
      const sections = saleVoucherSections(sale, language);
      expect(sections.map((section) => section.id)).toEqual([
        "metadata",
        "weights",
        "amounts",
        "payments",
      ]);
      expect(sections[1]!.rows.map(([, value]) => value)).toEqual([
        "1.4033013671875",
        "11",
        "4",
        "15",
      ]);
      expect(sections[2]!.rows.map(([, value]) => value)).toEqual([
        "8,000,000",
        "937,500",
        "0",
        "0",
        "0",
        "937,500",
        "937,500",
        "0",
        "0",
        "937,500",
      ]);
      expect(sections[3]!.rows.map(([, value]) => value)).toEqual([
        "500,000",
        "600,000",
        "100,000",
        "300,000",
        "137,500",
        "KBZPay / Wave",
        "✓",
      ]);
      expect(sections[3]!.note).toBe(
        (language === "en" ? en : my).voucher.attestation,
      );
      expect(sale).toEqual(before);
    },
  );
  it.each(["en", "my"] as const)(
    "keeps private source and making/profit evidence out of the %s document",
    (language) => {
      const sale = fixtureVoucher();
      expect(sale.command.review.pricing.making).toBe("3");
      expect(sale.command.review.item.workshopCostMmk).not.toBeNull();
      const html = saleVoucherHtml(
        sale,
        language,
        "data:font/woff2;base64,AA==",
      );
      for (const secret of [
        "PRIVATE_SUPPLIER_SYNTHETIC",
        "12345",
        en.checkout.making,
        en.checkout.profit,
        my.checkout.making,
        my.checkout.profit,
        "workshopCostMmk",
        "supplierNote",
      ])
        expect(html).not.toContain(secret);
      expect(html).toContain((language === "en" ? en : my).voucher.testNotice);
      expect(html).not.toContain("<script");
      expect(html).toContain("default-src 'none'");
    },
  );
  it("escapes customer content in HTML and the receipt identity in page-margin CSS", () => {
    const sale = fixtureVoucher();
    const forged = {
      ...sale,
      reference: "SALE-</style><script>bad()</script>",
      command: {
        ...sale.command,
        customer: {
          ...sale.command.customer,
          name: '<img src="https://example.invalid">',
        },
      },
    };
    const html = saleVoucherHtml(forged, "en", "data:font/woff2;base64,AA==");
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
  });
  it.each(["en", "my"] as const)(
    "omits the TEST / LAB notice when rendered in live operational mode (%s)",
    (language) => {
      const sale = fixtureVoucher();
      const liveHtml = saleVoucherHtml(
        sale,
        language,
        "data:font/woff2;base64,AA==",
        true,
      );
      expect(liveHtml).not.toContain(
        (language === "en" ? en : my).voucher.testNotice,
      );
      expect(liveHtml).toContain(sale.reference);
    },
  );
});
