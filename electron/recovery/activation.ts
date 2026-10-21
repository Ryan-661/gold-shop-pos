import {
  existsSync,
  readFileSync,
  writeFileSync,
  renameSync,
  mkdirSync,
  lstatSync,
  realpathSync,
  unlinkSync,
} from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { RecoveryError } from "./archive.js";
function checkedProfile(value: unknown): string {
  if (
    typeof value !== "string" ||
    !path.isAbsolute(value) ||
    !lstatSync(value).isDirectory() ||
    lstatSync(value).isSymbolicLink()
  )
    throw new RecoveryError();
  const profile = realpathSync(value);
  if (
    !existsSync(path.join(profile, "restored-pending-v1")) &&
    !existsSync(path.join(profile, "restored-pending-installed-v1"))
  )
    throw new RecoveryError();
  return profile;
}
/** An explicit main-process restore activation, never "latest backup wins" or a renderer path. */
export function selectedRecoveryProfile(
  base: string,
  explicit?: string,
): string {
  if (explicit !== undefined) return checkedProfile(explicit);
  const pointer = path.join(base, "active-recovery-profile-v1");
  if (!existsSync(pointer)) return base;
  const info = lstatSync(pointer);
  if (!info.isFile() || info.isSymbolicLink() || info.size > 8192)
    throw new RecoveryError();
  const data: unknown = JSON.parse(readFileSync(pointer, "utf8"));
  if (
    !data ||
    typeof data !== "object" ||
    Object.keys(data).join(",") !== "profile"
  )
    throw new RecoveryError();
  return checkedProfile((data as { profile: unknown }).profile);
}
export function activateRestoredProfile(base: string, target: string) {
  const profile = checkedProfile(target);
  mkdirSync(base, { recursive: true });
  const temporary = path.join(base, `.recovery-selection-${randomUUID()}`);
  try {
    writeFileSync(temporary, JSON.stringify({ profile }), {
      flag: "wx",
      mode: 0o600,
      flush: true,
    });
    renameSync(temporary, path.join(base, "active-recovery-profile-v1"));
  } finally {
    if (existsSync(temporary)) unlinkSync(temporary);
  }
}
