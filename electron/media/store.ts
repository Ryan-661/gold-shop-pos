import { createHash, randomUUID } from "node:crypto";
import { freezeInventory } from "../../src/core/gold/inventoryRegistration.js";
import { instant } from "../../src/core/gold/shopRateEvidence.js";
import {
  captureMediaAttachInput,
  captureMediaTarget,
  isValidImageMagic,
  MEDIA_MAX_BYTES,
  MEDIA_MAX_TOTAL_BYTES,
  MediaAttachmentError,
  type MediaTargetKind,
  type MediaType,
  type SavedMediaAttachment,
} from "../../src/core/mediaAttachment.js";
import { AuthorizationDeniedError } from "../../src/services/trustedAuthorization.js";
import { LocalOwnerFailure, type LocalOwnerAuthority } from "../localOwner.js";
import type { SaleEvidenceProtection } from "../sales/store.js";
import type { SqliteConnection, SqliteExecutor } from "../storage/sqlite.js";

interface StoredMediaEnvelope {
  readonly operation: "attach" | "remove";
  readonly targetKind: MediaTargetKind;
  readonly targetId: string;
  readonly revision: number;
  readonly mediaType: MediaType | null;
  readonly width: number;
  readonly height: number;
  readonly byteSize: number;
  readonly contentHash: string | null;
  readonly dataBase64: string | null;
}

