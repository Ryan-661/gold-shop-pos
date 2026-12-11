import { useOwnerCredential, useOwnerAttempt } from "./OwnerSession";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { RecoverySummary } from "../services/protectedRecovery";

export function BackupControls({
  restoreOnly = false,
}: { restoreOnly?: boolean } = {}) {
  const { t } = useTranslation();
  const [mode, setMode] = useState(restoreOnly ? "restore" : "inspect"),
    { secret, setSecret, canAuthorize, showPassphrase } = useOwnerCredential(
      mode !== "inspect",
    ),
    [key, setKey] = useState(""),
    [repeat, setRepeat] = useState("");
  const [fingerprint, setFingerprint] = useState("");
  const [busy, setBusy] = useState(false),
    [status, setStatus] = useState(""),
    [summary, setSummary] = useState<RecoverySummary>();
  const [reference, setReference] = useState(""),
    [savedAt, setSavedAt] = useState(""),
    [counter, setCounter] = useState(""),
    [complete, setComplete] = useState(false),
    [pendingReviewed, setPendingReviewed] = useState(false),
    [restored, setRestored] = useState(false);
  const active = useRef(false);
  const [exchangeCount, setExchangeCount] = useState(""),
    [exchangeId, setExchangeId] = useState("");
  const [stocktakingCounts, setStocktakingCounts] = useState(""),
    [stocktakingEvents, setStocktakingEvents] = useState("");
  const hasStocktaking =
    !!summary?.stocktaking && summary.stocktaking.counts > 0;
  const hasExchanges =
    !!summary?.exchanges &&
    (summary.exchanges.count > 0 || summary.exchanges.pendingCount > 0);
  const [buybackEvidence, setBuybackEvidence] = useState({
    count: "",
    reference: "",
    atUtc: "",
    counter: "",
  });
  const hasBuybacks =
    !!summary?.buybacks &&
    (summary.buybacks.count > 0 || summary.buybacks.pendingCount > 0);
  const [expenseEvidence, setExpenseEvidence] = useState({
    count: "",
    reference: "",
    atUtc: "",
    counter: "",
  });
  const hasExpenses =
    !!summary?.expenses &&
    (summary.expenses.count > 0 || summary.expenses.pendingCount > 0);
  const [bookEvents, setBookEvents] = useState(""),
    [bookAt, setBookAt] = useState("");
  const [correctionEvents, setCorrectionEvents] = useState(""),
    [correctionAt, setCorrectionAt] = useState("");
  const hasCorrections =
    !!summary?.corrections &&
    (summary.corrections.events > 0 || summary.corrections.pendingCount > 0);
  const hasBooks =
    !!summary?.books &&
    (summary.books.events > 0 || summary.books.pendingCount > 0);
  const [pawnEvidence, setPawnEvidence] = useState({
    reference: "",
    atUtc: "",
    counter: "",
    events: "",
    eventAtUtc: "",
  });
  const hasPawns =
    !!summary?.pawn &&
    (summary.pawn.contracts > 0 ||
      summary.pawn.pendingCount > 0 ||
      summary.pawn.events !== "0");
  const api = window.protectedRecovery;
  const ownerAttempt = useOwnerAttempt(() => {
    active.current = false;
    setBusy(false);
    setKey("");
    setRepeat("");
    setComplete(false);
    setPendingReviewed(false);
  });
  if (!api) return <p>{t("recovery.desktopOnly")}</p>;
  const needsKey = mode === "backup" || mode === "restore";
  const valid =
    (restoreOnly ? !!secret : canAuthorize) &&
    (!needsKey || !!key) &&
    (mode !== "backup" || (key === repeat && key !== secret)) &&
    (mode !== "restore" ||
      /^[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{8}){7}$/.test(fingerprint)) &&
    (mode !== "confirm" ||
      (!!summary?.locked &&
        complete &&
        pendingReviewed &&
        !!counter &&
        (!hasBuybacks ||
          (!!buybackEvidence.count && !!buybackEvidence.counter)) &&
        (!hasExpenses ||
          (!!expenseEvidence.count && !!expenseEvidence.counter)) &&
        (!hasExchanges || !!exchangeCount) &&
        (!hasStocktaking || (!!stocktakingCounts && !!stocktakingEvents)) &&
        (!hasBooks || !!bookEvents) &&
        (!hasCorrections || !!correctionEvents) &&
        (!hasPawns || (!!pawnEvidence.counter && !!pawnEvidence.events))));

  async function submit() {
    const sessionValid = ownerAttempt();

    if (!api || active.current || !valid || restored) return;
    active.current = true;
    setBusy(true);
    setStatus("");
    const credential = secret,
      recoveryKey = key;
    setSecret("");
    setKey("");
    setRepeat("");
    try {
      const result =
        mode === "backup"
          ? await api.backup(credential, recoveryKey)
          : mode === "restore"
            ? await api.restore(credential, recoveryKey, fingerprint)
            : mode === "confirm"
              ? await api.confirm(
                  {
                    lastReference: reference || null,
                    lastAtUtc: savedAt || null,
                    nextCounter: counter,
                    complete,
                    pendingReviewed,
                    ...(hasStocktaking
                      ? { stocktakingCounts, stocktakingEvents }
                      : {}),
                    ...(hasExchanges
                      ? { exchangeCount, exchangeLastId: exchangeId || null }
                      : {}),
                    ...(hasBuybacks
                      ? {
                          buybackCount: buybackEvidence.count,
                          buybackLastReference:
                            buybackEvidence.reference || null,
                          buybackLastAtUtc: buybackEvidence.atUtc || null,
                          buybackNextCounter: buybackEvidence.counter,
                        }
                      : {}),
                    ...(hasExpenses
                      ? {
                          expenseCount: expenseEvidence.count,
                          expenseLastReference:
                            expenseEvidence.reference || null,
                          expenseLastAtUtc: expenseEvidence.atUtc || null,
                          expenseNextCounter: expenseEvidence.counter,
                        }
                      : {}),
                    ...(hasCorrections
                      ? {
                          correctionEvents,
                          correctionLastAtUtc: correctionAt || null,
                        }
                      : {}),
                    ...(hasBooks
                      ? { bookEvents, bookLastAtUtc: bookAt || null }
                      : {}),
                    ...(hasPawns
                      ? {
                          pawnLastReference: pawnEvidence.reference || null,
                          pawnLastAtUtc: pawnEvidence.atUtc || null,
                          pawnNextCounter: pawnEvidence.counter,
                          pawnEvents: pawnEvidence.events,
                          pawnLastEventAtUtc: pawnEvidence.eventAtUtc || null,
                        }
                      : {}),
                  },
                  credential,
                )
              : await api.inspect(credential);
      if (!sessionValid()) return;

      if (!result.ok) {
        setStatus(result.error);
        return;
      }
      setSummary(result.value);
      setComplete(false);
      setPendingReviewed(false);
      if (mode === "restore") setRestored(true);
      setStatus(
        mode === "backup"
          ? "backupDone"
          : mode === "restore"
            ? "restoreDone"
            : mode === "confirm"
              ? "confirmed"
              : "inspected",
      );
    } catch {
      if (!sessionValid()) return;

      setStatus("recovery_failed");
    } finally {
      if (sessionValid()) {
        active.current = false;
        setBusy(false);
      }
    }
  }
  return (
    <section className="checkout-page" aria-labelledby="recovery-title">
      <h2 id="recovery-title">{t("recovery.title")}</h2>
      <p>{t("recovery.limitations")}</p>
      <p>{t("recovery.custody")}</p>
      <p>{t("recovery.fingerprintCustody")}</p>
      {summary && (
        <dl className="inventory-facts" data-recovery-summary>
          {(
            [
              ["branch", summary.branchId],
              ["ownerFingerprint", summary.ownerFingerprint],
              ["lastReference", summary.lastReference ?? t("recovery.none")],
              ["lastTime", summary.lastAtUtc ?? t("recovery.none")],
              ["counter", summary.nextCounter],
              ["items", String(summary.items)],
              ["sales", String(summary.sales)],
              ["pending", String(summary.pendingCount)],
            ] as const
          ).map(([label, value]) => (
            <div key={label}>
              <dt>{t(`recovery.${label}`)}</dt>
              <dd>{value}</dd>
            </div>
          ))}
          {summary.pawn &&
            (
              [
                [
                  "pawnReference",
                  summary.pawn.lastReference ?? t("recovery.none"),
                ],
                ["pawnTime", summary.pawn.lastAtUtc ?? t("recovery.none")],
                ["pawnCounter", summary.pawn.nextCounter],
                ["pawnEvents", summary.pawn.events],
                [
                  "pawnEventTime",
                  summary.pawn.lastEventAtUtc ?? t("recovery.none"),
                ],
                ["pawnPending", String(summary.pawn.pendingCount)],
              ] as const
            ).map(([label, value]) => (
              <div key={label}>
                <dt>{t(`recovery.${label}`)}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          <div>
            <dt>{t("recovery.writeState")}</dt>
            <dd>
              {t(summary.locked ? "recovery.locked" : "recovery.unlocked")}
            </dd>
          </div>
          {summary.posting && (
            <>
              <div>
                <dt>{t("posting.profile")}</dt>
                <dd>{summary.posting.instanceId}</dd>
              </div>
              <div>
                <dt>{t("posting.saved")}</dt>
                <dd>{t(`posting.${summary.posting.state}`)}</dd>
              </div>
              <div>
                <dt>{t("posting.pendingCount")}</dt>
                <dd>{summary.posting.pendingCount}</dd>
              </div>
            </>
          )}
          {summary.corrections && (
            <>
              <div>
                <dt>{t("corrections.history")}</dt>
                <dd>{summary.corrections.events}</dd>
              </div>
              <div>
                <dt>{t("corrections.lastAtUtc")}</dt>
                <dd>{summary.corrections.lastAtUtc ?? t("recovery.none")}</dd>
              </div>
              <div>
                <dt>{t("corrections.pendingCount")}</dt>
                <dd>{summary.corrections.pendingCount}</dd>
              </div>
            </>
          )}
          {summary.stocktaking && (
            <section>
              <h3>{t("stocktaking.recovery")}</h3>
              <p>
                {t("stocktaking.history")}: {summary.stocktaking.counts};{" "}
                {t("stocktaking.events")}: {summary.stocktaking.events}
              </p>
            </section>
          )}
          {summary.exchanges && (
            <section>
              <h3>{t("exchange.title")}</h3>
              <p>
                {t("exchange.recoverySummary", {
                  count: summary.exchanges.count,
                  pending: summary.exchanges.pendingCount,
                  id: summary.exchanges.lastId ?? t("recovery.none"),
                })}
              </p>
            </section>
          )}
          {summary.expenses && (
            <section>
              <h3>{t("expenses.title")}</h3>
              <p>
                {t("expenses.recoverySummary", {
                  count: summary.expenses.count,
                  pending: summary.expenses.pendingCount,
                  reference:
                    summary.expenses.lastReference ?? t("recovery.none"),
                  next: summary.expenses.nextCounter,
                })}
              </p>
            </section>
          )}
          {summary.buybacks && (
            <>
              <div>
                <dt>{t("buyback.count")}</dt>
                <dd>{summary.buybacks.count}</dd>
              </div>
              <div>
                <dt>{t("buyback.reference")}</dt>
                <dd>{summary.buybacks.lastReference ?? t("recovery.none")}</dd>
              </div>
              <div>
                <dt>{t("buyback.lastAtUtc")}</dt>
                <dd>{summary.buybacks.lastAtUtc ?? t("recovery.none")}</dd>
              </div>
              <div>
                <dt>{t("buyback.nextCounter")}</dt>
                <dd>{summary.buybacks.nextCounter}</dd>
              </div>
              <div>
                <dt>{t("buyback.pendingCount")}</dt>
                <dd>{summary.buybacks.pendingCount}</dd>
              </div>
            </>
          )}
          {summary.books && (
            <>
              <div>
                <dt>{t("books.history")}</dt>
                <dd>{summary.books.events}</dd>
              </div>
              <div>
                <dt>{t("books.lastBookTime")}</dt>
                <dd>{summary.books.lastAtUtc ?? t("recovery.none")}</dd>
              </div>
              <div>
                <dt>{t("books.pendingCount")}</dt>
                <dd>{summary.books.pendingCount}</dd>
              </div>
            </>
          )}
        </dl>
      )}
      {restored ? (
        <button
          type="button"
          id="recovery-open"
          onClick={() => {
            if (!active.current) {
              active.current = true;
              void api
                .openRestored()
                .then((result) => {
                  if (!result.ok) setStatus(result.error);
                })
                .catch(() => setStatus("recovery_failed"))
                .finally(() => {
                  active.current = false;
                });
            }
          }}
        >
          {t("recovery.openRestored")}
        </button>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
          aria-label={t("recovery.title")}
        >
          <fieldset disabled={busy}>
            <label htmlFor="recovery-mode">{t("recovery.action")}</label>
            <select
              id="recovery-mode"
              disabled={restoreOnly}
              value={mode}
              onChange={(event) => {
                setMode(event.currentTarget.value);
                setStatus("");
                setSecret("");
                setKey("");
                setRepeat("");
                setComplete(false);
                setPendingReviewed(false);
              }}
            >
              {[
                "inspect",
                "backup",
                "restore",
                ...(summary?.locked ? ["confirm"] : []),
              ].map((value) => (
                <option key={value} value={value}>
                  {t(`recovery.${value}`)}
                </option>
              ))}
            </select>

            {showPassphrase && (
              <>
                <label htmlFor="recovery-owner">{t("rates.passphrase")}</label>
                <input
                  id="recovery-owner"
                  type="password"
                  autoComplete="off"
                  minLength={15}
                  maxLength={1024}
                  required
                  value={secret}
                  onChange={(event) => setSecret(event.currentTarget.value)}
                />
              </>
            )}

            {needsKey && (
              <>
                <label htmlFor="recovery-key">{t("recovery.key")}</label>
                <input
                  id="recovery-key"
                  type="password"
                  autoComplete="off"
                  minLength={15}
                  maxLength={1024}
                  required
                  value={key}
                  onChange={(event) => setKey(event.currentTarget.value)}
                />
                {mode === "backup" && (
                  <>
                    <label htmlFor="recovery-repeat">
                      {t("recovery.repeat")}
                    </label>
                    <input
                      id="recovery-repeat"
                      type="password"
                      autoComplete="off"
                      minLength={15}
                      maxLength={1024}
                      required
                      value={repeat}
                      onChange={(event) => setRepeat(event.currentTarget.value)}
                    />
                  </>
                )}
              </>
            )}
            {mode === "restore" && (
              <>
                <label htmlFor="recovery-fingerprint">
                  {t("recovery.ownerFingerprint")}
                </label>
                <input
                  id="recovery-fingerprint"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  aria-describedby="recovery-fingerprint-help"
                  maxLength={71}
                  required
                  value={fingerprint}
                  onChange={(event) =>
                    setFingerprint(event.currentTarget.value)
                  }
                />
                <p id="recovery-fingerprint-help">
                  {t("recovery.fingerprintHelp")}
                </p>
              </>
            )}
            {mode === "confirm" && (
              <>
                <p>{t("recovery.reconcile")}</p>
                <label htmlFor="recovery-reference">
                  {t("recovery.knownReference")}
                </label>
                <input
                  id="recovery-reference"
                  value={reference}
                  onChange={(event) => setReference(event.currentTarget.value)}
                  maxLength={40}
                />
                <label htmlFor="recovery-time">{t("recovery.knownTime")}</label>
                <input
                  id="recovery-time"
                  value={savedAt}
                  onChange={(event) => setSavedAt(event.currentTarget.value)}
                  maxLength={80}
                />
                <label htmlFor="recovery-counter">
                  {t("recovery.knownCounter")}
                </label>
                <input
                  id="recovery-counter"
                  value={counter}
                  onChange={(event) => setCounter(event.currentTarget.value)}
                  maxLength={30}
                />
                {hasPawns && (
                  <fieldset data-recovery-pawn>
                    <legend>{t("recovery.pawnTitle")}</legend>
                    <p>{t("recovery.pawnKnown")}</p>
                    {(
                      [
                        ["reference", "pawnReference"],
                        ["atUtc", "pawnTime"],
                        ["counter", "pawnCounter"],
                        ["events", "pawnEvents"],
                        ["eventAtUtc", "pawnEventTime"],
                      ] as const
                    ).map(([key, label]) => (
                      <div key={key}>
                        <label htmlFor={`recovery-pawn-${key}`}>
                          {t(`recovery.${label}`)}
                        </label>
                        <input
                          id={`recovery-pawn-${key}`}
                          value={pawnEvidence[key]}
                          maxLength={80}
                          onChange={(event) =>
                            setPawnEvidence((old) => ({
                              ...old,
                              [key]: event.currentTarget.value,
                            }))
                          }
                        />
                      </div>
                    ))}
                  </fieldset>
                )}
                {hasCorrections && (
                  <fieldset>
                    <legend>{t("corrections.reconcileRecovery")}</legend>
                    <label htmlFor="recovery-correction-events">
                      {t("corrections.knownEvents")}
                    </label>
                    <input
                      id="recovery-correction-events"
                      value={correctionEvents}
                      maxLength={12}
                      onChange={(e) => setCorrectionEvents(e.target.value)}
                    />
                    <label htmlFor="recovery-correction-time">
                      {t("corrections.lastAtUtc")}
                    </label>
                    <input
                      id="recovery-correction-time"
                      value={correctionAt}
                      maxLength={80}
                      onChange={(e) => setCorrectionAt(e.target.value)}
                    />
                  </fieldset>
                )}
                {hasStocktaking && (
                  <fieldset>
                    <legend>{t("stocktaking.reconcile")}</legend>
                    <label htmlFor="recovery-stocktaking-counts">
                      {t("stocktaking.history")}
                    </label>
                    <input
                      id="recovery-stocktaking-counts"
                      value={stocktakingCounts}
                      onChange={(e) =>
                        setStocktakingCounts(e.currentTarget.value)
                      }
                    />
                    <label htmlFor="recovery-stocktaking-events">
                      {t("stocktaking.events")}
                    </label>
                    <input
                      id="recovery-stocktaking-events"
                      value={stocktakingEvents}
                      onChange={(e) =>
                        setStocktakingEvents(e.currentTarget.value)
                      }
                    />
                  </fieldset>
                )}
                {hasExchanges && (
                  <fieldset>
                    <legend>{t("exchange.reconcile")}</legend>
                    <label htmlFor="recovery-exchange-count">
                      {t("exchange.count")}
                    </label>
                    <input
                      id="recovery-exchange-count"
                      value={exchangeCount}
                      onChange={(e) => setExchangeCount(e.currentTarget.value)}
                    />
                    <label htmlFor="recovery-exchange-id">
                      {t("exchange.internalId")}
                    </label>
                    <input
                      id="recovery-exchange-id"
                      value={exchangeId}
                      onChange={(e) => setExchangeId(e.currentTarget.value)}
                    />
                  </fieldset>
                )}
                {hasBuybacks && (
                  <fieldset>
                    <legend>{t("buyback.reconcileRecovery")}</legend>
                    {(["count", "reference", "atUtc", "counter"] as const).map(
                      (k) => (
                        <div key={k}>
                          <label htmlFor={"recovery-buyback-" + k}>
                            {t(
                              "buyback." +
                                (
                                  {
                                    count: "count",
                                    reference: "reference",
                                    atUtc: "lastAtUtc",
                                    counter: "nextCounter",
                                  } as const
                                )[k],
                            )}
                          </label>
                          <input
                            id={"recovery-buyback-" + k}
                            maxLength={80}
                            value={buybackEvidence[k]}
                            onChange={(e) =>
                              setBuybackEvidence({
                                ...buybackEvidence,
                                [k]: e.currentTarget.value,
                              })
                            }
                          />
                        </div>
                      ),
                    )}
                  </fieldset>
                )}
                {hasExpenses && (
                  <fieldset>
                    <legend>{t("expenses.reconcile")}</legend>
                    {(["count", "reference", "atUtc", "counter"] as const).map(
                      (k) => (
                        <div key={k}>
                          <label htmlFor={"recovery-expense-" + k}>
                            {t(
                              "expenses." +
                                (
                                  {
                                    count: "knownCount",
                                    reference: "lastReference",
                                    atUtc: "lastAtUtc",
                                    counter: "nextCounter",
                                  } as const
                                )[k],
                            )}
                          </label>
                          <input
                            id={"recovery-expense-" + k}
                            maxLength={80}
                            value={expenseEvidence[k]}
                            onChange={(e) =>
                              setExpenseEvidence({
                                ...expenseEvidence,
                                [k]: e.currentTarget.value,
                              })
                            }
                          />
                        </div>
                      ),
                    )}
                  </fieldset>
                )}
                {hasBooks && (
                  <fieldset>
                    <legend>{t("books.reconcileRecovery")}</legend>
                    <label htmlFor="recovery-book-events">
                      {t("books.knownEvents")}
                    </label>
                    <input
                      id="recovery-book-events"
                      value={bookEvents}
                      maxLength={12}
                      onChange={(e) => setBookEvents(e.target.value)}
                    />
                    <label htmlFor="recovery-book-time">
                      {t("books.lastBookTime")}
                    </label>
                    <input
                      id="recovery-book-time"
                      value={bookAt}
                      maxLength={80}
                      onChange={(e) => setBookAt(e.target.value)}
                    />
                  </fieldset>
                )}
                <label>
                  <input
                    id="recovery-complete"
                    type="checkbox"
                    checked={complete}
                    onChange={(event) =>
                      setComplete(event.currentTarget.checked)
                    }
                  />
                  {t("recovery.complete")}
                </label>
                <label>
                  <input
                    id="recovery-pending-reviewed"
                    type="checkbox"
                    checked={pendingReviewed}
                    onChange={(event) =>
                      setPendingReviewed(event.currentTarget.checked)
                    }
                  />
                  {t("recovery.pendingReviewed")}
                </label>
              </>
            )}
            <button
              id="recovery-submit"
              type="submit"
              disabled={busy || !valid}
            >
              {t(busy ? "recovery.busy" : `recovery.${mode}`)}
            </button>
          </fieldset>
        </form>
      )}
      {status && <p role="status">{t(`recovery.${status}`)}</p>}
    </section>
  );
}
