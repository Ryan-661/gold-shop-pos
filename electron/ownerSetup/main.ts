import { app, dialog } from "electron";
import { mkdtempSync } from "node:fs";
import { tmpdir, userInfo } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { launchDesktop } from "../host.js";
import { workstationRehearsalRoot } from "../workstation.js";
import { rateProfilePath, enrollRateOwner } from "../rates/runtime.js";
import { selectedRecoveryProfile } from "../recovery/activation.js";
import { PackagedOwnerSetup } from "./model.js";
import { attachOwnerSetupIpc } from "./ipc.js";
import text from "../../src/ownerSetup/text.json";

async function start() {
  const root = workstationRehearsalRoot(process.argv, tmpdir());
  const args = process.argv.slice(1);
  const allowed = args.filter(
    (arg, i) =>
      arg === "--owner-setup" ||
      arg === "--workstation-rehearsal-root" ||
      (i > 0 && args[i - 1] === "--workstation-rehearsal-root") ||
      (root && /^--remote-debugging-port=\d+$/.test(arg)),
  );
  if (
    !app.isPackaged ||
    allowed.length !== args.length ||
    args.filter((a) => a === "--owner-setup").length !== 1
  )
    throw Error("invalid_owner_setup_launch");
  if (root) app.setPath("appData", root);
  const baseProfile = rateProfilePath(false),
    profile = selectedRecoveryProfile(baseProfile);
  // Acquire the same native singleton as normal startup BEFORE moving setup caches.
  app.setPath("userData", profile);
  const acquired = app.requestSingleInstanceLock();
  const temporary = mkdtempSync(path.join(tmpdir(), "pos-owner-setup-window-"));
  app.setPath("userData", temporary);
  app.setPath("sessionData", temporary);
  const service = new PackagedOwnerSetup(
    Object.freeze({ profile, baseProfile, account: userInfo().username }),
    enrollRateOwner,
    () => selectedRecoveryProfile(baseProfile),
    ...(acquired ? [] : [() => "setup_busy" as const]),
  );
  const win = await launchDesktop(false, true, {
    rendererDirectory: fileURLToPath(
      new URL("../dist-owner-setup/", import.meta.url),
    ),
    partition: "owner-setup-memory",
    preload: fileURLToPath(
      new URL("./owner-setup-preload.cjs", import.meta.url),
    ),
    attach: (window) => {
      attachOwnerSetupIpc(window, service);
    },
  });
  win.setTitle(text.en.title);
  app.on("window-all-closed", () => app.quit());
}
void start().catch(() => {
  // Fixed allowlisted error only, never an input/source exception.
  dialog.showErrorBox(
    text.en.title,
    text.en.codes.setup_storage_unavailable +
      "\n\n" +
      text.my.codes.setup_storage_unavailable,
  );
  app.exit(1);
});
