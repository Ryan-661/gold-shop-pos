import {
  jewelryTagsHtml,
  type JewelryTagLayout,
  type JewelryTagPrintItem,
  type JewelryTagSymbology,
} from "../../src/core/gold/jewelryTagPrint.js";
import type { ShopProfileDraft } from "../../src/core/shopProfile.js";
import type { OwnerSessions } from "../ownerSession.js";
import { printTagWindow } from "../printers/print.js";
import type { PrinterRoutingStore } from "../printers/store.js";
import { savedDocumentWindow } from "../sales/printing.js";

export async function printJewelryTags(
  entries: readonly JewelryTagPrintItem[],
  options: {
    readonly layout: JewelryTagLayout;
    readonly symbology: JewelryTagSymbology;
    readonly language: "en" | "my";
    readonly startOffset?: number;
    readonly shopProfile?: ShopProfileDraft | null;
  },
  sessions?: OwnerSessions,
  routing?: PrinterRoutingStore,
): Promise<boolean> {
  const shopName =
    options.language === "my"
      ? options.shopProfile?.nameMy || options.shopProfile?.nameEn || undefined
      : options.shopProfile?.nameEn || options.shopProfile?.nameMy || undefined;
  const doc = await savedDocumentWindow(
    `tags-print-${entries.length}`,
    (font) =>
      jewelryTagsHtml(entries, {
        layout: options.layout,
        symbology: options.symbology,
        language: options.language,
        fontDataUrl: font,
        ...(shopName ? { shopName } : {}),
        ...(options.startOffset !== undefined
          ? { startOffset: options.startOffset }
          : {}),
      }),
  );
  return printTagWindow(doc, options.layout, sessions, routing);
}
