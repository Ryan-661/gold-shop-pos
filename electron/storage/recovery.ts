import { lstat, realpath, open } from "node:fs/promises";
import { captureMigrationCatalog, type SqliteMigration } from "./migrations.js";
import { requireAbsent } from "./recoveryArtifact.js";
import { SqliteConnection, type SqliteRecoveryResult } from "./sqlite.js";

/**
 * Completed standalone artifacts only, in a trusted quiescent directory.
 * Never apply migrations or open a writable connection to the supplied backup.
 * This is consistency infrastructure, not restore authority or authentication.
 */
export async function restoreSqliteBackup(
  backupPath: string,
  destination: string,
  migrations: readonly SqliteMigration[],
): Promise<SqliteRecoveryResult> {
  const catalog = captureMigrationCatalog(migrations);
  const information = await lstat(backupPath);
  if (!information.isFile() || information.nlink !== 1) {
    throw new Error(
      "Restore requires a separate regular unlinked backup artifact",
    );
  }
  const source = await realpath(backupPath);
  for (const suffix of ["-wal", "-shm", "-journal"])
    await requireAbsent(source + suffix);
  const file = await open(source, "r");
  try {
    const header = Buffer.alloc(100);
    const { bytesRead } = await file.read(header, 0, header.length, 0);
    if (
      bytesRead !== 100 ||
      header.subarray(0, 16).toString("ascii") !== "SQLite format 3\0" ||
      header[18] !== 1 ||
      header[19] !== 1
    ) {
      throw new Error("Restore requires a standalone non-WAL SQLite backup");
    }
  } finally {
    await file.close();
  }
  const connection = new SqliteConnection(source, { readOnly: true });
  try {
    return await connection.backupTo(destination, catalog);
  } finally {
    connection.close();
  }
}
