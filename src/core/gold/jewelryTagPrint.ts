import { addExact, exactRational } from "../common";
import { formatExactPreviewValue } from "../../app/jewelryPreviewModel";
import { code128Svg } from "../barcode/code128";
import { qrCodeSvg } from "../barcode/qrCode";
import type { InventoryRegistration } from "./inventoryRegistration";
import { gramsToTraditional } from "./weightConversion";

export type JewelryTagLayout = "thermal_rattail" | "a4_sheet";
export type JewelryTagSymbology = "qr" | "code128";

export interface JewelryTagPrintItem {
  readonly item: InventoryRegistration;
  readonly tagCode: string;
}

export interface JewelryTagPrintOptions {
  readonly layout: JewelryTagLayout;
  readonly symbology: JewelryTagSymbology;
  readonly language: "en" | "my";
  readonly fontDataUrl: string;
  readonly shopName?: string;
  readonly startOffset?: number;
}

const escapeHtml = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );

function formatCompactNetWeight(
  item: InventoryRegistration,
  language: "en" | "my",
): string {
  const net = item.measurements.netGold;
  if (!net) return "—";
  const parts = gramsToTraditional(
    net.conversion.exactValue,
    net.conversion.weightStandard,
  );
  const k = parts.whole.kyattha;
  const p = parts.whole.pae;
  const y = formatExactPreviewValue(
    addExact(exactRational(parts.whole.yway, "1"), parts.remainderYway),
  );
  if (language === "my") {
    return k === "0" ? `${p}ပဲ ${y}ရွေး` : `${k}ကျပ် ${p}ပဲ ${y}ရွေး`;
  }
  return k === "0" ? `${p}P ${y}Y` : `${k}K ${p}P ${y}Y`;
}

function formatCompactPurity(
  item: InventoryRegistration,
  language: "en" | "my",
): string {
  if (!item.purity) return "—";
  if (language === "my") {
    const { pae, yway } = item.purity.nominalPaeYway;
    return yway === "0" ? `${pae}ပဲ` : `${pae}ပဲ${yway}ရွေး`;
  }
  return item.purity.displayCode;
}

/**
 * Pure offline HTML+SVG renderer for:
 * - Thermal rat-tail jewelry labels (88.9 × 11 mm total, 44.5 × 11 mm left printable zone)
 * - A4 30-up sticker sheets (3 × 10 grid, 63.5 × 25.4 mm cells, optional startOffset 0..29)
 */
