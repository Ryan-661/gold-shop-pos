import { app } from "electron";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { SqliteConnection } from "./storage/sqlite.js";
import { applyMigrations } from "./storage/migrations.js";
import {
  BURMESE_FIXTURE,
  FRACTION_FIXTURE,
  SQLITE_FIXTURE_MIGRATIONS,
} from "./testing/sqlite-fixtures.js";

// Separate test-only main process. Normal main.ts never imports this entry.
const directory = process.argv
  .find((argument) => argument.startsWith("--sqlite-smoke-dir="))
  ?.slice("--sqlite-smoke-dir=".length);
if (!directory)
  throw new Error("SQLite smoke requires its isolated temporary directory");
const profile = join(directory, "profile");
mkdirSync(profile);
app.setPath("userData", profile);

void app
  .whenReady()
  .then(() => {
    assert.equal(
      process.type,
      "browser",
      "Must run in the real Electron main process",
    );
    assert.equal(
      process.versions.electron,
      "44.10.2",
      "Reverify when the pinned runtime changes",
    );
    const path = join(directory, "synthetic.sqlite");
    let connection = new SqliteConnection(path);
    try {
      const sqlite = connection.get(
        "SELECT sqlite_version() AS version",
      )?.version;
      assert.equal(connection.get("PRAGMA foreign_keys")?.foreign_keys, 1n);
      assert.equal(
        applyMigrations(connection, SQLITE_FIXTURE_MIGRATIONS.slice(0, 1))
          .version,
        1,
      );
      connection.transaction((transaction) => {
        transaction.run(
          "INSERT INTO fixture_parents (id, label) VALUES (?, ?)",
          [1n, BURMESE_FIXTURE],
        );
        transaction.run(
          "INSERT INTO fixture_children (parent_id, fraction) VALUES (?, ?)",
          [1n, FRACTION_FIXTURE],
        );
      });
      assert.throws(
        () =>
          connection.transaction((transaction) => {
            transaction.run(
              "INSERT INTO fixture_parents (id, label) VALUES (?, ?)",
              [2n, "rolled back"],
            );
            transaction.run(
              "INSERT INTO fixture_children (parent_id, fraction) VALUES (?, ?)",
              [404n, "1/2"],
            );
          }),
        /FOREIGN KEY/,
      );
      assert.equal(
        connection.get("SELECT count(*) AS count FROM fixture_parents")?.count,
        1n,
      );
      assert.throws(
        () =>
          connection.run("INSERT INTO fixture_parents (label) VALUES (?)", [
            BURMESE_FIXTURE,
          ]),
        /UNIQUE/,
      );
      assert.throws(
        () => connection.run("PRAGMA foreign_keys = OFF"),
        /authorized/,
      );
      assert.throws(
        () =>
          applyMigrations(connection, [
            SQLITE_FIXTURE_MIGRATIONS[0]!,
            {
              version: 2,
              identity: "failed-synthetic-v2",
              sql: "CREATE TABLE fixture_partial (id INTEGER); INSERT INTO nonexistent_table VALUES (1);",
            },
          ]),
        /no such table/,
      );
      assert.equal(connection.get("PRAGMA user_version")?.user_version, 1n);
      assert.equal(
        connection.get("SELECT name FROM sqlite_schema WHERE name = ?", [
          "fixture_partial",
        ]),
        undefined,
      );
      const nulSql =
        "CREATE TABLE fixture_nul_prefix (id INTEGER);\0CREATE TABLE fixture_nul_suffix (id INTEGER);";
      const schemaBefore = connection.all(
        "SELECT name, sql FROM sqlite_schema ORDER BY name",
      );
      const historyBefore = connection.all(
        "SELECT * FROM _pos_migrations ORDER BY version",
      );
      const headBefore = connection.get("PRAGMA user_version");
      assert.throws(
        () =>
          applyMigrations(connection, [
            SQLITE_FIXTURE_MIGRATIONS[0]!,
            {
              version: 2,
              identity: "nul-synthetic-v2",
              sql: nulSql,
            },
          ]),
        /NUL/,
      );
      assert.deepEqual(
        connection.all("SELECT name, sql FROM sqlite_schema ORDER BY name"),
        schemaBefore,
      );
      assert.deepEqual(
        connection.all("SELECT * FROM _pos_migrations ORDER BY version"),
        historyBefore,
      );
      assert.deepEqual(connection.get("PRAGMA user_version"), headBefore);
      let scriptRejected = false;
      assert.throws(
        () =>
          connection.transaction((transaction) => {
            transaction.run(
              "INSERT INTO fixture_parents (id, label) VALUES (?, ?)",
              [2n, "before rejected script"],
            );
            try {
              transaction.executeScript(nulSql);
            } catch (error) {
              assert(error instanceof Error && error.message.includes("NUL"));
              scriptRejected = true;
            }
          }),
        /transaction has failed/,
      );
      assert.equal(scriptRejected, true);
      assert.equal(
        connection.get("SELECT id FROM fixture_parents WHERE id = ?", [2n]),
        undefined,
      );
      assert.equal(
        connection.get("SELECT name FROM sqlite_schema WHERE name = ?", [
          "fixture_nul_prefix",
        ]),
        undefined,
      );
      const nulText = "before\0after မြန်မာ";
      connection.run("INSERT INTO fixture_parents (id, label) VALUES (?, ?)", [
        3n,
        nulText,
      ]);
      connection.close();
      connection = new SqliteConnection(path);
      assert.equal(connection.get("PRAGMA foreign_keys")?.foreign_keys, 1n);
      assert.equal(
        connection.get("SELECT label FROM fixture_parents WHERE label = ?", [
          nulText,
        ])?.label,
        nulText,
      );
      const persisted = connection.get(
        "SELECT label, fraction FROM fixture_parents JOIN fixture_children ON fixture_children.parent_id = fixture_parents.id",
      );
      assert.equal(persisted?.label, BURMESE_FIXTURE);
      assert.equal(persisted?.fraction, FRACTION_FIXTURE);
      assert.deepEqual(applyMigrations(connection, SQLITE_FIXTURE_MIGRATIONS), {
        version: 2,
        applied: ["synthetic-notes-v2"],
      });
      assert.deepEqual(applyMigrations(connection, SQLITE_FIXTURE_MIGRATIONS), {
        version: 2,
        applied: [],
      });
      assert.throws(
        () =>
          applyMigrations(connection, SQLITE_FIXTURE_MIGRATIONS.slice(0, 1)),
        /newer/,
      );
      assert.throws(
        () =>
          applyMigrations(
            connection,
            SQLITE_FIXTURE_MIGRATIONS.map((migration) => ({
              ...migration,
              sql: `${migration.sql}\n-- altered`,
            })),
          ),
        /mismatch/,
      );
      assert.deepEqual(connection.all("PRAGMA foreign_key_check"), []);
      console.log(
        `SQLite Electron smoke passed: ${JSON.stringify({ electron: process.versions.electron, node: process.versions.node, sqlite, platform: process.platform, architecture: process.arch, checks: "bound Unicode/fractions, commit, rollback, foreign keys, uniqueness, reopen persistence, migration failure/recovery/repetition/history, newer-version rejection, NUL SQL rejection, caught-script rollback, bound NUL TEXT" })}`,
      );
    } finally {
      connection.close();
    }
    app.exit(0);
  })
  .catch((error: unknown) => {
    // All input is synthetic, with no customer data or real database path.
    console.error("SQLite Electron smoke failed", error);
    app.exit(1);
  });
