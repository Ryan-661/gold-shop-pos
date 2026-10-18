import { randomUUID } from "node:crypto";
import { exactDecimal } from "../../src/core/common.js";
import { normalizePreviewDigits } from "../../src/app/previewWeightInput.js";
import { createConfirmedPurityCatalog } from "../../src/core/gold/purityCatalog.js";
import { capturePurityGradeSnapshot } from "../../src/core/gold/purity.js";
import {
  captureWeightStandard,
  MY_GOLD_WEIGHT_STANDARD,
} from "../../src/core/gold/weightStandard.js";
import { myanmarRateDate } from "../../src/core/gold/shopRateDay.js";
import { resolveCurrentShopRate } from "../../src/core/gold/shopRateCurrent.js";
import {
  copyData,
  instant,
  later,
  record,
  sameContent,
} from "../../src/core/gold/shopRateEvidence.js";
import {
  keys,
  referenceCopy,
} from "../../src/core/gold/shopRatePlanEvidence.js";
import {
  planShopRatePublication,
  type SyntheticShopRatePublicationRetryResult,
} from "../../src/core/gold/shopRatePublicationPlan.js";
import {
  planShopRateReconfirmation,
  captureShopRateReconfirmationState,
  type SyntheticShopRateReconfirmationRetryResult,
} from "../../src/core/gold/shopRateReconfirmationPlan.js";
import {
  AuthorizationDeniedError,
  validateTrustedSessionRecords,
  type TrustedSession,
} from "../../src/services/trustedAuthorization.js";
import { validateShopRateOwnerBinding } from "../../src/services/shopRateOwnerAuthorization.js";
import type {
  RateApiError,
  RateBoard,
  RateSlot,
  RateWriteRequest,
  RateEntry,
  RateHistoryEntry,
  CommittedRateOutcome,
} from "../../src/services/goldRateManagement.js";
import { applyMigrations } from "../storage/migrations.js";
import type {
  SqliteConnection,
  SqliteExecutor,
  SqliteRow,
  SqliteTransaction,
} from "../storage/sqlite.js";
import { RATE_MIGRATIONS } from "./migrations.js";
import {
  capturePassphrase,
  createOwnerCredential,
  verifyOwnerCredential,
} from "./credentials.js";

export class RateError extends Error {
  constructor(readonly code: RateApiError) {
    super(code);
  }
}
const slots = ["15-pae", "16-pae"].flatMap((purityGradeId) =>
  ["SHOP_BUY", "SHOP_SELL"].map(
    (purpose) => ({ purityGradeId, purpose }) as RateSlot,
  ),
);
function json<T>(value: unknown): T {
  if (typeof value !== "string")
    throw new RateError("rate_storage_unavailable");
  return JSON.parse(value) as T;
}
function text(value: unknown): string {
  if (typeof value !== "string" || !value.trim())
    throw new RateError("rate_storage_unavailable");
  return value;
}
function immutable<T>(value: T): T {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) immutable(child);
    Object.freeze(value);
  }
  return value;
}
export function captureRateSlot(value: unknown): RateSlot {
  const data = record(copyData(value));
  keys(data, ["purityGradeId", "purpose"]);
  if (
    !slots.some(
      (s) =>
        s.purityGradeId === data.purityGradeId && s.purpose === data.purpose,
    )
  )
    throw new RateError("invalid_rate_request");
  return Object.freeze({
    purityGradeId: data.purityGradeId,
    purpose: data.purpose,
  }) as RateSlot;
}
export function captureRateWrite(value: unknown): RateWriteRequest {
  try {
    const data = record(copyData(value));
    keys(
      data,
      [
        "operation",
        "retryId",
        "purityGradeId",
        "purpose",
        "expectedCurrent",
        "confirmDate",
        "confirm",
      ],
      ["amountText"],
    );
    const slot = captureRateSlot({
      purityGradeId: data.purityGradeId,
      purpose: data.purpose,
    });
    if (
      (data.operation !== "publish_shop_rate" &&
        data.operation !== "reconfirm_shop_rate") ||
      typeof data.retryId !== "string" ||
      !/^[a-zA-Z0-9-]{16,80}$/.test(data.retryId) ||
      typeof data.confirmDate !== "string" ||
      data.confirm !== true
    )
      throw new Error("invalid");
    instant(`${data.confirmDate}T00:00:00Z`);
    const expectedCurrent = referenceCopy(data.expectedCurrent);
    if (
      expectedCurrent &&
      (expectedCurrent.quote.purity.id !== slot.purityGradeId ||
        expectedCurrent.quote.rateType !== slot.purpose)
    )
      throw new Error("invalid");
    if (
      data.operation === "reconfirm_shop_rate" &&
      (!expectedCurrent || Object.hasOwn(data, "amountText"))
    )
      throw new Error("invalid");
    if (data.operation === "publish_shop_rate") {
      if (typeof data.amountText !== "string" || data.amountText.length > 4096)
        throw new Error("invalid");
      if (
        BigInt(
          exactDecimal(normalizePreviewDigits(data.amountText).trim())
            .numerator,
        ) <= 0n
      )
        throw new Error("invalid");
    }
    return immutable({
      ...slot,
      operation: data.operation,
      retryId: data.retryId,
      expectedCurrent,
      confirmDate: data.confirmDate,
      confirm: true,
      ...(data.operation === "publish_shop_rate"
        ? { amountText: data.amountText as string }
        : {}),
    });
  } catch {
    throw new RateError("invalid_rate_request");
  }
}