export function jewelryTagsHtml(
  entries: readonly JewelryTagPrintItem[],
  options: JewelryTagPrintOptions,
): string {
  const { layout, symbology, language, fontDataUrl, shopName } = options;
  const fontFace = fontDataUrl
    ? `@font-face{font-family:'MyanmarTagFont';src:url('${fontDataUrl}') format('woff2');font-weight:400 700;}`
    : "";
  const fontFamily = fontDataUrl
    ? "'MyanmarTagFont',system-ui,sans-serif"
    : "system-ui,sans-serif";

  if (layout === "thermal_rattail") {
    const labels = entries
      .map(({ item, tagCode }) => {
        const purity = formatCompactPurity(item, language);
        const weight = formatCompactNetWeight(item, language);
        if (symbology === "qr") {
          const svg = qrCodeSvg(tagCode, {
            quietModules: 2,
            className: "qr-svg",
          });
          return (
            `<div class="rt-label"><div class="rt-zone rt-qr">` +
            `<div class="rt-code-box">${svg}</div>` +
            `<div class="rt-meta">` +
            `<div class="rt-line1"><strong>${escapeHtml(tagCode)}</strong> <span>${escapeHtml(purity)}</span></div>` +
            `<div class="rt-line2">${escapeHtml(weight)}</div>` +
            `</div></div></div>`
          );
        }
        const svg = code128Svg(tagCode, {
          height: 24,
          quietModules: 8,
          className: "c128-svg",
        });
        return (
          `<div class="rt-label"><div class="rt-zone rt-c128">` +
          `<div class="rt-bar-wrap">${svg}</div>` +
          `<div class="rt-caption">${escapeHtml(tagCode)} · ${escapeHtml(purity)} · ${escapeHtml(weight)}</div>` +
          `</div></div>`
        );
      })
      .join("");

    return `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'"><title>Jewelry Tags</title><style>
${fontFace}
@page{size:88.9mm 11mm;margin:0}
*{box-sizing:border-box}
html,body{margin:0;padding:0;background:#fff;color:#000;font-family:${fontFamily}}
.rt-label{width:88.9mm;height:11mm;page-break-after:always;overflow:hidden;display:flex;align-items:stretch}
.rt-label:last-child{page-break-after:auto}
.rt-zone{width:44.5mm;height:11mm;padding:0.6mm 1mm;overflow:hidden}
.rt-qr{display:flex;align-items:center;gap:1.2mm}
.rt-code-box{width:9.5mm;height:9.5mm;flex:0 0 9.5mm}
.qr-svg{width:100%;height:100%;display:block}
.rt-meta{min-width:0;flex:1;display:flex;flex-direction:column;justify-content:center;gap:0.4mm}
.rt-line1{font-size:6.8pt;line-height:1.15;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rt-line2{font-size:6.6pt;line-height:1.15;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rt-c128{display:flex;flex-direction:column;justify-content:center;align-items:center;gap:0.3mm}
.rt-bar-wrap{width:42mm;height:5.8mm}
.c128-svg{width:100%;height:100%;display:block}
.rt-caption{font-size:5.8pt;line-height:1.15;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:42.5mm}
</style></head><body>${labels}</body></html>`;
  }

  // A4 30-up sticker sheet (3 columns × 10 rows = 63.5 × 25.4 mm cells)
  const offset = Math.max(
    0,
    Math.min(29, Math.trunc(options.startOffset ?? 0)),
  );
  const blanks = Array.from(
    { length: offset },
    () => `<div class="a4-cell a4-blank"></div>`,
  ).join("");
  const cells = entries
    .map(({ item, tagCode }) => {
      const purity = formatCompactPurity(item, language);
      const weight = formatCompactNetWeight(item, language);
      const svg =
        symbology === "qr"
          ? qrCodeSvg(tagCode, { quietModules: 2, className: "a4-qr" })
          : code128Svg(tagCode, {
              height: 28,
              quietModules: 8,
              className: "a4-c128",
            });
      return (
        `<div class="a4-cell">` +
        (shopName ? `<div class="a4-shop">${escapeHtml(shopName)}</div>` : "") +
        `<div class="a4-body ${symbology === "qr" ? "a4-body-qr" : "a4-body-c128"}">` +
        `<div class="a4-code">${svg}</div>` +
        `<div class="a4-info">` +
        `<div class="a4-tag">${escapeHtml(tagCode)}</div>` +
        `<div class="a4-sub">${escapeHtml(purity)} · ${escapeHtml(weight)}</div>` +
        `<div class="a4-title">${escapeHtml(item.draft.title)}</div>` +
        `</div></div></div>`
      );
    })
    .join("");

  return `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'"><title>Jewelry Tags A4</title><style>
${fontFace}
@page{size:A4;margin:10mm 8mm}
*{box-sizing:border-box}
html,body{margin:0;padding:0;background:#fff;color:#000;font-family:${fontFamily}}
.a4-grid{display:grid;grid-template-columns:repeat(3,63.5mm);grid-auto-rows:25.4mm;gap:1.5mm 2mm;justify-content:center}
.a4-cell{width:63.5mm;height:25.4mm;border:0.25pt dashed #bbb;padding:1.4mm 2mm;overflow:hidden;break-inside:avoid;display:flex;flex-direction:column;justify-content:center}
.a4-blank{border-color:transparent}
.a4-shop{font-size:5.8pt;font-weight:700;line-height:1.15;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-bottom:0.5mm}
.a4-body-qr{display:flex;align-items:center;gap:2mm;min-height:0}
.a4-body-qr .a4-code{width:16mm;height:16mm;flex:0 0 16mm}
.a4-qr{width:100%;height:100%;display:block}
.a4-body-c128{display:flex;flex-direction:column;gap:0.6mm}
.a4-body-c128 .a4-code{width:58mm;height:8.5mm}
.a4-c128{width:100%;height:100%;display:block}
.a4-info{min-width:0;flex:1}
.a4-tag{font-size:8pt;font-weight:700;line-height:1.2}
.a4-sub{font-size:7pt;line-height:1.25}
.a4-title{font-size:6.2pt;line-height:1.2;color:#333;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
</style></head><body><div class="a4-grid">${blanks}${cells}</div></body></html>`;
}
