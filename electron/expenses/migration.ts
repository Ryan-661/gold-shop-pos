import type { SqliteMigration } from "../storage/migrations.js";

const correctionUpgradeTables = [
  "correction_records",
  "correction_audit",
  "correction_resolutions",
  "correction_stock",
] as const;

export const EXPENSE_MIGRATION: SqliteMigration = {
  version: 12,
  identity: "shop-expenses-v1",
  sql: `
CREATE TABLE correction_records_upgrade(id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),retry_id TEXT NOT NULL UNIQUE REFERENCES correction_pending(id),kind TEXT NOT NULL CHECK(kind IN ('sale','pawn','expense')),target_id TEXT NOT NULL,revision INTEGER NOT NULL CHECK(revision BETWEEN 1 AND 10000),at_utc TEXT NOT NULL,actor_id TEXT NOT NULL REFERENCES rate_identity(owner_id),branch_id TEXT NOT NULL REFERENCES rate_identity(branch_id),device_id TEXT NOT NULL REFERENCES rate_identity(device_id),evidence BLOB NOT NULL CHECK(length(evidence) BETWEEN 1 AND 524288),UNIQUE(kind,target_id,revision)) STRICT;
CREATE TABLE correction_audit_upgrade(id TEXT PRIMARY KEY NOT NULL REFERENCES correction_records_upgrade(id),retry_id TEXT NOT NULL UNIQUE REFERENCES correction_pending(id),payload_hash TEXT NOT NULL CHECK(length(payload_hash)=64)) STRICT;
CREATE TABLE correction_resolutions_upgrade(id TEXT PRIMARY KEY NOT NULL REFERENCES correction_pending(id),operation TEXT NOT NULL CHECK(operation IN ('committed','abandoned')),record_id TEXT UNIQUE REFERENCES correction_records_upgrade(id),actor_id TEXT NOT NULL REFERENCES rate_identity(owner_id),at_utc TEXT NOT NULL,CHECK((operation='committed' AND record_id IS NOT NULL) OR (operation='abandoned' AND record_id IS NULL))) STRICT;
CREATE TABLE correction_stock_upgrade(record_id TEXT PRIMARY KEY NOT NULL REFERENCES correction_records_upgrade(id),sale_id TEXT NOT NULL UNIQUE REFERENCES jewelry_sales(id),item_id TEXT NOT NULL REFERENCES inventory_items(id)) STRICT;
${correctionUpgradeTables.map((t) => `INSERT INTO ${t}_upgrade SELECT * FROM ${t};`).join("\n")}
${[...correctionUpgradeTables]
  .reverse()
  .map((t) => `DROP TABLE ${t};`)
  .join("\n")}
${correctionUpgradeTables.map((t) => `ALTER TABLE ${t}_upgrade RENAME TO ${t};`).join("\n")}
${correctionUpgradeTables
  .map(
    (
      t,
    ) => `CREATE TRIGGER ${t}_no_update BEFORE UPDATE ON ${t} BEGIN SELECT RAISE(ABORT,'correction_history_immutable'); END;
CREATE TRIGGER ${t}_no_delete BEFORE DELETE ON ${t} BEGIN SELECT RAISE(ABORT,'correction_history_immutable'); END;`,
  )
  .join("\n")}
CREATE TABLE expense_sequence(singleton INTEGER PRIMARY KEY CHECK(singleton=1),next_counter TEXT NOT NULL CHECK(length(next_counter) BETWEEN 1 AND 30 AND next_counter NOT GLOB '*[^0-9]*' AND substr(next_counter,1,1)!='0')) STRICT;
INSERT INTO expense_sequence VALUES(1,'1');
CREATE TABLE expense_pending(id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),actor_id TEXT NOT NULL REFERENCES rate_identity(owner_id),branch_id TEXT NOT NULL REFERENCES rate_identity(branch_id),device_id TEXT NOT NULL REFERENCES rate_identity(device_id),at_utc TEXT NOT NULL,payload_hash TEXT NOT NULL CHECK(length(payload_hash)=64),evidence BLOB NOT NULL CHECK(length(evidence) BETWEEN 1 AND 262144)) STRICT;
CREATE TABLE expense_records(id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),retry_id TEXT NOT NULL UNIQUE REFERENCES expense_pending(id),reference TEXT NOT NULL UNIQUE,counter TEXT NOT NULL UNIQUE,branch_id TEXT NOT NULL REFERENCES rate_identity(branch_id),category TEXT NOT NULL,at_utc TEXT NOT NULL,evidence BLOB NOT NULL CHECK(length(evidence) BETWEEN 1 AND 262144)) STRICT;
CREATE TABLE expense_payments(record_id TEXT PRIMARY KEY NOT NULL REFERENCES expense_records(id),evidence BLOB NOT NULL CHECK(length(evidence) BETWEEN 1 AND 262144)) STRICT;
CREATE TABLE expense_audit(record_id TEXT PRIMARY KEY NOT NULL REFERENCES expense_records(id),retry_id TEXT NOT NULL UNIQUE REFERENCES expense_pending(id),payload_hash TEXT NOT NULL CHECK(length(payload_hash)=64)) STRICT;
CREATE TABLE expense_resolutions(id TEXT PRIMARY KEY NOT NULL REFERENCES expense_pending(id),operation TEXT NOT NULL CHECK(operation IN ('committed','abandoned')),record_id TEXT UNIQUE REFERENCES expense_records(id),actor_id TEXT NOT NULL REFERENCES rate_identity(owner_id),at_utc TEXT NOT NULL,CHECK((operation='committed' AND record_id IS NOT NULL) OR (operation='abandoned' AND record_id IS NULL))) STRICT;
${[
  "expense_pending",
  "expense_records",
  "expense_payments",
  "expense_audit",
  "expense_resolutions",
]
  .map(
    (
      t,
    ) => `CREATE TRIGGER ${t}_no_update BEFORE UPDATE ON ${t} BEGIN SELECT RAISE(ABORT,'expense_history_immutable'); END;
CREATE TRIGGER ${t}_no_delete BEFORE DELETE ON ${t} BEGIN SELECT RAISE(ABORT,'expense_history_immutable'); END;`,
  )
  .join("\n")}
`,
};
