import { savedDocumentWindow } from "../sales/printing.js";
import { pawnTicketHtml } from "../../src/core/pawn/ticket.js";
import type { PawnDetail } from "../../src/services/pawnDesk.js";
export function savedPawnTicketWindow(
  detail: PawnDetail,
  language: "en" | "my",
) {
  return savedDocumentWindow(`pawn-print-${detail.state.contract.id}`, (font) =>
    pawnTicketHtml(detail, language, font),
  );
}
export async function printPawnTicket(
  detail: PawnDetail,
  language: "en" | "my",
) {
  const window = await savedPawnTicketWindow(detail, language);
  try {
    return await new Promise<boolean>((resolve) =>
      window.webContents.print(
        { silent: false, pageSize: "A5", printBackground: true },
        (success) => resolve(success),
      ),
    );
  } finally {
    window.destroy();
  }
}
