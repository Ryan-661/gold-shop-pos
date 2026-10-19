import type { SqliteMigration } from "../storage/migrations.js";

export const INVENTORY_MIGRATION: SqliteMigration = {
  version: 2,
  identity: "shop-inventory-registration-v1",
  sql: `
CREATE TABLE inventory_items (
 id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),
 lookup_code TEXT NOT NULL UNIQUE CHECK(lookup_code='ITEM-' || upper(id)),
 branch_id TEXT NOT NULL REFERENCES rate_identity(branch_id),
 source TEXT NOT NULL CHECK(source IN ('EXISTING_STOCK','NEW_INTAKE')),
 title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 160),
 registered_at TEXT NOT NULL,
 evidence TEXT NOT NULL CHECK(length(evidence)<=32768 AND json_valid(evidence)),
 CHECK(json_extract(evidence,'$.id') IS id),
 CHECK(json_extract(evidence,'$.lookupCode') IS lookup_code),
 CHECK(json_extract(evidence,'$.branchId') IS branch_id),
 CHECK(json_extract(evidence,'$.draft.source') IS source),
 CHECK(json_extract(evidence,'$.draft.title') IS title),
 CHECK(json_extract(evidence,'$.registeredAtUtc') IS registered_at),
 CHECK(json_extract(evidence,'$.ownership') IS 'shop'),
 CHECK(json_extract(evidence,'$.state') IS 'registered')
) STRICT;
CREATE INDEX inventory_branch_lookup ON inventory_items(branch_id,id);
CREATE TABLE inventory_registration_history (
 id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),
 item_id TEXT NOT NULL UNIQUE REFERENCES inventory_items(id),
 actor_id TEXT NOT NULL REFERENCES rate_identity(owner_id),
 branch_id TEXT NOT NULL REFERENCES rate_identity(branch_id),
 device_id TEXT NOT NULL REFERENCES rate_identity(device_id),
 evidence TEXT NOT NULL CHECK(length(evidence)<=2048 AND json_valid(evidence)),
 CHECK(json_extract(evidence,'$.operation') IS 'register_inventory'),
 CHECK(json_extract(evidence,'$.itemId') IS item_id),
 CHECK(json_extract(evidence,'$.retryId') IS id),
 CHECK(json_extract(evidence,'$.actorId') IS actor_id),
 CHECK(json_extract(evidence,'$.branchId') IS branch_id),
 CHECK(json_extract(evidence,'$.deviceId') IS device_id)
) STRICT;
CREATE TABLE inventory_registration_retries (
 id TEXT PRIMARY KEY NOT NULL REFERENCES inventory_registration_history(id),
 item_id TEXT NOT NULL UNIQUE REFERENCES inventory_items(id),
 actor_id TEXT NOT NULL REFERENCES rate_identity(owner_id),
 payload TEXT NOT NULL CHECK(length(payload)<=32768 AND json_valid(payload)),
 outcome TEXT NOT NULL CHECK(length(outcome)<=2048 AND json_valid(outcome))
) STRICT;
${[
  "inventory_items",
  "inventory_registration_history",
  "inventory_registration_retries",
]
  .map(
    (table) => `
CREATE TRIGGER ${table}_immutable_update BEFORE UPDATE ON ${table}
BEGIN SELECT RAISE(ABORT,'inventory_history_immutable'); END;
CREATE TRIGGER ${table}_immutable_delete BEFORE DELETE ON ${table}
BEGIN SELECT RAISE(ABORT,'inventory_history_immutable'); END;
`,
  )
  .join("\n")}
`,
};
