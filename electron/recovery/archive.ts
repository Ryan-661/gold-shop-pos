import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scrypt,
} from "node:crypto";

export const archiveLimit = 64 * 1024 * 1024;
const magic = Buffer.from("GPOSBK01");
export class RecoveryError extends Error {
  constructor(
    readonly code:
      | "recovery_failed"
      | "recovery_continuity_required"
      | "recovery_cancelled" = "recovery_failed",
  ) {
    super(code);
  }
}
export function recoveryPassphrase(value: unknown): string {
  if (
    typeof value !== "string" ||
    [...value].length < 15 ||
    Buffer.byteLength(value) > 1024 ||
    value.includes("\0")
  )
    throw new RecoveryError();
  return value;
}
async function key(value: string, salt: Uint8Array): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(
      value,
      salt,
      32,
      { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 },
      (error, derived) => (error ? reject(error) : resolve(derived)),
    ),
  );
}
/** Fixed, versioned parameters: untrusted archives cannot choose unbounded KDF costs. */
export async function encryptArchive(
  text: string,
  password: string,
): Promise<Buffer> {
  const secret = recoveryPassphrase(password);
  if (typeof text !== "string" || Buffer.byteLength(text) > archiveLimit - 128)
    throw new RecoveryError();
  const salt = randomBytes(32),
    nonce = randomBytes(12),
    derived = await key(secret, salt);
  try {
    const cipher = createCipheriv("aes-256-gcm", derived, nonce);
    const header = Buffer.concat([magic, salt, nonce]);
    cipher.setAAD(header);
    const body = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
    return Buffer.concat([header, cipher.getAuthTag(), body]);
  } finally {
    derived.fill(0);
  }
}
export async function decryptArchive(
  bytes: Uint8Array,
  password: string,
): Promise<string> {
  const secret = recoveryPassphrase(password);
  if (
    !(bytes instanceof Uint8Array) ||
    bytes.length < 69 ||
    bytes.length > archiveLimit
  )
    throw new RecoveryError();
  const data = Buffer.from(bytes);
  if (!data.subarray(0, 8).equals(magic)) throw new RecoveryError();
  const derived = await key(secret, data.subarray(8, 40));
  try {
    const cipher = createDecipheriv(
      "aes-256-gcm",
      derived,
      data.subarray(40, 52),
    );
    cipher.setAAD(data.subarray(0, 52));
    cipher.setAuthTag(data.subarray(52, 68));
    const plain = Buffer.concat([
      cipher.update(data.subarray(68)),
      cipher.final(),
    ]);
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(plain);
    } finally {
      plain.fill(0);
    }
  } catch {
    throw new RecoveryError();
  } finally {
    derived.fill(0);
  }
}
