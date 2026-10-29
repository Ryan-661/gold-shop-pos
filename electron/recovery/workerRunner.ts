import { spawn } from "node:child_process";
import { mkdtemp, realpath, rename, rm, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { requireAbsent } from "../storage/recoveryArtifact.js";
import { RecoveryError, recoveryPassphrase } from "./archive.js";
import { capturePassphrase } from "../rates/credentials.js";
import { captureOwnerFingerprint } from "./ownerFingerprint.js";
import { app } from "electron";
import { recoveryWorkerArguments } from "../workstation.js";
import type { RecoverySummary } from "../../src/services/protectedRecovery.js";

/** Separate Electron userData context: its Local State/DPAPI key must travel with the restored profile. */
export async function restoreViaWorker(
  archive: string,
  destination: string,
  key: string,
  ownerPassphrase: string,
  trustedOwnerFingerprint: string,
  syntheticTarget = false,
): Promise<RecoverySummary> {
  const recoveryKey = recoveryPassphrase(key),
    credential = capturePassphrase(ownerPassphrase),
    ownerFingerprint = captureOwnerFingerprint(trustedOwnerFingerprint);
  const parent = await realpath(path.dirname(destination));
  if (
    !path.isAbsolute(destination) ||
    !/^[a-zA-Z0-9_-]+$/.test(path.basename(destination))
  )
    throw new RecoveryError();
  const target = path.join(parent, path.basename(destination));
  await requireAbsent(target);
  const stage = await mkdtemp(path.join(parent, ".pos-target-"));
  try {
    const summary = await new Promise<RecoverySummary>((resolve, reject) => {
      let result: RecoverySummary | undefined,
        failed = false,
        sent = false;
      const child = spawn(
        process.execPath,
        recoveryWorkerArguments(
          app.isPackaged,
          fileURLToPath(new URL("./recovery-worker.js", import.meta.url)),
          stage,
        ),
        {
          stdio: ["ignore", "ignore", "ignore", "ipc"],
          windowsHide: true,
          env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined },
        },
      );
      const timer = setTimeout(() => {
        failed = true;
        child.kill();
      }, 120000);
      child.on("message", (message: unknown) => {
        if (message === "ready" && !sent) {
          sent = true;
          child.send({
            archive,
            recoveryKey,
            ownerPassphrase: credential,
            ownerFingerprint,
            syntheticTarget,
          });
          return;
        }
        if (
          !message ||
          typeof message !== "object" ||
          !("ok" in message) ||
          message.ok !== true ||
          !("summary" in message)
        ) {
          failed = true;
          return;
        }
        // The child runs our fixed entry; only a small result, never plaintext evidence, crosses back.
        if (JSON.stringify(message).length > 8192) {
          failed = true;
          return;
        }
        result = message.summary as RecoverySummary;
      });
      child.once("error", () => {
        failed = true;
      });
      child.once("close", (code) => {
        clearTimeout(timer);
        if (!failed && code === 0 && result) resolve(result);
        else reject(new RecoveryError());
      });
    });
    const database = path.join(stage, "recovered-database");
    const names = await readdir(database);
    if (
      names.length !== 3 ||
      !["rates-v1.sqlite", "owner-enrolled-v1", "restored-pending-v1"].every(
        (name) => names.includes(name),
      )
    )
      throw new RecoveryError();
    for (const name of names) {
      await requireAbsent(path.join(stage, name));
      await rename(path.join(database, name), path.join(stage, name));
    }
    await rm(database, { recursive: true });
    await requireAbsent(target);
    await rename(stage, target);
    return summary;
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}
