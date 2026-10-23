import { createHash } from "node:crypto";
import {
  captureCorrectionCommand,
  correctionFail,
  planOwnerCorrection,
  type CorrectionContext,
  type CorrectionKind,
  type CorrectionRecord,
} from "../../src/core/operations/ownerCorrections.js";
import { bookId } from "../../src/core/operations/dailyBooks.js";
import { freezeInventory } from "../../src/core/gold/inventoryRegistration.js";
import { instant, later } from "../../src/core/gold/shopRateEvidence.js";
import type { SqliteExecutor } from "../storage/sqlite.js";
import type { SaleEvidenceProtection } from "../sales/store.js";
import { canonicalEvidence } from "../../src/core/operations/canonicalEvidence.js";
export const correctionJson = (v: unknown) => {
  const s = JSON.stringify(v);
  if (typeof s !== "string" || Buffer.byteLength(s) > 524288)
    return correctionFail("correction_storage_unavailable");
  return s;
};
export const correctionDigest = (v: unknown) =>
  createHash("sha256").update(canonicalEvidence(v)).digest("hex");
export const correctionSame = (a: unknown, b: unknown) =>
  canonicalEvidence(a) === canonicalEvidence(b);
/** Top-level shape of already bounded, freshly parsed protected JSON; source arrays stay exact. */
export function correctionFields(
  value: unknown,
  names: readonly string[],
): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return correctionFail("correction_storage_unavailable");
  const d = Object.getOwnPropertyDescriptors(value);
  if (
    Reflect.ownKeys(d).length !== names.length ||
    names.some((k) => !Object.hasOwn(d, k) || !Object.hasOwn(d[k]!, "value"))
  )
    return correctionFail("correction_storage_unavailable");
  return Object.fromEntries(names.map((k) => [k, d[k]!.value]));
}
export function correctionOpen(
  value: unknown,
  protection: SaleEvidenceProtection,
): unknown {
  if (!(value instanceof Uint8Array) || value.byteLength > 524288)
    return correctionFail("correction_storage_unavailable");
  const s = protection.open(value);
  if (Buffer.byteLength(s) > 524288)
    return correctionFail("correction_storage_unavailable");
  return JSON.parse(s) as unknown;
}
export function hasCorrections(tx: SqliteExecutor): boolean {
  return !!tx.get(
    "SELECT name FROM sqlite_master WHERE type='table' AND name='correction_records'",
  );
}
/** Infrastructure binding only; caller additionally verifies each original source/state with its own validator. */
export function correctionRecords(
  tx: SqliteExecutor,
  protection: SaleEvidenceProtection,
  kind: CorrectionKind,
  targetId: string,
): readonly CorrectionRecord[] {
  if (!hasCorrections(tx)) return [];
  const rows = tx.all(
    "SELECT * FROM correction_records WHERE kind=? AND target_id=? ORDER BY revision",
    [kind, targetId],
  );
  if (rows.length > 10000)
    return correctionFail("correction_storage_unavailable");
  const identity = tx.get("SELECT * FROM rate_identity WHERE singleton=1");
  return freezeInventory(
    rows.map((row) => {
      const r = correctionFields(correctionOpen(row.evidence, protection), [
        "id",
        "command",
        "context",
        "plan",
        "actorId",
        "branchId",
        "deviceId",
        "atUtc",
      ]) as unknown as CorrectionRecord;
      const command = captureCorrectionCommand(r.command),
        pending = tx.get("SELECT * FROM correction_pending WHERE id=?", [
          command.retryId,
        ]),
        audit = tx.get("SELECT * FROM correction_audit WHERE id=?", [row.id!]),
        resolution = tx.get("SELECT * FROM correction_resolutions WHERE id=?", [
          command.retryId,
        ]);
      if (
        !identity ||
        !pending ||
        !audit ||
        !resolution ||
        r.id !== bookId(row.id) ||
        command.kind !== kind ||
        command.targetId !== targetId ||
        row.retry_id !== command.retryId ||
        row.revision !== BigInt(r.plan.revision) ||
        r.atUtc !== row.at_utc ||
        r.actorId !== identity.owner_id ||
        r.branchId !== identity.branch_id ||
        r.deviceId !== identity.device_id ||
        row.actor_id !== r.actorId ||
        row.branch_id !== r.branchId ||
        row.device_id !== r.deviceId ||
        pending.actor_id !== r.actorId ||
        pending.branch_id !== r.branchId ||
        pending.device_id !== r.deviceId ||
        pending.payload_hash !== correctionDigest(command) ||
        audit.retry_id !== command.retryId ||
        audit.payload_hash !== pending.payload_hash ||
        resolution.operation !== "committed" ||
        resolution.record_id !== r.id ||
        resolution.actor_id !== r.actorId ||
        resolution.at_utc !== r.atUtc ||
        later(instant(pending.at_utc), instant(r.atUtc)) ||
        later(instant(r.atUtc), instant(identity.clock_highwater))
      )
        return correctionFail("correction_storage_unavailable");
      const p = correctionFields(correctionOpen(pending.evidence, protection), [
        "id",
        "command",
        "context",
        "plan",
      ]);
      if (
        !correctionSame(p, {
          id: command.retryId,
          command,
          context: r.context,
          plan: r.plan,
        }) ||
        command.expectedBasis !== correctionDigest(r.context) ||
        !correctionSame(
          r.plan,
          planOwnerCorrection(r.context, command, r.atUtc),
        )
      )
        return correctionFail("correction_storage_unavailable");
      const stock = tx.get("SELECT * FROM correction_stock WHERE record_id=?", [
        r.id,
      ]);
      if (
        r.plan.stockRestored
          ? !stock ||
            r.context.kind !== "sale" ||
            stock.sale_id !== targetId ||
            stock.item_id !== r.context.sale.command.review.item.id
          : !!stock
      )
        return correctionFail("correction_storage_unavailable");
      return freezeInventory({ ...r, command });
    }),
  );
}
export function verifyCorrectionContext(
  record: CorrectionRecord,
  context: CorrectionContext,
) {
  if (
    !correctionSame(record.context, context) ||
    record.command.expectedBasis !== correctionDigest(context) ||
    !correctionSame(
      record.plan,
      planOwnerCorrection(context, record.command, record.atUtc),
    )
  )
    return correctionFail("correction_storage_unavailable");
}
