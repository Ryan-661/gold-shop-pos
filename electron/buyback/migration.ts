import type { SqliteMigration } from "../storage/migrations.js";
export const BUYBACK_MIGRATION: SqliteMigration = {
  version: 9,
  identity: "customer-gold-buyback-v1",
  sql: `
CREATE TABLE buyback_sequence(singleton INTEGER PRIMARY KEY CHECK(singleton=1),next_counter TEXT NOT NULL CHECK(length(next_counter) BETWEEN 1 AND 30 AND next_counter NOT GLOB '*[^0-9]*' AND substr(next_counter,1,1)!='0')) STRICT;
INSERT INTO buyback_sequence VALUES(1,'1');
CREATE TABLE buyback_pending(id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),actor_id TEXT NOT NULL REFERENCES rate_identity(owner_id),branch_id TEXT NOT NULL REFERENCES rate_identity(branch_id),device_id TEXT NOT NULL REFERENCES rate_identity(device_id),at_utc TEXT NOT NULL,payload_hash TEXT NOT NULL CHECK(length(payload_hash)=64),evidence BLOB NOT NULL CHECK(length(evidence) BETWEEN 1 AND 262144)) STRICT;
CREATE TABLE buyback_records(id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),retry_id TEXT NOT NULL UNIQUE REFERENCES buyback_pending(id),reference TEXT NOT NULL UNIQUE,counter TEXT NOT NULL UNIQUE,branch_id TEXT NOT NULL REFERENCES rate_identity(branch_id),at_utc TEXT NOT NULL,linked_sale_id TEXT UNIQUE REFERENCES jewelry_sales(id),evidence BLOB NOT NULL CHECK(length(evidence) BETWEEN 1 AND 262144)) STRICT;
CREATE TABLE buyback_payments(record_id TEXT PRIMARY KEY NOT NULL REFERENCES buyback_records(id),evidence BLOB NOT NULL CHECK(length(evidence) BETWEEN 1 AND 262144)) STRICT;
CREATE TABLE buyback_holding(id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),record_id TEXT NOT NULL UNIQUE REFERENCES buyback_records(id),ownership TEXT NOT NULL CHECK(ownership='shop'),state TEXT NOT NULL CHECK(state='used_holding'),evidence BLOB NOT NULL CHECK(length(evidence) BETWEEN 1 AND 262144)) STRICT;
CREATE TABLE buyback_audit(record_id TEXT PRIMARY KEY NOT NULL REFERENCES buyback_records(id),retry_id TEXT NOT NULL UNIQUE REFERENCES buyback_pending(id),payload_hash TEXT NOT NULL CHECK(length(payload_hash)=64)) STRICT;
CREATE TABLE buyback_resolutions(id TEXT PRIMARY KEY NOT NULL REFERENCES buyback_pending(id),operation TEXT NOT NULL CHECK(operation IN ('committed','abandoned')),record_id TEXT UNIQUE REFERENCES buyback_records(id),actor_id TEXT NOT NULL REFERENCES rate_identity(owner_id),at_utc TEXT NOT NULL,CHECK((operation='committed' AND record_id IS NOT NULL) OR (operation='abandoned' AND record_id IS NULL))) STRICT;
${[
  "buyback_pending",
  "buyback_records",
  "buyback_payments",
  "buyback_holding",
  "buyback_audit",
  "buyback_resolutions",
]
  .map(
    (
      t,
    ) => `CREATE TRIGGER ${t}_no_update BEFORE UPDATE ON ${t} BEGIN SELECT RAISE(ABORT,'buyback_history_immutable'); END;
CREATE TRIGGER ${t}_no_delete BEFORE DELETE ON ${t} BEGIN SELECT RAISE(ABORT,'buyback_history_immutable'); END;`,
  )
  .join("\n")}
`,
};
