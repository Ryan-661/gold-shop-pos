import { randomUUID } from "node:crypto";
import { OwnerSessions, type OwnerProof } from "./ownerSession.js";
import type { PostingPolicy } from "./posting/policy.js";
import { instant, later } from "../src/core/gold/shopRateEvidence.js";
import {
  AuthorizationDeniedError,
  validateTrustedSessionRecords,
  type TrustedSession,
} from "../src/services/trustedAuthorization.js";
import type { AuthenticatedContext } from "../src/services/ports.js";
import type {
  SqliteConnection,
  SqliteExecutor,
  SqliteRow,
  SqliteTransaction,
} from "./storage/sqlite.js";
import {
  capturePassphrase,
  verifyOwnerCredential,
} from "./rates/credentials.js";

export class LocalOwnerFailure extends Error {
  readonly code: "not_enrolled" | "clock_blocked";
  constructor(code: "not_enrolled" | "clock_blocked") {
    super(code);
    this.code = code;
  }
}
function text(value: unknown): string {
  if (typeof value !== "string" || !value.trim())
    throw new AuthorizationDeniedError();
  return value;
}
export type LocalOwnerOperation =
  | "read_stocktaking"
  | "write_stocktaking"
  | "read_corrections"
  | "write_corrections"
  | "publish_shop_rate"
  | "reconfirm_shop_rate"
  | "register_inventory"
  | "finalize_jewelry_sale"
  | "read_jewelry_sales"
  | "print_jewelry_sale"
  | "prepare_pawn"
  | "commit_pawn"
  | "abandon_pawn"
  | "read_pawns"
  | "print_pawn"
  | "read_books"
  | "read_exchanges"
  | "write_exchange"
  | "print_exchange"
  | "abandon_exchange"
  | "read_buybacks"
  | "write_buyback"
  | "print_buyback"
  | "abandon_buyback"
  | "read_operations_desk"
  | "write_books"
  | "abandon_books"
  | "abandon_corrections"
  | "inspect_posting"
  | "prepare_posting"
  | "change_posting"
  | "write_shop_profile"
  | "register_inventory_bulk"
  | "export_csv"
  | "read_expenses"
  | "write_expense"
  | "abandon_expense"
  | "read_media"
  | "write_media";
// Recovery does not grant a remembered privileged session or posting permission.
type RecoveryOperation =
  "backup_profile" | "confirm_recovery_continuity" | "restore_profile";
type Synchronous<T> = T extends PromiseLike<unknown> ? never : T;

/** One enrolled identity and throttle; main-process sessions and scoped fresh proofs.
 * Main-process only; no renderer token, role default or rate permission is reused.
 */
