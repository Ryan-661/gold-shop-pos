import { useOwnerCredential, useOwnerAttempt } from "./OwnerSession";
import { useLiveOperationalMode } from "./useLiveOperationalMode";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { PageFrame } from "./PageFrame";
import { CsvExportButton } from "./CsvExportButton";
import { ShopExpensesPanel } from "./ShopExpensesPanel";
import { exactRational } from "../core/common";
import { normalizeWeightDigits } from "../core/gold/manualWeightInput";
import { formatExactPreviewValue } from "./jewelryPreviewModel";
import { formatSaleVoucherTime } from "../core/gold/saleVoucher";
import {
  bookDiscrepancy,
  bookId,
  captureBookCommand,
  type BookCommand,
} from "../core/operations/dailyBooks";
import type {
  BookOutcome,
  BookPrepared,
  BookResult,
  BookWorkspace,
} from "../services/dailyBooks";
const pointerKey = "pos-daily-books-pending-v1";
function pointer(): string | null {
  try {
    const value = localStorage.getItem(pointerKey);
    return value === null ? null : bookId(value);
  } catch {
    return null;
  }
}
function savePointer(id: string | null) {
  try {
    if (id) localStorage.setItem(pointerKey, id);
    else localStorage.removeItem(pointerKey);
  } catch {
    /* Main-process pending journal remains authoritative. */
  }
}
const money = (v: string) =>
  formatExactPreviewValue(exactRational(normalizeWeightDigits(v).trim(), "1"));
