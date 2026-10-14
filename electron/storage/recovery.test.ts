import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import {
  existsSync,
  linkSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SqliteConnection } from "./sqlite.js";
import { applyMigrations, verifyMigrationHistory } from "./migrations.js";
import { restoreSqliteBackup } from "./recovery.js";
import {
  BURMESE_FIXTURE,
  FRACTION_FIXTURE,
  SQLITE_FIXTURE_MIGRATIONS as catalog,
} from "../testing/sqlite-fixtures.js";

describe("disconnected SQLite recovery", () => {
  let directory: string;
  let sourcePath: string;
  let source: SqliteConnection;
  const connections: SqliteConnection[] = [];
  const digest = (path: string): string =>
    createHash("sha256").update(readFileSync(path)).digest("hex");
  const path = (name: string): string => join(directory, name);
  const open = (name: string): SqliteConnection => {
    const connection = new SqliteConnection(path(name));
    connections.push(connection);
    return connection;
  };
  const noTemporaryFiles = (): void => {
    expect(
      readdirSync(directory).filter((name) =>
        name.startsWith(".pos-recovery-"),
      ),
    ).toEqual([]);
  };

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "pos-recovery-test-"));
    sourcePath = path("source.sqlite");
    source = open("source.sqlite");
    applyMigrations(source, catalog);
    source.transaction((transaction) => {
      transaction.run("INSERT INTO fixture_parents (id, label) VALUES (?, ?)", [
        9223372036854775807n,
        BURMESE_FIXTURE,
      ]);
      transaction.run(
        "INSERT INTO fixture_children (parent_id, fraction) VALUES (?, ?)",
        [9223372036854775807n, FRACTION_FIXTURE],
      );
      transaction.run("INSERT INTO fixture_notes (note) VALUES (?)", [
        "before\0after",
      ]);
    });
  });
  afterEach(() => {
    for (const connection of connections.splice(0)) connection.close();
    rmSync(directory, { recursive: true });
    expect(existsSync(directory)).toBe(false);
  });

  it("preserves exact committed fixtures, excludes rollback and isolates later changes across reopen", async () => {
    expect(() =>
      source.transaction((transaction) => {
        transaction.run("INSERT INTO fixture_notes (note) VALUES (?)", [
          "rolled back",
        ]);
        throw new Error("rollback");
      }),
    ).toThrow("rollback");
    const backup = path("backup.sqlite");
    expect(await source.backupTo(backup, catalog)).toMatchObject({
      path: backup,
      version: 2,
    });
    const original = digest(backup);
    source.run("INSERT INTO fixture_notes (note) VALUES (?)", ["after backup"]);
    await restoreSqliteBackup(backup, path("restored.sqlite"), catalog);
    let restored = open("restored.sqlite");
    restored.close();
    restored = open("restored.sqlite");
    expect(restored.get("SELECT id, label FROM fixture_parents")).toEqual({
      id: 9223372036854775807n,
      label: BURMESE_FIXTURE,
    });
    expect(
      restored.get("SELECT fraction FROM fixture_children")?.fraction,
    ).toBe(FRACTION_FIXTURE);
    expect(restored.all("SELECT note FROM fixture_notes")).toEqual([
      { note: "before\0after" },
    ]);
    expect(restored.get("PRAGMA foreign_keys")?.foreign_keys).toBe(1n);
    expect(verifyMigrationHistory(restored, catalog)).toBe(2);
    expect(() =>
      restored.run(
        "INSERT INTO fixture_children (parent_id, fraction) VALUES (?, ?)",
        [42n, "1/2"],
      ),
    ).toThrow(/FOREIGN KEY/);
    expect(digest(backup)).toBe(original);
    expect(
      readdirSync(directory).filter((name) => name.startsWith("backup.sqlite")),
    ).toEqual(["backup.sqlite"]);
    noTemporaryFiles();
  });

  it("includes committed WAL pages and publishes a standalone artifact without changing source mode", async () => {
    const writer = new DatabaseSync(sourcePath);
    try {
      writer.exec("PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0;");
      writer
        .prepare("INSERT INTO fixture_notes(note) VALUES (?)")
        .run("committed WAL");
      expect(readFileSync(sourcePath + "-wal").length).toBeGreaterThan(32);
      const backup = path("wal-backup.sqlite");
      await source.backupTo(backup, catalog);
      expect(readFileSync(backup)[18]).toBe(1);
      expect(writer.prepare("PRAGMA journal_mode").get()?.journal_mode).toBe(
        "wal",
      );
      await restoreSqliteBackup(backup, path("restored.sqlite"), catalog);
      expect(
        open("restored.sqlite").get(
          "SELECT note FROM fixture_notes WHERE note = ?",
          ["committed WAL"],
        )?.note,
      ).toBe("committed WAL");
    } finally {
      writer.close();
    }
    noTemporaryFiles();
  });

  it("rejects backup inside a transaction synchronously without starting recovery", () => {
    source.transaction(() => {
      expect(() => source.backupTo(path("backup.sqlite"), catalog)).toThrow(
        /scoped/,
      );
    });
    expect(existsSync(path("backup.sqlite"))).toBe(false);
    noTemporaryFiles();
  });

  it("blocks overlapping work and close until success or failure settles", async () => {
    const pending = source.backupTo(path("backup.sqlite"), catalog);
    for (const operation of [
      () => source.close(),
      () => source.get("SELECT 1"),
      () => source.run("SELECT 1"),
      () => source.all("SELECT 1"),
      () => source.transaction(() => 1),
      () => source.backupTo(path("other.sqlite"), catalog),
    ]) {
      expect(operation).toThrow(/backup is in progress/);
    }
    await pending;
    expect(source.get("SELECT 1 AS value")?.value).toBe(1n);
    await expect(
      source.backupTo(path("backup.sqlite"), catalog),
    ).rejects.toThrow(/exists/);
    expect(source.get("SELECT 1 AS value")?.value).toBe(1n);
    source.close();
    expect(() => source.backupTo(path("closed.sqlite"), catalog)).toThrow(
      /closed/,
    );
  });

  it.each([
    "source.sqlite",
    "source.sqlite-wal",
    "source.sqlite-shm",
    "source.sqlite-journal",
  ])("rejects source/sidecar alias %s", async (name) => {
    const original = digest(sourcePath);
    await expect(source.backupTo(path(name), catalog)).rejects.toThrow(/alias/);
    expect(digest(sourcePath)).toBe(original);
    noTemporaryFiles();
  });

  it("preserves existing destinations, sidecars and hard links", async () => {
    writeFileSync(path("occupied.sqlite"), "unrelated");
    linkSync(sourcePath, path("linked.sqlite"));
    writeFileSync(path("sidecar.sqlite-wal"), "unrelated sidecar");
    for (const destination of [
      "occupied.sqlite",
      "linked.sqlite",
      "sidecar.sqlite",
    ]) {
      await expect(source.backupTo(path(destination), catalog)).rejects.toThrow(
        /exists/,
      );
    }
    expect(readFileSync(path("occupied.sqlite"), "utf8")).toBe("unrelated");
    expect(readFileSync(path("sidecar.sqlite-wal"), "utf8")).toBe(
      "unrelated sidecar",
    );
    noTemporaryFiles();
  });

  it("resolves directory junctions before checking aliases", async () => {
    const alias = path("junction");
    symlinkSync(directory, alias, "junction");
    await expect(
      source.backupTo(join(alias, "source.sqlite-wal"), catalog),
    ).rejects.toThrow(/alias/);
    await source.backupTo(join(alias, "backup.sqlite"), catalog);
    expect(existsSync(path("backup.sqlite"))).toBe(true);
    unlinkSync(alias);
    noTemporaryFiles();
  });

  it("rejects linked backup inputs and destination aliases without changing artifacts", async () => {
    const backup = path("backup.sqlite");
    await source.backupTo(backup, catalog);
    const original = digest(backup);
    await expect(restoreSqliteBackup(backup, backup, catalog)).rejects.toThrow(
      /alias/,
    );
    await expect(
      restoreSqliteBackup(backup, sourcePath, catalog),
    ).rejects.toThrow(/exists/);
    linkSync(backup, path("backup-link.sqlite"));
    await expect(
      restoreSqliteBackup(
        path("backup-link.sqlite"),
        path("restored.sqlite"),
        catalog,
      ),
    ).rejects.toThrow(/unlinked/);
    expect(digest(backup)).toBe(original);
    expect(existsSync(path("restored.sqlite"))).toBe(false);
  });

  it.each([
    ["missing", "DROP TABLE _pos_migrations"],
    [
      "altered identity",
      "UPDATE _pos_migrations SET identity='forged' WHERE version=1",
    ],
    [
      "altered checksum",
      "UPDATE _pos_migrations SET checksum='" +
        "0".repeat(64) +
        "' WHERE version=1",
    ],
    ["history gap", "DELETE FROM _pos_migrations WHERE version=1"],
    ["head mismatch", "PRAGMA user_version=1"],
    ["newer head", "PRAGMA user_version=3"],
    ["forged schema", "ALTER TABLE _pos_migrations ADD COLUMN forged TEXT"],
  ])("rejects %s history without rewriting the backup", async (_name, sql) => {
    const backup = path("backup.sqlite");
    await source.backupTo(backup, catalog);
    const raw = new DatabaseSync(backup);
    try {
      raw.exec(sql);
    } finally {
      raw.close();
    }
    const original = digest(backup);
    await expect(
      restoreSqliteBackup(backup, path("restored.sqlite"), catalog),
    ).rejects.toThrow();
    expect(digest(backup)).toBe(original);
    expect(existsSync(path("restored.sqlite"))).toBe(false);
    noTemporaryFiles();
  });

  it.each(["missing", "corrupt", "truncated"])(
    "rejects %s files safely",
    async (kind) => {
      const backup = path("backup.sqlite");
      if (kind !== "missing") {
        await source.backupTo(backup, catalog);
        const bytes = readFileSync(backup);
        writeFileSync(
          backup,
          kind === "corrupt"
            ? Buffer.from("not SQLite")
            : bytes.subarray(0, 120),
        );
      }
      const original = kind === "missing" ? undefined : digest(backup);
      await expect(
        restoreSqliteBackup(backup, path("restored.sqlite"), catalog),
      ).rejects.toThrow();
      if (original) expect(digest(backup)).toBe(original);
      expect(existsSync(path("restored.sqlite"))).toBe(false);
      noTemporaryFiles();
    },
  );

  it("does not apply pending migrations or repair an empty database", async () => {
    const older = open("older.sqlite");
    applyMigrations(older, catalog.slice(0, 1));
    const backup = path("backup.sqlite");
    await older.backupTo(backup, catalog);
    expect(
      await restoreSqliteBackup(backup, path("restored.sqlite"), catalog),
    ).toMatchObject({ version: 1 });
    const restored = open("restored.sqlite");
    expect(
      restored.get("SELECT name FROM sqlite_schema WHERE name='fixture_notes'"),
    ).toBeUndefined();
    const empty = open("empty.sqlite");
    await expect(
      empty.backupTo(path("invalid.sqlite"), catalog),
    ).rejects.toThrow(/history is missing/);
    expect(existsSync(path("invalid.sqlite"))).toBe(false);
    noTemporaryFiles();
  });

  it("rejects foreign-key violations and recovers after failed verification", async () => {
    const raw = new DatabaseSync(sourcePath, {
      enableForeignKeyConstraints: false,
    });
    try {
      raw.exec(
        "INSERT INTO fixture_children(parent_id,fraction) VALUES(42,'1/2')",
      );
    } finally {
      raw.close();
    }
    await expect(
      source.backupTo(path("backup.sqlite"), catalog),
    ).rejects.toThrow(/foreign-key/);
    expect(existsSync(path("backup.sqlite"))).toBe(false);
    noTemporaryFiles();
    source.run("DELETE FROM fixture_children WHERE parent_id=?", [42n]);
    await source.backupTo(path("backup.sqlite"), catalog);
  });

  it("publishes exclusively when two connections race for one destination", async () => {
    const other = open("source.sqlite");
    const backup = path("backup.sqlite");
    const results = await Promise.allSettled([
      source.backupTo(backup, catalog),
      other.backupTo(backup, catalog),
    ]);
    expect(
      results.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(1);
    expect(
      results.filter((result) => result.status === "rejected"),
    ).toHaveLength(1);
    await restoreSqliteBackup(backup, path("restored.sqlite"), catalog);
    noTemporaryFiles();
  });

  it("rejects dangling destination links, directories and unsafe paths", async () => {
    const dangling = path("dangling.sqlite");
    symlinkSync(path("nonexistent"), dangling, "junction");
    try {
      await expect(source.backupTo(dangling, catalog)).rejects.toThrow(
        /exists/,
      );
    } finally {
      unlinkSync(dangling);
    }
    for (const destination of [
      directory,
      "relative.sqlite",
      path("stream.sqlite:payload"),
      path("NUL.sqlite"),
      path("trailing.sqlite "),
      path("missing-parent/backup.sqlite"),
    ]) {
      await expect(source.backupTo(destination, catalog)).rejects.toThrow();
    }
    noTemporaryFiles();
  });

  it("rejects a WAL input and its sidecars without opening or rewriting it", async () => {
    const backup = path("backup.sqlite");
    await source.backupTo(backup, catalog);
    const writer = new DatabaseSync(backup);
    try {
      writer.exec(
        "PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; INSERT INTO fixture_notes(note) VALUES('WAL input')",
      );
      const original = digest(backup);
      const wal = digest(backup + "-wal");
      await expect(
        restoreSqliteBackup(backup, path("restored.sqlite"), catalog),
      ).rejects.toThrow(/exists/);
      expect(digest(backup)).toBe(original);
      expect(digest(backup + "-wal")).toBe(wal);
    } finally {
      writer.close();
    }
    const original = digest(backup); // WAL header remains even after checkpoint/close.
    await expect(
      restoreSqliteBackup(backup, path("restored.sqlite"), catalog),
    ).rejects.toThrow(/non-WAL/);
    expect(digest(backup)).toBe(original);
    expect(existsSync(backup + "-wal")).toBe(false);
    expect(existsSync(path("restored.sqlite"))).toBe(false);
    noTemporaryFiles();
  });

  it("checks integrity after a valid SQLite header and captures the asynchronous catalog", async () => {
    const backup = path("backup.sqlite");
    const mutable = catalog.map((migration) => ({ ...migration }));
    const pending = source.backupTo(backup, mutable);
    mutable[0]!.identity = "changed-during-backup";
    await pending;
    const bytes = readFileSync(backup);
    bytes[100] = 0xff; // Invalid page-one b-tree type, retaining the SQLite header.
    writeFileSync(backup, bytes);
    const original = digest(backup);
    await expect(
      restoreSqliteBackup(backup, path("restored.sqlite"), catalog),
    ).rejects.toThrow();
    expect(digest(backup)).toBe(original);
    noTemporaryFiles();
  });
});
