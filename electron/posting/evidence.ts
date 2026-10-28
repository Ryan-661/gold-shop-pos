import { randomUUID } from "node:crypto";
import { canonicalEvidence } from "../../src/core/operations/canonicalEvidence.js";
import {
  inventoryData,
  inventoryFields,
} from "../../src/core/gold/inventoryRegistration.js";
import { instant } from "../../src/core/gold/shopRateEvidence.js";
import type {
  PostingCommand,
  PostingErrorCode,
  PostingReadiness,
  PostingReview,
  PostingState,
} from "../../src/services/operationalPosting.js";
import type { SqliteExecutor } from "../storage/sqlite.js";
import type { SaleEvidenceProtection } from "../sales/store.js";
import type { AuthenticatedContext } from "../../src/services/ports.js";
import { manifestDigest } from "./artifact.js";

export class PostingFailure extends Error {
  constructor(readonly code: PostingErrorCode = "posting_invalid") {
    super(code);
  }
}
export const failPosting = (
  code: PostingErrorCode = "posting_invalid",
): never => {
  throw new PostingFailure(code);
};
export function fields(v: unknown, names: readonly string[]) {
  try {
    return inventoryFields(inventoryData(v), names);
  } catch {
    return failPosting();
  }
}
export function postingText(v: unknown, limit = 300): string {
  if (
    typeof v !== "string" ||
    !v.trim() ||
    v.length > limit ||
    [...v].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)
  )
    return failPosting();
  return v;
}
export function postingId(v: unknown): string {
  const s = postingText(v, 36);
  if (!/^(?:[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/.test(s))
    return failPosting();
  return s;
}
export function revision(v: unknown): string {
  const s = postingText(v, 6);
  if (!/^(0|[1-9][0-9]{0,5})$/.test(s) || BigInt(s) > 100000n)
    return failPosting();
  return s;
}
export function expectedDigest(v: unknown): string {
  if (typeof v !== "string" || !/^[a-f0-9]{64}$/.test(v)) return failPosting();
  return v;
}
export function serial(v: unknown): string {
  const s = canonicalEvidence(v);
  if (typeof s !== "string" || Buffer.byteLength(s) > 262144)
    return failPosting();
  return s;
}
export const samePosting = (a: unknown, b: unknown) => serial(a) === serial(b);
export const hashPosting = (v: unknown) => manifestDigest(serial(v));
export function captureReadiness(v: unknown): PostingReadiness {
  const d = fields(v, [
    "technical",
    "recovery",
    "human",
    "opening",
    "singleWriter",
  ]);
  return Object.freeze({
    technical: postingText(d.technical),
    recovery: postingText(d.recovery),
    human: postingText(d.human),
    opening: postingText(d.opening),
    singleWriter: postingText(d.singleWriter),
  });
}
export function captureState(v: unknown): PostingState {
  const d = fields(v, [
    "instanceId",
    "sourceInstanceId",
    "workstationId",
    "purpose",
    "state",
    "revision",
    "lastEventId",
    "expectedDigest",
    "sourceCommit",
  ]);
  if (
    !["unclassified", "synthetic", "operational"].includes(String(d.purpose)) ||
    (d.state !== "disabled" && d.state !== "active") ||
    (d.sourceCommit !== null &&
      (typeof d.sourceCommit !== "string" ||
        !/^[a-f0-9]{40}$/.test(d.sourceCommit)))
  )
    return failPosting();
  const result: PostingState = {
    instanceId: postingId(d.instanceId),
    sourceInstanceId:
      d.sourceInstanceId === null ? null : postingId(d.sourceInstanceId),
    workstationId: d.workstationId === null ? null : postingId(d.workstationId),
    purpose: d.purpose as PostingState["purpose"],
    state: d.state,
    revision: revision(d.revision),
    lastEventId: d.lastEventId === null ? null : postingId(d.lastEventId),
    expectedDigest:
      d.expectedDigest === null ? null : expectedDigest(d.expectedDigest),
    sourceCommit: d.sourceCommit as string | null,
  };
  if (
    result.state === "active" &&
    (result.purpose !== "operational" ||
      !result.expectedDigest ||
      !result.sourceCommit ||
      !result.workstationId)
  )
    return failPosting();
  return Object.freeze(result);
}
export function captureReview(v: unknown): PostingReview {
  const d = fields(v, [
    "instanceId",
    "revision",
    "expectedDigest",
    "sourceCommit",
    "readiness",
    "contextDigest",
    "digest",
  ]);
  const state = captureState({
    instanceId: d.instanceId,
    sourceInstanceId: null,
    workstationId: null,
    purpose: "operational",
    state: "disabled",
    revision: d.revision,
    lastEventId: null,
    expectedDigest: d.expectedDigest,
    sourceCommit: d.sourceCommit,
  });
  const result = {
    instanceId: state.instanceId,
    revision: state.revision,
    expectedDigest: expectedDigest(d.expectedDigest),
    sourceCommit: state.sourceCommit!,
    readiness: captureReadiness(d.readiness),
    contextDigest: expectedDigest(d.contextDigest),
  };
  if (hashPosting(result) !== expectedDigest(d.digest))
    return failPosting("posting_stale");
  return Object.freeze({ ...result, digest: d.digest as string });
}
export function capturePostingCommand(v: unknown): PostingCommand {
  const d = fields(v, [
    "requestId",
    "action",
    "instanceId",
    "expectedRevision",
    "reason",
    "review",
  ]);
  if (
    d.action !== "designate" &&
    d.action !== "activate" &&
    d.action !== "deactivate"
  )
    return failPosting();
  const review = d.review === null ? null : captureReview(d.review);
  if ((d.action === "activate") !== (review !== null)) return failPosting();
  const command: PostingCommand = {
    requestId: postingId(d.requestId),
    action: d.action,
    instanceId: postingId(d.instanceId),
    expectedRevision: revision(d.expectedRevision),
    reason: postingText(d.reason),
    review,
  };
  if (
    review &&
    (review.instanceId !== command.instanceId ||
      review.revision !== command.expectedRevision)
  )
    return failPosting("posting_stale");
  return Object.freeze(command);
}
export interface PostingEvent {
  readonly action:
    | "designate"
    | "activate"
    | "deactivate"
    | "abandoned"
    | "restore_disabled"
    | "isolate";
  readonly previous: PostingState;
  readonly next: PostingState;
  readonly actor: AuthenticatedContext | null;
  readonly reason: string;
  readonly command: PostingCommand | null;
  readonly archiveId: string | null;
}
export function readPostingState(db: SqliteExecutor): PostingState {
  const raw = db.get(
    "SELECT evidence FROM posting_control WHERE singleton=1",
  )?.evidence;
  if (typeof raw !== "string") return failPosting("posting_storage");
  try {
    return captureState(JSON.parse(raw));
  } catch {
    return failPosting("posting_storage");
  }
}
export function appendPostingEvent(
  db: SqliteExecutor,
  event: Omit<PostingEvent, "next"> & { next: PostingState },
  at: string,
  requestId: string | null,
) {
  const id = randomUUID(),
    next = captureState({
      ...event.next,
      revision: (BigInt(event.previous.revision) + 1n).toString(),
      lastEventId: id,
    });
  instant(at);
  db.run("INSERT INTO posting_events VALUES(?,?,?,?)", [
    id,
    requestId,
    at,
    serial({ ...event, next }),
  ]);
  db.run("UPDATE posting_control SET evidence=? WHERE singleton=1", [
    serial(next),
  ]);
  return next;
}
export function readPostingCommand(
  db: SqliteExecutor,
  id: string,
  protection: SaleEvidenceProtection,
) {
  const row = db.get("SELECT * FROM posting_requests WHERE id=?", [id]);
  if (!row || !(row.evidence instanceof Uint8Array))
    return failPosting("posting_storage");
  const command = capturePostingCommand(
    JSON.parse(protection.open(row.evidence)),
  );
  if (command.requestId !== id || row.payload_hash !== hashPosting(command))
    return failPosting("posting_storage");
  return { command, actorId: String(row.actor_id) };
}
/** Portable journal validation deliberately does not import or confer a local grant. */
export function verifyPostingJournal(
  db: SqliteExecutor,
  protection: SaleEvidenceProtection,
) {
  try {
    const state = readPostingState(db),
      rows = db.all("SELECT * FROM posting_events ORDER BY rowid");
    if (rows.length > 100000 || state.revision !== String(rows.length))
      return failPosting("posting_storage");
    let previous: PostingState | null = null;
    for (const [index, row] of rows.entries()) {
      if (typeof row.evidence !== "string")
        return failPosting("posting_storage");
      const data = fields(JSON.parse(row.evidence), [
        "action",
        "previous",
        "next",
        "actor",
        "reason",
        "command",
        "archiveId",
      ]);
      const before = captureState(data.previous),
        after = captureState(data.next);
      const unchanged = (expected: PostingState) =>
        samePosting(
          {
            ...after,
            revision: before.revision,
            lastEventId: before.lastEventId,
          },
          expected,
        );
      if (
        (previous && !samePosting(previous, before)) ||
        (!previous &&
          (before.revision !== "0" ||
            before.state !== "disabled" ||
            before.purpose !== "unclassified" ||
            before.lastEventId !== null)) ||
        after.revision !== String(index + 1) ||
        after.lastEventId !== row.id
      )
        return failPosting("posting_storage");
      instant(row.at_utc);
      postingText(data.reason);
      if (data.action === "restore_disabled") {
        const legacySource =
          before.revision === "0" &&
          before.purpose === "unclassified" &&
          after.sourceInstanceId === null;
        if (
          data.actor !== null ||
          data.command !== null ||
          row.request_id !== null ||
          !data.archiveId ||
          after.state !== "disabled" ||
          (!legacySource && after.sourceInstanceId !== before.instanceId) ||
          after.instanceId === before.instanceId ||
          (after.purpose !== before.purpose && after.purpose !== "synthetic")
        )
          return failPosting("posting_storage");
        if (
          !unchanged({
            ...before,
            instanceId: after.instanceId,
            sourceInstanceId: after.sourceInstanceId,
            workstationId: null,
            state: "disabled",
            purpose: after.purpose,
          })
        )
          return failPosting("posting_storage");
      } else if (data.action === "isolate") {
        if (
          data.actor !== null ||
          data.command !== null ||
          row.request_id !== null ||
          before.state !== "disabled" ||
          after.state !== "disabled" ||
          after.purpose !== "synthetic" ||
          after.instanceId !== before.instanceId
        )
          return failPosting("posting_storage");
        if (!unchanged({ ...before, purpose: "synthetic" }))
          return failPosting("posting_storage");
      } else {
        const id = postingId(row.request_id),
          { command, actorId } = readPostingCommand(db, id, protection);
        if (!samePosting(data.command, command))
          return failPosting("posting_storage");
        const actor = fields(data.actor, [
          "staffId",
          "sessionId",
          "branchId",
          "deviceId",
        ]);
        const identity = db.get(
          "SELECT * FROM rate_identity WHERE singleton=1",
        );
        if (
          actor.staffId !== actorId ||
          actorId !== identity?.owner_id ||
          actor.branchId !== identity.branch_id ||
          actor.deviceId !== identity.device_id ||
          after.instanceId !== before.instanceId ||
          after.sourceInstanceId !== before.sourceInstanceId
        )
          return failPosting("posting_storage");
        postingText(actor.sessionId);
        if (data.action === "abandoned") {
          if (
            !samePosting(
              {
                ...after,
                revision: before.revision,
                lastEventId: before.lastEventId,
              },
              before,
            )
          )
            return failPosting("posting_storage");
        } else {
          if (
            data.action !== command.action ||
            data.reason !== command.reason ||
            command.instanceId !== before.instanceId ||
            command.expectedRevision !== before.revision
          )
            return failPosting("posting_storage");
          if (data.action === "designate") {
            if (
              before.purpose !== "unclassified" ||
              before.state !== "disabled" ||
              after.purpose !== "operational" ||
              after.state !== "disabled"
            )
              return failPosting("posting_storage");
          } else if (data.action === "activate") {
            if (
              before.purpose !== "operational" ||
              before.state !== "disabled" ||
              after.purpose !== "operational" ||
              after.state !== "active" ||
              after.expectedDigest !== command.review?.expectedDigest ||
              after.sourceCommit !== command.review.sourceCommit
            )
              return failPosting("posting_storage");
          } else if (data.action === "deactivate") {
            if (
              before.state !== "active" ||
              after.state !== "disabled" ||
              after.purpose !== before.purpose
            )
              return failPosting("posting_storage");
          } else return failPosting("posting_storage");
          const expected: PostingState =
            data.action === "designate"
              ? { ...before, purpose: "operational" }
              : data.action === "activate"
                ? {
                    ...before,
                    state: "active",
                    workstationId: after.workstationId,
                    expectedDigest: command.review!.expectedDigest,
                    sourceCommit: command.review!.sourceCommit,
                  }
                : { ...before, state: "disabled" };
          if (!unchanged(expected)) return failPosting("posting_storage");
        }
      }
      previous = after;
    }
    if (previous && !samePosting(previous, state))
      return failPosting("posting_storage");
    if (
      !previous &&
      (state.state !== "disabled" ||
        state.purpose !== "unclassified" ||
        state.lastEventId !== null)
    )
      return failPosting("posting_storage");
    const pendingIds: string[] = [];
    for (const r of db.all("SELECT id FROM posting_requests ORDER BY rowid")) {
      const id = postingId(r.id);
      readPostingCommand(db, id, protection);
      if (!db.get("SELECT id FROM posting_events WHERE request_id=?", [id]))
        pendingIds.push(id);
      if (pendingIds.length > 100000) return failPosting("posting_storage");
    }
    return { ...state, events: rows.length, pendingIds };
  } catch {
    return failPosting("posting_storage");
  }
}
