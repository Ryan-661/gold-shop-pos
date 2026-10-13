import { constants, DatabaseSync, type StatementSync } from "node:sqlite";

export type SqliteValue = null | string | number | bigint | Uint8Array;
export type SqliteRow = Readonly<Record<string, SqliteValue>>;

export interface SqliteChanges {
  readonly changes: bigint;
  readonly lastInsertRowid: bigint;
}

/** SQL must be trusted source code; all variable data belongs in parameters. */
export interface SqliteExecutor {
  run(sql: string, parameters?: readonly SqliteValue[]): SqliteChanges;
  get(sql: string, parameters?: readonly SqliteValue[]): SqliteRow | undefined;
  all(sql: string, parameters?: readonly SqliteValue[]): readonly SqliteRow[];
}

export interface SqliteTransaction extends SqliteExecutor {
  /** Reviewed static migration SQL only; never interpolate data into a script. */
  executeScript(sql: string): void;
  /** Infrastructure migration head, not a business policy version. */
  setUserVersion(version: number): void;
}

type Synchronous<T> = T extends PromiseLike<unknown> ? never : T;

/**
 * Disconnected infrastructure for trusted main-process callers only.
 * This is not LocalPersistencePort, authorization, or a financial write service.
 */
export class SqliteConnection implements SqliteExecutor {
  readonly #database: DatabaseSync;
  #closed = false;
  #transactionActive = false;
  #internalControl = false;