/** Main-process capability. The connection and trusted dependencies never reach IPC. */
export class GoldRateStore {
  #lastObserved = "";
  #authBusy = false;
  readonly #connection: SqliteConnection;
  readonly #clock: () => string;
  constructor(
    connection: SqliteConnection,
    clock: () => string = () => new Date().toISOString(),
  ) {
    this.#connection = connection;
    this.#clock = clock;
    applyMigrations(connection, RATE_MIGRATIONS);
  }
  #identity(db: SqliteExecutor): SqliteRow | undefined {
    return db.get("SELECT * FROM rate_identity WHERE singleton=1");
  }
  #now(identity?: SqliteRow): string {
    const at = this.#clock();
    instant(at);
    for (const previous of [this.#lastObserved, identity?.clock_highwater])
      if (previous && later(instant(previous), instant(at)))
        throw new RateError("rate_clock_blocked");
    this.#lastObserved = at;
    return at;
  }
  /** Explicit supervised provisioning only; never exported through renderer API. */
  async enrollOwner(passphrase: string): Promise<void> {
    const credential = await createOwnerCredential(passphrase);
    this.#connection.transaction((tx) => {
      if (this.#identity(tx)) throw new Error("owner_already_enrolled");
      const at = this.#now();
      tx.run(`INSERT INTO rate_identity VALUES(1,?,?,?,?,?,1,1,1,1,?,?,?)`, [
        randomUUID(),
        randomUUID(),
        randomUUID(),
        credential.salt,
        credential.verifier,
        at,
        at,
        at,
      ]);
    });
  }
  #load(db: SqliteExecutor, slot: RateSlot): Omit<RateEntry, "valid"> {
    const row = db.get(
      "SELECT reference,publication_id FROM rate_current WHERE purity_id=? AND purpose=?",
      [slot.purityGradeId, slot.purpose],
    );
    if (!row)
      return { ...slot, current: null, publication: null, confirmation: null };
    const current = referenceCopy(json(row.reference));
    if (!current || current.publicationId !== row.publication_id)
      throw new RateError("rate_storage_unavailable");
    const publication = json<NonNullable<RateEntry["publication"]>>(
      db.get("SELECT evidence FROM rate_publications WHERE id=?", [
        current.publicationId,
      ])?.evidence,
    );
    const confirmation = json<NonNullable<RateEntry["confirmation"]>>(
      db.get(
        "SELECT evidence FROM rate_confirmations WHERE publication_id=? ORDER BY rowid DESC LIMIT 1",
        [current.publicationId],
      )?.evidence,
    );
    if (
      current.quote.purity.id !== slot.purityGradeId ||
      current.quote.rateType !== slot.purpose
    )
      throw new RateError("rate_storage_unavailable");
    const checked = resolveCurrentShopRate(
      {
        branchId: current.quote.branchId,
        purity: current.quote.purity,
        purpose: slot.purpose,
      },
      current,
      publication,
      confirmation,
      confirmation.confirmedAtUtc,
    );
    return {
      ...slot,
      current: {
        publicationId: checked.reference.publicationId,
        quote: checked.reference.quote,
      },
      publication: checked.publication,
      confirmation: checked.confirmation,
    };
  }
  read(): RateBoard {
    return this.#connection.transaction((tx) => {
      const identity = this.#identity(tx);
      let clockBlocked = false,
        at: string;
      try {
        at = this.#now(identity);
      } catch (error) {
        if (
          !(error instanceof RateError) ||
          error.code !== "rate_clock_blocked"
        )
          throw error;
        at = this.#clock();
        instant(at);
        clockBlocked = true;
      }
      const rates = slots.map((slot) => {
        const entry = this.#load(tx, slot);
        let valid = false;
        if (
          entry.current &&
          entry.publication &&
          entry.confirmation &&
          !clockBlocked
        ) {
          if (entry.current.quote.branchId !== identity?.branch_id)
            throw new RateError("rate_storage_unavailable");
          try {
            resolveCurrentShopRate(
              {
                branchId: entry.current.quote.branchId,
                purity: entry.current.quote.purity,
                purpose: slot.purpose,
              },
              entry.current,
              entry.publication,
              entry.confirmation,
              at,
            );
            valid = true;
          } catch (error) {
            if (
              !(error instanceof Error) ||
              error.message !== "shop_rate_confirmation_day_mismatch"
            )
              throw error;
          }
        }
        return { ...entry, valid };
      });
      return immutable({
        enrolled: !!identity,
        branchId: identity ? text(identity.branch_id) : "",
        deviceId: identity ? text(identity.device_id) : "",
        atUtc: at,
        rateDate: myanmarRateDate(at),
        clockBlocked,
        rates,
      });
    });
  }
  history(input: RateSlot): readonly RateHistoryEntry[] {
    const slot = captureRateSlot(input);
    return this.#connection.transaction((tx) => {
      const identity = this.#identity(tx);
      return immutable(
        tx
          .all(
            "SELECT evidence FROM rate_publications WHERE purity_id=? AND purpose=? ORDER BY rowid DESC",
            [slot.purityGradeId, slot.purpose],
          )
          .map((row) => {
            const publication = json<NonNullable<RateEntry["publication"]>>(
              row.evidence,
            );
            const confirmations = tx
              .all(
                "SELECT evidence FROM rate_confirmations WHERE publication_id=? ORDER BY rowid",
                [publication.id],
              )
              .map((r) =>
                json<NonNullable<RateEntry["confirmation"]>>(r.evidence),
              );
            for (const confirmation of confirmations)
              resolveCurrentShopRate(
                {
                  branchId: text(identity?.branch_id),
                  purity: publication.quote.purity,
                  purpose: slot.purpose,
                },
                { publicationId: publication.id, quote: publication.quote },
                publication,
                confirmation,
                confirmation.confirmedAtUtc,
              );
            return { ...slot, publication, confirmations };
          }),
      );
    });
  }
  #authorize(
    tx: SqliteTransaction,
    before: SqliteRow,
    session: TrustedSession,
    at: string,
  ) {
    const current = this.#identity(tx);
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
    validateShopRateOwnerBinding(
      {
        staffId: current.owner_id,
        branchId: current.branch_id,
        active: current.owner_active === 1n,
      },
      context,
    );
    return context;
  }
  async write(
    input: RateWriteRequest,
    credential: string,
  ): Promise<CommittedRateOutcome> {
    const request = captureRateWrite(input),
      passphrase = capturePassphrase(credential);
    if (this.#authBusy) throw new AuthorizationDeniedError();
    this.#authBusy = true;
    try {
      const before = this.#identity(this.#connection);
      if (!before) throw new RateError("rate_not_enrolled");
      const start = this.#now(before);
      if (later(instant(text(before.blocked_until)), instant(start)))
        throw new AuthorizationDeniedError();
      // Persist rate limiting before costly asynchronous hashing; no cached authority.
      this.#connection.transaction((tx) =>
        tx.run("UPDATE rate_identity SET blocked_until=? WHERE singleton=1", [
          new Date(Date.parse(start) + 1000).toISOString(),
        ]),
      );
      if (
        !(await verifyOwnerCredential(passphrase, before.salt, before.verifier))
      )
        throw new AuthorizationDeniedError();
      const issuedAtUtc = this.#now(before);
      const session: TrustedSession = Object.freeze({
        reference: randomUUID(),
        sessionId: randomUUID(),
        staffId: text(before.owner_id),
        branchId: text(before.branch_id),
        deviceId: text(before.device_id),
        active: true,
        revoked: false,
        issuedAtUtc,
        expiresAtUtc: new Date(Date.parse(issuedAtUtc) + 30000).toISOString(),
      });
      return this.#connection.transaction((tx) => {
        const at = this.#now(this.#identity(tx));
        const actor = this.#authorize(tx, before, session, at);
        const saved = tx.get("SELECT * FROM rate_retries WHERE id=?", [
          request.retryId,
        ]);
        if (
          saved &&
          (saved.actor_id !== actor.staffId ||
            !sameContent(json(saved.payload), request))
        )
          throw new RateError("rate_conflict");
        const entry = this.#load(tx, request);
        if (
          request.expectedCurrent &&
          request.expectedCurrent.quote.branchId !== actor.branchId
        )
          throw new RateError("rate_conflict");
        const prior = saved
          ? json<
              | SyntheticShopRatePublicationRetryResult
              | SyntheticShopRateReconfirmationRetryResult
            >(saved.result)
          : null;
        if (
          prior &&
          (prior.command.actorId !== actor.staffId ||
            prior.command.branchId !== actor.branchId ||
            prior.command.deviceId !== actor.deviceId)
        )
          throw new RateError("rate_storage_unavailable");
        const base = {
          operation: request.operation,
          retryId: request.retryId,
          actorId: actor.staffId,
          branchId: actor.branchId,
          deviceId: actor.deviceId,
          expectedCurrent: request.expectedCurrent,
          confirmationIntent: {
            confirm: true as const,
            rateDate: request.confirmDate,
          },
        };
        if (prior) {
          const command = prior.command;
          for (const field of [
            "operation",
            "retryId",
            "actorId",
            "branchId",
            "deviceId",
            "expectedCurrent",
            "confirmationIntent",
          ] as const)
            if (!sameContent(command[field], base[field]))
              throw new RateError("rate_storage_unavailable");
          if (
            command.operation === "publish_shop_rate" &&
            (command.publicationId !== `publication:${request.retryId}` ||
              command.quote.purity.id !== request.purityGradeId ||
              command.quote.rateType !== request.purpose ||
              !sameContent(
                command.quote.mmkPerKyattha,
                exactDecimal(
                  normalizePreviewDigits(request.amountText!).trim(),
                ),
              ))
          )
            throw new RateError("rate_storage_unavailable");
        }
        let result:
          | SyntheticShopRatePublicationRetryResult
          | SyntheticShopRateReconfirmationRetryResult;
        let replayed: boolean;
        if (request.operation === "publish_shop_rate") {
          const grade = createConfirmedPurityCatalog(at).find(
            (g) => g.id === request.purityGradeId,
          )!;
          const command = prior?.command ?? {
            ...base,
            operation: "publish_shop_rate" as const,
            publicationId: `publication:${request.retryId}`,
            quote: {
              id: `quote:${request.retryId}`,
              version: "1",
              branchId: actor.branchId,
              rateType: request.purpose,
              purity: capturePurityGradeSnapshot(grade, at),
              weightStandard: captureWeightStandard(MY_GOLD_WEIGHT_STANDARD),
              unit: "kyattha" as const,
              mmkPerKyattha: exactDecimal(
                normalizePreviewDigits(request.amountText!).trim(),
              ),
              createdAtUtc: at,
              effectiveAtUtc: at,
              createdBy: actor.staffId,
              source: "owner-confirmed-local",
            },
          };
          const plan = planShopRatePublication(
            command as SyntheticShopRatePublicationRetryResult["command"],
            {
              current: entry.current,
              recordedRetry:
                prior as SyntheticShopRatePublicationRetryResult | null,
            },
            at,
          );
          replayed = plan.kind === "historical_replay";
          result =
            plan.kind === "new_plan" ? plan.retryResult : plan.historicalResult;
          if (plan.kind === "new_plan") {
            const r = plan.retryResult.records;
            tx.run("INSERT INTO rate_publications VALUES(?,?,?,?)", [
              r.publication.id,
              request.purityGradeId,
              request.purpose,
              JSON.stringify(r.publication),
            ]);
            tx.run(
              "INSERT INTO rate_current VALUES(?,?,?,?) ON CONFLICT(purity_id,purpose) DO UPDATE SET publication_id=excluded.publication_id,reference=excluded.reference",
              [
                request.purityGradeId,
                request.purpose,
                r.publication.id,
                JSON.stringify(r.nextCurrentReference),
              ],
            );
          }
        } else {
          const command = prior?.command ?? {
            ...base,
            operation: "reconfirm_shop_rate" as const,
            expectedCurrent: request.expectedCurrent!,
          };
          const state = captureShopRateReconfirmationState({
            current: entry.current,
            publication: entry.publication,
            recordedRetry: prior,
          });
          const plan = planShopRateReconfirmation(
            command as SyntheticShopRateReconfirmationRetryResult["command"],
            state,
            at,
          );
          replayed = plan.kind === "historical_replay";
          result =
            plan.kind === "new_plan" ? plan.retryResult : plan.historicalResult;
        }
        const r = result.records;
        const outcome: CommittedRateOutcome = {
          scope: "committed_rate_write",
          retryId: request.retryId,
          publicationId: r.confirmation.publicationId,
          confirmedAtUtc: r.confirmation.confirmedAtUtc,
          rateDate: r.confirmation.rateDate,
          replayed: false,
        };
        if (replayed) {
          const storedConfirmation = json(
            tx.get(
              "SELECT evidence FROM rate_confirmations WHERE id=? AND publication_id=?",
              [request.retryId, outcome.publicationId],
            )?.evidence,
          );
          const expectedPublication =
            "publication" in result.records
              ? result.records.publication
              : (result as SyntheticShopRateReconfirmationRetryResult)
                  .publicationContext;
          const storedPublication = json(
            tx.get("SELECT evidence FROM rate_publications WHERE id=?", [
              outcome.publicationId,
            ])?.evidence,
          );
          if (!sameContent(storedPublication, expectedPublication))
            throw new RateError("rate_storage_unavailable");
          const storedAudit = json(
            tx.get("SELECT evidence FROM rate_audit WHERE id=?", [
              request.retryId,
            ])?.evidence,
          );
          if (
            !saved ||
            !sameContent(storedConfirmation, r.confirmation) ||
            !sameContent(storedAudit, r.audit) ||
            !sameContent(json(saved.outcome), outcome)
          )
            throw new RateError("rate_storage_unavailable");
        } else {
          tx.run("INSERT INTO rate_confirmations VALUES(?,?,?)", [
            request.retryId,
            outcome.publicationId,
            JSON.stringify(r.confirmation),
          ]);
          tx.run("INSERT INTO rate_audit VALUES(?,?,?,?)", [
            request.retryId,
            request.operation,
            actor.staffId,
            JSON.stringify(r.audit),
          ]);
          tx.run("INSERT INTO rate_retries VALUES(?,?,?,?,?,?)", [
            request.retryId,
            outcome.publicationId,
            actor.staffId,
            JSON.stringify(request),
            JSON.stringify(result),
            JSON.stringify(outcome),
          ]);
        }
        const finalAt = this.#now(this.#identity(tx));
        this.#authorize(tx, before, session, finalAt);
        if (!replayed) {
          if (myanmarRateDate(finalAt) !== request.confirmDate)
            throw new RateError("rate_day_changed");
          tx.run(
            "UPDATE rate_identity SET clock_highwater=? WHERE singleton=1",
            [finalAt],
          );
        }
        return immutable({ ...outcome, replayed });
      });
    } catch (error) {
      if (
        error instanceof AuthorizationDeniedError ||
        error instanceof RateError
      )
        throw error;
      if (
        error instanceof Error &&
        /expected_current|retry_payload|revision_conflict|identity_conflict/.test(
          error.message,
        )
      )
        throw new RateError("rate_conflict");
      if (
        error instanceof Error &&
        /confirmation_day_mismatch/.test(error.message)
      )
        throw new RateError("rate_day_changed");
      throw new RateError("rate_storage_unavailable");
    } finally {
      this.#authBusy = false;
    }
  }
}
