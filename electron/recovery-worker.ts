// No renderer, source profile or enrollment. Credentials arrive once through private Node IPC.
import { app } from "electron";
import path from "node:path";
import { restoreProtectedArchive } from "./recovery/service.js";
import { windowsSaleProtection } from "./sales/protection.js";
import { saleFields } from "../src/core/gold/jewelryCheckout.js";
const index = process.argv.indexOf("--recovery-stage"),
  stage = process.argv[index + 1];
if (
  !process.send ||
  index < 0 ||
  !stage ||
  !path.isAbsolute(stage) ||
  !path.basename(stage).startsWith(".pos-target-")
)
  app.exit(1);
else {
  app.setPath("userData", stage);
  let received = false;
  process.on("message", (input: unknown) => {
    if (received) {
      app.exit(1);
      return;
    }
    received = true;
    void (async () => {
      const data = saleFields(input, [
        "archive",
        "recoveryKey",
        "ownerPassphrase",
        "ownerFingerprint",
        "syntheticTarget",
      ]);
      if (
        typeof data.archive !== "string" ||
        typeof data.recoveryKey !== "string" ||
        typeof data.ownerPassphrase !== "string" ||
        typeof data.ownerFingerprint !== "string" ||
        typeof data.syntheticTarget !== "boolean"
      )
        throw new Error("invalid_restore_request");
      const summary = await restoreProtectedArchive(
        data.archive,
        path.join(stage, "recovered-database"),
        data.recoveryKey,
        data.ownerPassphrase,
        windowsSaleProtection,
        data.ownerFingerprint,
        undefined,
        data.syntheticTarget,
      );
      process.send?.({ ok: true, summary }, () => app.quit());
    })().catch(() => {
      process.send?.({ ok: false }, () => app.quit());
    });
  });
  void app
    .whenReady()
    .then(() => process.send?.("ready"))
    .catch(() => app.exit(1));
}
