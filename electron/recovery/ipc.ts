import {
  app,
  dialog,
  ipcMain,
  type BrowserWindow,
  type IpcMainInvokeEvent,
} from "electron";
import path from "node:path";
import { readFile, rename } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { isLocalMainFrameSender } from "../ipcSender.js";
import { AuthorizationDeniedError } from "../../src/services/trustedAuthorization.js";
import { saleFields } from "../../src/core/gold/jewelryCheckout.js";
import { capturePassphrase } from "../rates/credentials.js";
import { recoveryPassphrase, RecoveryError } from "./archive.js";
import {
  ProtectedRecoveryService,
  pendingKeys,
  type PendingBrowserState,
} from "./service.js";
import { restoreViaWorker } from "./workerRunner.js";
import type { RecoveryResult } from "../../src/services/protectedRecovery.js";
import { activateRestoredProfile } from "./activation.js";

export async function recoveryResult<T>(
  work: () => Promise<T>,
): Promise<RecoveryResult<T>> {
  try {
    return { ok: true, value: await work() };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof AuthorizationDeniedError
          ? "authorization_denied"
          : error instanceof RecoveryError
            ? error.code
            : "recovery_failed",
    };
  }
}
/** Restored pending commands remain encrypted and use their original payload/retry identity. */
export async function seedRestoredPending(
  window: BrowserWindow,
  service: ProtectedRecoveryService,
) {
  const file = path.join(service.profile, "restored-pending-v1");
  let bytes: Buffer;
  try {
    bytes = await readFile(file);
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "ENOENT"
    )
      return;
    throw new RecoveryError();
  }
  const data = saleFields(JSON.parse(service.protection.open(bytes)), [
    "sale",
    "inventory",
  ]);
  const pairs = [
    [pendingKeys[0], data.sale],
    [pendingKeys[1], data.inventory],
  ];
  const script = `(() => { for (const [key, value] of ${JSON.stringify(pairs)}) { if(value === null) continue; const old=localStorage.getItem(key); if(old!==null && old!==value) return false; localStorage.setItem(key,value); if(localStorage.getItem(key)!==value) return false; } return true; })()`;
  if (!(await window.webContents.executeJavaScript(script)))
    throw new RecoveryError();
  await rename(
    file,
    path.join(service.profile, "restored-pending-installed-v1"),
  );
}
export interface RecoveryDialogs {
  backup(window: BrowserWindow): Promise<string | null>;
  restore(
    window: BrowserWindow,
  ): Promise<{ archive: string; parent: string } | null>;
}
const nativeDialogs: RecoveryDialogs = {
  async backup(window) {
    const choice = await dialog.showSaveDialog(window, {
      defaultPath: `gold-shop-${randomUUID()}.posbackup`,
      filters: [{ name: "Protected backup", extensions: ["posbackup"] }],
      properties: ["showOverwriteConfirmation"],
    });
    return choice.canceled ? null : (choice.filePath ?? null);
  },
  async restore(window) {
    const choice = await dialog.showOpenDialog(window, {
      properties: ["openFile"],
      filters: [{ name: "Protected backup", extensions: ["posbackup"] }],
    });
    if (choice.canceled || choice.filePaths.length !== 1) return null;
    const destination = await dialog.showOpenDialog(window, {
      properties: ["openDirectory", "createDirectory"],
    });
    return destination.canceled || destination.filePaths.length !== 1
      ? null
      : { archive: choice.filePaths[0]!, parent: destination.filePaths[0]! };
  },
};
export function attachRecoveryIpc(
  window: BrowserWindow,
  service: ProtectedRecoveryService,
  development: boolean,
  salesLab: boolean,
  dialogs: RecoveryDialogs = nativeDialogs,
  activationBase = service.profile,
) {
  let busy = false,
    restoredPath: string | null = null,
    seeded = false;
  let quitRequested = false;
  const beforeQuit = (event: Electron.Event) => {
    if (busy) {
      event.preventDefault();
      quitRequested = true;
    }
  };
  app.on("before-quit", beforeQuit);
  const seed = () => {
    void seedRestoredPending(window, service)
      .then(() => {
        seeded = true;
      })
      .catch(() => {
        seeded = false;
      });
  };
  window.webContents.on("did-finish-load", seed);
  const guard = (event: IpcMainInvokeEvent) => {
    if (!isLocalMainFrameSender(event, window, development))
      throw new AuthorizationDeniedError();
  };
  function handle(name: string, work: (input: unknown) => Promise<unknown>) {
    ipcMain.handle(`pos-recovery:${name}`, (event, input: unknown) =>
      recoveryResult(async () => {
        guard(event);
        if (busy) throw new RecoveryError();
        busy = true;
        try {
          const result = await work(input);
          guard(event);
          return result;
        } finally {
          busy = false;
          if (quitRequested) setImmediate(() => app.quit());
        }
      }),
    );
  }
  handle("inspect", async (input) => {
    const d = saleFields(input, ["passphrase"]),
      credential = capturePassphrase(d.passphrase);
    await service.rates.owner.run(
      "read_jewelry_sales",
      credential,
      () => undefined,
      () => false,
    );
    return service.status();
  });
  handle("backup", async (input) => {
    const d = saleFields(input, ["passphrase", "recoveryKey"]),
      credential = capturePassphrase(d.passphrase),
      key = recoveryPassphrase(d.recoveryKey);
    const destination = await dialogs.backup(window);
    if (!destination) throw new RecoveryError("recovery_cancelled");
    return service.backup(
      destination,
      credential,
      key,
      () =>
        window.webContents.executeJavaScript(
          `({sale: localStorage.getItem(${JSON.stringify(pendingKeys[0])}), inventory: localStorage.getItem(${JSON.stringify(pendingKeys[1])})})`,
        ) as Promise<PendingBrowserState>,
    );
  });
  handle("restore", async (input) => {
    const d = saleFields(input, ["passphrase", "recoveryKey"]),
      credential = capturePassphrase(d.passphrase),
      key = recoveryPassphrase(d.recoveryKey);
    const choice = await dialogs.restore(window);
    if (!choice) throw new RecoveryError("recovery_cancelled");
    const target = path.join(
      choice.parent,
      `gold-shop-restored-${randomUUID()}`,
    );
    const summary = await restoreViaWorker(
      choice.archive,
      target,
      key,
      credential,
    );
    restoredPath = target;
    return summary;
  });
  handle("confirm", async (input) => {
    if (!seeded) throw new RecoveryError("recovery_continuity_required");
    const d = saleFields(input, ["confirmation", "passphrase"]);
    return service.confirm(d.confirmation, capturePassphrase(d.passphrase));
  });
  handle("open", async () => {
    if (!restoredPath) throw new RecoveryError();
    activateRestoredProfile(activationBase, restoredPath);
    app.relaunch({
      args: [
        app.getAppPath(),
        "--recovery-profile",
        restoredPath,
        ...(salesLab ? ["--sales-lab"] : []),
      ],
    });
    app.quit();
    return null;
  });
  return () => {
    app.removeListener("before-quit", beforeQuit);
    if (!window.isDestroyed())
      window.webContents.removeListener("did-finish-load", seed);
    for (const name of ["inspect", "backup", "restore", "confirm", "open"])
      ipcMain.removeHandler(`pos-recovery:${name}`);
  };
}
