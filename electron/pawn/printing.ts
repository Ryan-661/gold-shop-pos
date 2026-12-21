import { savedDocumentWindow, guardPrintSession } from "../sales/printing.js";
import type { OwnerSessions } from "../ownerSession.js";
import { pawnTicketHtml } from "../../src/core/pawn/ticket.js";
import type { PawnDetail } from "../../src/services/pawnDesk.js";
export function savedPawnTicketWindow(
  detail: PawnDetail,
  language: "en" | "my",
  live = false,
) {
  return savedDocumentWindow(`pawn-print-${detail.state.contract.id}`, (font) =>
    pawnTicketHtml(detail, language, font, live),
  );
}
export async function printPawnTicket(
  detail: PawnDetail,
  language: "en" | "my",
  sessions?: OwnerSessions,
  live = false,
) {
  const window = await savedPawnTicketWindow(detail, language, live);
  let detach = () => {};
  try {
    detach = guardPrintSession(window, sessions);
    return await new Promise<boolean>((resolve) => {
      window.once("closed", () => resolve(false));
      window.webContents.print(
        { silent: false, pageSize: "A5", printBackground: true },
        (success) => resolve(success),
      );
    });
  } finally {
    detach();
    if (!window.isDestroyed()) window.destroy();
  }
}
