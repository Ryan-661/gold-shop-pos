import { app } from "electron";
import path from "node:path";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { SqliteConnection } from "../storage/sqlite.js";
import { GoldRateStore, RateError } from "./store.js";

export function rateProfilePath(development: boolean): string {
  return path.join(
    app.getPath("appData"),
    development ? "gold-shop-pos-dev-v1" : "gold-shop-pos-v1",
  );
}
export function openRateRuntime(profile: string) {
  mkdirSync(profile, { recursive: true, mode: 0o700 });
  const databasePath = path.join(profile, "rates-v1.sqlite");
  const enrollmentPath = path.join(profile, "owner-enrolled-v1");
  if (existsSync(enrollmentPath) && !existsSync(databasePath))
    throw new RateError("rate_storage_unavailable");
  const connection = new SqliteConnection(databasePath);
  try {
    const store = new GoldRateStore(connection);
    if (store.read().enrolled && !existsSync(enrollmentPath))
      throw new RateError("rate_storage_unavailable");
    return { store, connection, enrollmentPath };
  } catch (error) {
    connection.close();
    throw error;
  }
}

/** Supervised setup entry only. The renderer cannot choose a profile or enroll. */
export async function enrollRateOwner(
  profile: string,
  passphrase: string,
): Promise<void> {
  const runtime = openRateRuntime(profile);
  try {
    await runtime.store.enrollOwner(passphrase);
    writeFileSync(runtime.enrollmentPath, "local-owner-enrolled-v1\n", {
      flag: "wx",
      mode: 0o600,
    });
  } finally {
    runtime.connection.close();
  }
}
