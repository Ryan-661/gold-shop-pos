import type { BrowserWindow, IpcMainInvokeEvent } from "electron";
import { isAllowedNavigation } from "./security.js";

export function isLocalMainFrameSender(
  event: IpcMainInvokeEvent,
  window: BrowserWindow,
  development: boolean,
): boolean {
  return (
    !window.isDestroyed() &&
    event.sender === window.webContents &&
    event.senderFrame !== null &&
    event.senderFrame === window.webContents.mainFrame &&
    isAllowedNavigation(event.senderFrame.url, development)
  );
}
