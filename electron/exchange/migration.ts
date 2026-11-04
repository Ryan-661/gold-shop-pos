import type { SqliteMigration } from "../storage/migrations.js";
export const EXCHANGE_MIGRATION: SqliteMigration = {
  version: 10,
  identity: "gold-exchange-v1",
  sql: `
CREATE TABLE exchange_pending(id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),actor_id TEXT NOT NULL REFERENCES rate_identity(owner_id),branch_id TEXT NOT NULL REFERENCES rate_identity(branch_id),device_id TEXT NOT NULL REFERENCES rate_identity(device_id),at_utc TEXT NOT NULL,payload_hash TEXT NOT NULL CHECK(length(payload_hash)=64),evidence BLOB NOT NULL CHECK(length(evidence) BETWEEN 1 AND 262144)) STRICT;
CREATE TABLE exchange_records(id TEXT PRIMARY KEY NOT NULL REFERENCES exchange_pending(id),sale_id TEXT NOT NULL UNIQUE REFERENCES jewelry_sales(id),buyback_id TEXT NOT NULL UNIQUE REFERENCES buyback_records(id),at_utc TEXT NOT NULL,evidence BLOB NOT NULL CHECK(length(evidence) BETWEEN 1 AND 262144)) STRICT;
CREATE TABLE exchange_audit(id TEXT PRIMARY KEY NOT NULL REFERENCES exchange_records(id),actor_id TEXT NOT NULL REFERENCES rate_identity(owner_id),payload_hash TEXT NOT NULL CHECK(length(payload_hash)=64)) STRICT;
CREATE TABLE exchange_resolutions(id TEXT PRIMARY KEY NOT NULL REFERENCES exchange_pending(id),operation TEXT NOT NULL CHECK(operation IN ('committed','abandoned')),actor_id TEXT NOT NULL REFERENCES rate_identity(owner_id),at_utc TEXT NOT NULL,CHECK(length(id)=36)) STRICT;
${[
  "exchange_pending",
  "exchange_records",
  "exchange_audit",
  "exchange_resolutions",
]
  .map(
    (
      t,
    ) => `CREATE TRIGGER ${t}_no_update BEFORE UPDATE ON ${t} BEGIN SELECT RAISE(ABORT,'exchange_history_immutable'); END;
CREATE TRIGGER ${t}_no_delete BEFORE DELETE ON ${t} BEGIN SELECT RAISE(ABORT,'exchange_history_immutable'); END;`,
  )
  .join("\n")}
`,
};
