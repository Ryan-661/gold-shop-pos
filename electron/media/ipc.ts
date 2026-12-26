import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from "electron";
import { ownerSessionRequest } from "../sessionRequest.js";
import { isLocalMainFrameSender } from "../ipcSender.js";
import { AuthorizationDeniedError } from "../../src/services/trustedAuthorization.js";
import { saleFields, SaleError } from "../../src/core/gold/jewelryCheckout.js";
import {
  captureMediaTarget,
  MediaAttachmentError,
} from "../../src/core/mediaAttachment.js";
import type { MediaAttachmentResult } from "../../src/services/mediaAttachments.js";
import type { MediaStore } from "./store.js";

async function apiResult<T>(
  work: () => T | Promise<T>,
): Promise<MediaAttachmentResult<T>> {
  try {
    return { ok: true, value: await work() };
  } catch (error) {
    if (error instanceof AuthorizationDeniedError)
      return { ok: false, error: "authorization_denied" };
    if (error instanceof MediaAttachmentError)
      return { ok: false, error: error.code };
    if (error instanceof SaleError)
      return { ok: false, error: "invalid_media_input" };
    return { ok: false, error: "media_storage_unavailable" };
  }
}

export function attachMediaIpc(
  window: BrowserWindow,
  store: MediaStore,
  development: boolean,
): () => void {
  const guard = (event: IpcMainInvokeEvent) => {
    if (!isLocalMainFrameSender(event, window, development))
      throw new AuthorizationDeniedError();
  };

  ipcMain.handle("pos-media:read", (event, input: unknown) =>
    apiResult(() => {
      guard(event);
      return ownerSessionRequest(
        store.owner,
        window,
        "pos-media:read",
        input,
        (captured) => {
          const target = captureMediaTarget(captured);
          return store.owner.run(
            "read_media",
            "",
            (tx) => store.read(target.targetKind, target.targetId, tx),
            () => false,
          );
        },
      );
    }),
  );

  ipcMain.handle("pos-media:attach", (event, input: unknown) =>
    apiResult(() => {
      guard(event);
      return ownerSessionRequest(
        store.owner,
        window,
        "pos-media:attach",
        input,
        (captured) => {
          const d = saleFields(captured, ["attachment", "passphrase"]);
          return store.attach(d.attachment, d.passphrase as string);
        },
      );
    }),
  );

  ipcMain.handle("pos-media:remove", (event, input: unknown) =>
    apiResult(() => {
      guard(event);
      return ownerSessionRequest(
        store.owner,
        window,
        "pos-media:remove",
        input,
        (captured) => {
          const d = saleFields(captured, [
            "targetKind",
            "targetId",
            "passphrase",
          ]);
          const target = captureMediaTarget({
            targetKind: d.targetKind,
            targetId: d.targetId,
          });
          return store.remove(
            target.targetKind,
            target.targetId,
            d.passphrase as string,
          );
        },
      );
    }),
  );

  return () => {
    ipcMain.removeHandler("pos-media:read");
    ipcMain.removeHandler("pos-media:attach");
    ipcMain.removeHandler("pos-media:remove");
  };
}
