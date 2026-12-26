import { randomUUID } from "node:crypto";
import { freezeInventory } from "../../src/core/gold/inventoryRegistration.js";
import { instant } from "../../src/core/gold/shopRateEvidence.js";
import {
  captureShopProfile,
  ShopProfileError,
  type SavedShopProfile,
} from "../../src/core/shopProfile.js";
import { AuthorizationDeniedError } from "../../src/services/trustedAuthorization.js";
import { LocalOwnerFailure, type LocalOwnerAuthority } from "../localOwner.js";
import type { SqliteConnection, SqliteExecutor } from "../storage/sqlite.js";

function parseJson(value: unknown): unknown {
  if (typeof value !== "string" || Buffer.byteLength(value) > 8192)
    throw new ShopProfileError("shop_profile_storage_unavailable");
  return JSON.parse(value) as unknown;
}

export class ShopProfileStore {
  constructor(
    readonly connection: SqliteConnection,
    readonly owner: LocalOwnerAuthority,
  ) {}

  #hasTable(tx: SqliteExecutor): boolean {
    return Boolean(
      tx.get(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='shop_profile'",
      ),
    );
  }

  #rowToSaved(row: Record<string, unknown>): SavedShopProfile {
    if (
      row.singleton !== 1n ||
      typeof row.revision !== "bigint" ||
      row.revision < 1n ||
      row.revision > 100000n ||
      typeof row.updated_at !== "string" ||
      typeof row.actor_id !== "string" ||
      typeof row.device_id !== "string" ||
      typeof row.branch_id !== "string"
    ) {
      throw new ShopProfileError("shop_profile_storage_unavailable");
    }
    instant(row.updated_at);
    const draft = captureShopProfile(parseJson(row.evidence));
    return freezeInventory({
      ...draft,
      revision: Number(row.revision),
      updatedAtUtc: row.updated_at,
      branchId: row.branch_id,
    });
  }

  read(tx: SqliteExecutor = this.connection): SavedShopProfile | null {
    if (!this.#hasTable(tx)) return null;
    const row = tx.get("SELECT * FROM shop_profile WHERE singleton=1");
    if (!row) return null;
    return this.#rowToSaved(row);
  }

  async save(input: unknown, credential: string): Promise<SavedShopProfile> {
    const draft = captureShopProfile(input);
    const evidence = JSON.stringify(draft);
    if (Buffer.byteLength(evidence) > 8192)
      throw new ShopProfileError("invalid_shop_profile");
    try {
      return await this.owner.run<SavedShopProfile>(
        "write_shop_profile",
        credential,
        (tx, actor, at) => {
          if (!this.#hasTable(tx))
            throw new ShopProfileError("shop_profile_storage_unavailable");
          instant(at);
          const existing = tx.get(
            "SELECT revision FROM shop_profile WHERE singleton=1",
          );
          const nextRevision =
            existing && typeof existing.revision === "bigint"
              ? existing.revision + 1n
              : 1n;
          if (nextRevision > 100000n)
            throw new ShopProfileError("shop_profile_storage_unavailable");
          tx.run(
            "INSERT INTO shop_profile(singleton,revision,actor_id,device_id,branch_id,updated_at,evidence) VALUES(1,?,?,?,?,?,?) ON CONFLICT(singleton) DO UPDATE SET revision=excluded.revision, actor_id=excluded.actor_id, device_id=excluded.device_id, branch_id=excluded.branch_id, updated_at=excluded.updated_at, evidence=excluded.evidence",
            [
              nextRevision,
              actor.staffId,
              actor.deviceId,
              actor.branchId,
              at,
              evidence,
            ],
          );
          tx.run(
            "INSERT INTO shop_profile_audit(id,revision,actor_id,device_id,branch_id,at_utc,evidence) VALUES(?,?,?,?,?,?,?)",
            [
              randomUUID(),
              nextRevision,
              actor.staffId,
              actor.deviceId,
              actor.branchId,
              at,
              evidence,
            ],
          );
          return freezeInventory({
            ...draft,
            revision: Number(nextRevision),
            updatedAtUtc: at,
            branchId: actor.branchId,
          });
        },
        () => true,
      );
    } catch (error) {
      if (
        error instanceof ShopProfileError ||
        error instanceof AuthorizationDeniedError
      )
        throw error;
      if (error instanceof LocalOwnerFailure)
        throw new ShopProfileError("authorization_denied");
      throw new ShopProfileError("shop_profile_storage_unavailable");
    }
  }

  verifyRecovery(tx: SqliteExecutor = this.connection): number {
    if (!this.#hasTable(tx)) return 0;
    const rows = tx.all("SELECT * FROM shop_profile");
    if (rows.length > 1)
      throw new ShopProfileError("shop_profile_storage_unavailable");
    const saved = rows.length === 1 ? this.#rowToSaved(rows[0]!) : null;
    const audits = tx.all("SELECT * FROM shop_profile_audit ORDER BY revision");
    if (audits.length > 100000)
      throw new ShopProfileError("shop_profile_storage_unavailable");
    if (saved && audits.length !== saved.revision)
      throw new ShopProfileError("shop_profile_storage_unavailable");
    if (!saved && audits.length !== 0)
      throw new ShopProfileError("shop_profile_storage_unavailable");
    for (let i = 0; i < audits.length; i++) {
      const audit = audits[i]!;
      if (
        typeof audit.id !== "string" ||
        audit.revision !== BigInt(i + 1) ||
        typeof audit.at_utc !== "string" ||
        typeof audit.actor_id !== "string" ||
        typeof audit.device_id !== "string" ||
        typeof audit.branch_id !== "string"
      ) {
        throw new ShopProfileError("shop_profile_storage_unavailable");
      }
      instant(audit.at_utc);
      captureShopProfile(parseJson(audit.evidence));
    }
    return rows.length;
  }
}
