import { wholeSaleMmk } from "./jewelryCheckout";
import en from "../../locales/en.json";
import my from "../../locales/my.json";
import { formatExactPreviewValue } from "../../app/jewelryPreviewModel";
import { formatSaleVoucherTime } from "./saleVoucher";
import {
  captureExchangeCommand,
  exchangeChange,
  type ExchangeCommand,
} from "./goldExchange";
import type { SavedExchange } from "../../services/goldExchange";
import type { ManualInventoryMeasurement } from "./inventoryRegistration";
import { shopLetterheadParts } from "../shopLetterhead";
import type { ShopProfileDraft } from "../shopProfile";
const escape = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
export const formatExchangeMmk = (v: string) =>
  formatExactPreviewValue(wholeSaleMmk(v));
export function exchangeStatementSections(
  input: ExchangeCommand,
  language: "en" | "my",
  record?: SavedExchange,
  referenceStatus: "unassigned" | "unknown" = "unassigned",
) {
  const c = captureExchangeCommand(input),
    all = language === "my" ? my : en,
    t = all.exchange,
    s = c.review.sale,
    b = c.review.buyback;
  const measure = (v: ManualInventoryMeasurement | null) =>
    v === null
      ? all.inventory.unknown
      : v.unit === "gram"
        ? v.enteredText + " g"
        : (["kyattha", "pae", "yway"] as const)
            .map((k) => v.components[k] + " " + all.jewelryPreview.units[k])
            .join(" ");
  const f = formatExactPreviewValue;
  const sections = [
    {
      id: "metadata",
      title: t.customer,
      rows: [
        [
          t.saleReference,
          record?.saleReference ??
            (referenceStatus === "unknown"
              ? all.buyback.referenceUnknown
              : all.buyback.unassigned),
        ],
        [
          t.buybackReference,
          record?.buybackReference ??
            (referenceStatus === "unknown"
              ? all.buyback.referenceUnknown
              : all.buyback.unassigned),
        ],
        [
          t.savedTime,
          formatSaleVoucherTime(record?.atUtc ?? c.review.atUtc, language),
        ],
        [all.buyback.sellerName, c.customer.name],
        [all.buyback.address, c.customer.address],
        ...(c.customer.phone ? [[all.buyback.phone, c.customer.phone]] : []),
      ],
    },
    {
      id: "sale",
      title: t.newItem,
      rows: [
        [t.item, s.item.draft.title],
        [all.inventory.lookupCode, s.item.lookupCode],
        [t.purity, s.item.purity!.names[language]],
        [t.originalNet, measure(s.item.draft.measurements.netGold)],
        [t.netGrams, f(s.checkout.physicalGrams)],
        [t.netYway, f(s.checkout.physicalYway)],
        [t.allowance, f(s.checkout.allowanceYway)],
        [t.chargeable, f(s.checkout.sellingYway)],
        [t.sellRate, f(s.rate.current!.quote.mmkPerKyattha)],
        [t.goldValue, f(s.checkout.goldMmk)],
        [t.stoneCharge, f(s.checkout.stoneCharge)],
        [t.extraCharge, f(s.checkout.extraCharge)],
        [t.discount, f(s.checkout.discount)],
        [t.subtotal, f(s.checkout.subtotal)],
        [t.rounded, f(s.checkout.defaultRounded)],
        [t.roundAdjustment, f(s.checkout.roundingDifference)],
        [t.negotiated, f(s.checkout.negotiatedAdjustment)],
        [t.saleTotal, formatExchangeMmk(c.review.amounts.sale)],
      ],
    },
    {
      id: "buyback",
      title: t.oldGold,
      rows: [
        [t.item, b.entry.description],
        [t.source, all.buyback.sources[b.entry.source]],
        [
          all.buyback.originalReference,
          b.entry.originalReference ?? all.buyback.unknown,
        ],
        [t.purity, b.rate.current!.quote.purity.names[language]],
        [t.originalNet, measure(b.entry.measurements.netGold)],
        [all.inventory.fields.gross, measure(b.entry.measurements.gross)],
        [all.inventory.fields.stone, measure(b.entry.measurements.stone)],
        [t.netGrams, f(b.calculation.physicalGrams)],
        [t.netYway, f(b.calculation.physicalYway)],
        [t.buyRate, f(b.rate.current!.quote.mmkPerKyattha)],
        [t.goldValue, f(b.calculation.goldMmk)],
        [t.deduction, f(b.calculation.deductionMmk)],
        [t.reason, b.entry.deductionReason ?? all.buyback.unknown],
        [t.subtotal, f(b.calculation.afterDeductionMmk)],
        [t.rounded, f(b.calculation.defaultRoundedMmk)],
        [t.roundAdjustment, f(b.calculation.roundingAdjustmentMmk)],
        [t.negotiated, f(b.calculation.negotiatedAdjustmentMmk)],
        [t.buybackTotal, formatExchangeMmk(c.review.amounts.buyback)],
        [
          all.buyback.stoneTreatment,
          all.buyback.stoneTreatments[b.entry.stoneTreatment],
        ],
      ],
    },
    {
      id: "payments",
      title: t.settlement,
      rows: [
        [t.offset, formatExchangeMmk(c.review.amounts.offset)],
        [t.direction, t[c.review.amounts.direction]],
        [t.customerPays, formatExchangeMmk(c.review.amounts.customerPays)],
        [t.shopPays, formatExchangeMmk(c.review.amounts.shopPays)],
        [all.buyback.cash, formatExchangeMmk(c.payment.cash)],
        [t.tender, formatExchangeMmk(c.payment.tender)],
        [t.change, formatExchangeMmk(exchangeChange(c))],
        [all.buyback.mmqr, formatExchangeMmk(c.payment.mmqr)],
        [all.buyback.bank, formatExchangeMmk(c.payment.bank)],
        ...(c.payment.provider
          ? [[all.buyback.provider, c.payment.provider]]
          : []),
      ],
    },
  ];
  return sections.map((s) => ({
    ...s,
    rows: s.rows.map((row) => [row[0]!, row[1]!] as const),
  }));
}
export function exchangeStatementHtml(
  record: SavedExchange,
  language: "en" | "my",
  font: string,
  live = false,
  shopProfile?: ShopProfileDraft | null,
) {
  const t = (language === "my" ? my : en).exchange,
    ref = record.saleReference + " / " + record.buybackReference;
  const css = (s: string) => JSON.stringify(s).replace(/</g, "\\3c ");
  const letterhead = shopLetterheadParts(shopProfile, language);
  return `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline';font-src data:;base-uri 'none';form-action 'none'"><title>${escape(ref)}</title><style>@font-face{font-family:Myanmar;src:url(${font})}@page{size:A5;margin:11mm 9mm;@top-left{content:${css(ref)};font:8pt Arial,Myanmar}@top-right{content:counter(page) " / " counter(pages);font:9pt Arial}}*{box-sizing:border-box}body{margin:0;font:10pt/${language === "my" ? "1.58" : "1.35"} Arial,Myanmar,sans-serif}h1{font-size:14pt;margin:0 0 2mm}h2{font-size:11pt;margin:2mm 0 1mm;break-after:avoid}table{border-collapse:collapse;width:100%;table-layout:fixed}th,td{padding:.15mm 1mm;text-align:left;vertical-align:top;border-bottom:1px solid #ddd;overflow-wrap:anywhere}th{width:55%;font-weight:400}tr{break-inside:avoid}.payments{break-inside:avoid}p{font-size:9pt}${letterhead.css}</style></head><body>${letterhead.headerHtml}<h1>${escape(t.statement)}</h1>${live ? "" : `<p>${escape(t.notice)}</p>`}${exchangeStatementSections(
    record.prepared.command,
    language,
    record,
  )
    .map(
      (s) =>
        `<section class="${s.id}"><h2>${escape(s.title)}</h2><table>${s.rows.map(([k, v]) => `<tr><th scope="row">${escape(k)}</th><td>${escape(v)}</td></tr>`).join("")}</table>${s.id === "payments" ? `<p>${escape(t.custody)}</p>` : ""}</section>`,
    )
    .join("")}${letterhead.footerHtml}</body></html>`;
}