  constructor(path: string) {
    this.#database = new DatabaseSync(path, {
      enableForeignKeyConstraints: true,
      enableDoubleQuotedStringLiterals: false,
      allowExtension: false,
      defensive: true,
      timeout: 1_000,
    });
    try {
      // Foreign keys are connection-local and cannot be enabled inside BEGIN.
      this.#database.exec("PRAGMA foreign_keys = ON");
      if (
        this.#database.prepare("PRAGMA foreign_keys").get()?.foreign_keys !== 1
      ) {
        throw new Error("SQLite foreign-key enforcement is unavailable");
      }
      this.#database.setAuthorizer((action, name, argument) => {
        if (this.#internalControl) return constants.SQLITE_OK;
        // Scripts/callers cannot escape the adapter's transaction or disable FK.
        if (
          action === constants.SQLITE_TRANSACTION ||
          action === constants.SQLITE_SAVEPOINT ||
          action === constants.SQLITE_ATTACH ||
          action === constants.SQLITE_DETACH ||
          (action === constants.SQLITE_PRAGMA &&
            (argument !== null ||
              !["foreign_keys", "user_version", "foreign_key_check"].includes(
                name?.toLowerCase() ?? "",
              )))
        ) {
          return constants.SQLITE_DENY;
        }
        return constants.SQLITE_OK;
      });
    } catch (error) {
      this.#database.close();
      this.#closed = true;
      throw error;
    }
  }

  #assertOpen(): void {
    if (this.#closed) throw new Error("SQLite connection is closed");
  }

  #assertOutsideTransaction(): void {
    this.#assertOpen();
    if (this.#transactionActive) {
      throw new Error("Use the scoped SQLite transaction executor");
    }
  }

  #statement<T>(
    sql: string,
    parameters: readonly SqliteValue[],
    execute: (statement: StatementSync) => T,
  ): T {
    this.#assertOpen();
    for (const value of parameters) {
      if (
        typeof value === "number" &&
        (!Number.isFinite(value) ||
          (Number.isInteger(value) && !Number.isSafeInteger(value)))
      ) {
        throw new Error("SQLite numeric parameters must be finite and safe");
      }
    }
    const statement = this.#database.prepare(sql);
    // prepare() accepts just the first statement. Never silently ignore a tail.
    if (sql.slice(statement.sourceSQL.length).trim() !== "") {
      throw new Error("Expected one SQLite statement");
    }
    statement.setReadBigInts(true);
    statement.setAllowBareNamedParameters(false);
    // Statements never escape. DatabaseSync.close() finalizes outstanding
    // statements on the supported Node 24 runtimes (no StatementSync.close API).
    return execute(statement);
  }

  #run(sql: string, parameters: readonly SqliteValue[]): SqliteChanges {
    return this.#statement(sql, parameters, (statement) => {
      const result = statement.run(...parameters);
      return {
        changes: BigInt(result.changes),
        lastInsertRowid: BigInt(result.lastInsertRowid),
      };
    });
  }

  #get(sql: string, parameters: readonly SqliteValue[]): SqliteRow | undefined {
    return this.#statement(sql, parameters, (statement) =>
      statement.get(...parameters),
    );
  }

  #all(sql: string, parameters: readonly SqliteValue[]): readonly SqliteRow[] {
    return this.#statement(sql, parameters, (statement) =>
      statement.all(...parameters),
    );
  }

  run(sql: string, parameters: readonly SqliteValue[] = []): SqliteChanges {
    this.#assertOutsideTransaction();
    return this.#run(sql, parameters);
  }

  get(
    sql: string,
    parameters: readonly SqliteValue[] = [],
  ): SqliteRow | undefined {
    this.#assertOutsideTransaction();
    return this.#get(sql, parameters);
  }

  all(
    sql: string,
    parameters: readonly SqliteValue[] = [],
  ): readonly SqliteRow[] {
    this.#assertOutsideTransaction();
    return this.#all(sql, parameters);
  }

  #control(sql: string): void {
    this.#internalControl = true;
    try {
      this.#database.exec(sql);
    } finally {
      this.#internalControl = false;
    }
  }

  /** No nesting or async callbacks; any executor failure prevents commit. */
  transaction<T>(
    work: (transaction: SqliteTransaction) => Synchronous<T>,
  ): Synchronous<T> {
    this.#assertOutsideTransaction();
    this.#control("BEGIN IMMEDIATE");
    this.#transactionActive = true;
    let usable = true;
    let failed = false;
    const scoped = <R>(operation: () => R): R => {
      if (!usable) throw new Error("SQLite transaction executor has expired");
      if (failed) throw new Error("SQLite transaction has failed");
      try {
        return operation();
      } catch (error) {
        failed = true;
        throw error;
      }
    };
    const transaction: SqliteTransaction = {
      run: (sql, parameters = []) => scoped(() => this.#run(sql, parameters)),
      get: (sql, parameters = []) => scoped(() => this.#get(sql, parameters)),
      all: (sql, parameters = []) => scoped(() => this.#all(sql, parameters)),
      executeScript: (sql) =>
        scoped(() => {
          if (sql.includes("\0")) {
            throw new Error(
              "SQLite script SQL must not contain NUL characters",
            );
          }
          this.#database.exec(sql);
        }),
      setUserVersion: (version) =>
        scoped(() => {
          if (
            !Number.isInteger(version) ||
            version < 0 ||
            version > 2_147_483_647
          ) {
            throw new Error("Invalid SQLite migration version");
          }
          // SQLite PRAGMA assignment cannot bind a parameter. Only this validated
          // infrastructure integer is inserted; ordinary data always uses binding.
          this.#control(`PRAGMA user_version = ${version}`);
        }),
    };
    try {
      const result = work(transaction);
      if (
        result !== null &&
        (typeof result === "object" || typeof result === "function") &&
        "then" in result &&
        typeof result.then === "function"
      ) {
        throw new Error("SQLite transactions require synchronous callbacks");
      }
      if (failed) throw new Error("SQLite transaction has failed");
      this.#control("COMMIT");
      return result;
    } catch (error) {
      try {
        // Some SQLite conflict modes automatically roll back the transaction.
        if (this.#database.isTransaction) this.#control("ROLLBACK");
      } catch (rollbackError) {
        this.#database.close();
        this.#closed = true;
        throw new AggregateError(
          [error, rollbackError],
          "SQLite rollback failed",
        );
      }
      throw error;
    } finally {
      usable = false;
      this.#transactionActive = false;
    }
  }

  close(): void {
    if (this.#closed) return;
    this.#assertOutsideTransaction();
    this.#database.close();
    this.#closed = true;
  }
}
