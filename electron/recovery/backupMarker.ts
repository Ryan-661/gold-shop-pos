import {
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { myanmarRateDate } from "../../src/core/gold/shopRateDay.js";
import { instant } from "../../src/core/gold/shopRateEvidence.js";

const MARKER_FILE = "last-backup-v1.json";

export interface LastBackupMarker {
  readonly version: "LAST-BACKUP-V1";
  readonly atUtc: string;
  readonly date: string;
  readonly archiveVersion: string;
}

export function readLastBackupMarker(
  profileDir: string,
): LastBackupMarker | null {
  try {
    const raw = readFileSync(join(profileDir, MARKER_FILE), "utf8");
    if (Buffer.byteLength(raw) > 2048) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (
      parsed?.version !== "LAST-BACKUP-V1" ||
      typeof parsed.atUtc !== "string" ||
      typeof parsed.date !== "string" ||
      typeof parsed.archiveVersion !== "string"
    ) {
      return null;
    }
    instant(parsed.atUtc);
    return Object.freeze({
      version: "LAST-BACKUP-V1",
      atUtc: parsed.atUtc,
      date: parsed.date,
      archiveVersion: parsed.archiveVersion,
    });
  } catch {
    return null;
  }
}

export function writeLastBackupMarker(
  profileDir: string,
  atUtc: string,
  archiveVersion: string,
): LastBackupMarker {
  instant(atUtc);
  const marker: LastBackupMarker = Object.freeze({
    version: "LAST-BACKUP-V1",
    atUtc,
    date: myanmarRateDate(atUtc),
    archiveVersion,
  });
  mkdirSync(profileDir, { recursive: true });
  const targetPath = join(profileDir, MARKER_FILE);
  const tmpPath = join(profileDir, `${MARKER_FILE}.${randomUUID()}.tmp`);
  try {
    writeFileSync(tmpPath, JSON.stringify(marker, null, 2), "utf8");
    renameSync(tmpPath, targetPath);
  } finally {
    try {
      rmSync(tmpPath, { force: true });
    } catch {
      // ignore
    }
  }
  return marker;
}
