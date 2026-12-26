import { describe, expect, it } from "vitest";
import { captureShopProfile, ShopProfileError } from "./shopProfile";
import { shopLetterheadParts } from "./shopLetterhead";
import {
  captureCustomTagCode,
  formatAutoTagCode,
  normalizeScannedCode,
} from "./gold/inventoryTag";
import { code128Svg } from "./barcode/code128";
import { qrCodeSvg } from "./barcode/qrCode";
import { jewelryTagsHtml } from "./gold/jewelryTagPrint";
import { escapeCsvCell, serializeCsv } from "./operations/csvExport";
import {
  inventoryImportTemplateCsv,
  parseInventoryImportCsv,
} from "./gold/inventoryCsvImport";
import { parseScaleGramReadout } from "./gold/scaleReadout";
import {
  captureExpenseCommand,
  expenseToBookTransaction,
  formatExpenseReference,
} from "./operations/shopExpenses";
import {
  expectedBookCash,
  totalBookTransactions,
} from "./operations/dailyBooks";
import { captureMediaAttachInput, isValidImageMagic } from "./mediaAttachment";
import {
  captureInventoryRegistration,
  createInventoryRegistration,
  normalizeInventoryDraft,
} from "./gold/inventoryRegistration";
import { fixtureInventoryDraft } from "./gold/inventoryRegistration.test-support";
import { captureOperationsInspectRequest } from "./operations/operationsDesk";

function sampleItem() {
  const normalized = normalizeInventoryDraft(fixtureInventoryDraft());
  return captureInventoryRegistration(
    createInventoryRegistration(normalized.draft, {
      id: "11111111-1111-4111-8111-111111111111",
      branchId: "branch-main",
      deviceId: "device-1",
      actorId: "owner-1",
      atUtc: "2026-03-01T03:00:00.000Z",
    }),
  );
}

describe("V1.5 Shop Profile & Letterhead", () => {
  it("validates bilingual profile fields and escapes HTML cleanly", () => {
    const profile = captureShopProfile({
      nameEn: "Thu Ta Swe <Gold>",
      nameMy: "သုတဆွေ ရွှေဆိုင်",
      addressEn: "No. 10, Bogyoke Rd\nYangon",
      addressMy: "အမှတ် ၁၀၊ ဗိုလ်ချုပ်လမ်း\nရန်ကုန်",
      phone: "09-123456789",
      footerEn: "Please keep this voucher for buyback.",
      footerMy: "ပြန်ရောင်းရန် ဘောက်ချာသိမ်းထားပါ။",
    });
    const enParts = shopLetterheadParts(profile, "en");
    expect(enParts.headerHtml).toContain("Thu Ta Swe &lt;Gold&gt;");
    expect(enParts.headerHtml).toContain("09-123456789");
    expect(enParts.footerHtml).toContain("Please keep this voucher");

    const myParts = shopLetterheadParts(profile, "my");
    expect(myParts.headerHtml).toContain("သုတဆွေ ရွှေဆိုင်");
    expect(myParts.footerHtml).toContain("ပြန်ရောင်းရန် ဘောက်ချာသိမ်းထားပါ။");

    const empty = shopLetterheadParts(null, "en");
    expect(empty.headerHtml).toBe("");
    expect(empty.footerHtml).toBe("");
  });

  it("rejects control characters in shop profile", () => {
    expect(() =>
      captureShopProfile({
        nameEn: "Bad\u0007Name",
        nameMy: "",
        addressEn: "",
        addressMy: "",
        phone: "",
        footerEn: "",
        footerMy: "",
      }),
    ).toThrow(ShopProfileError);
  });
});

describe("V1.5 Short Tags, Barcodes & Jewelry Tag Print", () => {
  it("normalizes Myanmar digits, formats auto tags, and rejects reserved prefixes", () => {
    expect(normalizeScannedCode(" g-၀၀၀၀၀၁ ")).toBe("G-000001");
    expect(formatAutoTagCode("1")).toBe("G-000001");
    expect(formatAutoTagCode("1234567")).toBe("G-1234567");
    expect(captureCustomTagCode(" ring-a1 ")).toBe("RING-A1");
    expect(captureCustomTagCode("")).toBeNull();
    expect(() => captureCustomTagCode("G-000001")).toThrow();
    expect(() => captureCustomTagCode("ITEM-123")).toThrow();
    expect(() => captureCustomTagCode("SALE-1")).toThrow();
    expect(() => captureCustomTagCode("PAWN-1")).toThrow();
    expect(() => captureCustomTagCode("BUY-1")).toThrow();
    expect(() => captureCustomTagCode("EXP-1")).toThrow();
  });

  it("renders offline Code-128 and QR SVGs plus Thermal & A4 HTML", () => {
    const c128 = code128Svg("G-000001");
    expect(c128).toContain("<svg");
    expect(c128).toContain("<path");

    const qr = qrCodeSvg("G-000001");
    expect(qr).toContain("<svg");
    expect(qr).toContain("viewBox=");

    const item = sampleItem();
    const thermal = jewelryTagsHtml([{ item, tagCode: "G-000001" }], {
      layout: "thermal_rattail",
      symbology: "qr",
      language: "en",
      fontDataUrl: "",
    });
    expect(thermal).toContain("88.9mm 11mm");
    expect(thermal).toContain("G-000001");
    expect(thermal).toContain("15P");

    const a4 = jewelryTagsHtml([{ item, tagCode: "G-000001" }], {
      layout: "a4_sheet",
      symbology: "code128",
      language: "my",
      fontDataUrl: "",
      shopName: "သုတဆွေ",
      startOffset: 3,
    });
    expect(a4).toContain("size:A4");
    expect(a4).toContain("သုတဆွေ");
    expect(a4).toContain("15ပဲ");
  });
});

