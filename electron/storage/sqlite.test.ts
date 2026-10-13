import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SqliteConnection, type SqliteTransaction } from "./sqlite.js";
import { applyMigrations } from "./migrations.js";
import {
  BURMESE_FIXTURE,
  FRACTION_FIXTURE,
  SQLITE_FIXTURE_MIGRATIONS,
} from "../testing/sqlite-fixtures.js";

describe("trusted main-process SQLite connection", () => {
  let directory: string;
  let path: string;
  let connection: SqliteConnection;
  const connections: SqliteConnection[] = [];

  function open(): SqliteConnection {
    const opened = new SqliteConnection(path);
    connections.push(opened);
    return opened;
  }

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "pos-sqlite-connection-"));
    path = join(directory, "synthetic.sqlite");
    connection = open();
    applyMigrations(connection, SQLITE_FIXTURE_MIGRATIONS);
  });

  afterEach(() => {
    for (const opened of connections.splice(0)) opened.close();
    // On Windows this also proves no connection/statement still holds the file.
    rmSync(directory, { recursive: true });
  });

  it("commits bound Unicode/fraction text and preserves it across reopen", () => {
    const id = connection.transaction((transaction) => {
      const parent = transaction.run(
        "INSERT INTO fixture_parents (label) VALUES (?)",
        [BURMESE_FIXTURE],
      );
      transaction.run(
        "INSERT INTO fixture_children (parent_id, fraction) VALUES (?, ?)",
        [parent.lastInsertRowid, FRACTION_FIXTURE],
      );
      return parent.lastInsertRowid;
    });
    expect(id).toBe(1n);
    connection.close();
    connection = open();
    expect(
      connection.get(
        "SELECT label, fraction FROM fixture_parents JOIN fixture_children ON fixture_children.parent_id = fixture_parents.id WHERE fixture_parents.id = ?",
        [id],
      ),
    ).toEqual({ label: BURMESE_FIXTURE, fraction: FRACTION_FIXTURE });
  });

  it("rolls back all earlier writes when the callback fails", () => {
    expect(() =>
      connection.transaction((transaction) => {
        transaction.run("INSERT INTO fixture_parents (label) VALUES (?)", [
          "rolled back",
        ]);
        throw new Error("synthetic failure");
      }),
    ).toThrow("synthetic failure");
    expect(
      connection.get("SELECT count(*) AS count FROM fixture_parents")?.count,
    ).toBe(0n);
    connection.transaction((transaction) =>
      transaction.run("INSERT INTO fixture_parents (label) VALUES (?)", [
        "recovered",
      ]),
    );
    expect(connection.get("SELECT label FROM fixture_parents")?.label).toBe(
      "recovered",
    );
  });

  it("verifies and enforces foreign keys on every connection, including reopen", () => {
    const second = open();
    connection.close();
    connection = open();
    for (const opened of [second, connection]) {
      expect(opened.get("PRAGMA foreign_keys")?.foreign_keys).toBe(1n);
      expect(() =>
        opened.run(
          "INSERT INTO fixture_children (parent_id, fraction) VALUES (?, ?)",
          [404n, "1/2"],
        ),
      ).toThrow(/FOREIGN KEY/);
      expect(() => opened.run("PRAGMA foreign_keys = OFF")).toThrow(
        /authorized/,
      );
      expect(opened.all("PRAGMA foreign_key_check")).toEqual([]);
    }
  });

  it.each(["unique", "foreign-key"] as const)(
    "rolls back a transaction on a %s constraint failure",
    (failure) => {
      expect(() =>
        connection.transaction((transaction) => {
          transaction.run("INSERT INTO fixture_parents (label) VALUES (?)", [
            "first",
          ]);
          if (failure === "unique") {
            transaction.run("INSERT INTO fixture_parents (label) VALUES (?)", [
              "first",
            ]);
          } else {
            transaction.run(
              "INSERT INTO fixture_children (parent_id, fraction) VALUES (?, ?)",
              [99n, "1/2"],
            );
          }
        }),
      ).toThrow(/constraint/);
      expect(connection.all("SELECT * FROM fixture_parents")).toEqual([]);
      expect(connection.all("SELECT * FROM fixture_children")).toEqual([]);
    },
  );

  it("cannot commit after a caller catches a failed statement", () => {
    expect(() =>
      connection.transaction((transaction) => {
        transaction.run("INSERT INTO fixture_parents (label) VALUES (?)", [
          "first",
        ]);
        try {
          transaction.run("INSERT INTO fixture_parents (label) VALUES (?)", [
            "first",
          ]);
        } catch {
          /* Commit still must fail. */
        }
      }),
    ).toThrow("transaction has failed");
    expect(connection.all("SELECT * FROM fixture_parents")).toEqual([]);
  });

  it("rolls back preceding writes when a NUL script rejection is caught", () => {
    let rejection: unknown;
    expect(() =>
      connection.transaction((transaction) => {
        transaction.run("INSERT INTO fixture_parents (label) VALUES (?)", [
          "before rejected script",
        ]);
        try {
          transaction.executeScript(
            "CREATE TABLE fixture_nul_prefix (id INTEGER);\0CREATE TABLE fixture_nul_suffix (id INTEGER);",
          );
        } catch (error) {
          rejection = error;
        }
      }),
    ).toThrow("transaction has failed");
    expect(rejection).toBeInstanceOf(Error);
    expect((rejection as Error).message).toMatch(/NUL/);
    expect(connection.all("SELECT * FROM fixture_parents")).toEqual([]);
    expect(
      connection.get("SELECT name FROM sqlite_schema WHERE name = ?", [
        "fixture_nul_prefix",
      ]),
    ).toBeUndefined();
  });

  it("preserves NUL characters in bound TEXT values across reopen", () => {
    const text = "before\0after မြန်မာ";
    connection.transaction((transaction) =>
      transaction.run("INSERT INTO fixture_parents (label) VALUES (?)", [text]),
    );
    connection.close();
    connection = open();
    expect(
      connection.get("SELECT label FROM fixture_parents WHERE label = ?", [
        text,
      ])?.label,
    ).toBe(text);
  });

  it("rolls back when a deferred foreign-key failure occurs at commit", () => {
    connection.run(
      "CREATE TABLE fixture_deferred (parent_id INTEGER REFERENCES fixture_parents(id) DEFERRABLE INITIALLY DEFERRED) STRICT",
    );
    expect(() =>
      connection.transaction((transaction) => {
        transaction.run("INSERT INTO fixture_parents (label) VALUES (?)", [
          "first",
        ]);
        transaction.run("INSERT INTO fixture_deferred (parent_id) VALUES (?)", [
          404n,
        ]);
      }),
    ).toThrow(/FOREIGN KEY/);
    expect(connection.all("SELECT * FROM fixture_parents")).toEqual([]);
    expect(connection.all("SELECT * FROM fixture_deferred")).toEqual([]);
  });

  it("recovers when SQLite automatically rolls back a failed statement", () => {
    expect(() =>
      connection.transaction((transaction) => {
        transaction.run("INSERT INTO fixture_parents (label) VALUES (?)", [
          "same",
        ]);
        transaction.run(
          "INSERT OR ROLLBACK INTO fixture_parents (label) VALUES (?)",
          ["same"],
        );
      }),
    ).toThrow(/UNIQUE/);
    expect(connection.all("SELECT * FROM fixture_parents")).toEqual([]);
    connection.transaction((transaction) =>
      transaction.run("INSERT INTO fixture_parents (label) VALUES (?)", [
        "later",
      ]),
    );
  });

  it("treats SQL-looking data as text rather than executable SQL", () => {
    const text = "'); DROP TABLE fixture_parents; --";
    connection.run("INSERT INTO fixture_parents (label) VALUES (?)", [text]);
    expect(
      connection.get("SELECT label FROM fixture_parents WHERE label = ?", [
        text,
      ])?.label,
    ).toBe(text);
  });

  it("preserves 64-bit integers, NULL and blobs without unsafe number coercion", () => {
    connection.run(
      "CREATE TABLE fixture_values (integer_value INTEGER, null_value TEXT, blob_value BLOB) STRICT",
    );
    const blob = new Uint8Array([0, 128, 255]);
    connection.run("INSERT INTO fixture_values VALUES (?, ?, ?)", [
      9_223_372_036_854_775_807n,
      null,
      blob,
    ]);
    expect(connection.get("SELECT * FROM fixture_values")).toEqual({
      integer_value: 9_223_372_036_854_775_807n,
      null_value: null,
      blob_value: blob,
    });
  });

  it.each([NaN, Infinity, -Infinity, Number.MAX_SAFE_INTEGER + 1])(
    "rejects an unsafe numeric parameter (%s)",
    (value) => {
      expect(() => connection.get("SELECT ? AS value", [value])).toThrow(
        "finite and safe",
      );
    },
  );

  it("rejects extra statements instead of silently ignoring them", () => {
    expect(() =>
      connection.run(
        "INSERT INTO fixture_parents (label) VALUES (?); DELETE FROM fixture_parents",
        ["first"],
      ),
    ).toThrow("one SQLite statement");
    expect(connection.all("SELECT * FROM fixture_parents")).toEqual([]);
  });

  it.each([
    "COMMIT",
    "ROLLBACK",
    "SAVEPOINT fixture_savepoint",
    "PRAGMA foreign_keys = OFF",
    "ATTACH ':memory:' AS other",
  ])("denies transaction/connection control in a script: %s", (sql) => {
    expect(() =>
      connection.transaction((transaction) => {
        transaction.run("INSERT INTO fixture_parents (label) VALUES (?)", [
          "first",
        ]);
        transaction.executeScript(sql);
      }),
    ).toThrow(/authorized/);
    expect(connection.all("SELECT * FROM fixture_parents")).toEqual([]);
  });

  it("rejects nesting and use of the outer executor during a transaction", () => {
    expect(() =>
      connection.transaction(() => connection.transaction(() => 1)),
    ).toThrow("scoped");
    expect(() =>
      connection.transaction(() => connection.run("SELECT 1")),
    ).toThrow("scoped");
    expect(() => connection.transaction(() => connection.close())).toThrow(
      "scoped",
    );
    expect(connection.get("SELECT 1 AS value")?.value).toBe(1n);
  });

  it("invalidates escaped executors after either commit or rollback", () => {
    let escaped: SqliteTransaction | undefined;
    connection.transaction((transaction) => {
      escaped = transaction;
    });
    expect(() => escaped?.get("SELECT 1")).toThrow("expired");
    expect(() =>
      connection.transaction((transaction) => {
        escaped = transaction;
        throw new Error("rollback");
      }),
    ).toThrow("rollback");
    expect(() => escaped?.executeScript("SELECT 1")).toThrow("expired");
  });

  it("rejects a runtime thenable and rolls back before any later use", () => {
    const callback = ((transaction: SqliteTransaction) => {
      transaction.run("INSERT INTO fixture_parents (label) VALUES (?)", [
        "first",
      ]);
      return { then: () => undefined };
    }) as unknown as (transaction: SqliteTransaction) => void;
    expect(() => connection.transaction(callback)).toThrow("synchronous");
    expect(connection.all("SELECT * FROM fixture_parents")).toEqual([]);
  });

  it("accepts a synchronous data row with a non-callable then column", () => {
    const row = connection.transaction((transaction) =>
      transaction.get('SELECT ? AS "then"', ["ordinary data"]),
    );
    expect(row?.then).toBe("ordinary data");
  });

  it("closes idempotently and releases its file for deletion", () => {
    connection.close();
    connection.close();
    expect(() => connection.get("SELECT 1")).toThrow("closed");
    expect(() => connection.transaction(() => 1)).toThrow("closed");
    rmSync(path);
  });
});
