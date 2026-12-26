import { existsSync, lstatSync, realpathSync } from "node:fs";
import path from "node:path";
import { SqliteConnection } from "../storage/sqlite.js";
import { verifyMigrationHistory } from "../storage/migrations.js";
import { APP_MIGRATIONS } from "../appMigrations.js";
import { saleFields } from "../../src/core/gold/jewelryCheckout.js";
import {
  OwnerSetupFailure,
  validateEnrollmentPassphrase,
} from "../rates/ownerSetupProtocol.js";
import type {
  SetupCode,
  SetupInfo,
  SetupResult,
} from "../../src/services/ownerSetup.js";

/** Read-only readiness, before provisioning/migrations; never repairs a profile. */
export function inspectSetupProfile(profile: string): SetupCode {
  let db: SqliteConnection | undefined;
  try {
    if (!path.isAbsolute(profile)) return "setup_storage_unavailable";
    if (!existsSync(profile)) return "ready";
    const dir = lstatSync(profile);
    if (
      !dir.isDirectory() ||
      dir.isSymbolicLink() ||
      path.resolve(realpathSync(profile)).toLowerCase() !==
        path.resolve(profile).toLowerCase()
    )
      return "setup_storage_unavailable";
    const file = path.join(profile, "rates-v1.sqlite"),
      marker = path.join(profile, "owner-enrolled-v1");
    if (
      existsSync(marker) &&
      (!lstatSync(marker).isFile() || lstatSync(marker).isSymbolicLink())
    )
      return "setup_storage_unavailable";
    if (!existsSync(file))
      return existsSync(marker) ? "setup_storage_unavailable" : "ready";
    const info = lstatSync(file);
    if (!info.isFile() || info.isSymbolicLink())
      return "setup_storage_unavailable";
    db = new SqliteConnection(file, { readOnly: true });
    const head = verifyMigrationHistory(db, APP_MIGRATIONS);
    const owner =
      head > 0 &&
      !!db.get("SELECT owner_id FROM rate_identity WHERE singleton=1");
    if (owner !== existsSync(marker)) return "setup_storage_unavailable";
    if (!owner) {
      const tables = db.all(
        "SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%'",
      );
      const known = new Set([
        "_pos_migrations",
        ...APP_MIGRATIONS.slice(0, head).flatMap((m) =>
          [...m.sql.matchAll(/CREATE TABLE ([a-z_][a-z0-9_]*)/g)].map(
            (x) => x[1]!,
          ),
        ),
      ]);
      if (head === 0 && tables.length) return "setup_storage_unavailable";
      for (const table of tables) {
        const name = table.name;
        if (
          typeof name !== "string" ||
          !known.has(name) ||
          !/^[a-z_][a-z0-9_]*$/.test(name)
        )
          return "setup_storage_unavailable";
        if (name === "_pos_migrations") continue;
        const count = db.get(`SELECT count(*) AS n FROM ${name}`)!.n;
        const singletons = [
          "jewelry_sale_sequence",
          "pawn_sequence",
          "buyback_sequence",
          "inventory_tag_sequence",
          "expense_sequence",
          "posting_control",
          "recovery_control",
        ];
        if (!singletons.includes(name)) {
          if (count !== 0n) return "setup_storage_unavailable";
          continue;
        }
        if (count !== 1n) return "setup_storage_unavailable";
        const rows = db.all(`SELECT * FROM ${name}`);
        if (
          [
            "jewelry_sale_sequence",
            "pawn_sequence",
            "buyback_sequence",
            "inventory_tag_sequence",
            "expense_sequence",
          ].includes(name)
        ) {
          if (rows.length !== 1 || rows[0]!.next_counter !== "1")
            return "setup_storage_unavailable";
        } else if (name === "posting_control") {
          if (typeof rows[0]?.evidence !== "string")
            return "setup_storage_unavailable";
          const p = JSON.parse(rows[0].evidence) as Record<string, unknown>;
          if (
            rows.length !== 1 ||
            p.purpose !== "unclassified" ||
            p.state !== "disabled" ||
            p.revision !== "0" ||
            p.lastEventId !== null
          )
            return "setup_storage_unavailable";
        } else if (name === "recovery_control") {
          if (
            rows.length !== 1 ||
            rows[0]!.locked !== 0n ||
            rows[0]!.archive_id !== null ||
            rows[0]!.restored_at !== null
          )
            return "setup_storage_unavailable";
        } else if (rows.length) return "setup_storage_unavailable";
      }
    }
    return owner ? "setup_already_enrolled" : "ready";
  } catch {
    return "setup_storage_unavailable";
  } finally {
    db?.close();
  }
}

/** Only the dedicated setup main process constructs this with its fixed selected profile. */
export class PackagedOwnerSetup {
  #busy = false;
  constructor(
    readonly target: Readonly<Omit<SetupInfo, "code">>,
    readonly enrollOwner: (
      profile: string,
      credential: string,
    ) => Promise<void>,
    readonly currentProfile: () => string,
    readonly inspect: (profile: string) => SetupCode = inspectSetupProfile,
  ) {}
  get busy() {
    return this.#busy;
  }
  info(): SetupInfo {
    const code =
      this.currentProfile() === this.target.profile
        ? this.inspect(this.target.profile)
        : "setup_storage_unavailable";
    return Object.freeze({ ...this.target, code });
  }
  async enroll(input: unknown): Promise<SetupResult> {
    if (this.#busy) return { code: "setup_busy" };
    try {
      const d = saleFields(input, [
        "profile",
        "passphrase",
        "repeat",
        "reviewed",
      ]);
      if (
        d.profile !== this.target.profile ||
        d.reviewed !== true ||
        typeof d.repeat !== "string"
      )
        return { code: "setup_input_invalid" };
      const secret = validateEnrollmentPassphrase(d.passphrase);
      if (secret !== d.repeat) return { code: "setup_mismatch" };
      const status = this.info().code;
      if (status !== "ready") return { code: status };
      this.#busy = true;
      await this.enrollOwner(this.target.profile, secret);
      return { code: "setup_success" };
    } catch (e) {
      if (e instanceof OwnerSetupFailure) return { code: e.code as SetupCode };
      return { code: "setup_enrollment_failed" };
    } finally {
      this.#busy = false;
    }
  }
}
