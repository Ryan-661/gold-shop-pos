import type { SqliteMigration } from "../storage/migrations.js";

/** Isolated sale capability only. Applied rate/inventory migration SQL is untouched. */
export const JEWELRY_SALE_MIGRATION: SqliteMigration = {
  version: 3,
  identity: "isolated-jewelry-sale-v1",
  sql: `
CREATE TABLE jewelry_sale_sequence (
 singleton INTEGER PRIMARY KEY CHECK(singleton=1),
 next_counter TEXT NOT NULL CHECK(length(next_counter) BETWEEN 1 AND 30 AND next_counter NOT GLOB '*[^0-9]*' AND substr(next_counter,1,1)!='0')
) STRICT;
INSERT INTO jewelry_sale_sequence VALUES(1,'1');
CREATE TRIGGER jewelry_sale_sequence_no_delete BEFORE DELETE ON jewelry_sale_sequence BEGIN SELECT RAISE(ABORT,'sale_history_required'); END;
CREATE TABLE jewelry_sales (
 id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),
 branch_id TEXT NOT NULL REFERENCES rate_identity(branch_id),
 item_id TEXT NOT NULL UNIQUE REFERENCES inventory_items(id),
 reference TEXT NOT NULL UNIQUE CHECK(reference LIKE 'SALE-%'),
 counter TEXT NOT NULL UNIQUE CHECK(length(counter) BETWEEN 1 AND 30 AND counter NOT GLOB '*[^0-9]*' AND substr(counter,1,1)!='0'),
 at_utc TEXT NOT NULL,
 evidence BLOB NOT NULL CHECK(length(evidence) BETWEEN 1 AND 131072)
) STRICT;
CREATE TABLE jewelry_sale_movements (
 item_id TEXT PRIMARY KEY NOT NULL REFERENCES inventory_items(id),
 sale_id TEXT NOT NULL UNIQUE REFERENCES jewelry_sales(id),
 operation TEXT NOT NULL CHECK(operation='sale')
) STRICT;
CREATE TABLE jewelry_sale_payments (
 sale_id TEXT PRIMARY KEY NOT NULL REFERENCES jewelry_sales(id),
 evidence BLOB NOT NULL CHECK(length(evidence) BETWEEN 1 AND 16384)
) STRICT;
CREATE TABLE jewelry_sale_audit (
 sale_id TEXT PRIMARY KEY NOT NULL REFERENCES jewelry_sales(id),
 retry_id TEXT NOT NULL UNIQUE CHECK(length(retry_id)=36),
 actor_id TEXT NOT NULL REFERENCES rate_identity(owner_id),
 device_id TEXT NOT NULL REFERENCES rate_identity(device_id),
 branch_id TEXT NOT NULL REFERENCES rate_identity(branch_id),
 at_utc TEXT NOT NULL,
 payload_hash TEXT NOT NULL CHECK(length(payload_hash)=64)
) STRICT;
CREATE TABLE jewelry_sale_retries (
 id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),
 sale_id TEXT NOT NULL UNIQUE REFERENCES jewelry_sales(id),
 actor_id TEXT NOT NULL REFERENCES rate_identity(owner_id),
 payload_hash TEXT NOT NULL CHECK(length(payload_hash)=64)
) STRICT;
${[
  "jewelry_sales",
  "jewelry_sale_movements",
  "jewelry_sale_payments",
  "jewelry_sale_audit",
  "jewelry_sale_retries",
]
  .map(
    (table) => `
CREATE TRIGGER ${table}_immutable_update BEFORE UPDATE ON ${table} BEGIN SELECT RAISE(ABORT,'sale_history_immutable'); END;
CREATE TRIGGER ${table}_immutable_delete BEFORE DELETE ON ${table} BEGIN SELECT RAISE(ABORT,'sale_history_immutable'); END;`,
  )
  .join("\n")}
`,
};
