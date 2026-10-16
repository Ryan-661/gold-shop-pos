import assert from "node:assert/strict";
import { SqliteConnection } from "../../electron/storage/sqlite";

/** TEXT compatibility only; no tables, migrations, persistence or application adapter. */
export function checkSqliteTextCompatibility(
  serializedEvidence: readonly string[],
): string {
  assert(serializedEvidence.length > 0);
  const connection = new SqliteConnection(":memory:");
  try {
    const version = connection.get(
      "SELECT sqlite_version() AS version",
    )?.version;
    assert.equal(typeof version, "string");
    assert.equal(connection.get("PRAGMA foreign_keys")?.foreign_keys, 1n);
    for (const text of [
      ...serializedEvidence,
      "မြန်မာ ရွှေဆိုင် စမ်းသပ်ချက်",
      "900719925474099312345/7",
      "123456789012345678901234567890123456789/128",
    ]) {
      const row = connection.get("SELECT CAST(? AS TEXT) AS value", [text]);
      assert.equal(typeof row?.value, "string");
      assert.equal(row?.value, text);
    }
    assert.deepEqual(connection.all("SELECT name FROM sqlite_schema"), []);
    return version as string;
  } finally {
    connection.close();
  }
}
