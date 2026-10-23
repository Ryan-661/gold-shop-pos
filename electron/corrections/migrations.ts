import type { SqliteMigration } from "../storage/migrations.js";
import { JEWELRY_SALE_MIGRATION } from "../sales/migrations.js";
const saleTables = [
  "jewelry_sales",
  "jewelry_sale_movements",
  "jewelry_sale_payments",
  "jewelry_sale_audit",
  "jewelry_sale_retries",
];
// Rebuild only this immutable table group inside the migration transaction: preserve every row,
// reference and byte while allowing a returned original item to be sold under a NEW receipt.
let saleSchema = JEWELRY_SALE_MIGRATION.sql.slice(
  JEWELRY_SALE_MIGRATION.sql.indexOf("CREATE TABLE jewelry_sales"),
  JEWELRY_SALE_MIGRATION.sql.indexOf(
    "CREATE TRIGGER jewelry_sales_immutable_update",
  ),
);
saleSchema = saleSchema
  .replace(
    "item_id TEXT NOT NULL UNIQUE REFERENCES inventory_items(id)",
    "item_id TEXT NOT NULL REFERENCES inventory_items(id)",
  )
  .replace(
    "item_id TEXT PRIMARY KEY NOT NULL REFERENCES inventory_items(id)",
    "item_id TEXT NOT NULL REFERENCES inventory_items(id)",
  );
for (const t of saleTables)
  saleSchema = saleSchema.replaceAll(t, `${t}_upgrade`);
export const CORRECTION_MIGRATION: SqliteMigration = {
  version: 7,
  identity: "isolated-owner-corrections-v1",
  sql: `
${saleSchema}
${saleTables.map((t) => `INSERT INTO ${t}_upgrade SELECT * FROM ${t};`).join("\n")}
${[...saleTables]
  .reverse()
  .map((t) => `DROP TABLE ${t};`)
  .join("\n")}
${saleTables.map((t) => `ALTER TABLE ${t}_upgrade RENAME TO ${t};`).join("\n")}
${saleTables
  .map(
    (
      t,
    ) => `CREATE TRIGGER ${t}_immutable_update BEFORE UPDATE ON ${t} BEGIN SELECT RAISE(ABORT,'sale_history_immutable'); END;
CREATE TRIGGER ${t}_immutable_delete BEFORE DELETE ON ${t} BEGIN SELECT RAISE(ABORT,'sale_history_immutable'); END;`,
  )
  .join("\n")}
CREATE TABLE correction_pending(id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),actor_id TEXT NOT NULL REFERENCES rate_identity(owner_id),branch_id TEXT NOT NULL REFERENCES rate_identity(branch_id),device_id TEXT NOT NULL REFERENCES rate_identity(device_id),at_utc TEXT NOT NULL,payload_hash TEXT NOT NULL CHECK(length(payload_hash)=64),evidence BLOB NOT NULL CHECK(length(evidence) BETWEEN 1 AND 524288)) STRICT;
CREATE TABLE correction_records(id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),retry_id TEXT NOT NULL UNIQUE REFERENCES correction_pending(id),kind TEXT NOT NULL CHECK(kind IN ('sale','pawn')),target_id TEXT NOT NULL,revision INTEGER NOT NULL CHECK(revision BETWEEN 1 AND 10000),at_utc TEXT NOT NULL,actor_id TEXT NOT NULL REFERENCES rate_identity(owner_id),branch_id TEXT NOT NULL REFERENCES rate_identity(branch_id),device_id TEXT NOT NULL REFERENCES rate_identity(device_id),evidence BLOB NOT NULL CHECK(length(evidence) BETWEEN 1 AND 524288),UNIQUE(kind,target_id,revision)) STRICT;
CREATE TABLE correction_audit(id TEXT PRIMARY KEY NOT NULL REFERENCES correction_records(id),retry_id TEXT NOT NULL UNIQUE REFERENCES correction_pending(id),payload_hash TEXT NOT NULL CHECK(length(payload_hash)=64)) STRICT;
CREATE TABLE correction_resolutions(id TEXT PRIMARY KEY NOT NULL REFERENCES correction_pending(id),operation TEXT NOT NULL CHECK(operation IN ('committed','abandoned')),record_id TEXT UNIQUE REFERENCES correction_records(id),actor_id TEXT NOT NULL REFERENCES rate_identity(owner_id),at_utc TEXT NOT NULL,CHECK((operation='committed' AND record_id IS NOT NULL) OR (operation='abandoned' AND record_id IS NULL))) STRICT;
CREATE TABLE correction_stock(record_id TEXT PRIMARY KEY NOT NULL REFERENCES correction_records(id),sale_id TEXT NOT NULL UNIQUE REFERENCES jewelry_sales(id),item_id TEXT NOT NULL REFERENCES inventory_items(id)) STRICT;
${[
  "correction_pending",
  "correction_records",
  "correction_audit",
  "correction_resolutions",
  "correction_stock",
]
  .map(
    (
      t,
    ) => `CREATE TRIGGER ${t}_no_update BEFORE UPDATE ON ${t} BEGIN SELECT RAISE(ABORT,'correction_history_immutable'); END;
CREATE TRIGGER ${t}_no_delete BEFORE DELETE ON ${t} BEGIN SELECT RAISE(ABORT,'correction_history_immutable'); END;`,
  )
  .join("\n")}
`,
};
