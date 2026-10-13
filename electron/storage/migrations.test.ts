import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SqliteConnection } from "./sqlite.js";
import {
  applyMigrations,
  migrationChecksum,
  type SqliteMigration,
} from "./migrations.js";
import { SQLITE_FIXTURE_MIGRATIONS } from "../testing/sqlite-fixtures.js";

describe("ordered SQLite migrations on real temporary databases", () => {
  let directory: string;
  let path: string;
  let connection: SqliteConnection;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "pos-sqlite-migrations-"));
    path = join(directory, "synthetic.sqlite");
    connection = new SqliteConnection(path);
  });

  afterEach(() => {
    connection?.close();
    rmSync(directory, { recursive: true });
  });

  function alterHistory(sql: string): void {
    // Simulate an old tool/corrupt file outside this adapter; never repair it.
    connection.close();
    const raw = new DatabaseSync(path);
    try {
      raw.exec(sql);
    } finally {
      raw.close();
    }
    connection = new SqliteConnection(path);
  }

  it("applies in order and stores identity, version and deterministic checksum", () => {
    expect(applyMigrations(connection, SQLITE_FIXTURE_MIGRATIONS)).toEqual({
      version: 2,
      applied: ["synthetic-parent-child-v1", "synthetic-notes-v2"],
    });
    expect(
      connection.all(
        "SELECT version, identity, checksum FROM _pos_migrations ORDER BY version",
      ),
    ).toEqual(
      SQLITE_FIXTURE_MIGRATIONS.map((migration) => ({
        version: BigInt(migration.version),
        identity: migration.identity,
        checksum: migrationChecksum(migration),
      })),
    );
    expect(connection.get("PRAGMA user_version")?.user_version).toBe(2n);
  });

  it("repeats safely after reopen and upgrades a valid prior version", () => {
    applyMigrations(connection, SQLITE_FIXTURE_MIGRATIONS.slice(0, 1));
    connection.close();
    connection = new SqliteConnection(path);
    expect(applyMigrations(connection, SQLITE_FIXTURE_MIGRATIONS)).toEqual({
      version: 2,
      applied: ["synthetic-notes-v2"],
    });
    expect(applyMigrations(connection, SQLITE_FIXTURE_MIGRATIONS)).toEqual({
      version: 2,
      applied: [],
    });
  });

  it("bootstraps metadata only when explicitly invoked, even with an empty catalog", () => {
    expect(connection.all("SELECT name FROM sqlite_schema")).toEqual([]);
    expect(applyMigrations(connection, [])).toEqual({
      version: 0,
      applied: [],
    });
    expect(
      connection.all(
        "SELECT name FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*'",
      ),
    ).toEqual([{ name: "_pos_migrations" }]);
    expect(applyMigrations(connection, [])).toEqual({
      version: 0,
      applied: [],
    });
  });

  it.each([
    ["empty", false],
    ["previously migrated", true],
  ] as const)(
    "rejects NUL migration SQL before changing a %s database",
    (_description, hasHistory) => {
      if (hasHistory)
        applyMigrations(connection, SQLITE_FIXTURE_MIGRATIONS.slice(0, 1));
      const schemaBefore = connection.all(
        "SELECT name, sql FROM sqlite_schema ORDER BY name",
      );
      const historyBefore = hasHistory
        ? connection.all("SELECT * FROM _pos_migrations ORDER BY version")
        : undefined;
      const headBefore = connection.get("PRAGMA user_version");
      const invalid: SqliteMigration = {
        version: 2,
        identity: "nul-synthetic-v2",
        sql: "CREATE TABLE fixture_nul_prefix (id INTEGER);\0CREATE TABLE fixture_nul_suffix (id INTEGER);",
      };
      expect(() =>
        applyMigrations(connection, [SQLITE_FIXTURE_MIGRATIONS[0]!, invalid]),
      ).toThrow(/NUL/);
      expect(
        connection.all("SELECT name, sql FROM sqlite_schema ORDER BY name"),
      ).toEqual(schemaBefore);
      if (historyBefore)
        expect(
          connection.all("SELECT * FROM _pos_migrations ORDER BY version"),
        ).toEqual(historyBefore);
      expect(connection.get("PRAGMA user_version")).toEqual(headBefore);
    },
  );

  it("rolls back DDL, data and metadata when a pending migration fails", () => {
    applyMigrations(connection, SQLITE_FIXTURE_MIGRATIONS.slice(0, 1));
    const failed: SqliteMigration = {
      version: 2,
      identity: "failing-fixture-v2",
      sql: "CREATE TABLE fixture_partial (id INTEGER); INSERT INTO fixture_parents (label) VALUES ('synthetic'); INSERT INTO nonexistent_table VALUES (1);",
    };
    expect(() =>
      applyMigrations(connection, [SQLITE_FIXTURE_MIGRATIONS[0]!, failed]),
    ).toThrow(/no such table/);
    expect(
      connection.get("SELECT name FROM sqlite_schema WHERE name = ?", [
        "fixture_partial",
      ]),
    ).toBeUndefined();
    expect(connection.all("SELECT * FROM fixture_parents")).toEqual([]);
    expect(connection.get("PRAGMA user_version")?.user_version).toBe(1n);
    expect(connection.all("SELECT version FROM _pos_migrations")).toEqual([
      { version: 1n },
    ]);
    connection.close();
    connection = new SqliteConnection(path);
    expect(applyMigrations(connection, SQLITE_FIXTURE_MIGRATIONS).version).toBe(
      2,
    );
  });

  it("rolls back the whole first batch, including metadata initialization", () => {
    const failed = {
      version: 2,
      identity: "failing-v2",
      sql: "SELECT * FROM missing;",
    };
    expect(() =>
      applyMigrations(connection, [SQLITE_FIXTURE_MIGRATIONS[0]!, failed]),
    ).toThrow();
    expect(connection.all("SELECT name FROM sqlite_schema")).toEqual([]);
    expect(connection.get("PRAGMA user_version")?.user_version).toBe(0n);
    expect(applyMigrations(connection, SQLITE_FIXTURE_MIGRATIONS).version).toBe(
      2,
    );
  });

  it("rolls back migration SQL when its history insert fails", () => {
    applyMigrations(connection, SQLITE_FIXTURE_MIGRATIONS.slice(0, 1));
    alterHistory(
      "CREATE TRIGGER fixture_reject_history BEFORE INSERT ON _pos_migrations BEGIN SELECT RAISE(ABORT, 'synthetic history failure'); END;",
    );
    expect(() =>
      applyMigrations(connection, SQLITE_FIXTURE_MIGRATIONS),
    ).toThrow("synthetic history failure");
    expect(
      connection.get("SELECT name FROM sqlite_schema WHERE name = ?", [
        "fixture_notes",
      ]),
    ).toBeUndefined();
    expect(connection.get("PRAGMA user_version")?.user_version).toBe(1n);
    expect(connection.all("SELECT version FROM _pos_migrations")).toEqual([
      { version: 1n },
    ]);
  });

  it.each([
    [{ version: 2, identity: "gap", sql: "SELECT 1" }],
    [
      { version: 1, identity: "same", sql: "SELECT 1" },
      { version: 3, identity: "gap", sql: "SELECT 1" },
    ],
    [
      { version: 1, identity: "same", sql: "SELECT 1" },
      { version: 2, identity: "same", sql: "SELECT 1" },
    ],
    [{ version: 1, identity: "", sql: "SELECT 1" }],
    [{ version: 1, identity: "bad identity", sql: "SELECT 1" }],
    [{ version: 1, identity: "empty", sql: " " }],
    [{ version: 1.5, identity: "fractional-version", sql: "SELECT 1" }],
    [
      {
        version: 2_147_483_648,
        identity: "oversized-version",
        sql: "SELECT 1",
      },
    ],
  ])(
    "rejects an invalid catalog before modifying the database (%j)",
    (...catalog) => {
      expect(() => applyMigrations(connection, catalog)).toThrow(/catalog/);
      expect(connection.all("SELECT name FROM sqlite_schema")).toEqual([]);
    },
  );

  it.each(["identity", "sql"] as const)(
    "rejects an altered applied migration's %s",
    (field) => {
      applyMigrations(connection, SQLITE_FIXTURE_MIGRATIONS);
      const altered = SQLITE_FIXTURE_MIGRATIONS.map((migration, index) =>
        index === 0
          ? { ...migration, [field]: `${migration[field]}-altered` }
          : migration,
      );
      expect(() => applyMigrations(connection, altered)).toThrow(/mismatch/);
      expect(connection.get("PRAGMA user_version")?.user_version).toBe(2n);
    },
  );

  it.each([
    [
      "checksum",
      "UPDATE _pos_migrations SET checksum = replace(checksum, substr(checksum, 1, 1), 'z') WHERE version = 1",
    ],
    [
      "identity",
      "UPDATE _pos_migrations SET identity = 'wrong' WHERE version = 1",
    ],
    ["version gap", "UPDATE _pos_migrations SET version = 3 WHERE version = 2"],
    ["missing middle history", "DELETE FROM _pos_migrations WHERE version = 1"],
    ["missing final history", "DELETE FROM _pos_migrations WHERE version = 2"],
    ["missing all history", "DELETE FROM _pos_migrations"],
    ["missing history table", "DROP TABLE _pos_migrations"],
    ["conflicting head", "PRAGMA user_version = 1"],
    ["negative head", "PRAGMA user_version = -1"],
    [
      "modified metadata schema",
      "ALTER TABLE _pos_migrations ADD COLUMN extra TEXT",
    ],
  ])("rejects %s without changing the invalid record", (_description, sql) => {
    applyMigrations(connection, SQLITE_FIXTURE_MIGRATIONS);
    alterHistory(sql);
    const schemaBefore = connection.all(
      "SELECT name, sql FROM sqlite_schema ORDER BY name",
    );
    const historyBefore = connection.get(
      "SELECT name FROM sqlite_schema WHERE name = ?",
      ["_pos_migrations"],
    )
      ? connection.all("SELECT * FROM _pos_migrations ORDER BY version")
      : undefined;
    const headBefore = connection.get("PRAGMA user_version");
    expect(() =>
      applyMigrations(connection, SQLITE_FIXTURE_MIGRATIONS),
    ).toThrow(/migration/);
    expect(
      connection.all("SELECT name, sql FROM sqlite_schema ORDER BY name"),
    ).toEqual(schemaBefore);
    if (historyBefore)
      expect(
        connection.all("SELECT * FROM _pos_migrations ORDER BY version"),
      ).toEqual(historyBefore);
    expect(connection.get("PRAGMA user_version")).toEqual(headBefore);
  });

  it("rejects a newer database rather than downgrading it", () => {
    applyMigrations(connection, SQLITE_FIXTURE_MIGRATIONS);
    expect(() =>
      applyMigrations(connection, SQLITE_FIXTURE_MIGRATIONS.slice(0, 1)),
    ).toThrow("newer");
    expect(() => applyMigrations(connection, [])).toThrow("newer");
    expect(connection.get("PRAGMA user_version")?.user_version).toBe(2n);
  });

  it("does not leave a failed transaction open when another connection holds the writer lock", () => {
    const second = new SqliteConnection(path);
    try {
      connection.transaction(() => {
        expect(() =>
          applyMigrations(second, SQLITE_FIXTURE_MIGRATIONS),
        ).toThrow(/locked/);
      });
      expect(applyMigrations(second, SQLITE_FIXTURE_MIGRATIONS).version).toBe(
        2,
      );
    } finally {
      second.close();
    }
  });

  it.each(["fixture_existing", "sqliteXhidden"])(
    "does not invent missing history for an existing table (%s)",
    (name) => {
      connection.run(`CREATE TABLE ${name} (id INTEGER)`);
      expect(() =>
        applyMigrations(connection, SQLITE_FIXTURE_MIGRATIONS),
      ).toThrow("missing");
      expect(
        connection.get("SELECT name FROM sqlite_schema WHERE name = ?", [
          "_pos_migrations",
        ]),
      ).toBeUndefined();
    },
  );

  it("rejects pre-existing objects with an empty history and zero head", () => {
    applyMigrations(connection, []);
    connection.run("CREATE TABLE fixture_untracked (id INTEGER)");
    expect(() =>
      applyMigrations(connection, SQLITE_FIXTURE_MIGRATIONS),
    ).toThrow("missing");
  });

  it.each([
    "COMMIT",
    "ROLLBACK",
    "PRAGMA user_version = 55",
    "PRAGMA foreign_keys = OFF",
  ])(
    "prevents migration SQL escaping atomicity or changing connection controls (%s)",
    (sql) => {
      expect(() =>
        applyMigrations(connection, [
          {
            version: 1,
            identity: "unsafe-script",
            sql: `CREATE TABLE fixture_partial (id INTEGER); ${sql};`,
          },
        ]),
      ).toThrow(/authorized/);
      expect(connection.all("SELECT name FROM sqlite_schema")).toEqual([]);
      expect(connection.get("PRAGMA foreign_keys")?.foreign_keys).toBe(1n);
    },
  );
});
