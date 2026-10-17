import type { SqliteMigration } from "../storage/migrations.js";

/** Only local owner/rate capability data; no sales, inventory, pawn or numbering. */
export const RATE_MIGRATIONS: readonly SqliteMigration[] = [
  {
    version: 1,
    identity: "local-owner-shop-rates-v1",
    sql: `
CREATE TABLE rate_identity (
  singleton INTEGER PRIMARY KEY CHECK(singleton = 1),
  branch_id TEXT NOT NULL UNIQUE,
  device_id TEXT NOT NULL UNIQUE,
  owner_id TEXT NOT NULL UNIQUE,
  salt TEXT NOT NULL CHECK(length(salt) = 64),
  verifier TEXT NOT NULL CHECK(length(verifier) = 64),
  staff_active INTEGER NOT NULL CHECK(staff_active IN (0,1)),
  device_active INTEGER NOT NULL CHECK(device_active IN (0,1)),
  membership_active INTEGER NOT NULL CHECK(membership_active IN (0,1)),
  owner_active INTEGER NOT NULL CHECK(owner_active IN (0,1)),
  created_at TEXT NOT NULL,
  clock_highwater TEXT NOT NULL,
  blocked_until TEXT NOT NULL
) STRICT;
CREATE TABLE rate_publications (
  id TEXT PRIMARY KEY NOT NULL,
  purity_id TEXT NOT NULL CHECK(purity_id IN ('15-pae','16-pae')),
  purpose TEXT NOT NULL CHECK(purpose IN ('SHOP_BUY','SHOP_SELL')),
  evidence TEXT NOT NULL CHECK(json_valid(evidence))
) STRICT;
CREATE TABLE rate_current (
  purity_id TEXT NOT NULL CHECK(purity_id IN ('15-pae','16-pae')),
  purpose TEXT NOT NULL CHECK(purpose IN ('SHOP_BUY','SHOP_SELL')),
  publication_id TEXT NOT NULL REFERENCES rate_publications(id),
  reference TEXT NOT NULL CHECK(json_valid(reference)),
  PRIMARY KEY(purity_id,purpose)
) STRICT;
CREATE TABLE rate_confirmations (
  id TEXT PRIMARY KEY NOT NULL,
  publication_id TEXT NOT NULL REFERENCES rate_publications(id),
  evidence TEXT NOT NULL CHECK(json_valid(evidence))
) STRICT;
CREATE TABLE rate_audit (
  id TEXT PRIMARY KEY NOT NULL,
  operation TEXT NOT NULL CHECK(operation IN ('publish_shop_rate','reconfirm_shop_rate')),
  actor_id TEXT NOT NULL REFERENCES rate_identity(owner_id),
  evidence TEXT NOT NULL CHECK(json_valid(evidence))
) STRICT;
CREATE TABLE rate_retries (
  id TEXT PRIMARY KEY NOT NULL REFERENCES rate_audit(id),
  publication_id TEXT NOT NULL REFERENCES rate_publications(id),
  actor_id TEXT NOT NULL REFERENCES rate_identity(owner_id),
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  result TEXT NOT NULL CHECK(json_valid(result)),
  outcome TEXT NOT NULL CHECK(json_valid(outcome))
) STRICT;
CREATE TRIGGER rate_slot_insert BEFORE INSERT ON rate_current
WHEN NOT EXISTS (SELECT 1 FROM rate_publications WHERE id=NEW.publication_id
 AND purity_id=NEW.purity_id AND purpose=NEW.purpose)
BEGIN SELECT RAISE(ABORT,'rate_slot_mismatch'); END;
CREATE TRIGGER rate_slot_update BEFORE UPDATE ON rate_current
WHEN NOT EXISTS (SELECT 1 FROM rate_publications WHERE id=NEW.publication_id
 AND purity_id=NEW.purity_id AND purpose=NEW.purpose)
BEGIN SELECT RAISE(ABORT,'rate_slot_mismatch'); END;
${["rate_publications", "rate_confirmations", "rate_audit", "rate_retries"]
  .map(
    (table) => `
CREATE TRIGGER ${table}_immutable_update BEFORE UPDATE ON ${table}
BEGIN SELECT RAISE(ABORT,'immutable_rate_history'); END;
CREATE TRIGGER ${table}_immutable_delete BEFORE DELETE ON ${table}
BEGIN SELECT RAISE(ABORT,'immutable_rate_history'); END;`,
  )
  .join("\n")}
CREATE TRIGGER rate_identity_fixed BEFORE UPDATE OF branch_id,device_id,owner_id,salt,verifier,created_at ON rate_identity
BEGIN SELECT RAISE(ABORT,'owner_replacement_unavailable'); END;
CREATE TRIGGER rate_identity_no_delete BEFORE DELETE ON rate_identity
BEGIN SELECT RAISE(ABORT,'owner_replacement_unavailable'); END;
`,
  },
];
