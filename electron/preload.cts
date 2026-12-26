import type { GoldExchangeApi } from "../src/services/goldExchange.js";
import type { StocktakingApi } from "../src/services/stocktaking.js";
import type { CustomerBuybackApi } from "../src/services/customerBuyback.js";
import type { OwnerCorrectionsApi } from "../src/services/ownerCorrections.js";
import type { OperationsDeskApi } from "../src/services/operationsDesk.js";
import type { OperationalPostingApi } from "../src/services/operationalPosting.js";
import type { ShopProfileApi } from "../src/services/shopProfile.js";
import type { PrinterRoutingApi } from "../src/services/printerRouting.js";
import type { CsvExportApi } from "../src/services/csvExport.js";
import type { ShopExpensesApi } from "../src/services/shopExpenses.js";
import type { MediaAttachmentsApi } from "../src/services/mediaAttachments.js";
import { contextBridge, ipcRenderer } from "electron";
import type { GoldRateApi } from "../src/services/goldRateManagement.js";
import type { InventoryApi } from "../src/services/inventory.js";
import type { JewelrySaleApi } from "../src/services/jewelrySale.js";
import type { ProtectedRecoveryApi } from "../src/services/protectedRecovery.js";
import type { PawnDeskApi } from "../src/services/pawnDesk.js";
import type { DailyBooksApi } from "../src/services/dailyBooks.js";

