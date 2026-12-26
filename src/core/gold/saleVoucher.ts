import en from "../../locales/en.json";
import my from "../../locales/my.json";
import { formatExactPreviewValue } from "../../app/jewelryPreviewModel";
import { validateSalePayment } from "./jewelryCheckout";
import { instant } from "./shopRateEvidence";
import { exactDecimal } from "../common";
import type { SavedJewelrySale } from "../../services/jewelrySale";
import { shopLetterheadParts } from "../shopLetterhead";
import type { ShopProfileDraft } from "../shopProfile";

type VoucherRow = readonly [label: string, value: string];
/** Display only: validate the original UTC instant; never use the device timezone. */
export function formatSaleVoucherTime(
  atUtc: string,
  language: "en" | "my",
): string {
  const labels = (language === "my" ? my : en).voucher;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Yangon",
    calendar: "gregory",
    numberingSystem: "latn",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(instant(atUtc).date);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((value) => value.type === type)!.value;
  // Electron's ICU locale subset can differ from Node's. Translate month names explicitly.
  const month = labels.months[part("month") as keyof typeof labels.months];
  return `${part("day")} ${month} ${part("year")}, ${part("hour")}:${part("minute")}:${part("second")}`;
}
export interface SaleVoucherSection {
  readonly id: "metadata" | "weights" | "amounts" | "payments";
  readonly title: string;
  readonly rows: readonly VoucherRow[];
  readonly note?: string;
}
/** Allowlisted customer projection shared by saved view and print. No internal split/costs. */
export function saleVoucherSections(
  sale: SavedJewelrySale,
  language: "en" | "my",
): readonly SaleVoucherSection[] {
  const labels = (language === "my" ? my : en).voucher,
    c = sale.command,
    result = sale.checkout,
    payments = validateSalePayment(
      c.payment,
      result.payable,
      c.exchange ? exactDecimal(c.exchange.offset) : undefined,
    );
  return [
    {
      id: "metadata",
      title: labels.metadata,
      rows: [
        [labels.reference, sale.reference],
        [labels.at, formatSaleVoucherTime(sale.atUtc, language)],
        [labels.item, c.review.item.draft.title],
        [labels.purity, c.review.item.purity!.names[language]],
        [labels.name, c.customer.name],
        [labels.address, c.customer.address],
        ...(c.customer.phone === null
          ? []
          : [[labels.phone, c.customer.phone] as const]),
      ],
    },
    {
      id: "weights",
      title: labels.weights,
      rows: (
        [
          "physicalGrams",
          "physicalYway",
          "allowanceYway",
          "sellingYway",
        ] as const
      ).map(
        (key) => [labels[key], formatExactPreviewValue(result[key])] as const,
      ),
    },
    {
      id: "amounts",
      title: labels.amounts,
      rows: [
        [
          labels.rate,
          formatExactPreviewValue(c.review.rate.current!.quote.mmkPerKyattha),
        ],
        ...(
          [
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
          (key) =>
            [
              key === "defaultRounded"
                ? labels.defaultRounded.replaceAll(
                    "{{increment}}",
                    formatExactPreviewValue(
                      exactDecimal(result.policy.roundMmk),
                    ),
                  )
                : labels[key],
              formatExactPreviewValue(result[key]),
            ] as const,
        ),
      ],
    },
    {
      id: "payments",
      title: labels.payments,
      rows: [
        ...(c.exchange
          ? [
              [
                (language === "my" ? my : en).exchange.offset,
                formatExactPreviewValue(exactDecimal(c.exchange.offset)),
              ] as const,
            ]
          : []),
        ...(["cash", "tender", "change", "mmqr", "bank"] as const).map(
          (key) =>
            [labels[key], formatExactPreviewValue(payments[key])] as const,
        ),
        ...(c.payment.provider === null
          ? []
          : [[labels.provider, c.payment.provider] as const]),
        ...(c.payment.electronicReceived
          ? [[labels.electronicReceived, "✓"] as const]
          : []),
      ],
      ...(c.payment.electronicReceived ? { note: labels.attestation } : {}),
    },
  ];
}
/** Retained flattened projection for consumers that need ordered exact label/value pairs. */
export function saleVoucherRows(
  sale: SavedJewelrySale,
  language: "en" | "my",
): readonly VoucherRow[] {
  return saleVoucherSections(sale, language).flatMap((section) => section.rows);
}
const escape = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
// CSS strings are separate from HTML escaping, including the closing-style delimiter.
const cssString = (text: string) =>
  `"${text.replace(/[\\"<>\n\r\f]/g, (c) => `\\${c.codePointAt(0)!.toString(16)} `)}"`;
const table = (rows: readonly VoucherRow[]) =>
  `<table>${rows.map(([label, value]) => `<tr><th scope="row">${escape(label)}</th><td>${escape(value)}</td></tr>`).join("")}</table>`;
export function saleVoucherHtml(
  sale: SavedJewelrySale,
  language: "en" | "my",
  fontDataUrl: string,
  live = false,
  shopProfile?: ShopProfileDraft | null,
): string {
  const labels = (language === "my" ? my : en).voucher;
  const letterhead = shopLetterheadParts(shopProfile, language);
  return `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'"><title>${escape(sale.reference)}</title><style>
@font-face{font-family:Myanmar;src:url(${fontDataUrl});unicode-range:U+1000-109F,U+A9E0-A9FF,U+AA60-AA7F}
@page{size:A5;margin:9mm;
  @top-left{content:${cssString(sale.reference)};font:9pt Arial,Myanmar,sans-serif;width:70%;text-align:left}
  @top-right{content:${cssString(labels.page + " ")} counter(page) " / " counter(pages);font:9pt Arial,Myanmar,sans-serif;text-align:right}
}
*{box-sizing:border-box}body{margin:0;font:10pt/1.35 Arial,Myanmar,sans-serif;color:#111}
h1{font-size:13pt;line-height:1.4;margin:0 0 2mm}.test-notice{font-size:9pt;margin:0 0 2mm}
section{margin:0 0 1mm}section:last-child{margin-bottom:0}h2{font-size:10pt;line-height:1.35;margin:0;padding:0.4mm 0;border-bottom:1px solid #555;break-after:avoid}
table{width:100%;border-collapse:collapse;table-layout:fixed}th,td{text-align:left;vertical-align:top;border-bottom:0.3pt solid #ddd;padding:0.1mm 0.5mm;overflow-wrap:anywhere}th{width:53%;font-weight:400}tr{break-inside:avoid}
.metadata-grid{display:grid;grid-template-columns:1fr 1fr;gap:3mm}.metadata-grid th{width:40%}
.payments{break-inside:avoid}.attestation{font-size:9pt;margin:1mm 0 0;line-height:1.4}${letterhead.css}
</style></head><body>${letterhead.headerHtml}<h1>${escape(labels.title)}</h1>${live ? "" : `<p class="test-notice">${escape(labels.testNotice)}</p>`}${saleVoucherSections(
    sale,
    language,
  )
    .map(
      (section) =>
        `<section class="${section.id}"><h2>${escape(section.title)}</h2>${
          section.id === "metadata"
            ? table(section.rows.slice(0, 2)) +
              `<div class="metadata-grid">${table(section.rows.slice(2).filter((_, index) => index % 2 === 0))}${table(section.rows.slice(2).filter((_, index) => index % 2 === 1))}</div>`
            : table(section.rows)
        }${section.note ? `<p class="attestation">${escape(section.note)}</p>` : ""}</section>`,
    )
    .join("")}${letterhead.footerHtml}</body></html>`;
}
