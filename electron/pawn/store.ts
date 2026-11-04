import { createHash, randomUUID } from "node:crypto";
import { canonicalEvidence } from "../../src/core/operations/canonicalEvidence.js";
import {
  correctionRecords,
  verifyCorrectionContext,
} from "../corrections/evidence.js";
import type { CorrectionContext } from "../../src/core/operations/ownerCorrections.js";
import type { OperationsPawnInput } from "../../src/core/operations/operationsDesk.js";
import {
  assessPawn,
  capturePawnCommand,
  capturePawnDraft,
  createPawnContract,
  initialPawnState,
  pawnFail,
  pawnId,
  pawnMoney,
  pawnPolicy,
  planPawnAction,
  PawnError,
  type PawnCommand,
  type PawnContract,
  type PawnPlan,
  type PawnState,
} from "../../src/core/pawn/desk.js";
import { freezeInventory } from "../../src/core/gold/inventoryRegistration.js";
import {
  captureWeightStandard,
  MY_GOLD_WEIGHT_STANDARD,
  type WeightStandardSnapshot,
} from "../../src/core/gold/weightStandard.js";
import { myanmarRateDate } from "../../src/core/gold/shopRateDay.js";
import { instant, later } from "../../src/core/gold/shopRateEvidence.js";
import { formatDocumentReference } from "../../src/core/documentReference.js";
import type { PurityGradeSnapshot } from "../../src/core/gold/purity.js";
import {
  LocalOwnerFailure,
  type LocalOwnerAuthority,
  type LocalOwnerOperation,
} from "../localOwner.js";
import { AuthorizationDeniedError } from "../../src/services/trustedAuthorization.js";
import type { AuthenticatedContext } from "../../src/services/ports.js";
import type {
  PawnDetail,
  PawnEvent,
  PawnPaymentReversal,
  PawnOutcome,
  PawnPrepared,
  PawnRecovery,
  PawnWorkspace,
} from "../../src/services/pawnDesk.js";
import type { BookTransaction } from "../../src/core/operations/dailyBooks.js";
import type { SaleEvidenceProtection } from "../sales/store.js";
import type {
  SqliteConnection,
  SqliteExecutor,
  SqliteRow,
  SqliteTransaction,
} from "../storage/sqlite.js";

/** Internal canonical serialization of captured/generated data, including exact arrays. */
export function pawnSerialize(value: unknown): string {
  const text = canonicalEvidence(value);
  if (typeof text !== "string" || Buffer.byteLength(text) > 262144)
    return pawnFail("pawn_storage_unavailable");
  return text;
}
const equal = (a: unknown, b: unknown) => pawnSerialize(a) === pawnSerialize(b);
const hash = (c: PawnCommand) =>
  createHash("sha256").update(pawnSerialize(c)).digest("hex");
function text(row: SqliteRow, key: string) {
  const v = row[key];
  if (typeof v !== "string") return pawnFail("pawn_storage_unavailable");
  return v;
}
interface PendingEvidence {
  readonly command: PawnCommand;
  readonly policy: ReturnType<typeof pawnPolicy>;
  readonly standard: WeightStandardSnapshot;
  readonly prepared: PawnPrepared;
}
type Sync<T> = T extends PromiseLike<unknown> ? never : T;

