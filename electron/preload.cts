import type { GoldExchangeApi } from "../src/services/goldExchange.js";
import type { CustomerBuybackApi } from "../src/services/customerBuyback.js";
import type { OwnerCorrectionsApi } from "../src/services/ownerCorrections.js";
import type { OperationsDeskApi } from "../src/services/operationsDesk.js";
import type { OperationalPostingApi } from "../src/services/operationalPosting.js";
import { contextBridge, ipcRenderer } from "electron";
import type { GoldRateApi } from "../src/services/goldRateManagement.js";
import type { InventoryApi } from "../src/services/inventory.js";
import type { JewelrySaleApi } from "../src/services/jewelrySale.js";
import type { ProtectedRecoveryApi } from "../src/services/protectedRecovery.js";
import type { PawnDeskApi } from "../src/services/pawnDesk.js";
import type { DailyBooksApi } from "../src/services/dailyBooks.js";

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
const sales: JewelrySaleApi = {
  enabled: () => ipcRenderer.invoke("pos-sale:enabled"),
  review: (input) => ipcRenderer.invoke("pos-sale:review", input),
  protect: (command) => ipcRenderer.invoke("pos-sale:protect", command),
  recover: (envelope, passphrase) =>
    ipcRenderer.invoke("pos-sale:recover", { envelope, passphrase }),
  finalize: (envelope, passphrase) =>
    ipcRenderer.invoke("pos-sale:finalize", { envelope, passphrase }),
  history: (request, passphrase) =>
    ipcRenderer.invoke("pos-sale:history", { request, passphrase }),
  detail: (id, passphrase) =>
    ipcRenderer.invoke("pos-sale:detail", { id, passphrase }),
  print: (request, passphrase) =>
    ipcRenderer.invoke("pos-sale:print", { request, passphrase }),
};
contextBridge.exposeInMainWorld("jewelrySales", Object.freeze(sales));
const recovery: ProtectedRecoveryApi = {
  inspect: (passphrase) =>
    ipcRenderer.invoke("pos-recovery:inspect", { passphrase }),
  backup: (passphrase, recoveryKey) =>
    ipcRenderer.invoke("pos-recovery:backup", { passphrase, recoveryKey }),
  restore: (passphrase, recoveryKey, ownerFingerprint) =>
    ipcRenderer.invoke("pos-recovery:restore", {
      passphrase,
      recoveryKey,
      ownerFingerprint,
    }),
  confirm: (confirmation, passphrase) =>
    ipcRenderer.invoke("pos-recovery:confirm", { confirmation, passphrase }),
  openRestored: () => ipcRenderer.invoke("pos-recovery:open"),
};
contextBridge.exposeInMainWorld("protectedRecovery", Object.freeze(recovery));
const pawns: PawnDeskApi = {
  status: () => ipcRenderer.invoke("pos-pawn:status"),
  list: (search, passphrase) =>
    ipcRenderer.invoke("pos-pawn:list", { search, passphrase }),
  detail: (id, passphrase) =>
    ipcRenderer.invoke("pos-pawn:detail", { id, passphrase }),
  review: (command, passphrase) =>
    ipcRenderer.invoke("pos-pawn:review", { command, passphrase }),
  prepare: (command, passphrase) =>
    ipcRenderer.invoke("pos-pawn:prepare", { command, passphrase }),
  pending: (passphrase) =>
    ipcRenderer.invoke("pos-pawn:pending", { passphrase }),
  recover: (id, passphrase) =>
    ipcRenderer.invoke("pos-pawn:recover", { id, passphrase }),
  commit: (id, reviewed, passphrase) =>
    ipcRenderer.invoke("pos-pawn:commit", { id, reviewed, passphrase }),
  abandon: (id, passphrase) =>
    ipcRenderer.invoke("pos-pawn:abandon", { id, passphrase }),
  print: (id, language, passphrase) =>
    ipcRenderer.invoke("pos-pawn:print", { id, language, passphrase }),
};
contextBridge.exposeInMainWorld("pawnDesk", Object.freeze(pawns));
const books: DailyBooksApi = {
  read: (request, passphrase) =>
    ipcRenderer.invoke("pos-books:read", { request, passphrase }),
  prepare: (command, passphrase) =>
    ipcRenderer.invoke("pos-books:prepare", { command, passphrase }),
  commit: (id, reviewed, passphrase) =>
    ipcRenderer.invoke("pos-books:commit", { id, reviewed, passphrase }),
  recover: (id, passphrase) =>
    ipcRenderer.invoke("pos-books:recover", { id, passphrase }),
  abandon: (id, passphrase) =>
    ipcRenderer.invoke("pos-books:abandon", { id, passphrase }),
};
contextBridge.exposeInMainWorld("dailyBooks", Object.freeze(books));

