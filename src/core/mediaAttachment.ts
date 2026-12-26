import type { PhotoReference } from "./media";
import {
  freezeInventory,
  inventoryData,
  inventoryFields,
} from "./gold/inventoryRegistration";

export type MediaTargetKind = "inventory" | "pawn";
export type MediaType = "image/jpeg" | "image/webp";

export const MEDIA_MAX_BYTES = 65_536; // 64 KB hard ceiling per attachment
export const MEDIA_RECOMMENDED_BYTES = 49_152; // 48 KB target for renderer compression
export const MEDIA_MAX_TOTAL_BYTES = 24 * 1024 * 1024; // 24 MiB cap inside 64 MiB backup archive
export const MEDIA_MAX_BASE64_CHARS = 90_000; // safely below OwnerSessions 180K IPC string limit

export type MediaErrorCode =
  | "invalid_media_input"
  | "media_too_large"
  | "media_quota_exceeded"
  | "media_target_not_found"
  | "authorization_denied"
  | "media_storage_unavailable";

export class MediaAttachmentError extends Error {
  constructor(readonly code: MediaErrorCode = "invalid_media_input") {
    super(code);
  }
}

export interface MediaAttachInput {
  readonly targetKind: MediaTargetKind;
  readonly targetId: string;
  readonly mediaType: MediaType;
  readonly dataBase64: string;
  readonly width: number;
  readonly height: number;
}

export interface SavedMediaAttachment {
  readonly id: string;
  readonly targetKind: MediaTargetKind;
  readonly targetId: string;
  readonly revision: number;
  readonly photo: PhotoReference;
  readonly width: number;
  readonly height: number;
  readonly byteSize: number;
  readonly dataUrl: string;
  readonly atUtc: string;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

export function isValidImageMagic(
  bytes: Uint8Array,
  mediaType: MediaType,
): boolean {
  if (mediaType === "image/jpeg") {
    return (
      bytes.length >= 3 &&
      bytes[0] === 0xff &&
      bytes[1] === 0xd8 &&
      bytes[2] === 0xff
    );
  }
  // WebP: "RIFF" <4 bytes> "WEBP"
  return (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  );
}

export function captureMediaTarget(input: unknown): {
  readonly targetKind: MediaTargetKind;
  readonly targetId: string;
} {
  let raw: Record<string, unknown>;
  try {
    raw = inventoryFields(inventoryData(input), ["targetKind", "targetId"]);
  } catch {
    throw new MediaAttachmentError();
  }
  if (raw.targetKind !== "inventory" && raw.targetKind !== "pawn")
    throw new MediaAttachmentError();
  if (typeof raw.targetId !== "string" || !UUID_RE.test(raw.targetId))
    throw new MediaAttachmentError();
  return freezeInventory({
    targetKind: raw.targetKind,
    targetId: raw.targetId.toLowerCase(),
  });
}

export function captureMediaAttachInput(input: unknown): MediaAttachInput {
  let raw: Record<string, unknown>;
  try {
    raw = inventoryFields(inventoryData(input), [
      "targetKind",
      "targetId",
      "mediaType",
      "dataBase64",
      "width",
      "height",
    ]);
  } catch {
    throw new MediaAttachmentError();
  }
  if (raw.targetKind !== "inventory" && raw.targetKind !== "pawn")
    throw new MediaAttachmentError();
  if (typeof raw.targetId !== "string" || !UUID_RE.test(raw.targetId))
    throw new MediaAttachmentError();
  if (raw.mediaType !== "image/jpeg" && raw.mediaType !== "image/webp")
    throw new MediaAttachmentError();
  if (
    typeof raw.dataBase64 !== "string" ||
    raw.dataBase64.length === 0 ||
    raw.dataBase64.length > MEDIA_MAX_BASE64_CHARS ||
    !BASE64_RE.test(raw.dataBase64)
  ) {
    throw new MediaAttachmentError(
      typeof raw.dataBase64 === "string" &&
        raw.dataBase64.length > MEDIA_MAX_BASE64_CHARS
        ? "media_too_large"
        : "invalid_media_input",
    );
  }
  if (
    typeof raw.width !== "number" ||
    typeof raw.height !== "number" ||
    !Number.isInteger(raw.width) ||
    !Number.isInteger(raw.height) ||
    raw.width < 1 ||
    raw.width > 1280 ||
    raw.height < 1 ||
    raw.height > 1280
  ) {
    throw new MediaAttachmentError();
  }
  return freezeInventory({
    targetKind: raw.targetKind,
    targetId: raw.targetId.toLowerCase(),
    mediaType: raw.mediaType,
    dataBase64: raw.dataBase64,
    width: raw.width,
    height: raw.height,
  });
}