describe("V1.5 CSV Export & Bulk Opening Stock CSV Import", () => {
  it("produces UTF-8 BOM CRLF CSV and neutralizes Excel formula injection", () => {
    expect(escapeCsvCell("=CMD|' /C calc'!A0")).toBe("'=CMD|' /C calc'!A0");
    expect(escapeCsvCell("+SUM(A1:A2)")).toBe("'+SUM(A1:A2)");
    expect(escapeCsvCell("-100")).toBe("'-100");
    expect(escapeCsvCell({ numeric: "-100" })).toBe("-100");

    const csv = serializeCsv(
      ["Name", "Amount"],
      [["ဒေါ်မြမြ", { numeric: "1250000" }]],
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("ဒေါ်မြမြ,1250000\r\n");
  });

  it("parses the official template CSV cleanly and flags invalid rows", () => {
    const parsed = parseInventoryImportCsv(inventoryImportTemplateCsv());
    expect(parsed.fatalError).toBeNull();
    expect(parsed.errorCount).toBe(0);
    expect(parsed.validCount).toBe(2);
    expect(parsed.rows[1]!.customTagCode).toBe("NECK-01");

    const badCsv = [
      "source,title,purity_id,tag_code,gross_gram,net_gold_gram",
      "EXISTING_STOCK,Ring A,16-pae,DUP-1,4,4",
      "EXISTING_STOCK,Ring B,16-pae,DUP-1,5,5",
      "EXISTING_STOCK,,16-pae,,5,5",
    ].join("\n");
    const bad = parseInventoryImportCsv(badCsv);
    expect(bad.validCount).toBe(1);
    expect(bad.errorCount).toBe(2);
  });
});

describe("V1.5 Digital Scale Readout Parser", () => {
  it("extracts exact gram strings from standard and Myanmar-digit frames", () => {
    expect(parseScaleGramReadout("16.33 g")).toMatchObject({
      ok: true,
      gramsText: "16.33",
    });
    expect(parseScaleGramReadout("ST,GS,+0016.329g")).toMatchObject({
      ok: true,
      gramsText: "16.329",
    });
    expect(parseScaleGramReadout("၁၆.၃၂၉ g")).toMatchObject({
      ok: true,
      gramsText: "16.329",
    });
  });

  it("rejects unstable, overload, non-gram units, and excess precision", () => {
    expect(parseScaleGramReadout("US,GS,+0016.329g")).toMatchObject({
      ok: false,
      error: "unstable",
    });
    expect(parseScaleGramReadout("OL")).toMatchObject({
      ok: false,
      error: "overload",
    });
    expect(parseScaleGramReadout("1.25 ct")).toMatchObject({
      ok: false,
      error: "unsupported_unit",
    });
    expect(parseScaleGramReadout("16.3294 g")).toMatchObject({
      ok: false,
      error: "excess_precision",
    });
    expect(parseScaleGramReadout("-5 g")).toMatchObject({
      ok: false,
      error: "negative_or_zero",
    });
  });
});

describe("V1.5 Shop Expenses & Daily Books Hash Compatibility", () => {
  it("omits expense fields when zero (preserving V6-V8 basis hashes) and deducts cash expenses when present", () => {
    const emptyTotals = totalBookTransactions([]);
    expect("cashExpenses" in emptyTotals).toBe(false);
    expect("expenses" in emptyTotals).toBe(false);

    const cmd = captureExpenseCommand({
      operation: "record_expense",
      retryId: "22222222-2222-4222-8222-222222222222",
      date: "2026-03-01",
      categoryCode: "utilities",
      payee: "YESC",
      note: "Monthly electricity bill",
      payment: { cash: "35000", mmqr: "15000", bank: "0", provider: "KBZPay" },
    });
    expect(cmd.totalMmk).toBe("50000");
    expect(formatExpenseReference("1")).toBe("EXP-1");

    const tx = expenseToBookTransaction({
      id: "33333333-3333-4333-8333-333333333333",
      retryId: cmd.retryId,
      reference: "EXP-1",
      counter: "1",
      date: "2026-03-01",
      atUtc: "2026-03-01T04:00:00.000Z",
      actorId: "owner-1",
      deviceId: "device-1",
      branchId: "branch-main",
      command: cmd,
    });
    const totals = totalBookTransactions([tx]);
    expect(totals.cashExpenses).toBe("35000");
    expect(totals.expenses).toBe("50000");
    expect(totals.mmqrOut).toBe("15000");
    expect(expectedBookCash("100000", totals, "0", "0")).toBe("65000");
  });
});

describe("V1.5 Media Attachment Validation & Operations Pagination Request", () => {
  it("verifies JPEG/WebP magic bytes and pagination bounds", () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const webp = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
    ]);
    expect(isValidImageMagic(jpeg, "image/jpeg")).toBe(true);
    expect(isValidImageMagic(jpeg, "image/webp")).toBe(false);
    expect(isValidImageMagic(webp, "image/webp")).toBe(true);

    const parsed = captureMediaAttachInput({
      targetKind: "inventory",
      targetId: "11111111-1111-4111-8111-111111111111",
      mediaType: "image/jpeg",
      dataBase64: btoa(String.fromCharCode(...jpeg)),
      width: 320,
      height: 240,
    });
    expect(parsed.targetKind).toBe("inventory");

    const req = captureOperationsInspectRequest({
      date: null,
      customerSearch: "",
      customerId: null,
      customerOffset: 50,
      customerLimit: 100,
      attentionOffset: 50,
      attentionLimit: 50,
    });
    expect(req.customerOffset).toBe(50);
    expect(req.attentionOffset).toBe(50);
  });
});
