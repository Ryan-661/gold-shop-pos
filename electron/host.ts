import { app, BrowserWindow, protocol, session } from "electron";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createAssetHandler } from "./assets.js";
import {
  APP_URL,
  DEV_URL,
  RENDERER_PREFERENCES,
  contentSecurityPolicy,
  isAllowedNavigation,
  isAllowedRequest,
} from "./security.js";

app.enableSandbox();
protocol.registerSchemesAsPrivileged([
  {
    scheme: "pos",
    privileges: { standard: true, secure: true, supportFetchAPI: true },
  },
]);

export interface DesktopIntegration {
  readonly rendererDirectory?: string;
  readonly partition?: string;
  readonly ownerSessions?: boolean;
  readonly preload: string;
  readonly attach: (window: BrowserWindow) => void;
}
/** Integrations remain main-process owned; no generic renderer privilege. */
export async function launchDesktop(
  development = false,
  show = true,
  integration?: DesktopIntegration,
): Promise<BrowserWindow> {
  if (development && app.isPackaged)
    throw new Error("Packaged apps cannot use the dev server");
  await app.whenReady();
  const rendererSession = session.fromPartition(
    integration?.partition ??
      (development ? "persist:pos-dev" : "persist:pos-preview"),
  );
  rendererSession.setPermissionRequestHandler(
    (_contents, _permission, callback) => callback(false),
  );
  rendererSession.setPermissionCheckHandler(() => false);
  rendererSession.setDevicePermissionHandler(() => false);
  rendererSession.on("will-download", (event) => event.preventDefault());
  rendererSession.webRequest.onBeforeRequest((details, callback) => {
    callback({ cancel: !isAllowedRequest(details.url, development) });
  });
  if (development) {
    rendererSession.webRequest.onHeadersReceived((details, callback) => {
      const responseHeaders = { ...details.responseHeaders };
      for (const name of Object.keys(responseHeaders)) {
        if (name.toLowerCase() === "content-security-policy")
          delete responseHeaders[name];
      }
      responseHeaders["Content-Security-Policy"] = [
        contentSecurityPolicy(true),
      ];
      callback({ responseHeaders });
    });
  } else {
    rendererSession.protocol.handle(
      "pos",
      createAssetHandler(
        integration?.rendererDirectory ??
          path.resolve(fileURLToPath(new URL("../dist/", import.meta.url))),
      ),
    );
  }
  const window = new BrowserWindow({
    width: 1280,
    height: 900,
    minWidth: 375,
    minHeight: 600,
    show: false,
    webPreferences: {
      ...RENDERER_PREFERENCES,
      session: rendererSession,
      ...(integration ? { preload: integration.preload } : {}),
      ...(integration?.ownerSessions
        ? { additionalArguments: ["--pos-owner-sessions"] }
        : {}),
    },
  });
  window.removeMenu();
  const contents = window.webContents;
  // Removing the menu also removes its accelerators; retain only local Ctrl+R.
  contents.on("before-input-event", (event, input) => {
    if (
      input.type === "keyDown" &&
      input.control &&
      !input.shift &&
      !input.alt &&
      !input.meta &&
      !input.isAutoRepeat &&
      !input.isComposing &&
      input.key.toLowerCase() === "r"
    ) {
      event.preventDefault();
      contents.reload();
    }
  });
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.on("will-frame-navigate", (event) => {
    if (!event.isMainFrame || !isAllowedNavigation(event.url, development))
      event.preventDefault();
  });
  contents.on("will-redirect", (event) => {
    if (!event.isMainFrame || !isAllowedNavigation(event.url, development))
      event.preventDefault();
  });
  contents.on("will-attach-webview", (event) => event.preventDefault());
  integration?.attach(window);
  await window.loadURL(development ? DEV_URL : APP_URL);
  if (show) window.show();
  return window;
}
