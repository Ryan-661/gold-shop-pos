import type { SqliteMigration } from "../storage/migrations.js";
export const BOOK_MIGRATION: SqliteMigration = {
  version: 6,
  identity: "isolated-daily-books-v1",
  sql: `
CREATE TABLE book_pending(id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),actor_id TEXT NOT NULL REFERENCES rate_identity(owner_id),device_id TEXT NOT NULL REFERENCES rate_identity(device_id),branch_id TEXT NOT NULL REFERENCES rate_identity(branch_id),at_utc TEXT NOT NULL,payload_hash TEXT NOT NULL CHECK(length(payload_hash)=64),evidence BLOB NOT NULL CHECK(length(evidence) BETWEEN 1 AND 262144)) STRICT;
CREATE TABLE book_events(id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),date TEXT NOT NULL CHECK(length(date)=10),revision INTEGER NOT NULL CHECK(revision BETWEEN 1 AND 1000),operation TEXT NOT NULL CHECK(operation IN ('open','cash_in','cash_out','close')),at_utc TEXT NOT NULL,actor_id TEXT NOT NULL REFERENCES rate_identity(owner_id),device_id TEXT NOT NULL REFERENCES rate_identity(device_id),branch_id TEXT NOT NULL REFERENCES rate_identity(branch_id),evidence BLOB NOT NULL CHECK(length(evidence) BETWEEN 1 AND 262144),UNIQUE(date,revision)) STRICT;
CREATE UNIQUE INDEX book_one_open ON book_events(date) WHERE operation='open';
CREATE TABLE book_audit(event_id TEXT PRIMARY KEY NOT NULL REFERENCES book_events(id),retry_id TEXT NOT NULL UNIQUE REFERENCES book_pending(id),payload_hash TEXT NOT NULL CHECK(length(payload_hash)=64)) STRICT;
CREATE TABLE book_resolutions(id TEXT PRIMARY KEY NOT NULL REFERENCES book_pending(id),operation TEXT NOT NULL CHECK(operation IN ('committed','abandoned')),event_id TEXT UNIQUE REFERENCES book_events(id),actor_id TEXT NOT NULL REFERENCES rate_identity(owner_id),at_utc TEXT NOT NULL,CHECK((operation='committed' AND event_id IS NOT NULL) OR (operation='abandoned' AND event_id IS NULL))) STRICT;
${["book_pending", "book_events", "book_audit", "book_resolutions"]
  .map(
    (
      t,
    ) => `CREATE TRIGGER ${t}_no_update BEFORE UPDATE ON ${t} BEGIN SELECT RAISE(ABORT,'book_history_immutable'); END;
CREATE TRIGGER ${t}_no_delete BEFORE DELETE ON ${t} BEGIN SELECT RAISE(ABORT,'book_history_immutable'); END;`,
  )
  .join("\n")}
`,
};
