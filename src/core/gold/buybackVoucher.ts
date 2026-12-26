import en from "../../locales/en.json";
import my from "../../locales/my.json";
import { formatExactPreviewValue } from "../../app/jewelryPreviewModel";
import {
  captureBuybackCommand,
  type BuybackCommand,
  type BuybackCalculation,
} from "./customerBuyback";
import { wholeSaleMmk } from "./jewelryCheckout";
import { formatSaleVoucherTime } from "./saleVoucher";
import type { SavedBuyback } from "../../services/customerBuyback";
import { shopLetterheadParts } from "../shopLetterhead";
import type { ShopProfileDraft } from "../shopProfile";
export function buybackVoucherSections(
  input: BuybackCommand,
  language: "en" | "my",
  reference: string | null = null,
  atUtc: string | null = null,
) {
  const c = captureBuybackCommand(input, input.exchange),
    all = language === "my" ? my : en,
    t = all.buyback,
    calc = c.review.calculation;
  const rows = (keys: readonly Exclude<keyof BuybackCalculation, "policy">[]) =>
    keys.map((k) => [t[k], formatExactPreviewValue(calc[k])] as const);
  const original = Object.entries(c.review.entry.measurements).map(
    ([key, value]) =>
      [
        all.inventory.fields[key as "gross" | "stone" | "netGold"],
        value === null
          ? t.unknown
          : value.unit === "gram"
            ? value.enteredText + " g"
            : (["kyattha", "pae", "yway"] as const)
                .map(
                  (k) =>
                    value.components[k] + " " + all.jewelryPreview.units[k],
                )
                .join(" "),
      ] as const,
  );
  return [
    {
      id: "metadata",
      title: t.metadata,
      rows: [
        [t.reference, reference ?? t.unassigned],
        ...(atUtc
          ? [[t.date, formatSaleVoucherTime(atUtc, language)] as const]
          : []),
        [t.sellerName, c.customer.name],
        [t.address, c.customer.address],
        ...(c.customer.phone ? [[t.phone, c.customer.phone] as const] : []),
        [t.description, c.review.entry.description],
        [t.source, t.sources[c.review.entry.source]],
        [t.originalReference, c.review.entry.originalReference ?? t.unknown],
        [t.stoneTreatment, t.stoneTreatments[c.review.entry.stoneTreatment]],
      ] as readonly (readonly [string, string])[],
    },
    {
      id: "weights",
      title: t.weights,
      rows: [
        ...original,
        [t.physicalGrams, formatExactPreviewValue(calc.physicalGrams)],
        [t.physicalYway, formatExactPreviewValue(calc.physicalYway)],
        [t.purity, c.review.rate.current!.quote.purity.names[language]],
        [
          t.rate,
          formatExactPreviewValue(c.review.rate.current!.quote.mmkPerKyattha),
        ],
      ] as readonly (readonly [string, string])[],
    },
    {
      id: "amounts",
      title: t.amounts,
      rows: [
        ...(c.exchange
          ? ([[all.exchange.offset, c.exchange.offset]] as const)
          : []),
        ...rows([
          "goldMmk",
          "deductionMmk",
          "afterDeductionMmk",
          "defaultRoundedMmk",
          "roundingAdjustmentMmk",
          "negotiatedAdjustmentMmk",
          "payableMmk",
        ]),
        ...(c.review.entry.deductionReason
          ? [[t.deductionReason, c.review.entry.deductionReason] as const]
          : []),
      ],
    },
    {
      id: "payments",
      title: t.payments,
      rows: (["cash", "mmqr", "bank"] as const)
        .map(
          (k) =>
            [
              t[k],
              formatExactPreviewValue(wholeSaleMmk(c.payment[k])),
            ] as const,
        )
        .concat(c.payment.provider ? [[t.provider, c.payment.provider]] : []),
    },
  ];
}
const escape = (v: string) =>
  v.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
const css = (v: string) =>
  '"' +
  v.replace(
    /[\\"<>\n\r\f]/g,
    (c) => "\\" + c.codePointAt(0)!.toString(16) + " ",
  ) +
  '"';
const table = (rows: readonly (readonly [string, string])[]) =>
  `<table>${rows.map(([k, v]) => `<tr><th scope="row">${escape(k)}</th><td>${escape(v)}</td></tr>`).join("")}</table>`;
export function buybackVoucherHtml(
  record: SavedBuyback,
  language: "en" | "my",
  font: string,
  live = false,
  shopProfile?: ShopProfileDraft | null,
): string {
  const t = (language === "my" ? my : en).buyback;
  const letterhead = shopLetterheadParts(shopProfile, language);
  return `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'"><title>${escape(record.reference)}</title><style>
@font-face{font-family:Myanmar;src:url(${font});unicode-range:U+1000-109F,U+A9E0-A9FF,U+AA60-AA7F}
@page{size:A5;margin:9mm;@top-left{content:${css(record.reference)};font:9pt Arial,Myanmar,sans-serif;width:70%;text-align:left}@top-right{content:${css(t.page + " ")} counter(page) " / " counter(pages);font:9pt Arial,Myanmar,sans-serif;text-align:right}}
*{box-sizing:border-box}body{margin:0;font:10pt/1.35 Arial,Myanmar,sans-serif;color:#111}h1{font-size:13pt;line-height:1.4;margin:0 0 2mm}section{margin:0 0 1mm}section:last-child{margin-bottom:0}h2{font-size:10pt;line-height:1.35;margin:0;padding:.4mm 0;border-bottom:1px solid #555;break-after:avoid}p{font-size:9pt;margin:1mm 0;line-height:1.4}table{width:100%;border-collapse:collapse;table-layout:fixed}th,td{text-align:left;vertical-align:top;overflow-wrap:anywhere;padding:.1mm .5mm;border-bottom:.3pt solid #ddd}th{width:53%;font-weight:400}tr{break-inside:avoid}.payments{break-inside:avoid}${letterhead.css}
</style></head><body>${letterhead.headerHtml}<h1>${escape(t.voucherTitle)} — ${escape(record.reference)}</h1>${live ? "" : `<p>${escape(t.voucherNotice)}</p>`}${buybackVoucherSections(
    record.prepared.command,
    language,
    record.reference,
    record.atUtc,
  )
    .map(
      (s) =>
        `<section class="${s.id}"><h2>${escape(s.title)}</h2>${table(s.rows)}${
          s.id === "payments" ? `<p>${escape(t.custodyNote)}</p>` : ""
        }</section>`,
    )
    .join("")}${letterhead.footerHtml}</body></html>`;
}
