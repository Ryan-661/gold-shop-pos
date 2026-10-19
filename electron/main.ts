import { app } from "electron";
import { launchDesktop } from "./host.js";
import { fileURLToPath } from "node:url";
import { attachRateIpc } from "./rates/ipc.js";
import { openRateRuntime, rateProfilePath } from "./rates/runtime.js";
import { attachInventoryIpc } from "./inventory/ipc.js";

const development = process.argv.includes("--dev");
app.setPath("userData", rateProfilePath(development));
async function start() {
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }
  await app.whenReady();
  const runtime = openRateRuntime(app.getPath("userData"));
  let detach: (() => void) | undefined;
  app.once("will-quit", () => {
    detach?.();
    runtime.connection.close();
  });
  await launchDesktop(development, true, {
    preload: fileURLToPath(new URL("./preload.cjs", import.meta.url)),
    attach: (window) => {
      const detachRates = attachRateIpc(window, runtime.store, development);
      const detachInventory = attachInventoryIpc(
        window,
        runtime.inventory,
        development,
      );
      detach = () => {
        detachInventory();
        detachRates();
      };
    },
  });
}
void start().catch(() => {
  // Do not log renderer input or potentially sensitive URLs.
  console.error(
    "Desktop startup failed. Build local assets or start the desktop development command.",
  );
  app.exit(1);
});
app.on("window-all-closed", () => app.quit());
