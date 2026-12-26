import { GoldExchangeStore } from "../exchange/store.js";
import { StocktakingStore } from "../stocktaking/store.js";
import { CustomerBuybackStore } from "../buyback/store.js";
import { OwnerCorrectionsStore } from "../corrections/store.js";
import { OperationsDeskStore } from "../operations/store.js";
import { ShopProfileStore } from "../shopProfile/store.js";
import { PrinterRoutingStore } from "../printers/store.js";
import { ShopExpenseStore } from "../expenses/store.js";
import { MediaStore } from "../media/store.js";
import { CsvExportService } from "../exports/service.js";
import { app } from "electron";
import path from "node:path";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { SqliteConnection } from "../storage/sqlite.js";
import { verifyMigrationHistory } from "../storage/migrations.js";
import { APP_MIGRATIONS } from "../appMigrations.js";
import { InventoryStore } from "../inventory/store.js";
import { GoldRateStore, RateError } from "./store.js";
import { JewelrySaleStore } from "../sales/store.js";
import { windowsSaleProtection } from "../sales/protection.js";
import { PawnStore } from "../pawn/store.js";
import { DailyBooksStore } from "../books/store.js";
import {
  OperationalPostingStore,
  type PostingRuntime,
} from "../posting/store.js";

export function rateProfilePath(
  development: boolean,
  salesLab = false,
): string {
  return path.join(
    app.getPath("appData"),
    salesLab
      ? "gold-shop-pos-sales-lab-v1"
      : development
        ? "gold-shop-pos-dev-v1"
        : "gold-shop-pos-v1",
  );
}
export function openRateRuntime(
  profile: string,
  salesLab = false,
  postingRuntime?: PostingRuntime,
) {
  const databasePath = path.join(profile, "rates-v1.sqlite");
  const enrollmentPath = path.join(profile, "owner-enrolled-v1");
  if (existsSync(enrollmentPath)) {
    // A marker claims completed enrollment. Inspect existing evidence read-only
    // before the store can bootstrap migrations or provisioning can save a key.
    let existing: SqliteConnection | undefined;
    try {
      if (!existsSync(databasePath))
        throw new Error("missing_enrolled_database");
      existing = new SqliteConnection(databasePath, { readOnly: true });
      if (
        verifyMigrationHistory(existing, APP_MIGRATIONS) === 0 ||
        !existing.get("SELECT owner_id FROM rate_identity WHERE singleton=1")
      )
        throw new Error("missing_enrolled_owner");
    } catch {
      throw new RateError("rate_storage_unavailable");
    } finally {
      existing?.close();
    }
  }
  mkdirSync(profile, { recursive: true, mode: 0o700 });
  const connection = new SqliteConnection(databasePath);
  try {
    const store = new GoldRateStore(connection, undefined, APP_MIGRATIONS);
    if (store.read().enrolled !== existsSync(enrollmentPath))
      throw new RateError("rate_storage_unavailable");
    const posting = new OperationalPostingStore(
      connection,
      store.owner,
      windowsSaleProtection,
      postingRuntime ?? {
        namespace: salesLab ? "lab" : "disabled",
        profile,
        verifyArtifact: () => {
          throw new Error("packaged_artifact_required");
        },
      },
    );
    const inventory = new InventoryStore(connection, store.owner, (tx, id) =>
      sales.currentItemSale(tx, id),
    );
    const sales = new JewelrySaleStore(
      connection,
      store.owner,
      store,
      windowsSaleProtection,
      salesLab,
      typeof connection.get(
        "SELECT archive_id FROM recovery_control WHERE singleton=1",
      )?.archive_id === "string",
    );
    const pawns = new PawnStore(
      connection,
      store.owner,
      windowsSaleProtection,
      salesLab,
      typeof connection.get(
        "SELECT archive_id FROM recovery_control WHERE singleton=1",
      )?.archive_id === "string",
    );
    const buybacks = new CustomerBuybackStore(
      connection,
      store.owner,
      store,
      sales,
      windowsSaleProtection,
      salesLab,
      pawns.restoredReadOnly,
    );
    const exchanges = new GoldExchangeStore(
      connection,
      store.owner,
      sales,
      buybacks,
      windowsSaleProtection,
      salesLab,
      pawns.restoredReadOnly,
    );
    const shopProfile = new ShopProfileStore(connection, store.owner);
    const printerRouting = new PrinterRoutingStore(profile);
    const expenses = new ShopExpenseStore(
      connection,
      store.owner,
      windowsSaleProtection,
      salesLab,
      pawns.restoredReadOnly,
    );
    const media = new MediaStore(
      connection,
      store.owner,
      windowsSaleProtection,
    );
    const books = new DailyBooksStore(
      connection,
      store.owner,
      sales,
      pawns,
      windowsSaleProtection,
      salesLab,
      pawns.restoredReadOnly,
      buybacks,
      expenses,
    );
    const corrections = new OwnerCorrectionsStore(
      connection,
      store.owner,
      sales,
      pawns,
      windowsSaleProtection,
      salesLab,
      pawns.restoredReadOnly,
    );
    const operations = new OperationsDeskStore(
      connection,
      store.owner,
      store,
      inventory,
      sales,
      pawns,
      books,
      corrections,
      posting,
      salesLab,
      pawns.restoredReadOnly,
      buybacks,
      expenses,
      profile,
    );
    const csvExport = new CsvExportService(
      store.owner,
      profile,
      inventory,
      sales,
      pawns,
      buybacks,
      exchanges,
      books,
      corrections,
      expenses,
    );
    return {
      stocktaking: new StocktakingStore(connection, store.owner, inventory),
      posting,
      store,
      inventory,
      sales,
      pawns,
      books,
      corrections,
      operations,
      buybacks,
      exchanges,
      shopProfile,
      printerRouting,
      expenses,
      media,
      csvExport,
      connection,
      enrollmentPath,
    };
  } catch (error) {
    connection.close();
    throw error;
  }
}

/** Supervised setup entry only. The renderer cannot choose a profile or enroll. */
export async function enrollRateOwner(
  profile: string,
  passphrase: string,
): Promise<void> {
  const runtime = openRateRuntime(profile);
  try {
    await runtime.store.enrollOwner(passphrase);
    writeFileSync(runtime.enrollmentPath, "local-owner-enrolled-v1\n", {
      flag: "wx",
      mode: 0o600,
    });
  } finally {
    runtime.connection.close();
  }
}
