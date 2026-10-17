import { contextBridge, ipcRenderer } from "electron";
import type { GoldRateApi } from "../src/services/goldRateManagement.js";

const api: GoldRateApi = {
  read: () => ipcRenderer.invoke("pos-rates:read"),
  history: (slot) => ipcRenderer.invoke("pos-rates:history", slot),
  write: (request, passphrase) =>
    ipcRenderer.invoke("pos-rates:write", { request, passphrase }),
  onChanged: (listener) => {
    if (typeof listener !== "function")
      throw new Error("invalid_rate_listener");
    const changed = () => listener();
    ipcRenderer.on("pos-rates:changed", changed);
    return () => ipcRenderer.removeListener("pos-rates:changed", changed);
  },
};
contextBridge.exposeInMainWorld("goldRates", Object.freeze(api));
