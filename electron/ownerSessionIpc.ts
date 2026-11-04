import { ipcMain, powerMonitor, type BrowserWindow } from "electron";
import { isLocalMainFrameSender } from "./ipcSender.js";
import { AuthorizationDeniedError } from "../src/services/trustedAuthorization.js";
import { saleFields } from "../src/core/gold/jewelryCheckout.js";
import type { LocalOwnerAuthority } from "./localOwner.js";
import type { OwnerSessions } from "./ownerSession.js";

/** Trusted window/profile binding and OS input, never renderer heartbeats. */
export function attachOwnerSessionIpc(
  window: BrowserWindow,
  owner: LocalOwnerAuthority,
  profile: string,
  development: boolean,
  options: {
    clock?: () => number;
    limits?: ConstructorParameters<typeof OwnerSessions>[4];
  } = {},
) {
  const sessions = owner.enableSessions(
    profile,
    window.id,
    options.clock,
    options.limits,
  );
  let systemBlocked = powerMonitor.getSystemIdleState(1) === "locked";
  const guard = (event: Parameters<typeof isLocalMainFrameSender>[0]) => {
    if (!isLocalMainFrameSender(event, window, development))
      throw new AuthorizationDeniedError();
  };
  const unsubscribe = sessions.onChanged((state) => {
    if (!window.isDestroyed() && !window.webContents.isDestroyed())
      window.webContents.send("pos-owner-session:changed", state);
  });
  ipcMain.handle("pos-owner-session:status", (event) => {
    guard(event);
    return sessions.status();
  });
  ipcMain.handle("pos-owner-session:sign-in", async (event, input: unknown) => {
    try {
      guard(event);
      if (systemBlocked) throw new AuthorizationDeniedError();
      const d = saleFields(input, ["passphrase"]);
      const state = await sessions.signIn(d.passphrase as string);
      guard(event);
      return { ok: true, value: state };
    } catch {
      return { ok: false, error: "authorization_denied" };
    }
  });
  ipcMain.handle("pos-owner-session:lock", (event) => {
    guard(event);
    sessions.lock("manual");
  });
  const input = () => {
    if (
      !systemBlocked &&
      window.isFocused() &&
      !window.isMinimized() &&
      window.isVisible()
    )
      sessions.activity();
  };
  const windowsLock = () => {
    systemBlocked = true;
    sessions.lock("windows_lock");
  };
  const windowsUnlock = () => {
    systemBlocked = false;
  };
  const suspend = () => {
    systemBlocked = true;
    sessions.lock("suspend");
  };
  const resume = () => {
    systemBlocked = false;
    sessions.lock("suspend");
  };
  const navigation = (
    _event: Electron.Event,
    _url: string,
    sameDocument: boolean,
    mainFrame: boolean,
  ) => {
    if (mainFrame && !sameDocument) sessions.lock("window");
  };
  const closed = () => sessions.lock("window");
  window.webContents.on("before-input-event", input);
  window.webContents.on("before-mouse-event", input);
  window.webContents.on("did-start-navigation", navigation);
  window.once("closed", closed);
  powerMonitor.on("lock-screen", windowsLock);
  powerMonitor.on("unlock-screen", windowsUnlock);
  powerMonitor.on("suspend", suspend);
  powerMonitor.on("resume", resume);
  const timer = setInterval(() => {
    sessions.status();
  }, 500);
  timer.unref();
  return () => {
    clearInterval(timer);
    sessions.lock("profile");
    unsubscribe();
    for (const channel of ["status", "sign-in", "lock"])
      ipcMain.removeHandler("pos-owner-session:" + channel);
    powerMonitor.removeListener("lock-screen", windowsLock);
    powerMonitor.removeListener("unlock-screen", windowsUnlock);
    powerMonitor.removeListener("suspend", suspend);
    powerMonitor.removeListener("resume", resume);
    window.removeListener("closed", closed);
    if (!window.isDestroyed() && !window.webContents.isDestroyed()) {
      window.webContents.removeListener("before-input-event", input);
      window.webContents.removeListener("before-mouse-event", input);
      window.webContents.removeListener("did-start-navigation", navigation);
    }
  };
}
