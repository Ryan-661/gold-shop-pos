import en from "../../locales/en.json";
import my from "../../locales/my.json";
import { formatExactPreviewValue } from "../../app/jewelryPreviewModel";
import { validateSalePayment } from "./jewelryCheckout";
import type { SavedJewelrySale } from "../../services/jewelrySale";

/** Customer-safe projection: never includes internal split, supplier or workshop cost. */
export function saleVoucherRows(
  sale: SavedJewelrySale,
  language: "en" | "my",
): readonly (readonly [string, string])[] {
  const labels = (language === "my" ? my : en).checkout,
    c = sale.command,
    result = sale.checkout;
  const payments = validateSalePayment(c.payment, result.payable);
  return [
    [labels.reference, sale.reference],
    [labels.at, sale.atUtc],
    [labels.item, c.review.item.draft.title],
    [labels.purity, c.review.item.purity!.names[language]],
    [labels.name, c.customer.name],
    [labels.address, c.customer.address],
    ...(c.customer.phone === null
      ? []
      : [[labels.phone, c.customer.phone] as const]),
    [
      labels.rate,
      formatExactPreviewValue(c.review.rate.current!.quote.mmkPerKyattha),
    ],
    ...(
      [
        "physicalGrams",
        "physicalYway",
        "allowanceYway",
        "sellingYway",
        "goldMmk",
        "stoneCharge",
        "extraCharge",
        "discount",
        "subtotal",
        "defaultRounded",
        "roundingDifference",
        "negotiatedAdjustment",
        "payable",
      ] as const
    ).map(
      (key) => [labels[key], formatExactPreviewValue(result[key])] as const,
    ),
    ...(["cash", "tender", "change", "mmqr", "bank"] as const).map(
      (key) => [labels[key], formatExactPreviewValue(payments[key])] as const,
    ),
    ...(c.payment.provider === null
      ? []
      : [[labels.provider, c.payment.provider] as const]),
    ...(c.payment.electronicReceived
      ? [[labels.electronicReceived, "✓"] as const]
      : []),
  ];
}
const escape = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (character) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        character
      ]!,
  );
export function saleVoucherHtml(
  sale: SavedJewelrySale,
  language: "en" | "my",
  fontDataUrl: string,
): string {
  const labels = (language === "my" ? my : en).checkout;
  return `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'"><title>${escape(sale.reference)}</title><style>@font-face{font-family:Myanmar;src:url(${fontDataUrl})} @page{size:A5;margin:10mm}body{font:11px/1.8 Myanmar,sans-serif;color:#111}h1{font-size:16px}table{width:100%;border-collapse:collapse;table-layout:fixed}th,td{text-align:left;vertical-align:top;border-bottom:1px solid #ddd;padding:3px;overflow-wrap:anywhere}th{width:48%}tr{break-inside:avoid}</style></head><body><h1>${escape(labels.title)}</h1><p>${escape(labels.warning)}</p><table>${saleVoucherRows(
    sale,
    language,
  )
    .map(
      ([label, value]) =>
        `<tr><th>${escape(label)}</th><td>${escape(value)}</td></tr>`,
    )
    .join("")}</table></body></html>`;
}
