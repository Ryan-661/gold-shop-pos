import type { SqliteMigration } from "./storage/migrations.js";

/** Additive V1.5 migration (#12): Shop Profile, Inventory Short Tags, Structured Expenses, and Local Media Attachments. */
export const V15_SHOP_FLOOR_MIGRATION: SqliteMigration = Object.freeze({
  version: 12,
  identity: "v15-shop-floor-v1",
  sql: `
CREATE TABLE shop_profile (
  singleton INTEGER PRIMARY KEY CHECK(singleton=1),
  revision INTEGER NOT NULL CHECK(revision BETWEEN 1 AND 100000),
  actor_id TEXT NOT NULL REFERENCES rate_identity(owner_id),
  device_id TEXT NOT NULL REFERENCES rate_identity(device_id),
  branch_id TEXT NOT NULL REFERENCES rate_identity(branch_id),
  updated_at TEXT NOT NULL,
  evidence TEXT NOT NULL CHECK(json_valid(evidence) AND length(evidence)<=8192)
) STRICT;
CREATE TRIGGER shop_profile_immutable_delete
  BEFORE DELETE ON shop_profile
  BEGIN SELECT RAISE(ABORT,'shop_profile_immutable_delete'); END;

CREATE TABLE shop_profile_audit (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),
  revision INTEGER NOT NULL UNIQUE CHECK(revision BETWEEN 1 AND 100000),
  actor_id TEXT NOT NULL REFERENCES rate_identity(owner_id),
  device_id TEXT NOT NULL REFERENCES rate_identity(device_id),
  branch_id TEXT NOT NULL REFERENCES rate_identity(branch_id),
  at_utc TEXT NOT NULL,
  evidence TEXT NOT NULL CHECK(json_valid(evidence) AND length(evidence)<=8192)
) STRICT;
CREATE TRIGGER shop_profile_audit_no_update
  BEFORE UPDATE ON shop_profile_audit
  BEGIN SELECT RAISE(ABORT,'shop_profile_audit_immutable'); END;
CREATE TRIGGER shop_profile_audit_no_delete
  BEFORE DELETE ON shop_profile_audit
  BEGIN SELECT RAISE(ABORT,'shop_profile_audit_immutable'); END;

CREATE TABLE inventory_tag_sequence (
  singleton INTEGER PRIMARY KEY CHECK(singleton=1),
  next_counter TEXT NOT NULL CHECK(
    length(next_counter) BETWEEN 1 AND 30
    AND next_counter NOT GLOB '*[^0-9]*'
    AND substr(next_counter,1,1)!='0'
  )
) STRICT;
INSERT INTO inventory_tag_sequence VALUES(1,'1');
CREATE TRIGGER inventory_tag_sequence_no_delete
  BEFORE DELETE ON inventory_tag_sequence
  BEGIN SELECT RAISE(ABORT,'inventory_tag_history_required'); END;

CREATE TABLE inventory_tags (
  item_id TEXT PRIMARY KEY NOT NULL REFERENCES inventory_items(id),
  tag_code TEXT NOT NULL UNIQUE CHECK(
    length(tag_code) BETWEEN 1 AND 32
    AND tag_code = upper(trim(tag_code))
    AND tag_code NOT GLOB '*[^A-Z0-9._-]*'
  ),
  source TEXT NOT NULL CHECK(source IN ('AUTO','CUSTOM','BACKFILL')),
  counter TEXT UNIQUE CHECK(
    (source IN ('AUTO','BACKFILL') AND counter IS NOT NULL
      AND length(counter) BETWEEN 1 AND 30
      AND counter NOT GLOB '*[^0-9]*'
      AND substr(counter,1,1)!='0')
    OR (source='CUSTOM' AND counter IS NULL)
  ),
  actor_id TEXT NOT NULL REFERENCES rate_identity(owner_id),
  branch_id TEXT NOT NULL REFERENCES rate_identity(branch_id),
  device_id TEXT NOT NULL REFERENCES rate_identity(device_id),
  assigned_at TEXT NOT NULL
) STRICT;
CREATE INDEX inventory_tags_branch_code ON inventory_tags(branch_id, tag_code);
CREATE TRIGGER inventory_tags_immutable_update
  BEFORE UPDATE ON inventory_tags
  BEGIN SELECT RAISE(ABORT,'inventory_tag_immutable'); END;
CREATE TRIGGER inventory_tags_immutable_delete
  BEFORE DELETE ON inventory_tags
  BEGIN SELECT RAISE(ABORT,'inventory_tag_immutable'); END;

WITH ordered AS (
  SELECT
    i.id AS item_id,
    h.actor_id AS actor_id,
    h.branch_id AS branch_id,
    h.device_id AS device_id,
    coalesce((SELECT clock_highwater FROM rate_identity WHERE singleton=1), i.registered_at) AS assigned_at,
    row_number() OVER (ORDER BY i.registered_at, i.id) AS rn
  FROM inventory_items i
  JOIN inventory_registration_history h ON h.item_id = i.id
)
INSERT INTO inventory_tags(item_id, tag_code, source, counter, actor_id, branch_id, device_id, assigned_at)
SELECT
  item_id,
  CASE WHEN rn < 1000000 THEN 'G-' || substr('000000' || CAST(rn AS TEXT), -6) ELSE 'G-' || CAST(rn AS TEXT) END,
  'BACKFILL',
  CAST(rn AS TEXT),
  actor_id,
  branch_id,
  device_id,
  assigned_at
FROM ordered;

UPDATE inventory_tag_sequence
SET next_counter = CAST((SELECT count(*) + 1 FROM inventory_tags) AS TEXT)
WHERE singleton = 1;

CREATE TABLE expense_sequence (
  singleton INTEGER PRIMARY KEY CHECK(singleton=1),
  next_counter TEXT NOT NULL CHECK(
    length(next_counter) BETWEEN 1 AND 30
    AND next_counter NOT GLOB '*[^0-9]*'
    AND substr(next_counter,1,1)!='0'
  )
) STRICT;
INSERT INTO expense_sequence VALUES(1,'1');
CREATE TRIGGER expense_sequence_no_delete
  BEFORE DELETE ON expense_sequence
  BEGIN SELECT RAISE(ABORT,'expense_history_required'); END;

CREATE TABLE expense_pending (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),
  actor_id TEXT NOT NULL REFERENCES rate_identity(owner_id),
  branch_id TEXT NOT NULL REFERENCES rate_identity(branch_id),
  device_id TEXT NOT NULL REFERENCES rate_identity(device_id),
  at_utc TEXT NOT NULL,
  payload_hash TEXT NOT NULL CHECK(length(payload_hash)=64),
  evidence BLOB NOT NULL CHECK(length(evidence) BETWEEN 1 AND 65536)
) STRICT;
CREATE TRIGGER expense_pending_no_update
  BEFORE UPDATE ON expense_pending
  BEGIN SELECT RAISE(ABORT,'expense_history_immutable'); END;
CREATE TRIGGER expense_pending_no_delete
  BEFORE DELETE ON expense_pending
  BEGIN SELECT RAISE(ABORT,'expense_history_immutable'); END;

CREATE TABLE shop_expenses (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),
  retry_id TEXT NOT NULL UNIQUE REFERENCES expense_pending(id),
  reference TEXT NOT NULL UNIQUE CHECK(reference LIKE 'EXP-%'),
  counter TEXT NOT NULL UNIQUE CHECK(
    length(counter) BETWEEN 1 AND 30
    AND counter NOT GLOB '*[^0-9]*'
    AND substr(counter,1,1)!='0'
  ),
  date TEXT NOT NULL CHECK(length(date)=10),
  category_code TEXT NOT NULL CHECK(length(category_code) BETWEEN 1 AND 48),
  branch_id TEXT NOT NULL REFERENCES rate_identity(branch_id),
  actor_id TEXT NOT NULL REFERENCES rate_identity(owner_id),
  device_id TEXT NOT NULL REFERENCES rate_identity(device_id),
  at_utc TEXT NOT NULL,
  evidence BLOB NOT NULL CHECK(length(evidence) BETWEEN 1 AND 65536)
) STRICT;
CREATE INDEX shop_expenses_date ON shop_expenses(branch_id, date, at_utc);
CREATE TRIGGER shop_expenses_no_update
  BEFORE UPDATE ON shop_expenses
  BEGIN SELECT RAISE(ABORT,'expense_history_immutable'); END;
CREATE TRIGGER shop_expenses_no_delete
  BEFORE DELETE ON shop_expenses
  BEGIN SELECT RAISE(ABORT,'expense_history_immutable'); END;

CREATE TABLE expense_audit (
  expense_id TEXT PRIMARY KEY NOT NULL REFERENCES shop_expenses(id),
  retry_id TEXT NOT NULL UNIQUE REFERENCES expense_pending(id),
  payload_hash TEXT NOT NULL CHECK(length(payload_hash)=64)
) STRICT;
CREATE TRIGGER expense_audit_no_update
  BEFORE UPDATE ON expense_audit
  BEGIN SELECT RAISE(ABORT,'expense_history_immutable'); END;
CREATE TRIGGER expense_audit_no_delete
  BEFORE DELETE ON expense_audit
  BEGIN SELECT RAISE(ABORT,'expense_history_immutable'); END;

CREATE TABLE expense_resolutions (
  id TEXT PRIMARY KEY NOT NULL REFERENCES expense_pending(id),
  operation TEXT NOT NULL CHECK(operation IN ('committed','abandoned')),
  expense_id TEXT REFERENCES shop_expenses(id),
  actor_id TEXT NOT NULL REFERENCES rate_identity(owner_id),
  at_utc TEXT NOT NULL,
  CHECK((operation='committed' AND expense_id IS NOT NULL) OR (operation='abandoned' AND expense_id IS NULL))
) STRICT;
CREATE TRIGGER expense_resolutions_no_update
  BEFORE UPDATE ON expense_resolutions
  BEGIN SELECT RAISE(ABORT,'expense_history_immutable'); END;
CREATE TRIGGER expense_resolutions_no_delete
  BEFORE DELETE ON expense_resolutions
  BEGIN SELECT RAISE(ABORT,'expense_history_immutable'); END;

CREATE TABLE media_attachments (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),
  target_kind TEXT NOT NULL CHECK(target_kind IN ('inventory','pawn')),
  target_id TEXT NOT NULL CHECK(length(target_id)=36),
  revision INTEGER NOT NULL CHECK(revision BETWEEN 1 AND 100),
  operation TEXT NOT NULL CHECK(operation IN ('attach','remove')),
  content_hash TEXT CHECK(content_hash IS NULL OR length(content_hash)=64),
  media_type TEXT CHECK(media_type IS NULL OR media_type IN ('image/jpeg','image/webp')),
  byte_size INTEGER NOT NULL CHECK(byte_size BETWEEN 0 AND 65536),
  at_utc TEXT NOT NULL,
  actor_id TEXT NOT NULL REFERENCES rate_identity(owner_id),
  device_id TEXT NOT NULL REFERENCES rate_identity(device_id),
  branch_id TEXT NOT NULL REFERENCES rate_identity(branch_id),
  evidence BLOB NOT NULL CHECK(length(evidence) BETWEEN 1 AND 131072),
  UNIQUE(target_kind, target_id, revision)
) STRICT;
CREATE INDEX media_attachments_target ON media_attachments(target_kind, target_id, revision);
CREATE TRIGGER media_attachments_no_update
  BEFORE UPDATE ON media_attachments
  BEGIN SELECT RAISE(ABORT,'media_attachments_immutable'); END;
CREATE TRIGGER media_attachments_no_delete
  BEFORE DELETE ON media_attachments
  BEGIN SELECT RAISE(ABORT,'media_attachments_immutable'); END;
`.trim(),
});
