import { ownerSessionRequest } from "../sessionRequest.js";
import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from "electron";
import { isLocalMainFrameSender } from "../ipcSender.js";
import { AuthorizationDeniedError } from "../../src/services/trustedAuthorization.js";
import { PawnError, pawnFail, pawnFields } from "../../src/core/pawn/desk.js";
import type { PawnResult } from "../../src/services/pawnDesk.js";
import type { PawnStore } from "./store.js";
import { printPawnTicket } from "./printing.js";
import type { ShopProfileStore } from "../shopProfile/store.js";
import type { PrinterRoutingStore } from "../printers/store.js";
export async function pawnApiResult<T>(
  work: () => T | Promise<T>,
): Promise<PawnResult<T>> {
  try {
    return { ok: true, value: await work() };
  } catch (e) {
    return {
      ok: false,
      error:
        e instanceof AuthorizationDeniedError
          ? "authorization_denied"
          : e instanceof PawnError
            ? e.code
            : "pawn_storage_unavailable",
      field:
        e instanceof PawnError &&
        (/^(name|address|phone|description|location|amount|purityId|date|measurements)$/.test(
          e.field,
        ) ||
          /^(gross|stone|netGold)(\.(kyattha|pae|yway))?$/.test(e.field))
          ? e.field
          : "record",
    };
  }
}
export function attachPawnIpc(
  window: BrowserWindow,
  store: PawnStore,
  development: boolean,
  printer = printPawnTicket,
  shopProfile?: ShopProfileStore,
  routing?: PrinterRoutingStore,
) {
  const guard = (event: IpcMainInvokeEvent) => {
    if (!isLocalMainFrameSender(event, window, development))
      throw new AuthorizationDeniedError();
  };
  const handle = (name: string, work: (input: unknown) => unknown) =>
    ipcMain.handle(`pos-pawn:${name}`, (event, input: unknown) =>
      pawnApiResult(() => {
        guard(event);
        return ownerSessionRequest(
          store.owner,
          window,
          "pos-pawn:" + name,
          input,
          work,
        );
      }),
    );
  ipcMain.handle("pos-pawn:status", (event) => {
    guard(event);
    return store.status();
  });
  handle("list", (input) => {
    const d = pawnFields(input, ["search", "passphrase"]);
    return store.list(d.search, d.passphrase as string);
  });
  handle("detail", (input) => {
    const d = pawnFields(input, ["id", "passphrase"]);
    return store.detail(d.id, d.passphrase as string);
  });
  for (const kind of ["review", "prepare"] as const)
    handle(kind, (input) => {
      const d = pawnFields(input, ["command", "passphrase"]);
      return store[kind](d.command, d.passphrase as string);
    });
  handle("pending", (input) => {
    const d = pawnFields(input, ["passphrase"]);
    return store.pending(d.passphrase as string);
  });
  for (const kind of ["recover", "abandon"] as const)
    handle(kind, (input) => {
      const d = pawnFields(input, ["id", "passphrase"]);
      return store[kind](d.id, d.passphrase as string);
    });
  handle("commit", (input) => {
    const d = pawnFields(input, ["id", "reviewed", "passphrase"]);
    return store.commit(d.id, d.reviewed, d.passphrase as string);
  });
  handle("print", async (input) => {
    const d = pawnFields(input, ["id", "language", "passphrase"]);
    if (d.language !== "en" && d.language !== "my") return pawnFail();
    const saved = await store.detail(d.id, d.passphrase as string, true);
    try {
      return {
        printed: await printer(
          saved,
          d.language,
          store.owner.sessions,
          store.owner.isLiveOperational(),
          shopProfile?.read() ?? null,
          routing,
        ),
      };
    } catch {
      return pawnFail("pawn_print_failed");
    }
  });
  return () => {
    for (const name of [
      "status",
      "list",
      "detail",
      "review",
      "prepare",
      "pending",
      "recover",
      "commit",
      "abandon",
      "print",
    ])
      ipcMain.removeHandler(`pos-pawn:${name}`);
  };
}
