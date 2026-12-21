import type { SqliteExecutor } from "../storage/sqlite.js";
export interface PostingPolicy {
  capture(operation: string): string;
  check(
    operation: string,
    tx: SqliteExecutor,
    captured: string,
    verifyArtifact?: boolean,
  ): void;
  canPost(tx?: SqliteExecutor): boolean;
  canRead(tx?: SqliteExecutor): boolean;
  isLiveOperational?(tx?: SqliteExecutor): boolean;
  preflight(operation: string): Promise<void>;
}
