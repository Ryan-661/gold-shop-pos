import type { SqliteMigration } from "../storage/migrations.js";
export const STOCKTAKING_MIGRATION: SqliteMigration = {
  version: 11,
  identity: "owner-stocktaking-v1",
  sql: `
CREATE TABLE stocktaking_counts(id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),branch_id TEXT NOT NULL REFERENCES rate_identity(branch_id),actor_id TEXT NOT NULL REFERENCES rate_identity(owner_id),device_id TEXT NOT NULL REFERENCES rate_identity(device_id),at_utc TEXT NOT NULL,baseline TEXT NOT NULL CHECK(json_valid(baseline))) STRICT;
CREATE TABLE stocktaking_expected(count_id TEXT NOT NULL REFERENCES stocktaking_counts(id),item_id TEXT NOT NULL REFERENCES inventory_items(id),evidence TEXT NOT NULL CHECK(json_valid(evidence) AND length(evidence)<=32768),PRIMARY KEY(count_id,item_id)) STRICT;
CREATE TABLE stocktaking_events(id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),count_id TEXT NOT NULL REFERENCES stocktaking_counts(id),revision INTEGER NOT NULL CHECK(revision BETWEEN 1 AND 100000),actor_id TEXT NOT NULL REFERENCES rate_identity(owner_id),device_id TEXT NOT NULL REFERENCES rate_identity(device_id),at_utc TEXT NOT NULL,operation TEXT NOT NULL CHECK(operation IN ('start','scan','finalize')),evidence TEXT NOT NULL CHECK(json_valid(evidence) AND length(evidence)<=4096),UNIQUE(count_id,revision)) STRICT;
CREATE UNIQUE INDEX stocktaking_final_once ON stocktaking_events(count_id) WHERE operation='finalize';
CREATE TABLE stocktaking_retries(id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),event_id TEXT NOT NULL UNIQUE REFERENCES stocktaking_events(id),actor_id TEXT NOT NULL REFERENCES rate_identity(owner_id),payload TEXT NOT NULL CHECK(json_valid(payload) AND length(payload)<=2048)) STRICT;
${["stocktaking_counts", "stocktaking_expected", "stocktaking_events", "stocktaking_retries"].map((t) => `CREATE TRIGGER ${t}_immutable_update BEFORE UPDATE ON ${t} BEGIN SELECT RAISE(ABORT,'stocktaking_immutable'); END; CREATE TRIGGER ${t}_immutable_delete BEFORE DELETE ON ${t} BEGIN SELECT RAISE(ABORT,'stocktaking_immutable'); END;`).join("\n")}
`,
};
