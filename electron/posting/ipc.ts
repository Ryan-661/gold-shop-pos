import { ownerSessionRequest } from "../sessionRequest.js";
import { ipcMain, type BrowserWindow } from "electron";
import { isLocalMainFrameSender } from "../ipcSender.js";
import { AuthorizationDeniedError } from "../../src/services/trustedAuthorization.js";
import type { PostingResult } from "../../src/services/operationalPosting.js";
import { fields, PostingFailure } from "./evidence.js";
import type { OperationalPostingStore } from "./store.js";
import { capturePassphrase } from "../rates/credentials.js";

export const postingPendingKey = "gold-shop-posting-pending-v1";
export async function postingResult<T>(
  work: () => T | Promise<T>,
): Promise<PostingResult<T>> {
  try {
    return { ok: true, value: await work() };
  } catch (e) {
    return {
      ok: false,
      error:
        e instanceof AuthorizationDeniedError
          ? "authorization_denied"
          : e instanceof PostingFailure
            ? e.code
            : "posting_storage",
    };
  }
}
export function attachPostingIpc(
  window: BrowserWindow,
  store: OperationalPostingStore,
  development: boolean,
) {
  store.setBrowserPending(() =>
    window.webContents.executeJavaScript(
      `({sale:localStorage.getItem("pos-jewelry-sale-pending-v1"),inventory:localStorage.getItem("gold-shop-pos:inventory-pending-v1"),posting:localStorage.getItem(${JSON.stringify(postingPendingKey)})})`,
    ),
  );
  const handle = (
    name: string,
    keys: readonly string[],
    work: (d: Record<string, unknown>) => unknown,
  ) => {
    ipcMain.handle(`pos-posting:${name}`, (event, input: unknown) =>
      postingResult(() => {
        if (!isLocalMainFrameSender(event, window, development))
          throw new AuthorizationDeniedError();
        return ownerSessionRequest(
          store.owner,
          window,
          "pos-posting:" + name,
          input,
          (captured) => work(fields(captured, keys)),
        );
      }),
    );
  };
  handle("status", [], () => store.status());
  handle("review", ["expectedDigest", "readiness", "passphrase"], (d) =>
    store.review(
      d.expectedDigest,
      d.readiness,
      capturePassphrase(d.passphrase),
    ),
  );
  handle("prepare", ["command", "passphrase"], (d) =>
    store.prepare(d.command, capturePassphrase(d.passphrase)),
  );
  for (const action of ["commit", "recover", "abandon"] as const)
    handle(action, ["requestId", "passphrase"], (d) =>
      store[action](d.requestId, capturePassphrase(d.passphrase)),
    );
  handle("activate-live", ["reason", "passphrase"], (d) =>
    store.activateLive(d.reason, capturePassphrase(d.passphrase)),
  );
  handle("deactivate-live", ["reason", "passphrase"], (d) =>
    store.deactivateLive(d.reason, capturePassphrase(d.passphrase)),
  );
  return () => {
    for (const name of [
      "status",
      "review",
      "prepare",
      "commit",
      "recover",
      "abandon",
      "activate-live",
      "deactivate-live",
    ])
      ipcMain.removeHandler(`pos-posting:${name}`);
  };
}
