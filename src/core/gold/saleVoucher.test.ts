import { describe, expect, it } from "vitest";
import en from "../../locales/en.json";
import my from "../../locales/my.json";
import {
  saleVoucherHtml,
  saleVoucherRows,
  saleVoucherSections,
} from "./saleVoucher";
import { fixtureVoucher } from "./saleVoucher.test-support";

describe("customer voucher presentation", () => {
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
});
