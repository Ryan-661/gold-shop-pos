import { randomUUID } from "node:crypto";
import { exactDecimal } from "../../src/core/common.js";
import { normalizeWeightDigits as normalizePreviewDigits } from "../../src/core/gold/manualWeightInput.js";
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
import { AuthorizationDeniedError } from "../../src/services/trustedAuthorization.js";
import { LocalOwnerAuthority, LocalOwnerFailure } from "../localOwner.js";
import type {
  RateApiError,
  RateBoard,
  RateSlot,
  RateWriteRequest,
  RateEntry,
  RateHistoryEntry,
  CommittedRateOutcome,
} from "../../src/services/goldRateManagement.js";
import {
  applyMigrations,
  type SqliteMigration,
} from "../storage/migrations.js";
import type {
  SqliteConnection,
  SqliteExecutor,
  SqliteRow,
} from "../storage/sqlite.js";
import { RATE_MIGRATIONS } from "./migrations.js";
import { createOwnerCredential } from "./credentials.js";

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
  readonly owner: LocalOwnerAuthority;
  readonly #clock: () => string;
  readonly #connection: SqliteConnection;
  constructor(
    connection: SqliteConnection,
    clock: () => string = () => new Date().toISOString(),
    catalog: readonly SqliteMigration[] = RATE_MIGRATIONS,
  ) {
    this.#connection = connection;
    this.#clock = clock;
    this.owner = new LocalOwnerAuthority(connection, clock);
    applyMigrations(connection, catalog);
  }
  #identity(db: SqliteExecutor): SqliteRow | undefined {
    return db.get("SELECT * FROM rate_identity WHERE singleton=1");
  }
  #now(identity?: SqliteRow): string {
    try {
      return this.owner.now(identity);
    } catch (error) {
      if (error instanceof LocalOwnerFailure)
        throw new RateError("rate_clock_blocked");
      throw error;
    }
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
  /** Transaction-scoped trusted rate lookup for the isolated checkout boundary. */
  currentFor(db: SqliteExecutor, input: RateSlot, at: string): RateEntry {
    const slot = captureRateSlot(input),
      entry = this.#load(db, slot);
    if (
      !entry.current ||
      !entry.publication ||
      !entry.confirmation ||
      entry.current.quote.branchId !== this.#identity(db)?.branch_id
    )
      throw new RateError("rate_unavailable");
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
    return immutable({ ...entry, valid: true });
  }
  /** Transaction-scoped trusted rate board read for shared read-only projections. */
  readBoard(tx: SqliteExecutor): RateBoard {
    const identity = this.#identity(tx);
    let clockBlocked = false,
      at: string;
    try {
      at = this.#now(identity);
    } catch (error) {
      if (!(error instanceof RateError) || error.code !== "rate_clock_blocked")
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
  }
  read(): RateBoard {
    return this.#connection.transaction((tx) => this.readBoard(tx));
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
  /** Validate every historical retry through the accepted pure planners, never reprice history. */
  verifyRecovery() {
    this.read();
    for (const slot of slots) this.history(slot);
    return this.#connection.transaction((tx) => {
      const identity = this.#identity(tx);
      if (!identity) throw new RateError("rate_storage_unavailable");
      const rows = tx.all("SELECT * FROM rate_retries");
      for (const row of rows) {
        const request = captureRateWrite(json(row.payload));
        const prior = json<
          | SyntheticShopRatePublicationRetryResult
          | SyntheticShopRateReconfirmationRetryResult
        >(row.result);
        const command = prior.command;
        if (
          command.operation !== request.operation ||
          command.retryId !== request.retryId ||
          row.id !== request.retryId ||
          row.actor_id !== identity.owner_id ||
          command.actorId !== identity.owner_id ||
          command.branchId !== identity.branch_id ||
          command.deviceId !== identity.device_id ||
          !sameContent(command.expectedCurrent, request.expectedCurrent) ||
          !sameContent(command.confirmationIntent, {
            confirm: true,
            rateDate: request.confirmDate,
          })
        )
          throw new RateError("rate_storage_unavailable");
        if (prior.command.operation === "publish_shop_rate") {
          const p = prior as SyntheticShopRatePublicationRetryResult;
          if (
            p.command.quote.purity.id !== request.purityGradeId ||
            p.command.quote.rateType !== request.purpose ||
            p.command.publicationId !== `publication:${request.retryId}` ||
            !sameContent(
              p.command.quote.mmkPerKyattha,
              exactDecimal(normalizePreviewDigits(request.amountText!).trim()),
            )
          )
            throw new RateError("rate_storage_unavailable");
          planShopRatePublication(
            p.command,
            { current: null, recordedRetry: p },
            p.plannedAtUtc,
          );
        } else {
          const p = prior as SyntheticShopRateReconfirmationRetryResult;
          if (
            p.publicationContext.quote.purity.id !== request.purityGradeId ||
            p.publicationContext.quote.rateType !== request.purpose
          )
            throw new RateError("rate_storage_unavailable");
          planShopRateReconfirmation(
            p.command,
            { current: null, publication: null, recordedRetry: p },
            p.plannedAtUtc,
          );
        }
        const r = prior.records;
        const publication =
          "publication" in r
            ? r.publication
            : (prior as SyntheticShopRateReconfirmationRetryResult)
                .publicationContext;
        const outcome = {
          scope: "committed_rate_write",
          retryId: request.retryId,
          publicationId: r.confirmation.publicationId,
          confirmedAtUtc: r.confirmation.confirmedAtUtc,
          rateDate: r.confirmation.rateDate,
          replayed: false,
        };
        if (
          row.publication_id !== outcome.publicationId ||
          !sameContent(json(row.outcome), outcome) ||
          !sameContent(
            json(
              tx.get("SELECT evidence FROM rate_publications WHERE id=?", [
                outcome.publicationId,
              ])?.evidence,
            ),
            publication,
          ) ||
          !sameContent(
            json(
              tx.get("SELECT evidence FROM rate_confirmations WHERE id=?", [
                request.retryId,
              ])?.evidence,
            ),
            r.confirmation,
          ) ||
          !sameContent(
            json(
              tx.get("SELECT evidence FROM rate_audit WHERE id=?", [
                request.retryId,
              ])?.evidence,
            ),
            r.audit,
          )
        )
          throw new RateError("rate_storage_unavailable");
      }
      for (const table of ["rate_confirmations", "rate_audit"])
        if (
          tx.get(`SELECT count(*) AS n FROM ${table}`)?.n !==
          BigInt(rows.length)
        )
          throw new RateError("rate_storage_unavailable");
      if (
        tx.get("SELECT count(*) AS n FROM rate_publications")!.n !==
        BigInt(
          rows.filter(
            (row) =>
              captureRateWrite(json(row.payload)).operation ===
              "publish_shop_rate",
          ).length,
        )
      )
        throw new RateError("rate_storage_unavailable");
      return rows.length;
    });
  }
  async write(
    input: RateWriteRequest,
    credential: string,
  ): Promise<CommittedRateOutcome> {
    const request = captureRateWrite(input);
    try {
      return await this.owner.run<CommittedRateOutcome>(
        request.operation,
        credential,
        (tx, actor, at) => {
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
              plan.kind === "new_plan"
                ? plan.retryResult
                : plan.historicalResult;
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
              plan.kind === "new_plan"
                ? plan.retryResult
                : plan.historicalResult;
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
          return immutable({ ...outcome, replayed });
        },
        (outcome, finalAt) => {
          if (
            !outcome.replayed &&
            myanmarRateDate(finalAt) !== request.confirmDate
          )
            throw new RateError("rate_day_changed");
          return !outcome.replayed;
        },
      );
    } catch (error) {
      if (error instanceof LocalOwnerFailure)
        throw new RateError(
          error.code === "not_enrolled"
            ? "rate_not_enrolled"
            : "rate_clock_blocked",
        );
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
    }
  }
}
