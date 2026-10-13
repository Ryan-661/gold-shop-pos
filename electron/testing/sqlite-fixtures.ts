import type { SqliteMigration } from "../storage/migrations.js";

/** Synthetic test-only schema. Never import this from application startup. */
export const SQLITE_FIXTURE_MIGRATIONS: readonly SqliteMigration[] = [
  {
    version: 1,
    identity: "synthetic-parent-child-v1",
    sql: `CREATE TABLE fixture_parents (
      id INTEGER PRIMARY KEY,
      label TEXT NOT NULL UNIQUE
    ) STRICT;
    CREATE TABLE fixture_children (
      id INTEGER PRIMARY KEY,
      parent_id INTEGER NOT NULL REFERENCES fixture_parents(id),
      fraction TEXT NOT NULL
    ) STRICT;`,
  },
  {
    version: 2,
    identity: "synthetic-notes-v2",
    sql: "CREATE TABLE fixture_notes (id INTEGER PRIMARY KEY, note TEXT NOT NULL) STRICT;",
  },
];

export const BURMESE_FIXTURE = "မြန်မာရွှေဆိုင် — စမ်းသပ်ချက်";
export const FRACTION_FIXTURE = "123456789012345678901234567890123456789/128";