export function DailyBooksPage() {
  const { t, i18n } = useTranslation(),
    api = window.dailyBooks;
  const [workspace, setWorkspace] = useState<BookWorkspace | null>(null),
    [pending, setPending] = useState<BookPrepared | null>(null),
    [outcome, setOutcome] = useState<BookOutcome | null>(null),
    [cancelled, setCancelled] = useState(false),
    [uncertain, setUncertain] = useState(!!pointer()),
    [available, setAvailable] = useState(false),
    { secret, setSecret, canAuthorize, showPassphrase } = useOwnerCredential(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [date, setDate] = useState(""),
    [search, setSearch] = useState(""),
    [operation, setOperation] = useState<BookCommand["operation"]>("open"),
    [amount, setAmount] = useState(""),
    [reason, setReason] = useState(""),
    [reviewed, setReviewed] = useState(false);
  const inFlight = useRef(false),
    lock = !!pending || uncertain;
  const ownerAttempt = useOwnerAttempt(() => {
    inFlight.current = false;
    setBusy(false);
    setReviewed(false);
    if (pending) setUncertain(true);
  });

  async function run<T>(
    work: (pass: string) => Promise<BookResult<T>>,
    done: (v: T) => void,
    mayWrite = false,
    initialPrepare = false,
  ) {
    const sessionValid = ownerAttempt();

    if (!api || !canAuthorize || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    const pass = secret;
    setSecret("");
    try {
      const result = await work(pass);
      if (!sessionValid()) return;

      if (result.ok) done(result.value);
      else {
        setError(result.error);
        if (mayWrite && result.error === "book_storage_unavailable")
          setUncertain(true);
        else if (initialPrepare) {
          setUncertain(false);
          savePointer(null);
        }
      }
    } catch {
      if (!sessionValid()) return;

      setError("book_storage_unavailable");
      if (mayWrite) setUncertain(true);
    } finally {
      if (sessionValid()) {
        inFlight.current = false;
        setBusy(false);
      }
    }
  }
  function load() {
    if (!api) return;
    void run(
      (pass) =>
        api.read({ date: date || null, search, pendingId: pointer() }, pass),
      (v) => {
        setWorkspace(v);
        setDate(v.day.snapshot.date);
        setReviewed(false);
        setCancelled(v.pending?.status === "abandoned");
        if (v.pending?.status === "committed") {
          setOutcome(v.pending.outcome);
          setPending(null);
          setUncertain(false);
          savePointer(null);
        } else if (v.pending?.status === "prepared") {
          setPending(v.pending.prepared);
          setAvailable(v.pending.available);
          setUncertain(false);
          savePointer(v.pending.prepared.id);
        } else {
          setPending(null);
          setOutcome(null);
          setUncertain(false);
          savePointer(null);
        }
      },
    );
  }
  function prepare() {
    if (!api || !workspace || lock) return;
    let c: BookCommand;
    try {
      c = captureBookCommand({
        retryId: crypto.randomUUID(),
        date: workspace.day.snapshot.date,
        operation,
        amount,
        reason,
        expectedBasis: workspace.day.snapshot.basis,
        expectedRevision: workspace.day.snapshot.revision,
      });
    } catch {
      setError("invalid_book_input");
      return;
    }
    savePointer(c.retryId);
    setUncertain(true);
    void run(
      (pass) => api.prepare(c, pass),
      (v) => {
        setPending(v);
        setAvailable(true);
        setUncertain(false);
        setReviewed(false);
        setOutcome(null);
        setCancelled(false);
      },
      true,
      true,
    );
  }
  function recover() {
    const id = pending?.id ?? pointer();
    if (!api || !id) {
      load();
      return;
    }
    void run(
      (pass) => api.recover(id, pass),
      (v) => {
        setReviewed(false);
        if (v.status === "committed") {
          setOutcome(v.outcome);
          setPending(null);
          setWorkspace(null);
          savePointer(null);
          setUncertain(false);
          setCancelled(false);
        } else if (v.status === "abandoned") {
          setOutcome(null);
          setPending(null);
          setWorkspace(null);
          savePointer(null);
          setUncertain(false);
          setCancelled(true);
        } else {
          setPending(v.prepared);
          setAvailable(v.available);
          setUncertain(false);
        }
      },
    );
  }
  function commit() {
    if (!api || !pending || !reviewed || uncertain || !available) return;
    void run(
      (pass) => api.commit(pending.id, true, pass),
      (v) => {
        setOutcome(v);
        setCancelled(false);
        setPending(null);
        setWorkspace(null);
        savePointer(null);
        setUncertain(false);
        setReviewed(false);
        setAmount("");
        setReason("");
      },
      true,
    );
  }
  function abandon() {
    if (!api || !pending) return;
    void run(
      (pass) => api.abandon(pending.id, pass),
      () => {
        setPending(null);
        setWorkspace(null);
        savePointer(null);
        setUncertain(false);
        setReviewed(false);
        setOutcome(null);
        setCancelled(true);
      },
      true,
    );
  }
  const s = workspace?.day.snapshot,
    language = i18n.resolvedLanguage === "my" ? "my" : "en",
    live = useLiveOperationalMode();
  return (
    <PageFrame title={t("books.title")}>
      <div
        className="page-container page-stack pawn-page checkout-page"
        data-daily-books
      >
        <h1>{t("books.title")}</h1>
        {!live && <p>{t("books.notice")}</p>}
        {!api ? (
          <p role="status">{t("books.desktop")}</p>
        ) : (
          <>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                load();
              }}
              className="preview-form"
            >
              <div className="preview-field">
                <label htmlFor="book-date">{t("books.date")}</label>
                <input
                  id="book-date"
                  type="date"
                  value={date}
                  disabled={busy || lock}
                  onChange={(e) => {
                    setDate(e.target.value);
                    setWorkspace(null);
                  }}
                />
              </div>
              <div className="preview-field">
                <label htmlFor="book-search">{t("books.search")}</label>
                <input
                  id="book-search"
                  value={search}
                  disabled={busy}
                  maxLength={160}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <div className="preview-field">
                {showPassphrase && (
                  <>
                    <label htmlFor="book-passphrase">
                      {t("books.passphrase")}
                    </label>
                    <input
                      id="book-passphrase"
                      type="password"
                      autoComplete="off"
                      maxLength={1024}
                      value={secret}
                      disabled={busy}
                      onChange={(e) => setSecret(e.target.value)}
                    />
                  </>
                )}
              </div>
              <div className="operations-link-row">
                <button id="book-load" disabled={busy || !canAuthorize}>
                  {t("books.load")}
                </button>
                <CsvExportButton
                  dataset="daily_books"
                  fromDate={date || null}
                  toDate={date || null}
                />
              </div>
            </form>
            {error && <p role="alert">{t(`books.errors.${error}`)}</p>}
            {uncertain && <p role="alert">{t("books.uncertain")}</p>}
            {cancelled && <p role="status">{t("books.cancelled")}</p>}
            {outcome && (
              <section aria-live="polite" data-book-outcome>
                <h2>
                  {t(outcome.replayed ? "books.recovered" : "books.saved")}
                </h2>
                <p>
                  {t(`books.actions.${outcome.event.command.operation}`)} ·{" "}
                  {outcome.event.command.date} ·{" "}
                  {money(outcome.event.command.amount)} {t("books.currency")}
                </p>
                {outcome.event.discrepancy !== null && (
                  <p>
                    {t("books.discrepancy")}: {money(outcome.event.discrepancy)}{" "}
                    {t("books.currency")}
                  </p>
                )}
              </section>
            )}
            {workspace && s && (
              <>
                {workspace.locked && <p role="alert">{t("books.locked")}</p>}
                <p>
                  {t("books.today")}: {workspace.today}
                </p>
                <h2>{s.date}</h2>
                <p>{t("books.formula")}</p>
                <dl className="inventory-facts" data-book-totals>
                  {(["opening", "cashIn", "cashOut", "expected"] as const).map(
                    (k) => (
                      <div key={k}>
                        <dt>{t(`books.${k}`)}</dt>
                        <dd>
                          {s[k] === null ? t("books.notOpened") : money(s[k])}
                        </dd>
                      </div>
                    ),
                  )}
                  {Object.entries(s.totals).map(([k, v]) => (
                    <div key={k}>
                      <dt>{t(`books.totals.${k}`)}</dt>
                      <dd>{money(v)}</dd>
                    </div>
                  ))}
                </dl>
                <p>{t("books.noProfit")}</p>
                {workspace.day.lastClose && (
                  <section data-book-close>
                    <h3>{t("books.lastClose")}</h3>
                    <p>
                      {t("books.actual")}:{" "}
                      {money(workspace.day.lastClose.command.amount)}{" "}
                      {t("books.currency")}
                    </p>
                    <p>
                      {t("books.discrepancy")}:{" "}
                      {money(workspace.day.lastClose.discrepancy!)}{" "}
                      {t("books.currency")}
                    </p>
                    <p role="status">
                      {t(
                        workspace.day.closeStale
                          ? "books.outdated"
                          : "books.upToDate",
                      )}
                    </p>
                  </section>
                )}
                {!lock &&
                  s.date === workspace.today &&
                  !workspace.locked &&
                  workspace.postingEnabled !== false && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        prepare();
                      }}
                    >
                      <fieldset disabled={busy} className="inventory-draft">
                        <legend>{t("books.ownerAction")}</legend>
                        <div className="preview-field">
                          <label htmlFor="book-operation">
                            {t("books.action")}
                          </label>
                          <select
                            id="book-operation"
                            value={operation}
                            onChange={(e) => {
                              setOperation(
                                e.target.value as BookCommand["operation"],
                              );
                              setReviewed(false);
                            }}
                          >
                            {(
                              ["open", "cash_in", "cash_out", "close"] as const
                            ).map((k) => (
                              <option key={k} value={k}>
                                {t(`books.actions.${k}`)}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="preview-field">
                          <label htmlFor="book-amount">
                            {t(
                              operation === "close"
                                ? "books.actual"
                                : "books.amount",
                            )}
                          </label>
                          <input
                            id="book-amount"
                            inputMode="numeric"
                            value={amount}
                            maxLength={64}
                            onChange={(e) => {
                              setAmount(e.target.value);
                              setReviewed(false);
                            }}
                          />
                        </div>
                        <div className="preview-field">
                          <label htmlFor="book-reason">
                            {t("books.reason")}
                          </label>
                          <input
                            id="book-reason"
                            value={reason}
                            maxLength={300}
                            onChange={(e) => {
                              setReason(e.target.value);
                              setReviewed(false);
                            }}
                          />
                        </div>
                      </fieldset>
                      <button
                        id="book-prepare"
                        disabled={busy || !canAuthorize}
                      >
                        {t("books.prepare")}
                      </button>
                    </form>
                  )}
                <h2>{t("books.transactions")}</h2>
                <p>{t("books.matches", { count: workspace.day.entryCount })}</p>
                <ul className="record-list">
                  {workspace.day.entries.map((e) => (
                    <li key={e.id}>
                      <Link
                        to={
                          e.exchangeId
                            ? `/exchange?reference=${encodeURIComponent(e.reference)}`
                            : e.kind === "sale" || e.kind === "sale_refund"
                              ? `/sale-history/${e.recordId}`
                              : e.kind === "buyback_out"
                                ? `/buy-gold?reference=${encodeURIComponent(e.reference)}`
                                : `/pawn?reference=${encodeURIComponent(e.reference)}`
                        }
                      >
                        {e.reference}
                      </Link>{" "}
                      · {e.customer} · {e.item}
                      <p>
                        {t(`books.kinds.${e.kind}`)} · {money(e.total)}{" "}
                        {t("books.currency")} · {t("books.cash")}:{" "}
                        {money(e.cash)} · {t("books.mmqr")}: {money(e.mmqr)} ·{" "}
                        {t("books.bank")}: {money(e.bank)}
                      </p>
                    </li>
                  ))}
                </ul>
                <h2>{t("books.history")}</h2>
                <label htmlFor="book-history-date">
                  {t("books.savedDays")}
                </label>
                <select
                  id="book-history-date"
                  value={date}
                  disabled={busy || lock}
                  onChange={(e) => {
                    setDate(e.target.value);
                    setWorkspace(null);
                  }}
                >
                  {workspace.dates.map((d) => (
                    <option key={d}>{d}</option>
                  ))}
                </select>
                <ul className="record-list">
                  {workspace.day.events.map((e) => (
                    <li key={e.id}>
                      {t(`books.actions.${e.command.operation}`)} ·{" "}
                      {money(e.command.amount)} {t("books.currency")} ·{" "}
                      {e.command.reason}
                      <p>
                        {formatSaleVoucherTime(e.atUtc, language)} ·{" "}
                        {t("books.myanmarTime")}
                      </p>
                      {e.discrepancy !== null && (
                        <p>
                          {t("books.expected")}: {money(e.before.expected!)} ·{" "}
                          {t("books.discrepancy")}: {money(e.discrepancy)}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {pending && (
              <section className="sale-voucher" data-book-review>
                <h2>{t("books.review")}</h2>
                <p>
                  {t(`books.actions.${pending.command.operation}`)} ·{" "}
                  {pending.command.date}
                </p>
                <p>
                  {t("books.amount")}: {money(pending.command.amount)}{" "}
                  {t("books.currency")}
                </p>
                <p>
                  {t("books.reason")}:{" "}
                  {pending.command.reason || t("books.none")}
                </p>
                <p>
                  {t("books.expected")}:{" "}
                  {pending.snapshot.expected === null
                    ? t("books.notOpened")
                    : money(pending.snapshot.expected)}
                </p>
                {pending.command.operation === "close" && (
                  <p>
                    {t("books.discrepancy")}:{" "}
                    {money(
                      bookDiscrepancy(
                        pending.command.amount,
                        pending.snapshot.expected!,
                      ),
                    )}{" "}
                    {t("books.currency")}
                  </p>
                )}
                {!available && <p role="alert">{t("books.stale")}</p>}
                <label className="inventory-check">
                  <input
                    id="book-reviewed"
                    type="checkbox"
                    checked={reviewed}
                    disabled={
                      busy ||
                      uncertain ||
                      !available ||
                      workspace?.locked ||
                      workspace?.postingEnabled === false
                    }
                    onChange={(e) => setReviewed(e.target.checked)}
                  />
                  {t("books.reviewed")}
                </label>
                <button
                  id="book-commit"
                  disabled={
                    busy ||
                    !canAuthorize ||
                    !reviewed ||
                    uncertain ||
                    !available ||
                    workspace?.postingEnabled === false ||
                    workspace?.locked
                  }
                  onClick={commit}
                >
                  {t("books.commit")}
                </button>
                <button
                  id="book-abandon"
                  disabled={busy || !canAuthorize || workspace?.locked}
                  onClick={abandon}
                >
                  {t("books.abandon")}
                </button>
              </section>
            )}
            {lock && (
              <button
                id="book-recover"
                disabled={busy || !canAuthorize}
                onClick={recover}
              >
                {t("books.recover")}
              </button>
            )}
            <ShopExpensesPanel
              selectedDate={date || null}
              onChanged={() => {
                if (workspace) load();
              }}
            />
          </>
        )}
      </div>
    </PageFrame>
  );
}
