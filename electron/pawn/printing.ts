import { savedDocumentWindow } from "../sales/printing.js";
import type { OwnerSessions } from "../ownerSession.js";
import { pawnTicketHtml } from "../../src/core/pawn/ticket.js";
import type { ShopProfileDraft } from "../../src/core/shopProfile.js";
import type { PawnDetail } from "../../src/services/pawnDesk.js";
import { printA5Window } from "../printers/print.js";
import type { PrinterRoutingStore } from "../printers/store.js";
export function savedPawnTicketWindow(
  detail: PawnDetail,
  language: "en" | "my",
  live = false,
  shopProfile?: ShopProfileDraft | null,
) {
  return savedDocumentWindow(`pawn-print-${detail.state.contract.id}`, (font) =>
    pawnTicketHtml(detail, language, font, live, shopProfile),
  );
}
export async function printPawnTicket(
  detail: PawnDetail,
  language: "en" | "my",
  sessions?: OwnerSessions,
  live = false,
  shopProfile?: ShopProfileDraft | null,
  routing?: PrinterRoutingStore,
) {
  const window = await savedPawnTicketWindow(
    detail,
    language,
    live,
    shopProfile,
  );
  return printA5Window(window, sessions, routing);
}