let ownerGeneration = 0;
const sessionEnabled = process.argv.includes("--pos-owner-sessions");
ipcRenderer.on(
  "pos-owner-session:changed",
  (_event, state: import("../src/services/ownerSession").OwnerSessionState) => {
    ownerGeneration = Math.max(ownerGeneration, state.generation);
  },
);
async function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  const generation = ownerGeneration;
  const value: unknown = await ipcRenderer.invoke(channel, ...args);
  if (sessionEnabled && generation !== ownerGeneration)
    throw new Error("authorization_denied");
  return value as T;
}
if (sessionEnabled) {
  const ownerSession: import("../src/services/ownerSession").OwnerSessionApi = {
    status: async () => {
      const s: import("../src/services/ownerSession").OwnerSessionState =
        await ipcRenderer.invoke("pos-owner-session:status");
      ownerGeneration = Math.max(ownerGeneration, s.generation);
      return s;
    },
    signIn: async (passphrase) => {
      const r: import("../src/services/ownerSession").OwnerSessionResult =
        await ipcRenderer.invoke("pos-owner-session:sign-in", { passphrase });
      if (r.ok) ownerGeneration = Math.max(ownerGeneration, r.value.generation);
      return r;
    },
    lock: () => {
      ownerGeneration++;
      return ipcRenderer.invoke("pos-owner-session:lock");
    },
    onChanged: (listener) => {
      if (typeof listener !== "function")
        throw new Error("invalid_owner_listener");
      const receive = (
        _event: Electron.IpcRendererEvent,
        state: import("../src/services/ownerSession").OwnerSessionState,
      ) => listener(state);
      ipcRenderer.on("pos-owner-session:changed", receive);
      return () => {
        ipcRenderer.removeListener("pos-owner-session:changed", receive);
      };
    },
  };
  contextBridge.exposeInMainWorld("ownerSession", Object.freeze(ownerSession));
}
const api: GoldRateApi = {
  read: () => invoke("pos-rates:read"),
  history: (slot) => invoke("pos-rates:history", slot),
  write: (request, passphrase) =>
    invoke("pos-rates:write", { request, passphrase }),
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
  list: (request) => invoke("pos-inventory:list", request),
  detail: (id) => invoke("pos-inventory:detail", id),
  resolve: (code) => invoke("pos-inventory:resolve", code),
  register: (request, passphrase) =>
    invoke("pos-inventory:register", { request, passphrase }),
  registerBulk: (request, passphrase) =>
    invoke("pos-inventory:register-bulk", { request, passphrase }),
  saveImportTemplate: () => invoke("pos-inventory:save-template"),
  printTags: (request) => invoke("pos-inventory:print-tags", request),
};
contextBridge.exposeInMainWorld("inventory", Object.freeze(inventory));
const stocktaking: StocktakingApi = {
  recover: (command) => invoke("pos-stocktaking:recover", command),
  list: () => invoke("pos-stocktaking:list"),
  detail: (id) => invoke("pos-stocktaking:detail", id),
  write: (command) => invoke("pos-stocktaking:write", command),
  print: (id, language) => invoke("pos-stocktaking:print", { id, language }),
};
contextBridge.exposeInMainWorld("stocktaking", Object.freeze(stocktaking));
const sales: JewelrySaleApi = {
  enabled: () => invoke("pos-sale:enabled"),
  review: (input) => invoke("pos-sale:review", input),
  protect: (command) => invoke("pos-sale:protect", command),
  recover: (envelope, passphrase) =>
    invoke("pos-sale:recover", { envelope, passphrase }),
  finalize: (envelope, passphrase) =>
    invoke("pos-sale:finalize", { envelope, passphrase }),
  history: (request, passphrase) =>
    invoke("pos-sale:history", { request, passphrase }),
  detail: (id, passphrase) => invoke("pos-sale:detail", { id, passphrase }),
  print: (request, passphrase) =>
    invoke("pos-sale:print", { request, passphrase }),
};
contextBridge.exposeInMainWorld("jewelrySales", Object.freeze(sales));
const recovery: ProtectedRecoveryApi = {
  inspect: (passphrase) => invoke("pos-recovery:inspect", { passphrase }),
  backup: (passphrase, recoveryKey) =>
    invoke("pos-recovery:backup", { passphrase, recoveryKey }),
  restore: (passphrase, recoveryKey, ownerFingerprint) =>
    invoke("pos-recovery:restore", {
      passphrase,
      recoveryKey,
      ownerFingerprint,
    }),
  confirm: (confirmation, passphrase) =>
    invoke("pos-recovery:confirm", { confirmation, passphrase }),
  openRestored: () => invoke("pos-recovery:open"),
};
contextBridge.exposeInMainWorld("protectedRecovery", Object.freeze(recovery));
const pawns: PawnDeskApi = {
  status: () => invoke("pos-pawn:status"),
  list: (search, passphrase) => invoke("pos-pawn:list", { search, passphrase }),
  detail: (id, passphrase) => invoke("pos-pawn:detail", { id, passphrase }),
  review: (command, passphrase) =>
    invoke("pos-pawn:review", { command, passphrase }),
  prepare: (command, passphrase) =>
    invoke("pos-pawn:prepare", { command, passphrase }),
  pending: (passphrase) => invoke("pos-pawn:pending", { passphrase }),
  recover: (id, passphrase) => invoke("pos-pawn:recover", { id, passphrase }),
  commit: (id, reviewed, passphrase) =>
    invoke("pos-pawn:commit", { id, reviewed, passphrase }),
  abandon: (id, passphrase) => invoke("pos-pawn:abandon", { id, passphrase }),
  print: (id, language, passphrase) =>
    invoke("pos-pawn:print", { id, language, passphrase }),
};
contextBridge.exposeInMainWorld("pawnDesk", Object.freeze(pawns));
const books: DailyBooksApi = {
  read: (request, passphrase) =>
    invoke("pos-books:read", { request, passphrase }),
  prepare: (command, passphrase) =>
    invoke("pos-books:prepare", { command, passphrase }),
  commit: (id, reviewed, passphrase) =>
    invoke("pos-books:commit", { id, reviewed, passphrase }),
  recover: (id, passphrase) => invoke("pos-books:recover", { id, passphrase }),
  abandon: (id, passphrase) => invoke("pos-books:abandon", { id, passphrase }),
};
contextBridge.exposeInMainWorld("dailyBooks", Object.freeze(books));

const corrections: OwnerCorrectionsApi = {
  read: (request, passphrase) =>
    invoke("pos-corrections:read", { request, passphrase }),
  prepare: (command, passphrase) =>
    invoke("pos-corrections:prepare", { command, passphrase }),
  commit: (id, reviewed, passphrase) =>
    invoke("pos-corrections:commit", { id, reviewed, passphrase }),
  recover: (id, passphrase) =>
    invoke("pos-corrections:recover", { id, passphrase }),
  abandon: (id, passphrase) =>
    invoke("pos-corrections:abandon", { id, passphrase }),
};
contextBridge.exposeInMainWorld("ownerCorrections", Object.freeze(corrections));
const posting: OperationalPostingApi = {
  status: () => invoke("pos-posting:status", {}),
  review: (expectedDigest, readiness, passphrase) =>
    invoke("pos-posting:review", {
      expectedDigest,
      readiness,
      passphrase,
    }),
  prepare: (command, passphrase) =>
    invoke("pos-posting:prepare", { command, passphrase }),
  commit: (requestId, passphrase) =>
    invoke("pos-posting:commit", { requestId, passphrase }),
  recover: (requestId, passphrase) =>
    invoke("pos-posting:recover", { requestId, passphrase }),
  abandon: (requestId, passphrase) =>
    invoke("pos-posting:abandon", { requestId, passphrase }),
  activateLive: (reason, passphrase) =>
    invoke("pos-posting:activate-live", { reason, passphrase }),
  deactivateLive: (reason, passphrase) =>
    invoke("pos-posting:deactivate-live", { reason, passphrase }),
};
contextBridge.exposeInMainWorld("operationalPosting", Object.freeze(posting));
const operationsDesk: OperationsDeskApi = {
  readiness: () => invoke("pos-operations:readiness"),
  inspect: (request, passphrase) =>
    invoke("pos-operations:inspect", { request, passphrase }),
};
contextBridge.exposeInMainWorld(
  "operationsDesk",
  Object.freeze(operationsDesk),
);