function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export class MediaStore {
  constructor(
    readonly db: SqliteConnection,
    readonly owner: LocalOwnerAuthority,
    readonly protection: SaleEvidenceProtection,
  ) {}

  #hasTable(tx: SqliteExecutor): boolean {
    return Boolean(
      tx.get(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='media_attachments'",
      ),
    );
  }

  #seal(envelope: StoredMediaEnvelope): Uint8Array {
    const raw = JSON.stringify(envelope);
    const sealed = this.protection.seal(raw);
    if (sealed.length > 131072)
      throw new MediaAttachmentError("media_too_large");
    return sealed;
  }

  #open(value: unknown): StoredMediaEnvelope {
    if (!(value instanceof Uint8Array) || value.length > 131072)
      throw new MediaAttachmentError("media_storage_unavailable");
    const raw = this.protection.open(value);
    const parsed = JSON.parse(raw) as StoredMediaEnvelope;
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      (parsed.operation !== "attach" && parsed.operation !== "remove")
    ) {
      throw new MediaAttachmentError("media_storage_unavailable");
    }
    return parsed;
  }

  #assertTargetExists(
    tx: SqliteExecutor,
    targetKind: MediaTargetKind,
    targetId: string,
  ) {
    const table =
      targetKind === "inventory" ? "inventory_items" : "pawn_contracts";
    const row = tx.get(`SELECT id FROM ${table} WHERE id=?`, [targetId]);
    if (!row) throw new MediaAttachmentError("media_target_not_found");
  }

  #decodeRow(row: Record<string, unknown>): SavedMediaAttachment | null {
    if (
      typeof row.id !== "string" ||
      (row.target_kind !== "inventory" && row.target_kind !== "pawn") ||
      typeof row.target_id !== "string" ||
      typeof row.revision !== "bigint" ||
      (row.operation !== "attach" && row.operation !== "remove") ||
      typeof row.byte_size !== "bigint" ||
      typeof row.at_utc !== "string" ||
      typeof row.actor_id !== "string" ||
      typeof row.device_id !== "string" ||
      typeof row.branch_id !== "string"
    ) {
      throw new MediaAttachmentError("media_storage_unavailable");
    }
    instant(row.at_utc);
    const envelope = this.#open(row.evidence);
    if (
      envelope.operation !== row.operation ||
      envelope.targetKind !== row.target_kind ||
      envelope.targetId !== row.target_id ||
      BigInt(envelope.revision) !== row.revision
    ) {
      throw new MediaAttachmentError("media_storage_unavailable");
    }
    if (row.operation === "remove") {
      if (
        row.content_hash !== null ||
        row.media_type !== null ||
        row.byte_size !== 0n ||
        envelope.dataBase64 !== null
      ) {
        throw new MediaAttachmentError("media_storage_unavailable");
      }
      return null;
    }
    if (
      (row.media_type !== "image/jpeg" && row.media_type !== "image/webp") ||
      typeof row.content_hash !== "string" ||
      typeof envelope.dataBase64 !== "string" ||
      envelope.mediaType !== row.media_type ||
      envelope.contentHash !== row.content_hash
    ) {
      throw new MediaAttachmentError("media_storage_unavailable");
    }
    const bytes = Buffer.from(envelope.dataBase64, "base64");
    if (
      bytes.length === 0 ||
      bytes.length > MEDIA_MAX_BYTES ||
      BigInt(bytes.length) !== row.byte_size ||
      !isValidImageMagic(bytes, row.media_type) ||
      sha256Hex(bytes) !== row.content_hash
    ) {
      throw new MediaAttachmentError("media_storage_unavailable");
    }
    return freezeInventory({
      id: row.id,
      targetKind: row.target_kind,
      targetId: row.target_id,
      revision: Number(row.revision),
      photo: {
        id: row.id,
        storageKey: `sqlite:media_attachments:${row.id}`,
        mediaType: row.media_type,
        byteSize: bytes.length,
        contentHash: row.content_hash,
      },
      width: envelope.width,
      height: envelope.height,
      byteSize: bytes.length,
      dataUrl: `data:${row.media_type};base64,${envelope.dataBase64}`,
      atUtc: row.at_utc,
    });
  }

  read(
    targetKind: MediaTargetKind,
    targetId: string,
    tx: SqliteExecutor = this.db,
  ): SavedMediaAttachment | null {
    const target = captureMediaTarget({ targetKind, targetId });
    if (!this.#hasTable(tx)) return null;
    const row = tx.get(
      "SELECT * FROM media_attachments WHERE target_kind=? AND target_id=? ORDER BY revision DESC LIMIT 1",
      [target.targetKind, target.targetId],
    );
    if (!row) return null;
    return this.#decodeRow(row);
  }

  async attach(
    input: unknown,
    credential: string,
  ): Promise<SavedMediaAttachment> {
    const data = captureMediaAttachInput(input);
    const bytes = Buffer.from(data.dataBase64, "base64");
    if (bytes.length === 0)
      throw new MediaAttachmentError("invalid_media_input");
    if (bytes.length > MEDIA_MAX_BYTES)
      throw new MediaAttachmentError("media_too_large");
    if (!isValidImageMagic(bytes, data.mediaType))
      throw new MediaAttachmentError("invalid_media_input");
    const contentHash = sha256Hex(bytes);

    try {
      return await this.owner.run<SavedMediaAttachment>(
        "write_media",
        credential,
        (tx, actor, at) => {
          if (!this.#hasTable(tx))
            throw new MediaAttachmentError("media_storage_unavailable");
          this.#assertTargetExists(tx, data.targetKind, data.targetId);
          const totalRow = tx.get(
            "SELECT coalesce(sum(byte_size), 0) AS total FROM media_attachments",
          );
          const existingTotal =
            typeof totalRow?.total === "bigint" ? Number(totalRow.total) : 0;
          if (existingTotal + bytes.length > MEDIA_MAX_TOTAL_BYTES)
            throw new MediaAttachmentError("media_quota_exceeded");
          const latest = tx.get(
            "SELECT revision FROM media_attachments WHERE target_kind=? AND target_id=? ORDER BY revision DESC LIMIT 1",
            [data.targetKind, data.targetId],
          );
          const nextRevision =
            latest && typeof latest.revision === "bigint"
              ? Number(latest.revision) + 1
              : 1;
          if (nextRevision > 100)
            throw new MediaAttachmentError("media_quota_exceeded");
          const id = randomUUID();
          const envelope: StoredMediaEnvelope = {
            operation: "attach",
            targetKind: data.targetKind,
            targetId: data.targetId,
            revision: nextRevision,
            mediaType: data.mediaType,
            width: data.width,
            height: data.height,
            byteSize: bytes.length,
            contentHash,
            dataBase64: data.dataBase64,
          };
          tx.run(
            "INSERT INTO media_attachments VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
            [
              id,
              data.targetKind,
              data.targetId,
              BigInt(nextRevision),
              "attach",
              contentHash,
              data.mediaType,
              BigInt(bytes.length),
              at,
              actor.staffId,
              actor.deviceId,
              actor.branchId,
              this.#seal(envelope),
            ],
          );
          const saved = this.read(data.targetKind, data.targetId, tx);
          if (!saved)
            throw new MediaAttachmentError("media_storage_unavailable");
          return saved;
        },
        () => true,
      );
    } catch (error) {
      if (
        error instanceof MediaAttachmentError ||
        error instanceof AuthorizationDeniedError
      )
        throw error;
      if (error instanceof LocalOwnerFailure)
        throw new MediaAttachmentError("authorization_denied");
      throw new MediaAttachmentError("media_storage_unavailable");
    }
  }

  async remove(
    targetKind: MediaTargetKind,
    targetId: string,
    credential: string,
  ): Promise<boolean> {
    const target = captureMediaTarget({ targetKind, targetId });
    try {
      return await this.owner.run<boolean>(
        "write_media",
        credential,
        (tx, actor, at) => {
          if (!this.#hasTable(tx))
            throw new MediaAttachmentError("media_storage_unavailable");
          const latest = tx.get(
            "SELECT revision, operation FROM media_attachments WHERE target_kind=? AND target_id=? ORDER BY revision DESC LIMIT 1",
            [target.targetKind, target.targetId],
          );
          if (!latest || latest.operation === "remove") return true;
          const nextRevision = Number(latest.revision as bigint) + 1;
          if (nextRevision > 100)
            throw new MediaAttachmentError("media_quota_exceeded");
          const envelope: StoredMediaEnvelope = {
            operation: "remove",
            targetKind: target.targetKind,
            targetId: target.targetId,
            revision: nextRevision,
            mediaType: null,
            width: 0,
            height: 0,
            byteSize: 0,
            contentHash: null,
            dataBase64: null,
          };
          tx.run(
            "INSERT INTO media_attachments VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
            [
              randomUUID(),
              target.targetKind,
              target.targetId,
              BigInt(nextRevision),
              "remove",
              null,
              null,
              0n,
              at,
              actor.staffId,
              actor.deviceId,
              actor.branchId,
              this.#seal(envelope),
            ],
          );
          return true;
        },
        () => true,
      );
    } catch (error) {
      if (
        error instanceof MediaAttachmentError ||
        error instanceof AuthorizationDeniedError
      )
        throw error;
      if (error instanceof LocalOwnerFailure)
        throw new MediaAttachmentError("authorization_denied");
      throw new MediaAttachmentError("media_storage_unavailable");
    }
  }

  verifyRecovery(tx: SqliteExecutor = this.db): number {
    if (!this.#hasTable(tx)) return 0;
    const rows = tx.all(
      "SELECT * FROM media_attachments ORDER BY target_kind, target_id, revision",
    );
    if (rows.length > 50000)
      throw new MediaAttachmentError("media_storage_unavailable");
    let totalBytes = 0;
    for (const row of rows) {
      this.#decodeRow(row);
      totalBytes += Number(row.byte_size as bigint);
      if (totalBytes > MEDIA_MAX_TOTAL_BYTES)
        throw new MediaAttachmentError("media_storage_unavailable");
    }
    return rows.length;
  }
}