const corrections: OwnerCorrectionsApi = {
  read: (request, passphrase) =>
    ipcRenderer.invoke("pos-corrections:read", { request, passphrase }),
  prepare: (command, passphrase) =>
    ipcRenderer.invoke("pos-corrections:prepare", { command, passphrase }),
  commit: (id, reviewed, passphrase) =>
    ipcRenderer.invoke("pos-corrections:commit", { id, reviewed, passphrase }),
  recover: (id, passphrase) =>
    ipcRenderer.invoke("pos-corrections:recover", { id, passphrase }),
  abandon: (id, passphrase) =>
    ipcRenderer.invoke("pos-corrections:abandon", { id, passphrase }),
};
contextBridge.exposeInMainWorld("ownerCorrections", Object.freeze(corrections));
const posting: OperationalPostingApi = {
  status: () => ipcRenderer.invoke("pos-posting:status", {}),
  review: (expectedDigest, readiness, passphrase) =>
    ipcRenderer.invoke("pos-posting:review", {
      expectedDigest,
      readiness,
      passphrase,
    }),
  prepare: (command, passphrase) =>
    ipcRenderer.invoke("pos-posting:prepare", { command, passphrase }),
  commit: (requestId, passphrase) =>
    ipcRenderer.invoke("pos-posting:commit", { requestId, passphrase }),
  recover: (requestId, passphrase) =>
    ipcRenderer.invoke("pos-posting:recover", { requestId, passphrase }),
  abandon: (requestId, passphrase) =>
    ipcRenderer.invoke("pos-posting:abandon", { requestId, passphrase }),
};
contextBridge.exposeInMainWorld("operationalPosting", Object.freeze(posting));
const operationsDesk: OperationsDeskApi = {
  readiness: () => ipcRenderer.invoke("pos-operations:readiness"),
  inspect: (request, passphrase) =>
    ipcRenderer.invoke("pos-operations:inspect", { request, passphrase }),
};
contextBridge.exposeInMainWorld(
  "operationsDesk",
  Object.freeze(operationsDesk),
);

const buyback: CustomerBuybackApi = {
  review: (entry) => ipcRenderer.invoke("pos-buyback:review", { entry }),
  read: (request, passphrase) =>
    ipcRenderer.invoke("pos-buyback:read", { request, passphrase }),
  prepare: (command, passphrase) =>
    ipcRenderer.invoke("pos-buyback:prepare", { command, passphrase }),
  commit: (id, reviewed, passphrase) =>
    ipcRenderer.invoke("pos-buyback:commit", { id, reviewed, passphrase }),
  recover: (id, passphrase) =>
    ipcRenderer.invoke("pos-buyback:recover", { id, passphrase }),
  abandon: (id, passphrase) =>
    ipcRenderer.invoke("pos-buyback:abandon", { id, passphrase }),
  print: (id, language, passphrase) =>
    ipcRenderer.invoke("pos-buyback:print", { id, language, passphrase }),
};
contextBridge.exposeInMainWorld("customerBuyback", Object.freeze(buyback));

const exchanges: GoldExchangeApi = {
  review: (request) => ipcRenderer.invoke("pos-exchange:review", { request }),
  read: (request, passphrase) =>
    ipcRenderer.invoke("pos-exchange:read", { request, passphrase }),
  prepare: (command, passphrase) =>
    ipcRenderer.invoke("pos-exchange:prepare", { command, passphrase }),
  commit: (id, reviewed, passphrase) =>
    ipcRenderer.invoke("pos-exchange:commit", { id, reviewed, passphrase }),
  recover: (id, passphrase) =>
    ipcRenderer.invoke("pos-exchange:recover", { id, passphrase }),
  abandon: (id, passphrase) =>
    ipcRenderer.invoke("pos-exchange:abandon", { id, passphrase }),
  print: (id, language, passphrase) =>
    ipcRenderer.invoke("pos-exchange:print", { id, language, passphrase }),
};
contextBridge.exposeInMainWorld("goldExchange", Object.freeze(exchanges));
