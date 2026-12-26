import en from "../locales/en.json";
import my from "../locales/my.json";
import { countReport, type StockCount } from "./stocktaking";
import { formatExactPreviewValue } from "../app/jewelryPreviewModel";
import { requireInventoryNetGoldGrams } from "./gold/inventoryRegistration";
import { shopLetterheadParts } from "./shopLetterhead";
import type { ShopProfileDraft } from "./shopProfile";

export function stocktakingRows(count: StockCount, language: "en" | "my") {
  const t = (language === "my" ? my : en).stocktaking,
    report = countReport(count),
    found = new Set(report.found.map((i) => i.id));
  return [
    ...count.expected.map((item) => [
      count.tags?.[item.id]
        ? `${count.tags[item.id]} (${item.lookupCode})`
        : item.lookupCode,
      item.draft.title,
      item.purity?.names[language] ?? t.unknown,
      item.measurements.netGold
        ? formatExactPreviewValue(requireInventoryNetGoldGrams(item))
        : t.unknown,
      found.has(item.id) ? t.found : t.missing,
    ]),
    ...count.observations
      .filter((o) => o.kind !== "found")
      .map((o) => [o.code, t[o.kind], t.unknown, t.unknown, t[o.kind]]),
  ];
}
const escape = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
export function stocktakingHtml(
  count: StockCount,
  language: "en" | "my",
  font: string,
  live = false,
  shopProfile?: ShopProfileDraft | null,
) {
  const t = (language === "my" ? my : en).stocktaking,
    r = countReport(count),
    letterhead = shopLetterheadParts(shopProfile, language, {
      includeFooter: false,
    });
  return `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'"><title>${escape(count.id)}</title><style>
@font-face{font-family:Myanmar;src:url(${font})}@page{size:A5;margin:12mm 8mm;@top-left{content:"${count.id}";font:8pt Arial}@top-right{content:counter(page) " / " counter(pages);font:8pt Arial}}body{font:10pt/1.5 Arial,Myanmar,sans-serif}h1{font-size:14pt}table{width:100%;border-collapse:collapse;table-layout:fixed}td,th{font-size:9pt;overflow-wrap:anywhere;text-align:left;border-bottom:1px solid #aaa;padding:2mm}tr{break-inside:avoid}thead{display:table-header-group}${letterhead.css}
</style></head><body>${letterhead.headerHtml}<h1>${escape(t.title)}</h1><p>${escape(count.id)} — ${escape(count.finalizedAtUtc ? t.finalized : count.stale ? t.stale : t.open)}</p><p>${escape(live ? t.boundaryLive : t.boundary)}</p><p>${escape(t.started)}: ${escape(count.startedAtUtc)} / ${escape(t.finished)}: ${escape(count.finalizedAtUtc ?? t.unrecorded)}</p><p>${escape(t.expected)}: ${r.expectedTotals.pieces}; ${escape(t.found)}: ${r.foundTotals.pieces}; ${escape(t.missing)}: ${r.missingTotals.pieces}</p><p>${escape(t.knownNet)}: ${escape(formatExactPreviewValue(r.expectedTotals.knownGrams))} g; ${escape(t.unknownNet)}: ${r.expectedTotals.unknown}</p><table><thead><tr>${[t.code, t.item, t.purity, t.netGrams, t.result].map((v) => `<th>${escape(v)}</th>`).join("")}</tr></thead><tbody>${stocktakingRows(
    count,
    language,
  )
    .map(
      (row) => `<tr>${row.map((v) => `<td>${escape(v)}</td>`).join("")}</tr>`,
    )
    .join("")}</tbody></table></body></html>`;
}
