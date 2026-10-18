import { contextBridge, ipcRenderer } from "electron";
import type { GoldRateApi } from "../src/services/goldRateManagement.js";
import type { InventoryApi } from "../src/services/inventory.js";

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
const inventory: InventoryApi = {
  list: (request) => ipcRenderer.invoke("pos-inventory:list", request),
  detail: (id) => ipcRenderer.invoke("pos-inventory:detail", id),
  register: (request, passphrase) =>
    ipcRenderer.invoke("pos-inventory:register", { request, passphrase }),
};
contextBridge.exposeInMainWorld("inventory", Object.freeze(inventory));
