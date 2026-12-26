import { randomUUID } from "node:crypto";
import path from "node:path";
import type {
  PostingCommand,
  PostingReadiness,
  PostingRecovery,
  PostingReview,
  PostingState,
  PostingStatus,
} from "../../src/services/operationalPosting.js";
import type { SqliteConnection, SqliteExecutor } from "../storage/sqlite.js";
import type { LocalOwnerAuthority } from "../localOwner.js";
import type { SaleEvidenceProtection } from "../sales/store.js";
import { AuthorizationDeniedError } from "../../src/services/trustedAuthorization.js";
import {
  appendPostingEvent,
  capturePostingCommand,
  captureReadiness,
  expectedDigest,
  failPosting,
  hashPosting,
  postingId,
  readPostingCommand,
  readPostingState,
  samePosting,
  serial,
  verifyPostingJournal,
} from "./evidence.js";
import type { PostingPolicy } from "./policy.js";
import type {
  InstalledPostingArtifact,
  VerifiedPostingArtifact,
} from "./artifact.js";

export interface PostingRuntime {
  readonly namespace: "operational" | "lab" | "synthetic" | "disabled";
  readonly profile: string;
  readonly verifyArtifact: (expected: string) => VerifiedPostingArtifact;
  readonly inspectArtifact?: () => InstalledPostingArtifact;
}
export interface PostingBrowserPending {
  readonly sale: string | null;
  readonly inventory: string | null;
  readonly posting: string | null;
}
const financial = new Set([
  "finalize_jewelry_sale",
  "prepare_pawn",
  "commit_pawn",
  "write_books",
  "write_buyback",
  "write_exchange",
  "write_corrections",
  "write_expense",
]);
const nonfinancial = new Set([
  "read_stocktaking",
  "write_stocktaking",
  "publish_shop_rate",
  "reconfirm_shop_rate",
  "register_inventory",
  "register_inventory_bulk",
  "write_shop_profile",
  "export_csv",
  "read_expenses",
  "abandon_expense",
  "read_media",
  "write_media",
  "abandon_pawn",
  "abandon_books",
  "abandon_corrections",
  "read_corrections",
  "read_jewelry_sales",
  "print_jewelry_sale",
  "read_pawns",
  "print_pawn",
  "read_books",
  "read_exchanges",
  "print_exchange",
  "abandon_exchange",
  "read_buybacks",
  "print_buyback",
  "abandon_buyback",
  "read_operations_desk",
  "backup_profile",
  "confirm_recovery_continuity",
  "inspect_posting",
  "prepare_posting",
  "change_posting",
]);

