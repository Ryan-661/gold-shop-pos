import { createHash } from "node:crypto";
import { RecoveryError } from "./archive.js";

/** Public verification evidence. Its authenticity depends on separate, supervised offline custody. */
export function captureOwnerFingerprint(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{8}){7}$/.test(value)
  )
    throw new RecoveryError();
  return value.toUpperCase();
}

export function ownerFingerprint(
  branch: unknown,
  owner: unknown,
  salt: unknown,
  verifier: unknown,
): string {
  for (const identity of [branch, owner])
    if (typeof identity !== "string" || !/^[0-9a-f-]{36}$/.test(identity))
      throw new RecoveryError();
  for (const credential of [salt, verifier])
    if (typeof credential !== "string" || !/^[0-9a-f]{64}$/.test(credential))
      throw new RecoveryError();
  return createHash("sha256")
    .update(
      JSON.stringify([
        "GOLD-OWNER-VERIFICATION-V1",
        branch,
        owner,
        salt,
        verifier,
      ]),
    )
    .digest("hex")
    .toUpperCase()
    .match(/.{8}/g)!
    .join("-");
}
