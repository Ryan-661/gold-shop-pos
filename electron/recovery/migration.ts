import type { SqliteMigration } from "../storage/migrations.js";

/** Append only: no applied migration or historical business evidence changes. */
export const RECOVERY_MIGRATION: SqliteMigration = {
  version: 4,
  identity: "protected-profile-recovery-v1",
  sql: `
CREATE TABLE recovery_control (
 singleton INTEGER PRIMARY KEY CHECK(singleton=1),
 locked INTEGER NOT NULL CHECK(locked IN (0,1)),
 archive_id TEXT,
 restored_at TEXT
) STRICT;
INSERT INTO recovery_control VALUES(1,0,NULL,NULL);
CREATE TRIGGER recovery_control_no_delete BEFORE DELETE ON recovery_control BEGIN SELECT RAISE(ABORT,'recovery_history_required'); END;
CREATE TABLE recovery_audit (
 id TEXT PRIMARY KEY NOT NULL,
 operation TEXT NOT NULL CHECK(operation IN ('restore','confirm_continuity')),
 actor_id TEXT NOT NULL REFERENCES rate_identity(owner_id),
 evidence TEXT NOT NULL CHECK(json_valid(evidence))
) STRICT;
CREATE TRIGGER recovery_audit_no_update BEFORE UPDATE ON recovery_audit BEGIN SELECT RAISE(ABORT,'recovery_history_immutable'); END;
CREATE TRIGGER recovery_audit_no_delete BEFORE DELETE ON recovery_audit BEGIN SELECT RAISE(ABORT,'recovery_history_immutable'); END;
`,
};