/** One main-process policy shared by existing owner/store transactions. No renderer enable flag. */
export class OperationalPostingStore implements PostingPolicy {
  readonly runtime: PostingRuntime;
  #artifactBlocked = false;
  #verifiedArtifact: {
    readonly expected: string;
    readonly commit: string | undefined;
    readonly result: VerifiedPostingArtifact;
  } | null = null;
  #cachedInstalled: InstalledPostingArtifact | null | undefined = undefined;
  #browser: (() => Promise<PostingBrowserPending>) | undefined;
  constructor(
    readonly db: SqliteConnection,
    readonly owner: LocalOwnerAuthority,
    readonly protection: SaleEvidenceProtection,
    runtime: PostingRuntime,
  ) {
    this.runtime = Object.freeze({
      ...runtime,
      profile: path.resolve(runtime.profile),
    });
    const state = readPostingState(db);
    // A copied active operational profile must not become a lab writer or produce
    // apparently operational rehearsal descendants. Supported restore disables first.
    if (
      (runtime.namespace === "synthetic" || runtime.namespace === "lab") &&
      state.state === "active"
    )
      return failPosting("posting_blocked");
    if (
      (runtime.namespace === "synthetic" || runtime.namespace === "lab") &&
      state.purpose !== "synthetic" &&
      state.state === "disabled"
    ) {
      db.transaction((tx) =>
        appendPostingEvent(
          tx,
          {
            action: "isolate",
            previous: state,
            next: { ...state, purpose: "synthetic" },
            actor: null,
            reason: "Synthetic namespace isolation",
            command: null,
            archiveId: null,
          },
          new Date().toISOString(),
          null,
        ),
      );
    }
    verifyPostingJournal(db, protection);
    owner.bindPosting(this);
    if (readPostingState(db).state === "active") this.canPost();
  }
  setBrowserPending(reader: () => Promise<PostingBrowserPending>) {
    if (this.#browser) return failPosting("posting_storage");
    this.#browser = reader;
  }
  async #browserEmpty(allowedRequest: string | null = null, all = true) {
    if (!this.#browser) return failPosting("posting_blocked");
    const p = await this.#browser();
    if (
      !p ||
      (all && (p.sale !== null || p.inventory !== null)) ||
      (p.posting !== null && p.posting !== allowedRequest)
    )
      return failPosting("posting_blocked");
  }
  async preflight(operation: string) {
    if (financial.has(operation) && this.runtime.namespace === "operational") {
      try {
        await this.#browserEmpty(null, false);
      } catch {
        throw new AuthorizationDeniedError();
      }
    }
  }
  #installed(force = false): InstalledPostingArtifact | null {
    if (!this.runtime.inspectArtifact) return null;
    if (!force && this.#cachedInstalled !== undefined)
      return this.#cachedInstalled;
    try {
      this.#cachedInstalled = this.runtime.inspectArtifact();
    } catch {
      this.#cachedInstalled = null;
    }
    return this.#cachedInstalled;
  }
  #artifact(digest: string, commit?: string, force = false) {
    if (!force && this.#artifactBlocked) return failPosting("posting_blocked");
    if (
      !force &&
      this.#verifiedArtifact &&
      this.#verifiedArtifact.expected === digest &&
      (!commit || this.#verifiedArtifact.result.sourceCommit === commit)
    )
      return this.#verifiedArtifact.result;
    try {
      const verified = this.runtime.verifyArtifact(digest);
      if (commit && verified.sourceCommit !== commit)
        throw new Error("source_mismatch");
      this.#artifactBlocked = false;
      this.#verifiedArtifact = { expected: digest, commit, result: verified };
      return verified;
    } catch {
      this.#verifiedArtifact = null;
      this.#artifactBlocked = true;
      return failPosting("posting_blocked");
    }
  }
  #binding(state: PostingState, tx: SqliteExecutor) {
    const row = tx.get(
      "SELECT evidence FROM posting_local_binding WHERE singleton=1",
    );
    if (!row || !(row.evidence instanceof Uint8Array))
      return failPosting("posting_blocked");
    const expected = {
      instanceId: state.instanceId,
      workstationId: state.workstationId,
      profile: path.resolve(this.runtime.profile).toLowerCase(),
      expectedDigest: state.expectedDigest,
      sourceCommit: state.sourceCommit,
      ownerId: this.owner.identity(tx)?.owner_id,
      branchId: this.owner.identity(tx)?.branch_id,
      deviceId: this.owner.identity(tx)?.device_id,
    };
    const saved = JSON.parse(this.protection.open(row.evidence)) as Record<
      string,
      unknown
    >;
    if (!samePosting(saved, expected)) return failPosting("posting_blocked");
  }
  #active(tx: SqliteExecutor, verifyArtifact = true) {
    const checked = verifyPostingJournal(tx, this.protection);
    if (
      this.runtime.namespace !== "operational" ||
      checked.purpose !== "operational" ||
      checked.state !== "active" ||
      checked.pendingIds.length
    )
      return failPosting("posting_blocked");
    this.owner.assertWritable(tx);
    this.#binding(checked, tx);
    if (verifyArtifact)
      this.#artifact(checked.expectedDigest!, checked.sourceCommit!);
    return checked;
  }
  capture(operation: string) {
    if (!financial.has(operation) && !nonfinancial.has(operation))
      throw new AuthorizationDeniedError();
    return financial.has(operation) ? serial(readPostingState(this.db)) : "";
  }
  check(
    operation: string,
    tx: SqliteExecutor,
    captured: string,
    verifyArtifact = true,
  ) {
    if (!financial.has(operation)) {
      if (!nonfinancial.has(operation)) throw new AuthorizationDeniedError();
      return;
    }
    if (this.runtime.namespace === "lab") return;
    try {
      if (serial(readPostingState(tx)) !== captured)
        return failPosting("posting_stale");
      this.#active(tx, verifyArtifact);
    } catch {
      throw new AuthorizationDeniedError();
    }
  }
  canRead(tx: SqliteExecutor = this.db) {
    return (
      this.runtime.namespace === "operational" &&
      readPostingState(tx).purpose === "operational"
    );
  }
  canPost(tx: SqliteExecutor = this.db) {
    if (this.runtime.namespace === "lab") return true;
    try {
      this.#active(tx);
      return true;
    } catch {
      return false;
    }
  }
  isLiveOperational(tx: SqliteExecutor = this.db) {
    return this.runtime.namespace === "operational" && this.canPost(tx);
  }
  status(tx: SqliteExecutor = this.db): PostingStatus {
    const checked = verifyPostingJournal(tx, this.protection),
      state = readPostingState(tx);
    const installedArtifact =
      this.runtime.namespace === "operational" ? this.#installed() : null;
    const updatePending =
      state.state === "active" &&
      !!installedArtifact &&
      (state.expectedDigest !== installedArtifact.digest ||
        state.sourceCommit !== installedArtifact.sourceCommit);
    let blocked: string | null = null;
    if (this.runtime.namespace !== "operational") blocked = "namespace";
    else if (
      tx.get("SELECT locked FROM recovery_control WHERE singleton=1")
        ?.locked !== 0n
    )
      blocked = "continuity";
    else if (state.purpose === "synthetic") blocked = "purpose";
    else if (state.state !== "active")
      blocked = state.purpose === "operational" ? "disabled" : "purpose";
    else {
      try {
        this.#active(tx);
      } catch {
        blocked = "guards";
      }
    }
    return {
      ...state,
      branchId: (this.owner.identity(tx)?.branch_id as string | null) ?? null,
      effective: blocked === null,
      blocked,
      pendingIds: checked.pendingIds,
      ...(installedArtifact !== null ? { installedArtifact } : {}),
      ...(updatePending ? { updatePending: true } : {}),
    };
  }
  #noBusinessPending(tx: SqliteExecutor) {
    const pairs: readonly (readonly [string, string])[] = [
      ["pawn_pending", "pawn_pending_resolutions"],
      ["book_pending", "book_resolutions"],
      ["correction_pending", "correction_resolutions"],
      ["buyback_pending", "buyback_resolutions"],
      ["exchange_pending", "exchange_resolutions"],
      ["expense_pending", "expense_resolutions"],
    ];
    for (const [pending, resolution] of pairs) {
      if (
        tx.get("SELECT name FROM sqlite_master WHERE type='table' AND name=?", [
          pending,
        ]) &&
        tx.get(
          `SELECT p.id FROM ${pending} p LEFT JOIN ${resolution} r ON r.id=p.id WHERE r.id IS NULL LIMIT 1`,
        )
      )
        return failPosting("posting_blocked");
    }
  }
  #eligible(tx: SqliteExecutor, state: PostingState) {
    if (
      this.runtime.namespace !== "operational" ||
      state.purpose === "synthetic"
    )
      return failPosting("posting_blocked");
    this.owner.assertWritable(tx);
  }
  #review(
    expected: string,
    readiness: PostingReadiness,
    tx: SqliteExecutor,
  ): PostingReview {
    const s = readPostingState(tx);
    this.#eligible(tx, s);
    if (s.purpose !== "operational" || s.state !== "disabled")
      return failPosting("posting_blocked");
    this.#noBusinessPending(tx);
    const artifact = this.#artifact(expected, undefined, true);
    const value = {
      instanceId: s.instanceId,
      revision: s.revision,
      expectedDigest: expected,
      sourceCommit: artifact.sourceCommit,
      readiness,
      contextDigest: hashPosting({
        profile: path.resolve(this.runtime.profile).toLowerCase(),
        namespace: this.runtime.namespace,
        ownerId: this.owner.identity(tx)?.owner_id,
        branchId: this.owner.identity(tx)?.branch_id,
        deviceId: this.owner.identity(tx)?.device_id,
      }),
    };
    return { ...value, digest: hashPosting(value) };
  }
  async review(
    digestInput: unknown,
    readinessInput: unknown,
    credential: string,
  ) {
    const digest = expectedDigest(digestInput),
      readiness = captureReadiness(readinessInput);
    return this.owner.run(
      "inspect_posting",
      credential,
      (tx) => {
        if (verifyPostingJournal(tx, this.protection).pendingIds.length)
          return failPosting("posting_blocked");
        return this.#review(digest, readiness, tx);
      },
      () => false,
      () => this.#browserEmpty(),
    );
  }
  #recover(
    id: string,
    tx: SqliteExecutor,
  ): PostingRecovery & { command: PostingCommand } {
    const { command, actorId } = readPostingCommand(tx, id, this.protection);
    if (actorId !== this.owner.identity(tx)?.owner_id)
      return failPosting("posting_blocked");
    const event = tx.get(
      "SELECT evidence FROM posting_events WHERE request_id=?",
      [id],
    );
    const evidence =
      event && typeof event.evidence === "string"
        ? (JSON.parse(event.evidence) as { action: string; next: PostingState })
        : null;
    return {
      command,
      outcome: evidence
        ? evidence.action === "abandoned"
          ? "abandoned"
          : "committed"
        : "prepared",
      historicalState: evidence?.next ?? null,
      current: this.status(tx),
    };
  }
  async recover(input: unknown, credential: string) {
    const id = postingId(input);
    return this.owner.run<PostingRecovery>(
      "inspect_posting",
      credential,
      (tx) => {
        verifyPostingJournal(tx, this.protection);
        if (!tx.get("SELECT id FROM posting_requests WHERE id=?", [id])) {
          // Complete local journal plus an intact, never-restored instance can prove
          // a rejected preparation did not persist. An older restored snapshot cannot.
          const control = tx.get(
            "SELECT * FROM recovery_control WHERE singleton=1",
          );
          if (control?.locked !== 0n) return failPosting("posting_blocked");
          return {
            command: null,
            outcome: "not_prepared",
            historicalState: null,
            current: this.status(tx),
          };
        }
        return this.#recover(id, tx);
      },
      () => false,
    );
  }
  async prepare(input: unknown, credential: string) {
    const command = capturePostingCommand(input);
    return this.owner.run("prepare_posting", credential, (tx, actor) => {
      verifyPostingJournal(tx, this.protection);
      const old = tx.get("SELECT id FROM posting_requests WHERE id=?", [
        command.requestId,
      ]);
      if (old) {
        if (
          !samePosting(
            readPostingCommand(tx, command.requestId, this.protection).command,
            command,
          )
        )
          return failPosting("posting_stale");
        return this.#recover(command.requestId, tx);
      }
      const s = readPostingState(tx);
      if (
        command.instanceId !== s.instanceId ||
        command.expectedRevision !== s.revision
      )
        return failPosting("posting_stale");
      if (this.runtime.namespace !== "operational" || s.purpose === "synthetic")
        return failPosting("posting_blocked");
      if (
        command.action !== "deactivate" &&
        verifyPostingJournal(tx, this.protection).pendingIds.length
      )
        return failPosting("posting_blocked");
      if (command.action !== "deactivate") this.owner.assertWritable(tx);
      if (
        (tx.get("SELECT count(*) AS n FROM posting_requests")?.n as bigint) >=
        100000n
      )
        return failPosting("posting_storage");
      tx.run("INSERT INTO posting_requests VALUES(?,?,?,?)", [
        command.requestId,
        actor.staffId,
        hashPosting(command),
        this.protection.seal(serial(command)),
      ]);
      return this.#recover(command.requestId, tx);
    });
  }
  async commit(input: unknown, credential: string) {
    const id = postingId(input);
    const request = readPostingCommand(this.db, id, this.protection).command;
    let committedNow = false;
    return this.owner.run(
      "change_posting",
      credential,
      (tx, actor, at) => {
        verifyPostingJournal(tx, this.protection);
        const recovered = this.#recover(id, tx);
        if (recovered.outcome !== "prepared") return recovered;
        const command = recovered.command,
          s = readPostingState(tx);
        if (
          !samePosting(command, request) ||
          command.instanceId !== s.instanceId ||
          command.expectedRevision !== s.revision
        )
          return failPosting("posting_stale");
        if (
          this.runtime.namespace !== "operational" ||
          s.purpose === "synthetic"
        )
          return failPosting("posting_blocked");
        let next: PostingState = s;
        if (command.action === "designate") {
          this.#eligible(tx, s);
          if (s.purpose !== "unclassified" || s.state !== "disabled")
            return failPosting("posting_blocked");
          for (const table of [
            "inventory_items",
            "jewelry_sales",
            "pawn_contracts",
            "book_events",
            "correction_records",
            "pawn_pending",
            "book_pending",
            "correction_pending",
            "buyback_pending",
            "exchange_pending",
            "shop_expenses",
            "expense_pending",
          ])
            if (
              tx.get(
                "SELECT name FROM sqlite_master WHERE type='table' AND name=?",
                [table],
              ) &&
              tx.get(`SELECT 1 AS found FROM ${table} LIMIT 1`)
            )
              return failPosting("posting_blocked");
          next = { ...s, purpose: "operational" };
        } else if (command.action === "activate") {
          const review = command.review!;
          if (
            !samePosting(
              review,
              this.#review(review.expectedDigest, review.readiness, tx),
            ) ||
            verifyPostingJournal(tx, this.protection).pendingIds.some(
              (p) => p !== id,
            )
          )
            return failPosting("posting_stale");
          next = {
            ...s,
            state: "active",
            workstationId: randomUUID(),
            expectedDigest: review.expectedDigest,
            sourceCommit: review.sourceCommit,
          };
          const identity = this.owner.identity(tx)!;
          tx.run("INSERT OR REPLACE INTO posting_local_binding VALUES(1,?)", [
            this.protection.seal(
              serial({
                instanceId: s.instanceId,
                workstationId: next.workstationId,
                profile: path.resolve(this.runtime.profile).toLowerCase(),
                expectedDigest: review.expectedDigest,
                sourceCommit: review.sourceCommit,
                ownerId: identity.owner_id,
                branchId: identity.branch_id,
                deviceId: identity.device_id,
              }),
            ),
          ]);
        } else {
          if (s.state !== "active") return failPosting("posting_stale");
          next = { ...s, state: "disabled" };
          this.#verifiedArtifact = null;
          tx.run("DELETE FROM posting_local_binding");
        }
        appendPostingEvent(
          tx,
          {
            action: command.action,
            previous: s,
            next,
            actor,
            reason: command.reason,
            command,
            archiveId: null,
          },
          at,
          id,
        );
        committedNow = true;
        return this.#recover(id, tx);
      },
      (result, _at, tx) => {
        if (
          committedNow &&
          result.command.action === "activate" &&
          result.outcome === "committed" &&
          result.historicalState?.lastEventId ===
            readPostingState(tx).lastEventId
        )
          this.#artifact(
            result.command.review!.expectedDigest,
            result.command.review!.sourceCommit,
          );
        return committedNow;
      },
      async () => {
        // Committed replay is read-only and must remain inspectable after deactivation.
        if (
          request.action !== "deactivate" &&
          !this.db.get("SELECT id FROM posting_events WHERE request_id=?", [id])
        )
          await this.#browserEmpty(id);
      },
    );
  }
  async abandon(input: unknown, credential: string) {
    const id = postingId(input);
    return this.owner.run("change_posting", credential, (tx, actor, at) => {
      verifyPostingJournal(tx, this.protection);
      this.owner.assertWritable(tx);
      const recovered = this.#recover(id, tx);
      if (recovered.outcome !== "prepared") return failPosting("posting_stale");
      const s = readPostingState(tx);
      appendPostingEvent(
        tx,
        {
          action: "abandoned",
          previous: s,
          next: s,
          actor,
          reason: "Verified uncommitted posting request abandoned",
          command: recovered.command,
          archiveId: null,
        },
        at,
        id,
      );
      return this.#recover(id, tx);
    });
  }
  /** Clean 1-step owner activation (or app-update re-confirmation) on packaged operational builds. */
  async activateLive(reasonInput: unknown, credential: string) {
    const raw =
      typeof reasonInput === "string" && reasonInput.trim()
        ? reasonInput.trim()
        : "Shop owner live mode activation";
    if (
      raw.length > 300 ||
      [...raw].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)
    )
      return failPosting("posting_invalid");
    return this.owner.run(
      "change_posting",
      credential,
      (tx, actor, at) => {
        const checked = verifyPostingJournal(tx, this.protection);
        if (checked.pendingIds.length) return failPosting("posting_blocked");
        let s = readPostingState(tx);
        this.#eligible(tx, s);
        if (s.purpose === "unclassified") {
          for (const table of [
            "jewelry_sales",
            "pawn_contracts",
            "book_events",
            "correction_records",
            "buyback_records",
            "exchange_records",
            "pawn_pending",
            "book_pending",
            "correction_pending",
            "buyback_pending",
            "exchange_pending",
            "shop_expenses",
            "expense_pending",
          ])
            if (
              tx.get(
                "SELECT name FROM sqlite_master WHERE type='table' AND name=?",
                [table],
              ) &&
              tx.get(`SELECT 1 AS found FROM ${table} LIMIT 1`)
            )
              return failPosting("posting_blocked");
        }
        this.#noBusinessPending(tx);
        const installed = this.#installed(true);
        if (!installed) return failPosting("posting_blocked");
        const verified = this.#artifact(
          installed.digest,
          installed.sourceCommit,
          true,
        );
        if (
          s.state === "active" &&
          s.expectedDigest === installed.digest &&
          s.sourceCommit === verified.sourceCommit
        )
          return this.status(tx);
        if (s.purpose === "unclassified") {
          const designateId = randomUUID();
          const designateCmd: PostingCommand = {
            requestId: designateId,
            action: "designate",
            instanceId: s.instanceId,
            expectedRevision: s.revision,
            reason: raw,
            review: null,
          };
          tx.run("INSERT INTO posting_requests VALUES(?,?,?,?)", [
            designateId,
            actor.staffId,
            hashPosting(designateCmd),
            this.protection.seal(serial(designateCmd)),
          ]);
          s = appendPostingEvent(
            tx,
            {
              action: "designate",
              previous: s,
              next: { ...s, purpose: "operational" },
              actor,
              reason: raw,
              command: designateCmd,
              archiveId: null,
            },
            at,
            designateId,
          );
        } else if (s.state === "active") {
          const pauseId = randomUUID();
          const pauseCmd: PostingCommand = {
            requestId: pauseId,
            action: "deactivate",
            instanceId: s.instanceId,
            expectedRevision: s.revision,
            reason: raw,
            review: null,
          };
          tx.run("INSERT INTO posting_requests VALUES(?,?,?,?)", [
            pauseId,
            actor.staffId,
            hashPosting(pauseCmd),
            this.protection.seal(serial(pauseCmd)),
          ]);
          tx.run("DELETE FROM posting_local_binding");
          s = appendPostingEvent(
            tx,
            {
              action: "deactivate",
              previous: s,
              next: { ...s, state: "disabled" },
              actor,
              reason: raw,
              command: pauseCmd,
              archiveId: null,
            },
            at,
            pauseId,
          );
        }
        const identity = this.owner.identity(tx)!;
        const readiness: PostingReadiness = {
          technical: "Verified packaged workstation artifact",
          recovery: "Protected backup/restore configured",
          human: "Shop owner confirmed on workstation",
          opening: "Opening stock and rates managed by owner",
          singleWriter: "Single shop workstation confirmed",
        };
        const reviewBase = {
          instanceId: s.instanceId,
          revision: s.revision,
          expectedDigest: installed.digest,
          sourceCommit: verified.sourceCommit,
          readiness,
          contextDigest: hashPosting({
            profile: path.resolve(this.runtime.profile).toLowerCase(),
            namespace: this.runtime.namespace,
            ownerId: identity.owner_id,
            branchId: identity.branch_id,
            deviceId: identity.device_id,
          }),
        };
        const review: PostingReview = {
          ...reviewBase,
          digest: hashPosting(reviewBase),
        };
        const requestId = randomUUID();
        const command: PostingCommand = {
          requestId,
          action: "activate",
          instanceId: s.instanceId,
          expectedRevision: s.revision,
          reason: raw,
          review,
        };
        const next: PostingState = {
          ...s,
          purpose: "operational",
          state: "active",
          workstationId: randomUUID(),
          expectedDigest: installed.digest,
          sourceCommit: verified.sourceCommit,
        };
        tx.run("INSERT INTO posting_requests VALUES(?,?,?,?)", [
          requestId,
          actor.staffId,
          hashPosting(command),
          this.protection.seal(serial(command)),
        ]);
        tx.run("INSERT OR REPLACE INTO posting_local_binding VALUES(1,?)", [
          this.protection.seal(
            serial({
              instanceId: s.instanceId,
              workstationId: next.workstationId,
              profile: path.resolve(this.runtime.profile).toLowerCase(),
              expectedDigest: installed.digest,
              sourceCommit: verified.sourceCommit,
              ownerId: identity.owner_id,
              branchId: identity.branch_id,
              deviceId: identity.device_id,
            }),
          ),
        ]);
        appendPostingEvent(
          tx,
          {
            action: "activate",
            previous: s,
            next,
            actor,
            reason: raw,
            command,
            archiveId: null,
          },
          at,
          requestId,
        );
        return this.status(tx);
      },
      undefined,
      async () => {
        await this.#browserEmpty();
      },
    );
  }
  /** Clean 1-step owner pause of live financial posting (allowed even if recovery-locked). */
  async deactivateLive(reasonInput: unknown, credential: string) {
    const raw =
      typeof reasonInput === "string" && reasonInput.trim()
        ? reasonInput.trim()
        : "Shop owner paused live mode";
    if (
      raw.length > 300 ||
      [...raw].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)
    )
      return failPosting("posting_invalid");
    return this.owner.run("change_posting", credential, (tx, actor, at) => {
      verifyPostingJournal(tx, this.protection);
      const s = readPostingState(tx);
      if (this.runtime.namespace !== "operational" || s.purpose === "synthetic")
        return failPosting("posting_blocked");
      if (s.state !== "active") return failPosting("posting_stale");
      const requestId = randomUUID();
      const command: PostingCommand = {
        requestId,
        action: "deactivate",
        instanceId: s.instanceId,
        expectedRevision: s.revision,
        reason: raw,
        review: null,
      };
      const next: PostingState = { ...s, state: "disabled" };
      this.#verifiedArtifact = null;
      tx.run("INSERT INTO posting_requests VALUES(?,?,?,?)", [
        requestId,
        actor.staffId,
        hashPosting(command),
        this.protection.seal(serial(command)),
      ]);
      tx.run("DELETE FROM posting_local_binding");
      appendPostingEvent(
        tx,
        {
          action: "deactivate",
          previous: s,
          next,
          actor,
          reason: raw,
          command,
          archiveId: null,
        },
        at,
        requestId,
      );
      return this.status(tx);
    });
  }
}

/** Only the fresh restore worker calls this; source journal is preserved. */
export function disableRestoredPosting(
  db: SqliteExecutor,
  archiveId: string,
  at: string,
  synthetic = false,
  sourceKnown = true,
) {
  const s = readPostingState(db);
  db.run("DELETE FROM posting_local_binding");
  return appendPostingEvent(
    db,
    {
      action: "restore_disabled",
      previous: s,
      next: {
        ...s,
        instanceId: randomUUID(),
        sourceInstanceId: sourceKnown ? s.instanceId : null,
        workstationId: null,
        state: "disabled",
        purpose: synthetic ? "synthetic" : s.purpose,
      },
      actor: null,
      reason: "Restored target requires separate activation",
      command: null,
      archiveId,
    },
    at,
    null,
  );
}
