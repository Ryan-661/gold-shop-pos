import { attachExchangeIpc } from "./exchange/ipc.js";
import { attachStocktakingIpc } from "./stocktaking/ipc.js";
import { attachOwnerSessionIpc } from "./ownerSessionIpc.js";
import { attachBuybackIpc } from "./buyback/ipc.js";
import { attachCorrectionIpc } from "./corrections/ipc.js";
import { attachOperationsIpc } from "./operations/ipc.js";
import { attachPostingIpc } from "./posting/ipc.js";
import { attachShopProfileIpc } from "./shopProfile/ipc.js";
import { attachPrinterRoutingIpc } from "./printers/ipc.js";
import { attachCsvExportIpc } from "./exports/ipc.js";
import { attachExpenseIpc } from "./expenses/ipc.js";
import { attachMediaIpc } from "./media/ipc.js";
import {
  inspectInstalledArtifact,
  verifyPostingArtifact,
} from "./posting/artifact.js";
import { app } from "electron";
import { launchDesktop } from "./host.js";
import { fileURLToPath } from "node:url";
import { attachRateIpc } from "./rates/ipc.js";
import { openRateRuntime, rateProfilePath } from "./rates/runtime.js";
import { attachInventoryIpc } from "./inventory/ipc.js";
import { attachSaleIpc } from "./sales/ipc.js";
import { attachPawnIpc } from "./pawn/ipc.js";
import { attachBookIpc } from "./books/ipc.js";
import { attachRecoveryIpc } from "./recovery/ipc.js";
import { ProtectedRecoveryService } from "./recovery/service.js";
import { windowsSaleProtection } from "./sales/protection.js";
import path from "node:path";
import { existsSync } from "node:fs";
import { selectedRecoveryProfile } from "./recovery/activation.js";
import { tmpdir } from "node:os";
import {
  restoredLaunchArguments,
  workstationRehearsalRoot,
  postingRuntimeNamespace,
} from "./workstation.js";

const rehearsalRoot = workstationRehearsalRoot(process.argv, tmpdir());
const postingNamespace = postingRuntimeNamespace(
  app.isPackaged,
  process.argv,
  rehearsalRoot,
);
if (rehearsalRoot) app.setPath("appData", rehearsalRoot);
const development = process.argv.includes("--dev");
const salesLab = !app.isPackaged && process.argv.includes("--sales-lab");
const recoveryIndex = process.argv.indexOf("--recovery-profile");
const recoveryProfile =
  recoveryIndex < 0 ? null : process.argv[recoveryIndex + 1];
if (
  recoveryIndex >= 0 &&
  (!recoveryProfile ||
    !path.isAbsolute(recoveryProfile) ||
    (!existsSync(path.join(recoveryProfile, "restored-pending-installed-v1")) &&
      !existsSync(path.join(recoveryProfile, "restored-pending-v1"))))
)
  throw new Error("invalid_recovery_profile");
const baseProfile = rateProfilePath(development, salesLab);
app.setPath(
  "userData",
  selectedRecoveryProfile(baseProfile, recoveryProfile ?? undefined),
);
async function start() {
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }
  await app.whenReady();
  const runtime = openRateRuntime(app.getPath("userData"), salesLab, {
    namespace: postingNamespace,
    profile: app.getPath("userData"),
    verifyArtifact: (expected) =>
      verifyPostingArtifact(path.dirname(process.execPath), expected),
    inspectArtifact: () =>
      inspectInstalledArtifact(path.dirname(process.execPath)),
  });
  let detach: (() => void) | undefined;
  app.once("will-quit", () => {
    detach?.();
    runtime.connection.close();
  });
  await launchDesktop(development, true, {
    ownerSessions: true,
    preload: fileURLToPath(new URL("./preload.cjs", import.meta.url)),
    attach: (window) => {
      const detachSession = attachOwnerSessionIpc(
        window,
        runtime.store.owner,
        app.getPath("userData"),
        development,
      );
      const detachPosting = attachPostingIpc(
        window,
        runtime.posting,
        development,
      );
      const detachRates = attachRateIpc(window, runtime.store, development);
      const detachInventory = attachInventoryIpc(
        window,
        runtime.inventory,
        development,
        app.getPath("userData"),
        runtime.shopProfile,
        runtime.printerRouting,
      );
      const detachShopProfile = attachShopProfileIpc(
        window,
        runtime.shopProfile,
        development,
      );
      const detachPrinters = attachPrinterRoutingIpc(
        window,
        runtime.store.owner,
        runtime.printerRouting,
        development,
      );
      const detachCsvExport = attachCsvExportIpc(
        window,
        runtime.csvExport,
        development,
      );
      const detachExpenses = attachExpenseIpc(
        window,
        runtime.expenses,
        development,
      );
      const detachMedia = attachMediaIpc(window, runtime.media, development);
      const detachRecovery = attachRecoveryIpc(
        window,
        new ProtectedRecoveryService(
          runtime.connection,
          runtime.store,
          windowsSaleProtection,
          app.getPath("userData"),
        ),
        development,
        salesLab,
        undefined,
        baseProfile,
        (target) =>
          app.relaunch({
            args: restoredLaunchArguments(
              app.isPackaged,
              app.getAppPath(),
              target,
              salesLab,
              rehearsalRoot,
            ),
          }),
        Boolean(rehearsalRoot) || development || salesLab,
      );
      detach = () => {
        detachMedia();
        detachExpenses();
        detachCsvExport();
        detachPrinters();
        detachShopProfile();
        detachStocktaking();
        detachSession();
        detachExchange();
        detachBuyback();
        detachOperations();
        detachPosting();
        detachCorrections();
        detachBooks();
        detachPawns();
        detachSales();
        detachInventory();
        detachRates();
        detachRecovery();
      };
      const detachExchange = attachExchangeIpc(
        window,
        runtime.exchanges,
        development,
        undefined,
        runtime.shopProfile,
        runtime.printerRouting,
      );
      const detachStocktaking = attachStocktakingIpc(
        window,
        runtime.stocktaking,
        development,
        undefined,
        runtime.shopProfile,
        runtime.printerRouting,
      );
      const detachBuyback = attachBuybackIpc(
        window,
        runtime.buybacks,
        development,
        undefined,
        runtime.shopProfile,
        runtime.printerRouting,
      );
      const detachSales = attachSaleIpc(
        window,
        runtime.sales,
        development,
        undefined,
        runtime.shopProfile,
        runtime.printerRouting,
      );
      const detachPawns = attachPawnIpc(
        window,
        runtime.pawns,
        development,
        undefined,
        runtime.shopProfile,
        runtime.printerRouting,
      );
      const detachCorrections = attachCorrectionIpc(
        window,
        runtime.corrections,
        development,
      );
      const detachBooks = attachBookIpc(window, runtime.books, development);
      const detachOperations = attachOperationsIpc(
        window,
        runtime.operations,
        development,
      );
    },
  });
}
void start().catch(() => {
  // Do not log renderer input or potentially sensitive URLs.
  console.error(
    "Desktop startup failed. Build local assets or start the desktop development command.",
  );
  app.exit(1);
});
app.on("window-all-closed", () => app.quit());
