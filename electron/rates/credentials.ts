import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { AuthorizationDeniedError } from "../../src/services/trustedAuthorization.js";

const parameters = { N: 131072, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };
function derive(passphrase: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(
      passphrase,
      Buffer.from(salt, "hex"),
      32,
      parameters,
      (error, key) => {
        if (error) reject(new AuthorizationDeniedError());
        else resolve(key);
      },
    );
  });
}
export function capturePassphrase(value: unknown): string {
  if (typeof value !== "string" || Buffer.byteLength(value, "utf8") > 1024)
    throw new AuthorizationDeniedError();
  return value;
}
/** Called only by the explicitly supervised setup entry, never by renderer IPC. */
export async function createOwnerCredential(value: string) {
  const passphrase = capturePassphrase(value);
  if (Array.from(passphrase).length < 15)
    throw new Error("owner_passphrase_requires_15_characters");
  const salt = randomBytes(32).toString("hex");
  return { salt, verifier: (await derive(passphrase, salt)).toString("hex") };
}
export async function verifyOwnerCredential(
  value: string,
  salt: unknown,
  verifier: unknown,
): Promise<boolean> {
  const passphrase = capturePassphrase(value);
  if (
    typeof salt !== "string" ||
    typeof verifier !== "string" ||
    !/^[a-f0-9]{64}$/.test(salt) ||
    !/^[a-f0-9]{64}$/.test(verifier)
  )
    throw new AuthorizationDeniedError();
  const actual = await derive(passphrase, salt);
  return timingSafeEqual(actual, Buffer.from(verifier, "hex"));
}
