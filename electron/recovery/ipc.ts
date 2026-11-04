import { ownerSessionRequest } from "../sessionRequest.js";
import {
  app,
  dialog,
  ipcMain,
  type BrowserWindow,
  type IpcMainInvokeEvent,
} from "electron";
import path from "node:path";
import { rename } from "node:fs/promises";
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
import { captureOwnerFingerprint } from "./ownerFingerprint.js";
import { restoredLaunchArguments } from "../workstation.js";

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
  const pending = await service.restoredPending();
  if (!pending) return;
  if (pending.installed) {
    service.status();
    service.assertPendingPreserved(pending.state, await pendingStorage(window));
    return;
  }
  const data = pending.state;
  const pairs = [
    [pendingKeys[0], data.sale],
    [pendingKeys[1], data.inventory],
    [pendingKeys[2], data.stocktaking ?? null],
  ];
  const script = `(() => { for (const [key, value] of ${JSON.stringify(pairs)}) { if(value === null) continue; const old=localStorage.getItem(key); if(old!==null && old!==value) return false; localStorage.setItem(key,value); if(localStorage.getItem(key)!==value) return false; } return true; })()`;
  if (!(await window.webContents.executeJavaScript(script)))
    throw new RecoveryError();
  service.assertPendingPreserved(data, await pendingStorage(window));
  await rename(
    path.join(service.profile, "restored-pending-v1"),
    path.join(service.profile, "restored-pending-installed-v1"),
  );
}
function pendingStorage(window: BrowserWindow): Promise<PendingBrowserState> {
  return window.webContents.executeJavaScript(
    `({sale: localStorage.getItem(${JSON.stringify(pendingKeys[0])}), inventory: localStorage.getItem(${JSON.stringify(pendingKeys[1])}), stocktaking: localStorage.getItem(${JSON.stringify(pendingKeys[2])})})`,
  ) as Promise<PendingBrowserState>;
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
  // Trusted main-process injection for the isolated native drill's entry; never renderer supplied.
  relaunch: (target: string) => void = (target) =>
    app.relaunch({
      args: restoredLaunchArguments(
        app.isPackaged,
        app.getAppPath(),
        target,
        salesLab,
      ),
    }),
  syntheticTarget = salesLab || development,
) {
  let busy = false,
    restoredPath: string | null = null,
    restoredSessionGeneration: number | undefined,
    seeded = false,
    generation = 0;
  let quitRequested = false;
  const beforeQuit = (event: Electron.Event) => {
    if (busy) {
      event.preventDefault();
      quitRequested = true;
    }
  };
  app.on("before-quit", beforeQuit);
  const seed = () => {
    seeded = false;
    const started = ++generation;
    void seedRestoredPending(window, service)
      .then(() => {
        if (started === generation) seeded = true;
      })
      .catch(() => {
        if (started === generation) seeded = false;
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
          const result = await ownerSessionRequest(
            service.rates.owner,
            window,
            "pos-recovery:" + name,
            input,
            work,
          );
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
    return service.backup(destination, credential, key, () =>
      pendingStorage(window),
    );
  });
  handle("restore", async (input) => {
    const d = saleFields(input, [
        "passphrase",
        "recoveryKey",
        "ownerFingerprint",
      ]),
      credential = capturePassphrase(d.passphrase),
      key = recoveryPassphrase(d.recoveryKey),
      fingerprint = captureOwnerFingerprint(d.ownerFingerprint);
    // Enrolled profiles also require fresh local authority. An unenrolled
    // replacement uses supervised bootstrap into a continuity-locked target.
    if (service.rates.owner.sessions && service.rates.owner.identity())
      await service.rates.owner.run(
        "restore_profile",
        credential,
        () => undefined,
        () => false,
      );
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
      fingerprint,
      syntheticTarget,
    );
    service.rates.owner.sessions?.assertRequest();
    restoredPath = target;
    restoredSessionGeneration =
      service.rates.owner.sessions?.status().generation;
    return summary;
  });
  handle("confirm", async (input) => {
    if (!seeded) throw new RecoveryError("recovery_continuity_required");
    const d = saleFields(input, ["confirmation", "passphrase"]);
    return service.confirm(
      d.confirmation,
      capturePassphrase(d.passphrase),
      await pendingStorage(window),
    );
  });
  handle("open", async () => {
    if (!restoredPath) throw new RecoveryError();
    const sessions = service.rates.owner.sessions;
    if (sessions && restoredSessionGeneration !== sessions.status().generation)
      throw new AuthorizationDeniedError();
    activateRestoredProfile(activationBase, restoredPath);
    relaunch(restoredPath);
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