const buyback: CustomerBuybackApi = {
  review: (entry) => invoke("pos-buyback:review", { entry }),
  read: (request, passphrase) =>
    invoke("pos-buyback:read", { request, passphrase }),
  prepare: (command, passphrase) =>
    invoke("pos-buyback:prepare", { command, passphrase }),
  commit: (id, reviewed, passphrase) =>
    invoke("pos-buyback:commit", { id, reviewed, passphrase }),
  recover: (id, passphrase) =>
    invoke("pos-buyback:recover", { id, passphrase }),
  abandon: (id, passphrase) =>
    invoke("pos-buyback:abandon", { id, passphrase }),
  print: (id, language, passphrase) =>
    invoke("pos-buyback:print", { id, language, passphrase }),
};
contextBridge.exposeInMainWorld("customerBuyback", Object.freeze(buyback));

const exchanges: GoldExchangeApi = {
  review: (request) => invoke("pos-exchange:review", { request }),
  read: (request, passphrase) =>
    invoke("pos-exchange:read", { request, passphrase }),
  prepare: (command, passphrase) =>
    invoke("pos-exchange:prepare", { command, passphrase }),
  commit: (id, reviewed, passphrase) =>
    invoke("pos-exchange:commit", { id, reviewed, passphrase }),
  recover: (id, passphrase) =>
    invoke("pos-exchange:recover", { id, passphrase }),
  abandon: (id, passphrase) =>
    invoke("pos-exchange:abandon", { id, passphrase }),
  print: (id, language, passphrase) =>
    invoke("pos-exchange:print", { id, language, passphrase }),
};
contextBridge.exposeInMainWorld("goldExchange", Object.freeze(exchanges));

const shopProfile: ShopProfileApi = {
  read: () => invoke("pos-shop-profile:read"),
  save: (draft, passphrase) =>
    invoke("pos-shop-profile:save", { draft, passphrase }),
};
contextBridge.exposeInMainWorld("shopProfile", Object.freeze(shopProfile));

const printerRouting: PrinterRoutingApi = {
  read: () => invoke("pos-printers:read"),
  save: (config) => invoke("pos-printers:save", config),
};
contextBridge.exposeInMainWorld(
  "printerRouting",
  Object.freeze(printerRouting),
);

const csvExport: CsvExportApi = {
  exportCsv: (request, passphrase) =>
    invoke("pos-export:csv", { request, passphrase }),
};
contextBridge.exposeInMainWorld("csvExport", Object.freeze(csvExport));

const shopExpenses: ShopExpensesApi = {
  read: (request, passphrase) =>
    invoke("pos-expenses:read", { request, passphrase }),
  prepare: (command, passphrase) =>
    invoke("pos-expenses:prepare", { command, passphrase }),
  commit: (id, reviewed, passphrase) =>
    invoke("pos-expenses:commit", { id, reviewed, passphrase }),
  recover: (id, passphrase) =>
    invoke("pos-expenses:recover", { id, passphrase }),
  abandon: (id, passphrase) =>
    invoke("pos-expenses:abandon", { id, passphrase }),
};
contextBridge.exposeInMainWorld("shopExpenses", Object.freeze(shopExpenses));

const mediaAttachments: MediaAttachmentsApi = {
  read: (targetKind, targetId) =>
    invoke("pos-media:read", { targetKind, targetId }),
  attach: (attachment, passphrase) =>
    invoke("pos-media:attach", { attachment, passphrase }),
  remove: (targetKind, targetId, passphrase) =>
    invoke("pos-media:remove", { targetKind, targetId, passphrase }),
};
contextBridge.exposeInMainWorld(
  "mediaAttachments",
  Object.freeze(mediaAttachments),
);
