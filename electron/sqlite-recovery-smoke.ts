import { app } from "electron";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
  symlinkSync,
  unlinkSync,
} from "node:fs";
import { join, isAbsolute } from "node:path";
import { SqliteConnection } from "./storage/sqlite.js";
import {
  applyMigrations,
  verifyMigrationHistory,
} from "./storage/migrations.js";
import { restoreSqliteBackup } from "./storage/recovery.js";
import {
  BURMESE_FIXTURE,
  FRACTION_FIXTURE,
  SQLITE_FIXTURE_MIGRATIONS as catalog,
} from "./testing/sqlite-fixtures.js";

// Separate test-only main entry: never imported from normal host startup.
const directory = process.argv
  .find((argument) => argument.startsWith("--sqlite-recovery-dir="))
  ?.slice("--sqlite-recovery-dir=".length);
assert(
  directory && isAbsolute(directory),
  "An isolated smoke directory is required",
);
const profile = join(directory, "profile");
mkdirSync(profile);
app.setPath("userData", profile);

async function check(): Promise<void> {
  assert.equal(process.type, "browser");
  assert.equal(process.platform, "win32");
  assert.equal(process.versions.electron, "44.10.2");
  const path = (name: string): string => join(directory!, name);
  const hash = (file: string): string =>
    createHash("sha256").update(readFileSync(file)).digest("hex");
  const source = new SqliteConnection(path("source.sqlite"));
  let sqliteVersion: unknown;
  try {
    sqliteVersion = source.get("SELECT sqlite_version() AS version")?.version;
    applyMigrations(source, catalog);
    source.transaction((transaction) => {
      transaction.run("INSERT INTO fixture_parents(id,label) VALUES(?,?)", [
        9223372036854775807n,
        BURMESE_FIXTURE,
      ]);
      transaction.run(
        "INSERT INTO fixture_children(parent_id,fraction) VALUES(?,?)",
        [9223372036854775807n, FRACTION_FIXTURE],
      );
      transaction.run("INSERT INTO fixture_notes(note) VALUES(?)", [
        "before\0after",
      ]);
      assert.throws(
        () => source.backupTo(path("in-transaction.sqlite"), catalog),
        /scoped/,
      );
    });
    assert.throws(
      () =>
        source.transaction((transaction) => {
          transaction.run("INSERT INTO fixture_notes(note) VALUES(?)", [
            "rolled back",
          ]);
          throw new Error("rollback fixture");
        }),
      /rollback fixture/,
    );
    const writer = new DatabaseSync(path("source.sqlite"));
    try {
      writer.exec("PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0;");
      writer
        .prepare("INSERT INTO fixture_notes(note) VALUES(?)")
        .run("committed WAL");
      assert(readFileSync(path("source.sqlite-wal")).length > 32);
      const pending = source.backupTo(path("backup.sqlite"), catalog);
      assert.throws(() => source.close(), /backup is in progress/);
      assert.throws(() => source.get("SELECT 1"), /backup is in progress/);
      assert.throws(() => source.transaction(() => 1), /backup is in progress/);
      assert.throws(
        () => source.backupTo(path("overlap.sqlite"), catalog),
        /backup is in progress/,
      );
      assert.equal((await pending).version, 2);
      assert.equal(
        writer.prepare("PRAGMA journal_mode").get()?.journal_mode,
        "wal",
      );
    } finally {
      writer.close();
    }
    const original = hash(path("backup.sqlite"));
    source.run("INSERT INTO fixture_notes(note) VALUES(?)", ["after backup"]);
    await restoreSqliteBackup(
      path("backup.sqlite"),
      path("restored.sqlite"),
      catalog,
    );
    const first = new SqliteConnection(path("restored.sqlite"));
    first.close();
    const restored = new SqliteConnection(path("restored.sqlite"));
    try {
      assert.deepEqual(
        { ...restored.get("SELECT id,label FROM fixture_parents") },
        { id: 9223372036854775807n, label: BURMESE_FIXTURE },
      );
      assert.equal(
        restored.get("SELECT fraction FROM fixture_children")?.fraction,
        FRACTION_FIXTURE,
      );
      assert.deepEqual(
        restored
          .all("SELECT note FROM fixture_notes ORDER BY id")
          .map((row) => row.note),
        ["before\0after", "committed WAL"],
      );
      assert.equal(restored.get("PRAGMA foreign_keys")?.foreign_keys, 1n);
      assert.throws(
        () =>
          restored.run(
            "INSERT INTO fixture_children(parent_id,fraction) VALUES(?,?)",
            [42n, "1/2"],
          ),
        /FOREIGN KEY/,
      );
      assert.equal(verifyMigrationHistory(restored, catalog), 2);
    } finally {
      restored.close();
    }
    assert.equal(hash(path("backup.sqlite")), original);
    assert.deepEqual(
      readdirSync(directory!).filter((name) =>
        name.startsWith("backup.sqlite"),
      ),
      ["backup.sqlite"],
    );
    writeFileSync(path("occupied.sqlite"), "unrelated data");
    await assert.rejects(
      source.backupTo(path("occupied.sqlite"), catalog),
      /exists/,
    );
    assert.equal(
      readFileSync(path("occupied.sqlite"), "utf8"),
      "unrelated data",
    );
    await assert.rejects(
      source.backupTo(path("source.sqlite-journal"), catalog),
      /alias/,
    );
    await assert.rejects(
      restoreSqliteBackup(
        path("backup.sqlite"),
        path("backup.sqlite"),
        catalog,
      ),
      /alias/,
    );
    const alias = path("junction");
    symlinkSync(directory!, alias, "junction");
    try {
      await assert.rejects(
        source.backupTo(join(alias, "source.sqlite-shm"), catalog),
        /alias/,
      );
    } finally {
      unlinkSync(alias);
    }

    for (const [name, sql] of [
      ["missing-history", "DROP TABLE _pos_migrations"],
      [
        "changed-history",
        "UPDATE _pos_migrations SET identity='forged' WHERE version=1",
      ],
      ["history-gap", "DELETE FROM _pos_migrations WHERE version=1"],
      ["newer-history", "PRAGMA user_version=3"],
    ]) {
      const fixture = path(name + ".sqlite");
      await source.backupTo(fixture, catalog);
      const raw = new DatabaseSync(fixture);
      try {
        raw.exec(sql!);
      } finally {
        raw.close();
      }
      const before = hash(fixture);
      await assert.rejects(
        restoreSqliteBackup(fixture, path(name + "-restore.sqlite"), catalog),
      );
      assert.equal(hash(fixture), before);
      assert.equal(existsSync(path(name + "-restore.sqlite")), false);
    }
    writeFileSync(path("corrupt.sqlite"), "not a database");
    writeFileSync(
      path("truncated.sqlite"),
      readFileSync(path("backup.sqlite")).subarray(0, 120),
    );
    for (const name of ["missing", "corrupt", "truncated"]) {
      await assert.rejects(
        restoreSqliteBackup(
          path(name + ".sqlite"),
          path(name + "-restore.sqlite"),
          catalog,
        ),
      );
      assert.equal(existsSync(path(name + "-restore.sqlite")), false);
    }
    // Failed artifact verification cleans staging and leaves the adapter usable.
    const raw = new DatabaseSync(path("source.sqlite"), {
      enableForeignKeyConstraints: false,
    });
    try {
      raw.exec(
        "INSERT INTO fixture_children(parent_id,fraction) VALUES(42,'1/2')",
      );
    } finally {
      raw.close();
    }
    await assert.rejects(
      source.backupTo(path("failed.sqlite"), catalog),
      /foreign-key/,
    );
    assert.equal(existsSync(path("failed.sqlite")), false);
    source.run("DELETE FROM fixture_children WHERE parent_id=?", [42n]);
    await source.backupTo(path("recovered.sqlite"), catalog);
    assert.deepEqual(
      readdirSync(directory!).filter((name) =>
        name.startsWith(".pos-recovery-"),
      ),
      [],
    );
  } finally {
    source.close();
  }
  console.log(
    `SQLite recovery Electron smoke passed: Electron ${process.versions.electron}; Node ${process.versions.node}; SQLite ${String(sqliteVersion)}; ${process.platform}/${process.arch}; WAL, exact fixtures, reopen, rollback, guards, aliases, history rejection, unchanged backups, failure recovery and staging cleanup`,
  );
}

app
  .whenReady()
  .then(check)
  .then(() => app.exit(0))
  .catch((error: unknown) => {
    console.error("SQLite recovery Electron smoke failed", error);
    app.exit(1);
  });
