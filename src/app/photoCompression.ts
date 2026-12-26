import {
  MEDIA_MAX_BYTES,
  MEDIA_RECOMMENDED_BYTES,
  type MediaType,
} from "../core/mediaAttachment";

export interface CompressedPhoto {
  readonly mediaType: MediaType;
  readonly dataBase64: string;
  readonly width: number;
  readonly height: number;
  readonly byteSize: number;
}

const MAX_DIMENSION = 640;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("invalid_file"));
    };
    reader.onerror = () => reject(new Error("read_failed"));
    reader.readAsDataURL(file);
  });
}

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("decode_failed"));
    img.src = dataUrl;
  });
}

function base64ByteLength(b64: string): number {
  const padding = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0;
  return Math.floor((b64.length * 3) / 4) - padding;
}

/**
 * Compresses an uploaded image strictly offline using HTMLCanvasElement.
 * Resizes longest edge to <= 640px and steps quality down until <= 48 KB (hard cap 64 KB).
 */
export async function compressImageFile(file: File): Promise<CompressedPhoto> {
  if (!file.type.startsWith("image/") || file.size > 15 * 1024 * 1024) {
    throw new Error("invalid_media_input");
  }
  const srcDataUrl = await readFileAsDataUrl(file);
  const img = await loadImage(srcDataUrl);
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  if (srcW < 1 || srcH < 1) throw new Error("invalid_media_input");

  const scales = [1, 0.75, 0.55];
  const attempts: readonly (readonly [MediaType, number])[] = [
    ["image/webp", 0.72],
    ["image/webp", 0.52],
    ["image/webp", 0.36],
    ["image/jpeg", 0.72],
    ["image/jpeg", 0.5],
    ["image/jpeg", 0.34],
  ];

  const baseScale = Math.min(1, MAX_DIMENSION / Math.max(srcW, srcH));
  for (const extraScale of scales) {
    const width = Math.max(1, Math.round(srcW * baseScale * extraScale));
    const height = Math.max(1, Math.round(srcH * baseScale * extraScale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("media_storage_unavailable");
    ctx.drawImage(img, 0, 0, width, height);

    for (const [mediaType, quality] of attempts) {
      const encoded = canvas.toDataURL(mediaType, quality);
      const prefix = `data:${mediaType};base64,`;
      if (!encoded.startsWith(prefix)) continue;
      const dataBase64 = encoded.slice(prefix.length);
      const byteSize = base64ByteLength(dataBase64);
      if (byteSize > 0 && byteSize <= MEDIA_RECOMMENDED_BYTES) {
        return { mediaType, dataBase64, width, height, byteSize };
      }
      if (
        extraScale === scales[scales.length - 1] &&
        byteSize > 0 &&
        byteSize <= MEDIA_MAX_BYTES
      ) {
        return { mediaType, dataBase64, width, height, byteSize };
      }
    }
  }
  throw new Error("media_too_large");
}
