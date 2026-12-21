import { BrowserWindow } from "electron";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { saleVoucherHtml } from "../../src/core/gold/saleVoucher.js";
import type { SavedJewelrySale } from "../../src/services/jewelrySale.js";
import { RENDERER_PREFERENCES } from "../security.js";
import type { OwnerSessions } from "../ownerSession.js";

/** End application-owned print views on lock; already-spooled paper cannot be recalled. */
export function guardPrintSession(
  window: BrowserWindow,
  sessions?: OwnerSessions,
) {
  if (!sessions) return () => {};
  sessions?.assertRequest();
  const generation = sessions?.status().generation;
  const detach =
    sessions?.onChanged((state) => {
      if (!state.active || state.generation !== generation) {
        if (!window.isDestroyed()) window.destroy();
      }
    }) ?? (() => {});
  window.once("closed", detach);
  return detach;
}

/** Fixed saved-snapshot document. No renderer HTML, URL, path or printer options. */
export async function savedVoucherWindow(
  sale: SavedJewelrySale,
  language: "en" | "my",
  live = false,
): Promise<BrowserWindow> {
  return savedDocumentWindow(`sale-print-${sale.id}`, (font) =>
    saleVoucherHtml(sale, language, font, live),
  );
}

/** Trusted saved-document renderer shared by sale and pawn; never exposed to IPC callers. */
export async function savedDocumentWindow(
  partition: string,
  render: (font: string) => string,
): Promise<BrowserWindow> {
  const font = readFileSync(
    createRequire(import.meta.url).resolve(
      "@fontsource/noto-sans-myanmar/files/noto-sans-myanmar-myanmar-400-normal.woff2",
    ),
  );
  const window = new BrowserWindow({
    show: false,
    webPreferences: {
      ...RENDERER_PREFERENCES,
      partition: `${partition}-${crypto.randomUUID()}`,
    },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  window.webContents.on("will-attach-webview", (event) =>
    event.preventDefault(),
  );
  window.webContents.session.setPermissionRequestHandler(
    (_contents, _permission, callback) => callback(false),
  );
  window.webContents.session.setPermissionCheckHandler(() => false);
  window.webContents.session.on("will-download", (event) =>
    event.preventDefault(),
  );
  window.webContents.session.webRequest.onBeforeRequest((details, callback) =>
    callback({ cancel: !details.url.startsWith("data:") }),
  );
  try {
    await window.loadURL(
      `data:text/html;charset=utf-8,${encodeURIComponent(render(`data:font/woff2;base64,${font.toString("base64")}`))}`,
    );
    await window.webContents.executeJavaScript(
      "document.fonts.ready.then(()=>true)",
    );
    return window;
  } catch (error) {
    window.destroy();
    throw error;
  }
}
export async function printSavedSale(
  sale: SavedJewelrySale,
  language: "en" | "my",
  sessions?: OwnerSessions,
  live = false,
): Promise<boolean> {
  const window = await savedVoucherWindow(sale, language, live);
  let detach = () => {};
  try {
    detach = guardPrintSession(window, sessions);
    return await new Promise<boolean>((resolve) => {
      window.once("closed", () => resolve(false));
      window.webContents.print(
        { silent: false, pageSize: "A5", printBackground: true },
        (success) => resolve(success),
      );
    });
  } finally {
    detach();
    if (!window.isDestroyed()) window.destroy();
  }
}
