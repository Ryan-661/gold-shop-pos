import en from "../../locales/en.json";
import my from "../../locales/my.json";
import { formatExactPreviewValue } from "../../app/jewelryPreviewModel";
import { exactRational } from "../common";
import { formatSaleVoucherTime } from "../gold/saleVoucher";
import type { SavedExpense } from "../../services/shopExpenses";
import { captureExpenseCommand, type ExpenseCommand } from "./shopExpenses";

const formatMmk = (whole: string) =>
  formatExactPreviewValue(exactRational(whole, "1"));

export function expenseVoucherSections(
  input: ExpenseCommand,
  language: "en" | "my",
  reference: string | null = null,
  atUtc: string | null = null,
) {
  const c = captureExpenseCommand(input);
  const all = language === "my" ? my : en;
  const t = all.expenses;
  return [
    {
      id: "metadata",
      title: t.metadata,
      rows: [
        [t.reference, reference ?? t.unassigned],
        ...(atUtc
          ? [[t.date, formatSaleVoucherTime(atUtc, language)] as const]
          : [[t.businessDate, c.date] as const]),
        [t.category, t.categories[c.category]],
        [t.payee, c.payee],
        [t.description, c.description],
      ] as readonly (readonly [string, string])[],
    },
    {
      id: "payments",
      title: t.payments,
      rows: [
        [t.totalMmk, formatMmk(c.totalMmk)],
        [t.cash, formatMmk(c.payment.cash)],
        [t.mmqr, formatMmk(c.payment.mmqr)],
        [t.bank, formatMmk(c.payment.bank)],
        ...(c.payment.provider
          ? [[t.provider, c.payment.provider] as const]
          : []),
      ] as readonly (readonly [string, string])[],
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

export function expenseVoucherHtml(
  record: SavedExpense,
  language: "en" | "my",
  font: string,
): string {
  const t = (language === "my" ? my : en).expenses;
  return `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'"><title>${escape(record.reference)}</title><style>
@font-face{font-family:Myanmar;src:url(${font});unicode-range:U+1000-109F,U+A9E0-A9FF,U+AA60-AA7F}
@page{size:A5;margin:9mm;@top-left{content:${css(record.reference)};font:9pt Arial,Myanmar,sans-serif;width:70%;text-align:left}@top-right{content:${css(t.page + " ")} counter(page) " / " counter(pages);font:9pt Arial,Myanmar,sans-serif;text-align:right}}
*{box-sizing:border-box}body{margin:0;font:10pt/1.35 Arial,Myanmar,sans-serif;color:#111}h1{font-size:13pt;line-height:1.4;margin:0 0 2mm}section{margin:0 0 1mm}section:last-child{margin-bottom:0}h2{font-size:10pt;line-height:1.35;margin:0;padding:.4mm 0;border-bottom:1px solid #555;break-after:avoid}p{font-size:9pt;margin:1mm 0;line-height:1.4}table{width:100%;border-collapse:collapse;table-layout:fixed}th,td{text-align:left;vertical-align:top;overflow-wrap:anywhere;padding:.1mm .5mm;border-bottom:.3pt solid #ddd}th{width:53%;font-weight:400}tr{break-inside:avoid}.payments{break-inside:avoid}
</style></head><body><h1>${escape(t.voucherTitle)} — ${escape(record.reference)}</h1><p>${escape(t.voucherNotice)}</p>${expenseVoucherSections(
    record.prepared.command,
    language,
    record.reference,
    record.atUtc,
  )
    .map(
      (s) =>
        `<section class="${s.id}"><h2>${escape(s.title)}</h2>${table(s.rows)}${
          s.id === "payments" ? `<p>${escape(t.footerNote)}</p>` : ""
        }</section>`,
    )
    .join("")}</body></html>`;
}
