import { ipcMain, type BrowserWindow } from "electron";
import { isLocalMainFrameSender } from "../ipcSender.js";
import type { PackagedOwnerSetup } from "./model.js";

/** Installed only on the dedicated setup window, never the normal POS bridge. */
export function attachOwnerSetupIpc(
  window: BrowserWindow,
  service: PackagedOwnerSetup,
) {
  const guard = (event: Parameters<typeof isLocalMainFrameSender>[0]) => {
    if (!isLocalMainFrameSender(event, window, false))
      throw Error("setup_denied");
  };
  ipcMain.handle("pos-owner-setup:inspect", (event) => {
    guard(event);
    return service.info();
  });
  ipcMain.handle("pos-owner-setup:enroll", async (event, input: unknown) => {
    try {
      guard(event);
      return await service.enroll(input);
    } catch {
      return { code: "setup_input_invalid" };
    }
  });
  const close = (event: Electron.Event) => {
    if (service.busy) event.preventDefault();
  };
  const dispose = () => {
    ipcMain.removeHandler("pos-owner-setup:inspect");
    ipcMain.removeHandler("pos-owner-setup:enroll");
    window.removeListener("close", close);
    window.removeListener("closed", dispose);
  };
  window.on("close", close);
  window.once("closed", dispose);
  return dispose;
}