export class LocalOwnerAuthority {
  #sessions: OwnerSessions | undefined;
  // Synchronous and scoped: session validation participates in the same transaction.
  #executor: SqliteExecutor | undefined;
  get sessions() {
    return this.#sessions;
  }
  enableSessions(
    profile: string,
    windowId: number,
    clock?: () => number,
    limits?: ConstructorParameters<typeof OwnerSessions>[4],
  ) {
    if (this.#sessions) throw new AuthorizationDeniedError();
    this.#sessions = new OwnerSessions(
      profile,
      windowId,
      {
        authenticate: (credential, lifetime) =>
          this.#authenticate(credential, lifetime),
        validate: (proof) =>
          this.#authorize(
            this.#executor ?? this.#connection,
            proof.before,
            proof.session,
            this.now(this.identity()),
          ),
        enrolled: () => !!this.identity(),
      },
      clock,
      limits,
    );
    return this.#sessions;
  }
  /** Dynamic financial operations call this using captured or stored commands inside the transaction. */
  requireFresh() {
    this.#sessions?.requireFresh();
  }
  #posting: PostingPolicy | undefined;
  get posting() {
    return this.#posting;
  }
  isLiveOperational() {
    return this.#posting?.isLiveOperational?.() ?? false;
  }
  bindPosting(policy: PostingPolicy) {
    if (this.#posting) throw new AuthorizationDeniedError();
    this.#posting = policy;
  }
  readonly #connection: SqliteConnection;
  readonly #clock: () => string;
  #observed = "";
  #busy = false;
  #maintenance = false;
  beginMaintenance() {
    if (this.#maintenance) throw new AuthorizationDeniedError();
    this.#maintenance = true;
  }
  endMaintenance() {
    this.#maintenance = false;
  }
  assertWritable(tx: SqliteExecutor = this.#connection) {
    if (
      this.#maintenance ||
      (tx.get(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='recovery_control'",
      ) &&
        tx.get("SELECT locked FROM recovery_control WHERE singleton=1")
          ?.locked !== 0n)
    )
      throw new AuthorizationDeniedError();
  }
  constructor(connection: SqliteConnection, clock: () => string) {
    this.#connection = connection;
    this.#clock = clock;
  }
  identity(
    db: SqliteExecutor = this.#executor ?? this.#connection,
  ): SqliteRow | undefined {
    return db.get("SELECT * FROM rate_identity WHERE singleton=1");
  }
  now(identity?: SqliteRow): string {
    const at = this.#clock();
    instant(at);
    for (const previous of [this.#observed, identity?.clock_highwater])
      if (previous && later(instant(previous), instant(at)))
        throw new LocalOwnerFailure("clock_blocked");
    this.#observed = at;
    return at;
  }
  #authorize(
    tx: SqliteExecutor,
    before: SqliteRow,
    session: TrustedSession,
    at: string,
  ): AuthenticatedContext {
    const current = this.identity(tx);
    if (
      !current ||
      current.salt !== before.salt ||
      current.verifier !== before.verifier ||
      current.owner_id !== before.owner_id
    )
      throw new AuthorizationDeniedError();
    const context = validateTrustedSessionRecords(
      {
        sessionReference: session.reference,
        branchId: session.branchId,
        deviceId: session.deviceId,
      },
      {
        session,
        staff: {
          staffId: current.owner_id,
          active: current.staff_active === 1n,
        },
        device: {
          deviceId: current.device_id,
          branchId: current.branch_id,
          active: current.device_active === 1n,
        },
        membership: {
          staffId: current.owner_id,
          branchId: current.branch_id,
          active: current.membership_active === 1n,
        },
      },
      at,
    );
    // Explicit enrolled owner binding, not a shop-rate permission or caller claim.
    if (
      current.owner_active !== 1n ||
      context.staffId !== current.owner_id ||
      context.branchId !== current.branch_id
    )
      throw new AuthorizationDeniedError();
    return context;
  }
  async #authenticate(
    credential: string,
    lifetime: number,
  ): Promise<OwnerProof> {
    const passphrase = capturePassphrase(credential),
      before = this.identity();
    if (!before) throw new LocalOwnerFailure("not_enrolled");
    const start = this.now(before);
    if (later(instant(text(before.blocked_until)), instant(start)))
      throw new AuthorizationDeniedError();
    this.#connection.transaction((tx) =>
      tx.run("UPDATE rate_identity SET blocked_until=? WHERE singleton=1", [
        new Date(Date.parse(start) + 1000).toISOString(),
      ]),
    );
    if (
      !(await verifyOwnerCredential(passphrase, before.salt, before.verifier))
    )
      throw new AuthorizationDeniedError();
    const issuedAtUtc = this.now(before);
    const session: TrustedSession = Object.freeze({
      reference: randomUUID(),
      sessionId: randomUUID(),
      staffId: text(before.owner_id),
      branchId: text(before.branch_id),
      deviceId: text(before.device_id),
      active: true,
      revoked: false,
      issuedAtUtc,
      expiresAtUtc: new Date(Date.parse(issuedAtUtc) + lifetime).toISOString(),
    });
    this.#authorize(this.#connection, before, session, issuedAtUtc);
    return { before, session };
  }
  async run<T>(
    operation: LocalOwnerOperation | RecoveryOperation,
    credential: string,
    body: (
      tx: SqliteTransaction,
      actor: AuthenticatedContext,
      at: string,
    ) => Synchronous<T>,
    final?: (value: T, at: string, tx: SqliteTransaction) => boolean,
    preflight?: () => Promise<void>,
  ): Promise<T> {
    if (
      ![
        "read_corrections",
        "read_stocktaking",
        "write_stocktaking",
        "write_corrections",
        "publish_shop_rate",
        "reconfirm_shop_rate",
        "register_inventory",
        "finalize_jewelry_sale",
        "read_jewelry_sales",
        "print_jewelry_sale",
        "prepare_pawn",
        "commit_pawn",
        "abandon_pawn",
        "read_pawns",
        "print_pawn",
        "read_books",
        "read_exchanges",
        "print_exchange",
        "read_buybacks",
        "print_buyback",
        "read_operations_desk",
        "write_books",
        "write_buyback",
        "write_exchange",
        "backup_profile",
        "confirm_recovery_continuity",
        "restore_profile",
        "abandon_books",
        "abandon_buyback",
        "abandon_exchange",
        "abandon_corrections",
        "inspect_posting",
        "prepare_posting",
        "change_posting",
        "write_shop_profile",
        "register_inventory_bulk",
        "export_csv",
        "read_expenses",
        "write_expense",
        "abandon_expense",
        "read_media",
        "write_media",
      ].includes(operation)
    )
      throw new AuthorizationDeniedError();
    credential = capturePassphrase(credential);
    const postingBinding = this.#posting?.capture(operation);
    if (this.#maintenance) throw new AuthorizationDeniedError();
    if (this.#busy) throw new AuthorizationDeniedError();
    this.#busy = true;
    try {
      const { before, session } = this.#sessions
        ? await this.#sessions.proof(operation, credential)
        : await this.#authenticate(credential, 30000);
      credential = "";
      await this.#posting?.preflight(operation);
      await preflight?.();
      if (postingBinding !== undefined)
        this.#posting?.check(operation, this.#connection, postingBinding);
      return this.#connection.transaction<T>((tx) => {
        this.#executor = tx;
        try {
          const at = this.now(this.identity(tx));
          this.#sessions?.assertRequest();
          const actor = this.#authorize(tx, before, session, at);
          if (postingBinding !== undefined)
            this.#posting?.check(operation, tx, postingBinding);
          if (
            [
              "publish_shop_rate",
              "reconfirm_shop_rate",
              "write_stocktaking",
              "register_inventory",
              "finalize_jewelry_sale",
              "prepare_pawn",
              "commit_pawn",
              "abandon_pawn",
              "write_books",
              "write_buyback",
              "write_exchange",
              "write_corrections",
              "abandon_books",
              "abandon_buyback",
              "abandon_exchange",
              "abandon_corrections",
              "write_shop_profile",
              "register_inventory_bulk",
              "write_expense",
              "abandon_expense",
              "write_media",
            ].includes(operation)
          )
            this.assertWritable(tx);
          if (
            [
              "register_inventory",
              "register_inventory_bulk",
              "finalize_jewelry_sale",
              "prepare_pawn",
              "commit_pawn",
              "write_books",
              "write_buyback",
              "write_exchange",
              "write_expense",
            ].includes(operation) &&
            tx.get(
              "SELECT name FROM sqlite_master WHERE type='table' AND name='correction_pending'",
            ) &&
            tx.get(
              "SELECT p.id FROM correction_pending p LEFT JOIN correction_resolutions r ON r.id=p.id WHERE r.id IS NULL",
            )
          )
            throw new AuthorizationDeniedError();
          if (
            [
              "finalize_jewelry_sale",
              "prepare_pawn",
              "commit_pawn",
              "write_books",
              "write_buyback",
              "write_corrections",
              "write_expense",
            ].includes(operation) &&
            tx.get(
              "SELECT name FROM sqlite_master WHERE type='table' AND name='exchange_pending'",
            ) &&
            tx.get(
              "SELECT p.id FROM exchange_pending p LEFT JOIN exchange_resolutions r ON r.id=p.id WHERE r.id IS NULL",
            )
          )
            throw new AuthorizationDeniedError();
          const value = body(tx, actor, at);
          if (value && typeof value === "object" && "then" in value)
            throw new AuthorizationDeniedError();
          const finished = this.now(this.identity(tx));
          this.#authorize(tx, before, session, finished);
          this.#sessions?.assertRequest();
          if (
            [
              "publish_shop_rate",
              "reconfirm_shop_rate",
              "write_stocktaking",
              "register_inventory",
              "finalize_jewelry_sale",
              "prepare_pawn",
              "commit_pawn",
              "abandon_pawn",
              "write_books",
              "write_buyback",
              "write_exchange",
              "write_corrections",
              "abandon_books",
              "abandon_buyback",
              "abandon_exchange",
              "abandon_corrections",
              "write_shop_profile",
              "register_inventory_bulk",
              "write_expense",
              "abandon_expense",
              "write_media",
            ].includes(operation)
          )
            this.assertWritable(tx);
          let updateClock =
            operation !== "export_csv" &&
            operation !== "read_expenses" &&
            operation !== "read_media" &&
            (!final || final(value, finished, tx));
          if (postingBinding !== undefined)
            this.#posting?.check(operation, tx, postingBinding);
          // Artifact I/O must not extend a short owner proof or bypass a date boundary.
          const completed = this.#posting
            ? this.now(this.identity(tx))
            : finished;
          if (this.#posting) {
            this.#authorize(tx, before, session, completed);
            if (final && completed !== finished)
              updateClock = final(value, completed, tx);
            this.#authorize(tx, before, session, this.now(this.identity(tx)));
            this.#sessions?.assertRequest();
            if (postingBinding !== undefined)
              this.#posting.check(operation, tx, postingBinding, false);
          }
          if (updateClock)
            tx.run(
              "UPDATE rate_identity SET clock_highwater=? WHERE singleton=1",
              [completed],
            );
          return value;
        } finally {
          this.#executor = undefined;
        }
      });
    } finally {
      this.#busy = false;
    }
  }
}
