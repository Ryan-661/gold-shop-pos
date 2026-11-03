import { createHash } from "node:crypto";
import {
  captureExchangeCommand,
  exchangeLegs,
  exchangeFail,
} from "../../src/core/gold/goldExchange.js";
import {
  saleFields,
  saleId,
  serializeSale,
} from "../../src/core/gold/jewelryCheckout.js";
import {
  instant,
  later,
  sameContent,
} from "../../src/core/gold/shopRateEvidence.js";
import { myanmarRateDate } from "../../src/core/gold/shopRateDay.js";
import { freezeInventory } from "../../src/core/gold/inventoryRegistration.js";
import type {
  PreparedExchange,
  SavedExchange,
} from "../../src/services/goldExchange.js";
import type { SqliteExecutor } from "../storage/sqlite.js";
import type { SaleEvidenceProtection } from "../sales/store.js";
export const exchangeHash = (v: unknown) =>
  createHash("sha256").update(serializeSale(v)).digest("hex");
export function openExchange(
  protection: SaleEvidenceProtection,
  input: unknown,
): unknown {
  if (!(input instanceof Uint8Array) || input.length > 262144)
    return exchangeFail("exchange_storage_unavailable");
  const text = protection.open(input);
  if (Buffer.byteLength(text) > 65536)
    return exchangeFail("exchange_storage_unavailable");
  return JSON.parse(text) as unknown;
}
export function preparedExchange(
  tx: SqliteExecutor,
  protection: SaleEvidenceProtection,
  id: string,
): PreparedExchange {
  const row = tx.get("SELECT * FROM exchange_pending WHERE id=?", [id]),
    identity = tx.get("SELECT * FROM rate_identity WHERE singleton=1");
  if (!row || !identity) return exchangeFail("exchange_conflict");
  const d = saleFields(openExchange(protection, row.evidence), [
      "id",
      "command",
      "actorId",
      "branchId",
      "deviceId",
      "preparedAtUtc",
    ]),
    c = captureExchangeCommand(d.command);
  if (
    d.id !== id ||
    c.retryId !== id ||
    d.actorId !== identity.owner_id ||
    d.branchId !== identity.branch_id ||
    d.deviceId !== identity.device_id ||
    row.actor_id !== d.actorId ||
    row.branch_id !== d.branchId ||
    row.device_id !== d.deviceId ||
    row.at_utc !== d.preparedAtUtc ||
    row.payload_hash !== exchangeHash(c) ||
    c.review.sale.item.branchId !== d.branchId ||
    later(instant(c.review.atUtc), instant(d.preparedAtUtc)) ||
    later(instant(d.preparedAtUtc), instant(identity.clock_highwater)) ||
    myanmarRateDate(c.review.atUtc) !==
      myanmarRateDate(d.preparedAtUtc as string)
  )
    return exchangeFail("exchange_storage_unavailable");
  return freezeInventory({ ...d, command: c } as unknown as PreparedExchange);
}
export function savedExchange(
  tx: SqliteExecutor,
  protection: SaleEvidenceProtection,
  id: string,
): SavedExchange {
  const row = tx.get("SELECT * FROM exchange_records WHERE id=?", [id]);
  if (!row) return exchangeFail("exchange_conflict");
  const d = saleFields(openExchange(protection, row.evidence), [
      "id",
      "prepared",
      "saleId",
      "buybackId",
      "saleReference",
      "buybackReference",
      "atUtc",
    ]),
    p = preparedExchange(tx, protection, id),
    a = tx.get("SELECT * FROM exchange_audit WHERE id=?", [id]),
    r = tx.get("SELECT * FROM exchange_resolutions WHERE id=?", [id]);
  const sale = tx.get("SELECT reference,at_utc FROM jewelry_sales WHERE id=?", [
      saleId(d.saleId),
    ]),
    buy = tx.get("SELECT reference,at_utc FROM buyback_records WHERE id=?", [
      saleId(d.buybackId),
    ]);
  if (
    d.id !== id ||
    d.saleId !== row.sale_id ||
    d.buybackId !== row.buyback_id ||
    d.atUtc !== row.at_utc ||
    !sameContent(d.prepared, p) ||
    !a ||
    a.actor_id !== p.actorId ||
    a.payload_hash !== exchangeHash(p.command) ||
    !r ||
    r.operation !== "committed" ||
    r.actor_id !== p.actorId ||
    r.at_utc !== d.atUtc ||
    !sale ||
    !buy ||
    sale.reference !== d.saleReference ||
    buy.reference !== d.buybackReference ||
    sale.at_utc !== d.atUtc ||
    buy.at_utc !== d.atUtc ||
    later(instant(p.preparedAtUtc), instant(d.atUtc)) ||
    myanmarRateDate(d.atUtc as string) !== myanmarRateDate(p.preparedAtUtc)
  )
    return exchangeFail("exchange_storage_unavailable");
  return freezeInventory({ ...d, prepared: p } as unknown as SavedExchange);
}
/** Only migration-owned linkage can supply an offset to a historical leg validator. */
export function exchangeLegContext(
  tx: SqliteExecutor,
  protection: SaleEvidenceProtection,
  kind: "sale" | "buyback",
  id: string,
) {
  if (
    !tx.get(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='exchange_records'",
    )
  )
    return null;
  const column = kind === "sale" ? "sale_id" : "buyback_id";
  const row = tx.get(`SELECT id FROM exchange_records WHERE ${column}=?`, [id]);
  if (!row) return null;
  const r = savedExchange(tx, protection, saleId(row.id)),
    legs = exchangeLegs(r.prepared.command);
  return {
    record: r,
    binding: legs.binding,
    command: kind === "sale" ? legs.sale : legs.buyback,
  };
}