export class PawnStore {
  constructor(
    readonly connection: SqliteConnection,
    readonly owner: LocalOwnerAuthority,
    readonly protection: SaleEvidenceProtection,
    readonly developmentLab: boolean,
    readonly restoredReadOnly = false,
  ) {}
  get enabled() {
    return this.owner.posting?.canPost() ?? this.developmentLab;
  }
  #enabled() {
    if (!this.enabled) pawnFail("pawn_disabled");
  }
  #readable() {
    if (
      !this.developmentLab &&
      !this.restoredReadOnly &&
      !this.owner.posting?.canRead()
    )
      pawnFail("pawn_disabled");
  }
  #seal(v: unknown) {
    return this.protection.seal(pawnSerialize(v));
  }
  #open(v: unknown): Record<string, unknown> {
    if (!(v instanceof Uint8Array) || v.byteLength > 262144)
      return pawnFail("pawn_storage_unavailable");
    const raw = this.protection.open(v);
    if (Buffer.byteLength(raw) > 262144)
      return pawnFail("pawn_storage_unavailable");
    const data: unknown = JSON.parse(raw);
    if (!data || typeof data !== "object" || Array.isArray(data))
      return pawnFail("pawn_storage_unavailable");
    return data as Record<string, unknown>;
  }
  async #run<T>(
    op: LocalOwnerOperation,
    credential: string,
    body: (
      tx: SqliteTransaction,
      actor: AuthenticatedContext,
      at: string,
    ) => Sync<T>,
    final?: (v: T, at: string, tx: SqliteTransaction) => boolean,
  ): Promise<T> {
    try {
      return await this.owner.run(op, credential, body, final);
    } catch (e) {
      if (e instanceof PawnError || e instanceof AuthorizationDeniedError)
        throw e;
      if (e instanceof LocalOwnerFailure)
        return pawnFail(
          e.code === "clock_blocked"
            ? "pawn_clock_blocked"
            : "authorization_denied",
        );
      return pawnFail("pawn_storage_unavailable");
    }
  }
  status() {
    return {
      enabled: this.enabled,
      date: myanmarRateDate(this.owner.now(this.owner.identity())),
      locked:
        this.connection.get(
          "SELECT locked FROM recovery_control WHERE singleton=1",
        )?.locked !== 0n,
    };
  }
  #actor(db: SqliteExecutor): AuthenticatedContext {
    const row = this.owner.identity(db);
    if (!row) return pawnFail("pawn_storage_unavailable");
    return {
      staffId: pawnId(row.owner_id),
      branchId: pawnId(row.branch_id),
      deviceId: pawnId(row.device_id),
      sessionId: "recovery-verification-only",
    };
  }
  #contract(row: SqliteRow, actor: AuthenticatedContext): PawnContract {
    const raw = this.#open(row.evidence);
    const contract = createPawnContract(
      capturePawnDraft(raw.draft),
      {
        id: pawnId(row.id),
        branchId: actor.branchId,
        actorId: actor.staffId,
        deviceId: actor.deviceId,
        reference: text(row, "reference"),
        counter: text(row, "counter"),
        atUtc: text(row, "at_utc"),
      },
      raw.policy,
      raw.weightStandard as WeightStandardSnapshot,
      raw.purity as PurityGradeSnapshot | null,
    );
    if (
      row.branch_id !== actor.branchId ||
      contract.reference !==
        formatDocumentReference(
          "pawn_ticket",
          BigInt(pawnMoney(contract.counter, true)),
        ) ||
      !equal(contract, raw)
    )
      return pawnFail("pawn_storage_unavailable");
    return contract;
  }
  #load(
    tx: SqliteExecutor,
    id: string,
    actor: AuthenticatedContext,
    through?: string,
  ): {
    state: PawnState;
    events: PawnEvent[];
    paymentReversals: PawnPaymentReversal[];
    beforePayment: PawnState | null;
    latestAtUtc: string;
  } {
    const row = tx.get("SELECT * FROM pawn_contracts WHERE id=?", [id]);
    if (!row) return pawnFail("pawn_unavailable");
    const contract = this.#contract(row, actor),
      events: PawnEvent[] = [],
      paymentReversals: PawnPaymentReversal[] = [];
    let state = initialPawnState(contract),
      beforePayment: PawnState | null = null,
      previous = contract.atUtc;
    const rows = tx.all(
      "SELECT * FROM pawn_events WHERE contract_id=? ORDER BY revision",
      [id],
    );
    if (rows.length === 0 || rows.length > 10000)
      return pawnFail("pawn_storage_unavailable");
    const corrections = correctionRecords(tx, this.protection, "pawn", id);
    const timeline = [
      ...rows.map((eventRow) => ({
        revision: eventRow.revision as bigint,
        eventRow,
        correction: undefined,
      })),
      ...corrections.map((correction) => ({
        revision: BigInt(correction.plan.revision),
        eventRow: undefined,
        correction,
      })),
    ].sort((a, b) =>
      a.revision < b.revision ? -1 : a.revision > b.revision ? 1 : 0,
    );
    for (const entry of timeline) {
      if (through !== undefined && BigInt(state.revision) >= BigInt(through))
        break;
      if (entry.correction) {
        const r = entry.correction,
          lastEvent = events.at(-1);
        if (
          !lastEvent ||
          entry.revision !== BigInt(state.revision) + 1n ||
          later(instant(previous), instant(r.atUtc))
        )
          return pawnFail("pawn_storage_unavailable");
        const context: CorrectionContext = {
          kind: "pawn",
          targetId: id,
          reference: contract.reference,
          revision: state.revision,
          state,
          lastEvent,
          beforePayment:
            state.revision === lastEvent.revision ? beforePayment : null,
        };
        verifyCorrectionContext(r, context);
        if (!r.plan.pawnAfter) return pawnFail("pawn_storage_unavailable");
        if (r.command.operation === "reverse")
          paymentReversals.push(
            freezeInventory({
              id: r.id,
              paymentEventId: lastEvent.id,
              revision: r.plan.revision,
              atUtc: r.atUtc,
              reason: r.command.reason,
              refund: r.plan.refund,
              principalRefunded: r.plan.principal,
              interestRefunded: r.plan.interest,
              principalAfter: r.plan.pawnAfter.principal,
              dueDateAfter: r.plan.pawnAfter.dueDate,
            }),
          );
        state = r.plan.pawnAfter;
        previous = r.atUtc;
        continue;
      }
      const eventRow = entry.eventRow!;
      const raw = this.#open(eventRow.evidence),
        command = capturePawnCommand(raw.command),
        at = text(eventRow, "at_utc");
      if (through !== undefined && BigInt(state.revision) >= BigInt(through))
        break;
      if (
        later(instant(previous), instant(at)) ||
        eventRow.actor_id !== actor.staffId ||
        eventRow.branch_id !== actor.branchId ||
        eventRow.device_id !== actor.deviceId ||
        command.contractId !== id ||
        (state.revision === "0") !== (command.operation === "create") ||
        eventRow.revision !== BigInt(state.revision) + 1n ||
        eventRow.operation !== command.operation
      )
        return pawnFail("pawn_storage_unavailable");
      if (
        command.operation === "create" &&
        (!equal(command.draft, contract.draft) || at !== contract.atUtc)
      )
        return pawnFail("pawn_storage_unavailable");
      const plan = planPawnAction(state, command, at);
      const event: PawnEvent = {
        id: pawnId(eventRow.id),
        contractId: id,
        revision: plan.state.revision,
        actorId: actor.staffId,
        branchId: actor.branchId,
        deviceId: actor.deviceId,
        atUtc: at,
        command,
        financial: plan.financial,
        dueDateAfter: plan.state.dueDate,
        principalAfter: plan.state.principal,
      };
      if (!equal(event, raw)) return pawnFail("pawn_storage_unavailable");
      const retry = tx.get("SELECT * FROM pawn_retries WHERE id=?", [
        command.retryId,
      ]);
      if (
        !retry ||
        retry.event_id !== event.id ||
        retry.actor_id !== actor.staffId ||
        retry.payload_hash !== hash(command)
      )
        return pawnFail("pawn_storage_unavailable");
      const payment = tx.get("SELECT * FROM pawn_payments WHERE event_id=?", [
        event.id,
      ]);
      if (
        command.operation === "return"
          ? !!payment
          : !payment ||
            !equal(this.#open(payment.evidence), {
              payment: command.payment,
              financial: event.financial,
            })
      )
        return pawnFail("pawn_storage_unavailable");
      const custody = tx.get("SELECT * FROM pawn_custody WHERE event_id=?", [
        event.id,
      ]);
      if (command.operation === "create" || command.operation === "return") {
        if (
          !custody ||
          custody.contract_id !== id ||
          custody.operation !==
            (command.operation === "create" ? "accept" : "return")
        )
          return pawnFail("pawn_storage_unavailable");
      } else if (custody) return pawnFail("pawn_storage_unavailable");
      beforePayment = state;
      state = plan.state;
      previous = at;
      events.push(freezeInventory(event));
    }
    if (through !== undefined && state.revision !== through)
      return pawnFail("pawn_stale");
    return {
      state,
      events,
      paymentReversals,
      beforePayment,
      latestAtUtc: previous,
    };
  }
  /** Trusted historical/current projection for the correction service, never renderer-supplied state. */
  correctionContext(
    tx: SqliteExecutor,
    id: string,
    through?: string,
  ): CorrectionContext {
    const loaded = this.#load(tx, id, this.#actor(tx), through),
      lastEvent = loaded.events.at(-1)!;
    return freezeInventory({
      kind: "pawn",
      targetId: id,
      reference: loaded.state.contract.reference,
      revision: loaded.state.revision,
      state: loaded.state,
      lastEvent,
      beforePayment:
        loaded.state.revision === lastEvent.revision
          ? loaded.beforePayment
          : null,
    });
  }
  #sequence(tx: SqliteExecutor) {
    const next = tx.get(
        "SELECT next_counter FROM pawn_sequence WHERE singleton=1",
      )?.next_counter,
      count = tx.get("SELECT count(*) AS n FROM pawn_contracts")?.n;
    if (
      typeof next !== "string" ||
      !/^[1-9][0-9]{0,29}$/.test(next) ||
      typeof count !== "bigint" ||
      count > 100000n ||
      BigInt(next) !== count + 1n
    )
      return pawnFail("pawn_storage_unavailable");
    const rows = tx.all(
      "SELECT counter,reference FROM pawn_contracts ORDER BY length(counter),counter",
    );
    rows.forEach((r, i) => {
      if (
        r.counter !== (BigInt(i) + 1n).toString() ||
        r.reference !== formatDocumentReference("pawn_ticket", BigInt(i) + 1n)
      )
        pawnFail("pawn_storage_unavailable");
    });
    return BigInt(next);
  }
  #plan(
    tx: SqliteExecutor,
    command: PawnCommand,
    actor: AuthenticatedContext,
    at: string,
    context: {
      policy: unknown;
      standard: WeightStandardSnapshot;
      purity?: PurityGradeSnapshot | null;
    },
    historical = false,
    counter?: bigint,
  ): PawnPlan {
    if (command.date !== myanmarRateDate(at))
      return pawnFail("pawn_date_changed");
    let state: PawnState;
    if (command.operation === "create") {
      if (
        !historical &&
        tx.get("SELECT id FROM pawn_contracts WHERE id=?", [command.contractId])
      )
        return pawnFail("pawn_stale");
      const contract = createPawnContract(
        command.draft,
        {
          id: command.contractId,
          reference: counter
            ? formatDocumentReference("pawn_ticket", counter)
            : "",
          counter: counter?.toString() ?? "0",
          actorId: actor.staffId,
          branchId: actor.branchId,
          deviceId: actor.deviceId,
          atUtc: at,
        },
        context.policy,
        context.standard,
        context.purity,
      );
      state = initialPawnState(contract);
    } else {
      const prior = this.#load(
        tx,
        command.contractId,
        actor,
        historical ? command.expectedRevision : undefined,
      );
      if (later(instant(prior.latestAtUtc), instant(at)))
        return pawnFail("pawn_storage_unavailable");
      state = prior.state;
    }
    return planPawnAction(state, command, at);
  }
  #pending(
    tx: SqliteExecutor,
    id: string,
    actor: AuthenticatedContext,
  ): PendingEvidence {
    const row = tx.get("SELECT * FROM pawn_pending WHERE id=?", [id]);
    if (!row) return pawnFail("pawn_pending_required");
    const raw = this.#open(row.evidence),
      command = capturePawnCommand(raw.command),
      policy = pawnPolicy(raw.policy),
      standard = captureWeightStandard(raw.standard as WeightStandardSnapshot);
    if (
      command.retryId !== id ||
      row.actor_id !== actor.staffId ||
      row.branch_id !== actor.branchId ||
      row.device_id !== actor.deviceId ||
      row.payload_hash !== hash(command)
    )
      return pawnFail("pawn_storage_unavailable");
    const plan = this.#plan(
      tx,
      command,
      actor,
      text(row, "at_utc"),
      {
        policy,
        standard,
        purity: (raw.prepared as PawnPrepared)?.state?.contract?.purity,
      },
      true,
    );
    const prepared: PawnPrepared = {
      id,
      command,
      financial: plan.financial,
      state: plan.state,
    };
    if (!equal(raw, { command, policy, standard, prepared }))
      return pawnFail("pawn_storage_unavailable");
    return freezeInventory({ command, policy, standard, prepared });
  }
  /** Trusted transaction-scoped validated pawns + corrections for Operations Desk v1. */
  validatedPawns(
    tx: SqliteExecutor = this.connection,
    atDate: string,
    alreadyVerified = false,
  ): readonly OperationsPawnInput[] {
    if (!alreadyVerified) this.verifyRecovery(tx);
    const actor = this.#actor(tx);
    const rows = tx.all(
      "SELECT id FROM pawn_contracts ORDER BY length(counter),counter",
    );
    return freezeInventory(
      rows.map((row) => {
        const id = text(row, "id");
        const loaded = this.#load(tx, id, actor);
        return {
          state: loaded.state,
          assessment: assessPawn(loaded.state, atDate),
          events: loaded.events,
          paymentReversals: loaded.paymentReversals,
          corrections: correctionRecords(tx, this.protection, "pawn", id),
        };
      }),
    );
  }
  verifyRecovery(db: SqliteExecutor = this.connection) {
    const actor = this.#actor(db),
      next = this.#sequence(db),
      rows = db.all(
        "SELECT * FROM pawn_contracts ORDER BY length(counter),counter",
      );
    const highwater = instant(this.owner.identity(db)?.clock_highwater);
    for (const table of [
      "pawn_contracts",
      "pawn_events",
      "pawn_pending",
      "pawn_pending_resolutions",
    ] as const)
      for (const row of db.all(`SELECT at_utc FROM ${table}`))
        if (later(instant(text(row, "at_utc")), highwater))
          return pawnFail("pawn_storage_unavailable");
    let eventCount = 0n,
      paymentCount = 0n,
      custodyCount = 0n;
    for (const row of rows) {
      const detail = this.#load(db, text(row, "id"), actor);
      eventCount += BigInt(detail.events.length);
      for (const e of detail.events) {
        if (e.command.operation !== "return") paymentCount++;
        if (
          e.command.operation === "return" ||
          e.command.operation === "create"
        )
          custodyCount++;
      }
    }
    for (const [table, n] of [
      ["pawn_events", eventCount],
      ["pawn_retries", eventCount],
      ["pawn_payments", paymentCount],
      ["pawn_custody", custodyCount],
    ] as const)
      if (db.get(`SELECT count(*) AS n FROM ${table}`)?.n !== n)
        return pawnFail("pawn_storage_unavailable");
    const pending = db.all("SELECT * FROM pawn_pending");
    if (pending.length > 100000) return pawnFail("pawn_storage_unavailable");
    let unresolved = 0;
    for (const p of pending) {
      const id = text(p, "id"),
        e = this.#pending(db, id, actor),
        resolution = db.get(
          "SELECT * FROM pawn_pending_resolutions WHERE id=?",
          [id],
        ),
        retry = db.get("SELECT * FROM pawn_retries WHERE id=?", [id]);
      if (resolution) {
        if (
          resolution.actor_id !== actor.staffId ||
          later(instant(text(p, "at_utc")), instant(text(resolution, "at_utc")))
        )
          return pawnFail("pawn_storage_unavailable");
        if (
          resolution.operation === "committed"
            ? !retry ||
              retry.event_id !== resolution.event_id ||
              db.get("SELECT at_utc FROM pawn_events WHERE id=?", [
                retry.event_id!,
              ])?.at_utc !== resolution.at_utc
            : resolution.operation !== "abandoned" ||
              !!retry ||
              resolution.event_id !== null
        )
          return pawnFail("pawn_storage_unavailable");
      } else {
        if (retry) return pawnFail("pawn_storage_unavailable");
        unresolved++;
      }
      if (hash(e.command) !== p.payload_hash)
        return pawnFail("pawn_storage_unavailable");
    }
    if (
      unresolved > 1 ||
      db.get("SELECT count(*) AS n FROM pawn_pending_resolutions")?.n !==
        BigInt(pending.length - unresolved) ||
      eventCount !==
        db.get(
          "SELECT count(*) AS n FROM pawn_pending_resolutions WHERE operation='committed'",
        )?.n
    )
      return pawnFail("pawn_storage_unavailable");
    const last = rows.at(-1);
    const lastEvent = db.get(
      "SELECT at_utc FROM pawn_events ORDER BY rowid DESC LIMIT 1",
    );
    return freezeInventory({
      contracts: rows.length,
      events: eventCount.toString(),
      nextCounter: next.toString(),
      lastReference: last ? text(last, "reference") : null,
      lastAtUtc: last ? text(last, "at_utc") : null,
      lastEventAtUtc: lastEvent ? text(lastEvent, "at_utc") : null,
      pendingCount: unresolved,
    });
  }
  /** Full validated event history; collateral returns have no financial entry. */
  bookTransactions(
    tx: SqliteExecutor = this.connection,
  ): readonly BookTransaction[] {
    this.verifyRecovery(tx);
    const actor = this.#actor(tx);
    return tx
      .all("SELECT * FROM pawn_contracts ORDER BY counter")
      .flatMap((row) => {
        const loaded = this.#load(tx, text(row, "id"), actor),
          contract = loaded.state.contract;
        const entries = loaded.events.flatMap((e) => {
          if (e.command.operation === "return") return [];
          const p = e.command.payment;
          if (!p) return pawnFail("pawn_storage_unavailable");
          return [
            freezeInventory({
              id: e.id,
              recordId: contract.id,
              reference: contract.reference,
              atUtc: e.atUtc,
              customer: contract.draft.customer.name,
              item: contract.draft.description,
              kind:
                e.command.operation === "create"
                  ? ("pawn_out" as const)
                  : ("pawn_in" as const),
              cash: p.cash,
              mmqr: p.mmqr,
              bank: p.bank,
              total: e.financial.totalApplied,
              principal: e.financial.principalApplied,
              interest: e.financial.interestApplied,
            }),
          ];
        });
        return [
          ...entries,
          ...correctionRecords(tx, this.protection, "pawn", contract.id)
            .filter((r) => r.command.operation === "reverse")
            .map((r) =>
              freezeInventory({
                id: r.id,
                recordId: contract.id,
                reference: contract.reference,
                atUtc: r.atUtc,
                customer: contract.draft.customer.name,
                item: contract.draft.description,
                kind: "pawn_refund" as const,
                cash: r.plan.refund,
                mmqr: "0",
                bank: "0",
                total: r.plan.refund,
                principal: r.plan.principal,
                interest: r.plan.interest,
              }),
            ),
        ];
      });
  }
  #context() {
    return { policy: pawnPolicy(), standard: MY_GOLD_WEIGHT_STANDARD };
  }
  async review(input: unknown, credential: string): Promise<PawnPlan> {
    this.#enabled();
    const command = capturePawnCommand(input);
    return this.#run(
      "read_pawns",
      credential,
      (tx, actor, at) => {
        this.owner.assertWritable(tx);
        this.verifyRecovery(tx);
        return this.#plan(tx, command, actor, at, this.#context());
      },
      () => false,
    );
  }
  async prepare(input: unknown, credential: string): Promise<PawnPrepared> {
    this.#enabled();
    const command = capturePawnCommand(input);
    return this.#run(
      "prepare_pawn",
      credential,
      (tx, actor, at) => {
        this.verifyRecovery(tx);
        if (
          tx.get("SELECT id FROM pawn_pending WHERE id=?", [command.retryId])
        ) {
          const prior = this.#pending(tx, command.retryId, actor);
          if (!equal(prior.command, command)) return pawnFail("pawn_stale");
          return prior.prepared;
        }
        if (
          tx.get(
            "SELECT p.id FROM pawn_pending p LEFT JOIN pawn_pending_resolutions r ON r.id=p.id WHERE r.id IS NULL",
          )
        )
          return pawnFail("pawn_pending_required");
        const context = this.#context(),
          plan = this.#plan(tx, command, actor, at, context),
          prepared: PawnPrepared = {
            id: command.retryId,
            command,
            financial: plan.financial,
            state: plan.state,
          };
        tx.run("INSERT INTO pawn_pending VALUES(?,?,?,?,?,?,?)", [
          command.retryId,
          actor.staffId,
          actor.branchId,
          actor.deviceId,
          at,
          hash(command),
          this.#seal({ command, ...context, prepared }),
        ]);
        return freezeInventory(prepared);
      },
      (v, finished) => {
        if (v.command.date !== myanmarRateDate(finished))
          return pawnFail("pawn_date_changed");
        return true;
      },
    );
  }
  #outcome(
    tx: SqliteExecutor,
    id: string,
    actor: AuthenticatedContext,
  ): PawnOutcome | undefined {
    const retry = tx.get("SELECT * FROM pawn_retries WHERE id=?", [id]);
    if (!retry) return undefined;
    const event = tx.get("SELECT contract_id FROM pawn_events WHERE id=?", [
      retry.event_id!,
    ]);
    if (!event) return pawnFail("pawn_storage_unavailable");
    const detail = this.#load(tx, text(event, "contract_id"), actor),
      found = detail.events.find((e) => e.id === retry.event_id);
    if (!found) return pawnFail("pawn_storage_unavailable");
    const historical = this.#load(tx, found.contractId, actor, found.revision);
    return freezeInventory({
      scope: "committed_pawn_action",
      replayed: true,
      event: found,
      contract: detail.state.contract,
      detail: {
        state: historical.state,
        events: historical.events,
        ...(historical.paymentReversals.length
          ? { paymentReversals: historical.paymentReversals }
          : {}),
        assessment: assessPawn(historical.state, found.command.date),
      },
    });
  }
  async pending(credential: string) {
    this.#readable();
    return this.#run(
      "read_pawns",
      credential,
      (tx, actor) => {
        this.verifyRecovery(tx);
        return freezeInventory(
          tx
            .all(
              "SELECT p.id FROM pawn_pending p LEFT JOIN pawn_pending_resolutions r ON r.id=p.id WHERE r.id IS NULL",
            )
            .map((p) => this.#pending(tx, text(p, "id"), actor).prepared),
        );
      },
      () => false,
    );
  }
  async recover(input: unknown, credential: string): Promise<PawnRecovery> {
    this.#readable();
    const id = pawnId(input);
    return this.#run(
      "read_pawns",
      credential,
      (tx, actor, at) => {
        this.verifyRecovery(tx);
        const p = this.#pending(tx, id, actor),
          outcome = this.#outcome(tx, id, actor);
        if (outcome) return { status: "committed", outcome };
        if (tx.get("SELECT id FROM pawn_pending_resolutions WHERE id=?", [id]))
          return pawnFail("pawn_unavailable");
        return freezeInventory({
          status: "prepared",
          prepared: p.prepared,
          availableToday: p.command.date === myanmarRateDate(at),
        });
      },
      () => false,
    );
  }
  async commit(
    input: unknown,
    reviewed: unknown,
    credential: string,
  ): Promise<PawnOutcome> {
    this.#enabled();
    const id = pawnId(input);
    if (reviewed !== true) return pawnFail();
    return this.#run(
      "commit_pawn",
      credential,
      (tx, actor, at) => {
        this.verifyRecovery(tx);
        const p = this.#pending(tx, id, actor),
          prior = this.#outcome(tx, id, actor);
        if (p.command.operation === "return") this.owner.requireFresh();
        if (prior) return prior;
        if (tx.get("SELECT id FROM pawn_pending_resolutions WHERE id=?", [id]))
          return pawnFail("pawn_stale");
        const counter =
          p.command.operation === "create" ? this.#sequence(tx) : undefined;
        if (counter && counter > 100000n)
          return pawnFail("pawn_storage_unavailable");
        const plan = this.#plan(
          tx,
          p.command,
          actor,
          at,
          {
            policy: p.policy,
            standard: p.standard,
            purity: p.prepared.state.contract.purity,
          },
          false,
          counter,
        );
        if (!equal(plan.financial, p.prepared.financial))
          return pawnFail("pawn_stale");
        const contract = plan.state.contract,
          event: PawnEvent = {
            id: randomUUID(),
            contractId: contract.id,
            revision: plan.state.revision,
            actorId: actor.staffId,
            deviceId: actor.deviceId,
            branchId: actor.branchId,
            atUtc: at,
            command: p.command,
            financial: plan.financial,
            dueDateAfter: plan.state.dueDate,
            principalAfter: plan.state.principal,
          };
        if (counter) {
          tx.run("INSERT INTO pawn_contracts VALUES(?,?,?,?,?,?)", [
            contract.id,
            actor.branchId,
            contract.reference,
            contract.counter,
            at,
            this.#seal(contract),
          ]);
          if (
            tx.run(
              "UPDATE pawn_sequence SET next_counter=? WHERE singleton=1 AND next_counter=?",
              [(counter + 1n).toString(), counter.toString()],
            ).changes !== 1n
          )
            return pawnFail("pawn_stale");
        }
        tx.run("INSERT INTO pawn_events VALUES(?,?,?,?,?,?,?,?,?)", [
          event.id,
          contract.id,
          BigInt(event.revision),
          actor.staffId,
          actor.deviceId,
          actor.branchId,
          at,
          p.command.operation,
          this.#seal(event),
        ]);
        if (p.command.operation !== "return")
          tx.run("INSERT INTO pawn_payments VALUES(?,?)", [
            event.id,
            this.#seal({
              payment: p.command.payment,
              financial: event.financial,
            }),
          ]);
        if (
          p.command.operation === "create" ||
          p.command.operation === "return"
        )
          tx.run("INSERT INTO pawn_custody VALUES(?,?,?)", [
            event.id,
            contract.id,
            p.command.operation === "create" ? "accept" : "return",
          ]);
        tx.run("INSERT INTO pawn_retries VALUES(?,?,?,?)", [
          id,
          event.id,
          actor.staffId,
          hash(p.command),
        ]);
        tx.run(
          "INSERT INTO pawn_pending_resolutions VALUES(?,'committed',?,?,?)",
          [id, event.id, actor.staffId, at],
        );
        const loaded = this.#load(tx, contract.id, actor);
        return freezeInventory({
          scope: "committed_pawn_action" as const,
          replayed: false,
          event,
          contract,
          detail: {
            state: plan.state,
            events: loaded.events,
            ...(loaded.paymentReversals.length
              ? { paymentReversals: loaded.paymentReversals }
              : {}),
            assessment: assessPawn(plan.state, p.command.date),
          },
        });
      },
      (v, finished) => {
        if (!v.replayed && v.event.command.date !== myanmarRateDate(finished))
          return pawnFail("pawn_date_changed");
        return !v.replayed;
      },
    );
  }
  async abandon(input: unknown, credential: string) {
    this.#readable();
    const id = pawnId(input);
    return this.#run("abandon_pawn", credential, (tx, actor, at) => {
      this.verifyRecovery(tx);
      this.#pending(tx, id, actor);
      if (
        this.#outcome(tx, id, actor) ||
        tx.get("SELECT id FROM pawn_pending_resolutions WHERE id=?", [id])
      )
        return pawnFail("pawn_stale");
      tx.run(
        "INSERT INTO pawn_pending_resolutions VALUES(?,'abandoned',NULL,?,?)",
        [id, actor.staffId, at],
      );
      return { abandoned: true as const };
    });
  }
  async detail(
    input: unknown,
    credential: string,
    print = false,
  ): Promise<PawnDetail> {
    this.#readable();
    const id = pawnId(input);
    return this.#run(
      print ? "print_pawn" : "read_pawns",
      credential,
      (tx, actor, at) => {
        this.verifyRecovery(tx);
        const d = this.#load(tx, id, actor);
        return freezeInventory({
          state: d.state,
          events: d.events,
          ...(d.paymentReversals.length
            ? { paymentReversals: d.paymentReversals }
            : {}),
          assessment: assessPawn(d.state, myanmarRateDate(at)),
        });
      },
      () => false,
    );
  }
  async list(input: unknown, credential: string): Promise<PawnWorkspace> {
    this.#readable();
    if (typeof input !== "string" || input.length > 160) return pawnFail();
    const search = input.toLocaleLowerCase();
    return this.#run(
      "read_pawns",
      credential,
      (tx, actor, at) => {
        this.verifyRecovery(tx);
        const result: PawnDetail[] = [];
        for (const r of tx.all(
          "SELECT id FROM pawn_contracts ORDER BY length(counter) DESC,counter DESC",
        )) {
          const d = this.#load(tx, text(r, "id"), actor),
            c = d.state.contract;
          if (
            [
              c.reference,
              c.draft.customer.name,
              c.draft.customer.address,
              c.draft.customer.phone ?? "",
              c.draft.description,
            ].some((v) => v.toLocaleLowerCase().includes(search))
          )
            result.push(
              freezeInventory({
                state: d.state,
                events: d.events,
                ...(d.paymentReversals.length
                  ? { paymentReversals: d.paymentReversals }
                  : {}),
                assessment: assessPawn(d.state, myanmarRateDate(at)),
              }),
            );
          if (result.length === 50) break;
        }
        const recent = tx.get(
          "SELECT p.id FROM pawn_pending p LEFT JOIN pawn_pending_resolutions r ON r.id=p.id WHERE r.operation IS NULL OR r.operation='committed' ORDER BY p.rowid DESC LIMIT 1",
        );
        return freezeInventory({
          items: result,
          date: myanmarRateDate(at),
          pending: tx
            .all(
              "SELECT p.id FROM pawn_pending p LEFT JOIN pawn_pending_resolutions r ON r.id=p.id WHERE r.id IS NULL",
            )
            .map((p) => this.#pending(tx, text(p, "id"), actor).prepared),
          recent: recent
            ? this.#pending(tx, text(recent, "id"), actor).prepared
            : null,
        });
      },
      () => false,
    );
  }
}
