// Synthetic fixtures only. Never imported by application startup.
import {
  randomBytes,
  randomUUID,
  createCipheriv,
  createDecipheriv,
} from "node:crypto";
import path from "node:path";
import { writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import { SqliteConnection } from "../storage/sqlite.js";
import { GoldRateStore } from "../rates/store.js";
import { InventoryStore } from "../inventory/store.js";
import {
  JewelrySaleStore,
  type SaleEvidenceProtection,
} from "../sales/store.js";
import type { SqliteMigration } from "../storage/migrations.js";
import { APP_MIGRATIONS } from "../appMigrations.js";
import { fixtureInventoryDraft } from "../../src/core/gold/inventoryRegistration.test-support.js";
import { captureSaleCommand } from "../../src/core/gold/jewelryCheckout.js";
import { salePricing } from "../../src/core/gold/jewelryCheckout.test-support.js";
export const fixtureOwner = "synthetic-recovery-owner-passphrase";
export const fixtureKey = "synthetic-offline-backup-key-မြန်မာ";
export function independentTestProtection(): SaleEvidenceProtection {
  const key = randomBytes(32);
  return {
    seal(text) {
      const iv = randomBytes(12),
        cipher = createCipheriv("aes-256-gcm", key, iv);
      return Buffer.concat([
        iv,
        cipher.update(text, "utf8"),
        cipher.final(),
        cipher.getAuthTag(),
      ]);
    },
    open(input) {
      const bytes = Buffer.from(input),
        cipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12));
      cipher.setAuthTag(bytes.subarray(-16));
      return Buffer.concat([
        cipher.update(bytes.subarray(12, -16)),
        cipher.final(),
      ]).toString("utf8");
    },
  };
}
export async function recoveryFixture(
  profile: string,
  protection: SaleEvidenceProtection,
  realTime = false,
  catalog: readonly SqliteMigration[] = APP_MIGRATIONS,
  initialMillis = Date.now() - 3600000,
) {
  let millis = initialMillis;
  const clock = () =>
    realTime
      ? new Date().toISOString()
      : new Date((millis += 2000)).toISOString();
  const filename = path.join(profile, "rates-v1.sqlite");
  const setup = new DatabaseSync(filename);
  try {
    setup.exec("PRAGMA journal_mode=WAL");
  } finally {
    setup.close();
  }
  const db = new SqliteConnection(filename);
  const rates = new GoldRateStore(db, clock, catalog);
  await rates.enrollOwner(fixtureOwner);
  writeFileSync(
    path.join(profile, "owner-enrolled-v1"),
    "local-owner-enrolled-v1\n",
    { flag: "wx" },
  );
  const rateRequest = {
    operation: "publish_shop_rate" as const,
    retryId: randomUUID(),
    purityGradeId: "15-pae" as const,
    purpose: "SHOP_SELL" as const,
    amountText: "8000000",
    confirm: true as const,
    confirmDate: rates.read().rateDate,
    expectedCurrent: null,
  };
  await rates.write(rateRequest, fixtureOwner);
  const inventory = new InventoryStore(db, rates.owner),
    sales = new JewelrySaleStore(db, rates.owner, rates, protection, true);
  async function command() {
    if (realTime) await delay(1100);
    const registered = await inventory.register(
      {
        operation: "register_inventory",
        retryId: randomUUID(),
        draft: fixtureInventoryDraft({
          title: "စမ်းသပ် လက်စွပ်",
          measurements: {
            gross: null,
            stone: null,
            netGold: {
              unit: "traditional",
              components: { kyattha: "0", pae: "1", yway: "3" },
            },
          },
        }),
      },
      fixtureOwner,
    );
    if (realTime) await delay(1100);
    return captureSaleCommand({
      operation: "finalize_jewelry_sale",
      retryId: randomUUID(),
      review: sales.review({ itemId: registered.itemId, pricing: salePricing }),
      customer: { name: "စမ်းသပ် ဝယ်သူ", address: "စမ်းသပ် ရွာ", phone: null },
      payment: {
        cash: "937500",
        tender: "1000000",
        mmqr: "0",
        bank: "0",
        provider: null,
        electronicReceived: false,
      },
    });
  }
  return { db, rates, inventory, sales, command, rateRequest, clock };
}
