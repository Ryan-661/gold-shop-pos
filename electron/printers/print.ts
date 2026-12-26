import type { BrowserWindow, WebContentsPrintOptions } from "electron";
import type { JewelryTagLayout } from "../../src/core/gold/jewelryTagPrint.js";
import type { OwnerSessions } from "../ownerSession.js";
import { guardPrintSession } from "../sales/printing.js";
import type { PrinterRoutingStore } from "./store.js";

async function resolveDevice(
  window: BrowserWindow,
  preferredName: string | null,
  preferredSilent: boolean,
): Promise<{ readonly deviceName?: string; readonly silent: boolean }> {
  if (!preferredName) return { silent: false };
  try {
    const printers = await window.webContents.getPrintersAsync();
    const matched = printers.some((p) => p.name === preferredName);
    if (!matched) {
      // Safe fallback when a saved USB/network printer is disconnected or renamed.
      return { silent: false };
    }
    return { deviceName: preferredName, silent: preferredSilent };
  } catch {
    return { silent: false };
  }
}

export async function printA5Window(
  window: BrowserWindow,
  sessions?: OwnerSessions,
  routing?: PrinterRoutingStore,
): Promise<boolean> {
  let detach = () => {};
  try {
    detach = guardPrintSession(window, sessions);
    const config = routing?.read();
    const target = await resolveDevice(
      window,
      config?.voucherPrinter ?? null,
      Boolean(config?.voucherSilent),
    );
    const options: WebContentsPrintOptions = {
      silent: target.silent,
      pageSize: "A5",
      printBackground: true,
      ...(target.deviceName ? { deviceName: target.deviceName } : {}),
    };
    return await new Promise<boolean>((resolve) => {
      let settled = false;
      const done = (ok: boolean) => {
        if (settled) return;
        settled = true;
        resolve(ok);
      };
      window.once("closed", () => done(false));
      window.webContents.print(options, (success) => done(success));
    });
  } finally {
    detach();
    if (!window.isDestroyed()) window.destroy();
  }
}

export async function printTagWindow(
  window: BrowserWindow,
  layout: JewelryTagLayout,
  sessions?: OwnerSessions,
  routing?: PrinterRoutingStore,
): Promise<boolean> {
  let detach = () => {};
  try {
    detach = guardPrintSession(window, sessions);
    const config = routing?.read();
    const target = await resolveDevice(
      window,
      config?.tagPrinter ?? null,
      Boolean(config?.tagSilent),
    );
    const options: WebContentsPrintOptions = {
      silent: target.silent,
      pageSize:
        layout === "thermal_rattail" ? { width: 88900, height: 11000 } : "A4",
      margins: { marginType: "none" },
      printBackground: true,
      ...(target.deviceName ? { deviceName: target.deviceName } : {}),
    };
    return await new Promise<boolean>((resolve) => {
      let settled = false;
      const done = (ok: boolean) => {
        if (settled) return;
        settled = true;
        resolve(ok);
      };
      window.once("closed", () => done(false));
      window.webContents.print(options, (success) => done(success));
    });
  } finally {
    detach();
    if (!window.isDestroyed()) window.destroy();
  }
}
