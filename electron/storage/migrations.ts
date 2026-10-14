import { createHash } from "node:crypto";
import type { SqliteConnection, SqliteExecutor } from "./sqlite.js";

export interface SqliteMigration {
  readonly version: number;
  readonly identity: string;
  /** Exact reviewed SQL bytes are part of the checksum, including whitespace. */
  readonly sql: string;
}

export interface MigrationResult {
  readonly version: number;
  readonly applied: readonly string[];
}

const HISTORY_TABLE = "_pos_migrations";
const HISTORY_SQL = `CREATE TABLE _pos_migrations (
  version INTEGER PRIMARY KEY CHECK (version > 0),
  identity TEXT NOT NULL UNIQUE CHECK (length(identity) > 0),
  checksum TEXT NOT NULL CHECK (length(checksum) = 64)
) STRICT`;

/** SHA-256 detects accidental history/catalog changes, not malicious tampering. */
export function migrationChecksum(migration: SqliteMigration): string {
  return createHash("sha256")
    .update(
      JSON.stringify([migration.version, migration.identity, migration.sql]),
    )
    .digest("hex");
}

export function captureMigrationCatalog(
  migrations: readonly SqliteMigration[],
): readonly SqliteMigration[] {
  const identities = new Set<string>();
  return Array.from(migrations, (migration, index) => {
    if (
      !migration ||
      migration.version !== index + 1 ||
      !Number.isInteger(migration.version) ||
      migration.version > 2_147_483_647 ||
      typeof migration.identity !== "string" ||
      !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(migration.identity) ||
      identities.has(migration.identity) ||
      typeof migration.sql !== "string" ||
      migration.sql.trim() === ""
    ) {
      throw new Error("Invalid or nonsequential SQLite migration catalog");
    }
    if (migration.sql.includes("\0")) {
      throw new Error("SQLite migration SQL must not contain NUL characters");
    }
    identities.add(migration.identity);
    return {
      version: migration.version,
      identity: migration.identity,
      sql: migration.sql,
    };
  });
}

function validateHistory(
  transaction: SqliteExecutor,
  catalog: readonly SqliteMigration[],
): number {
  const version = transaction.get("PRAGMA user_version")?.user_version;
  if (typeof version !== "bigint" || version < 0n) {
    throw new Error("Invalid SQLite migration head");
  }
  if (version > BigInt(catalog.length)) {
    throw new Error("SQLite database is newer than the supported migrations");
  }
  const schema = transaction.get(
    "SELECT type, sql FROM sqlite_schema WHERE name = ? COLLATE NOCASE",
    [HISTORY_TABLE],
  );
  if (!schema) {
    // Only a truly empty, unversioned database may bootstrap metadata. Never
    // infer or repair history from existing tables or a claimed schema version.
    const objects = transaction.all(
      "SELECT name FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*'",
    );
    if (version !== 0n || objects.length !== 0) {
      throw new Error("SQLite migration history is missing");
    }
    return 0;
  }
  if (schema.type !== "table" || schema.sql !== HISTORY_SQL) {
    throw new Error("Invalid SQLite migration history schema");
  }
  const rows = transaction.all(
    "SELECT version, identity, checksum FROM _pos_migrations ORDER BY version",
  );
  if (BigInt(rows.length) !== version) {
    throw new Error(
      "SQLite migration history does not match its recorded head",
    );
  }
  if (
    version === 0n &&
    transaction.all(
      "SELECT name FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*' AND name <> ?",
      [HISTORY_TABLE],
    ).length !== 0
  ) {
    throw new Error("SQLite migration history is missing for existing objects");
  }
  for (const [index, row] of rows.entries()) {
    const migration = catalog[index];
    if (
      !migration ||
      row.version !== BigInt(index + 1) ||
      row.identity !== migration.identity ||
      row.checksum !== migrationChecksum(migration)
    ) {
      throw new Error(
        "SQLite applied migration identity/version/checksum mismatch",
      );
    }
  }
  return rows.length;
}

/**
 * One atomic batch: all pending SQL, history rows and the head commit or roll
 * back together. No operational migration catalog is supplied by this module.
 */
export function applyMigrations(
  connection: SqliteConnection,
  migrations: readonly SqliteMigration[],
): MigrationResult {
  const catalog = captureMigrationCatalog(migrations);
  return connection.transaction((transaction) => {
    const previousVersion = validateHistory(transaction, catalog);
    if (
      !transaction.get("SELECT name FROM sqlite_schema WHERE name = ?", [
        HISTORY_TABLE,
      ])
    ) {
      transaction.run(HISTORY_SQL);
    }
    const applied: string[] = [];
    for (const migration of catalog.slice(previousVersion)) {
      transaction.executeScript(migration.sql);
      transaction.run(
        "INSERT INTO _pos_migrations (version, identity, checksum) VALUES (?, ?, ?)",
        [migration.version, migration.identity, migrationChecksum(migration)],
      );
      transaction.setUserVersion(migration.version);
      applied.push(migration.identity);
    }
    // Also catches scripts that damaged metadata instead of silently adopting it.
    const version = validateHistory(transaction, catalog);
    return { version, applied };
  });
}

/** Read-only consistency check; never bootstraps, migrates or repairs history. */
export function verifyMigrationHistory(
  connection: SqliteExecutor,
  migrations: readonly SqliteMigration[],
): number {
  const catalog = captureMigrationCatalog(migrations);
  if (
    !connection.get("SELECT name FROM sqlite_schema WHERE name = ?", [
      HISTORY_TABLE,
    ])
  ) {
    throw new Error("SQLite migration history is missing");
  }
  return validateHistory(connection, catalog);
}
