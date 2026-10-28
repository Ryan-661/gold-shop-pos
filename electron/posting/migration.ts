import type { SqliteMigration } from "../storage/migrations.js";
export const POSTING_MIGRATION: SqliteMigration = {
  version: 8,
  identity: "operational-posting-boundary-v1",
  sql: `
CREATE TABLE posting_control (
 singleton INTEGER PRIMARY KEY CHECK(singleton=1),
 evidence TEXT NOT NULL CHECK(json_valid(evidence))
) STRICT;
INSERT INTO posting_control VALUES(1,json_object(
 'instanceId',lower(hex(randomblob(16))), 'sourceInstanceId',NULL, 'workstationId',NULL,
 'purpose','unclassified','state','disabled','revision','0',
 'lastEventId',NULL,'expectedDigest',NULL,'sourceCommit',NULL));
CREATE TRIGGER posting_control_no_delete BEFORE DELETE ON posting_control BEGIN SELECT RAISE(ABORT,'posting_state_required'); END;
CREATE TABLE posting_requests (
 id TEXT PRIMARY KEY NOT NULL, actor_id TEXT NOT NULL,
 payload_hash TEXT NOT NULL, evidence BLOB NOT NULL
) STRICT;
CREATE TABLE posting_events (
 id TEXT PRIMARY KEY NOT NULL, request_id TEXT UNIQUE,
 at_utc TEXT NOT NULL, evidence TEXT NOT NULL CHECK(json_valid(evidence))
) STRICT;
CREATE TABLE posting_local_binding (
 singleton INTEGER PRIMARY KEY CHECK(singleton=1), evidence BLOB NOT NULL
) STRICT;
${["posting_requests", "posting_events"]
  .map(
    (t) => `
CREATE TRIGGER ${t}_no_update BEFORE UPDATE ON ${t} BEGIN SELECT RAISE(ABORT,'posting_history_immutable'); END;
CREATE TRIGGER ${t}_no_delete BEFORE DELETE ON ${t} BEGIN SELECT RAISE(ABORT,'posting_history_immutable'); END;`,
  )
  .join("")}
`,
};
