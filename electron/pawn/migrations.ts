import type { SqliteMigration } from "../storage/migrations.js";
export const PAWN_MIGRATION: SqliteMigration = {
  version: 5,
  identity: "isolated-pawn-desk-v1",
  sql: `
CREATE TABLE pawn_sequence(singleton INTEGER PRIMARY KEY CHECK(singleton=1),next_counter TEXT NOT NULL CHECK(length(next_counter) BETWEEN 1 AND 30 AND next_counter NOT GLOB '*[^0-9]*' AND substr(next_counter,1,1)!='0')) STRICT;
INSERT INTO pawn_sequence VALUES(1,'1');
CREATE TRIGGER pawn_sequence_no_delete BEFORE DELETE ON pawn_sequence BEGIN SELECT RAISE(ABORT,'pawn_history_required'); END;
CREATE TABLE pawn_contracts(id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),branch_id TEXT NOT NULL REFERENCES rate_identity(branch_id),reference TEXT NOT NULL UNIQUE CHECK(reference LIKE 'PAWN-%'),counter TEXT NOT NULL UNIQUE CHECK(length(counter) BETWEEN 1 AND 30 AND counter NOT GLOB '*[^0-9]*' AND substr(counter,1,1)!='0'),at_utc TEXT NOT NULL,evidence BLOB NOT NULL CHECK(length(evidence) BETWEEN 1 AND 131072)) STRICT;
CREATE TABLE pawn_events(id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),contract_id TEXT NOT NULL REFERENCES pawn_contracts(id),revision INTEGER NOT NULL CHECK(revision BETWEEN 1 AND 10000),actor_id TEXT NOT NULL REFERENCES rate_identity(owner_id),device_id TEXT NOT NULL REFERENCES rate_identity(device_id),branch_id TEXT NOT NULL REFERENCES rate_identity(branch_id),at_utc TEXT NOT NULL,operation TEXT NOT NULL CHECK(operation IN ('create','payment','extend','redeem','return')),evidence BLOB NOT NULL CHECK(length(evidence) BETWEEN 1 AND 131072),UNIQUE(contract_id,revision)) STRICT;
CREATE TABLE pawn_payments(event_id TEXT PRIMARY KEY NOT NULL REFERENCES pawn_events(id),evidence BLOB NOT NULL CHECK(length(evidence) BETWEEN 1 AND 16384)) STRICT;
CREATE TABLE pawn_custody(event_id TEXT PRIMARY KEY NOT NULL REFERENCES pawn_events(id),contract_id TEXT NOT NULL REFERENCES pawn_contracts(id),operation TEXT NOT NULL CHECK(operation IN ('accept','return')),UNIQUE(contract_id,operation)) STRICT;
CREATE TABLE pawn_retries(id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),event_id TEXT NOT NULL UNIQUE REFERENCES pawn_events(id),actor_id TEXT NOT NULL REFERENCES rate_identity(owner_id),payload_hash TEXT NOT NULL CHECK(length(payload_hash)=64)) STRICT;
CREATE TABLE pawn_pending(id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),actor_id TEXT NOT NULL REFERENCES rate_identity(owner_id),branch_id TEXT NOT NULL REFERENCES rate_identity(branch_id),device_id TEXT NOT NULL REFERENCES rate_identity(device_id),at_utc TEXT NOT NULL,payload_hash TEXT NOT NULL CHECK(length(payload_hash)=64),evidence BLOB NOT NULL CHECK(length(evidence) BETWEEN 1 AND 262144)) STRICT;
CREATE TABLE pawn_pending_resolutions(id TEXT PRIMARY KEY NOT NULL REFERENCES pawn_pending(id),operation TEXT NOT NULL CHECK(operation IN ('committed','abandoned')),event_id TEXT UNIQUE REFERENCES pawn_events(id),actor_id TEXT NOT NULL REFERENCES rate_identity(owner_id),at_utc TEXT NOT NULL,CHECK((operation='committed' AND event_id IS NOT NULL) OR (operation='abandoned' AND event_id IS NULL))) STRICT;
${[
  "pawn_contracts",
  "pawn_events",
  "pawn_payments",
  "pawn_custody",
  "pawn_retries",
  "pawn_pending",
  "pawn_pending_resolutions",
]
  .map(
    (
      table,
    ) => `CREATE TRIGGER ${table}_no_update BEFORE UPDATE ON ${table} BEGIN SELECT RAISE(ABORT,'pawn_history_immutable'); END;
CREATE TRIGGER ${table}_no_delete BEFORE DELETE ON ${table} BEGIN SELECT RAISE(ABORT,'pawn_history_immutable'); END;`,
  )
  .join("\n")}
`,
};
