import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router-dom";
import expensePolicy from "../config/expense-categories.json";
import { exactRational } from "../core/common";
import { normalizeWeightDigits } from "../core/gold/manualWeightInput";
import { bookId } from "../core/operations/dailyBooks";
import { expenseVoucherSections } from "../core/operations/expenseVoucher";
import {
  captureExpenseCommand,
  EXPENSE_CATEGORIES,
  EXPENSE_POLICY_VERSION,
  type ExpenseCategoryId,
  type ExpenseCommand,
} from "../core/operations/shopExpenses";
import type {
  ExpenseRecovery,
  ExpenseResult,
  ExpenseWorkspace,
  PreparedExpense,
  SavedExpense,
} from "../services/shopExpenses";
import { formatExactPreviewValue } from "./jewelryPreviewModel";
import { useOwnerAttempt, useOwnerCredential } from "./OwnerSession";
import { PageFrame } from "./PageFrame";

const pointerKey = "pos-shop-expense-pending-v1";

function readPointer(): { id: string | null; blocked: boolean } {
  try {
    const v = localStorage.getItem(pointerKey);
    return { id: v === null ? null : bookId(v), blocked: false };
  } catch {
    return { id: null, blocked: true };
  }
}

const formatMmk = (v: string) =>
  formatExactPreviewValue(
    exactRational(normalizeWeightDigits(v).trim() || "0", "1"),
  );

function ExpenseVoucherCard({
  command,
  reference,
  atUtc,
  language,
}: {
  command: ExpenseCommand;
  reference: string | null;
  atUtc: string | null;
  language: "en" | "my";
}) {
  const sections = expenseVoucherSections(command, language, reference, atUtc);
  return (
    <div className="sale-voucher" data-expense-voucher>
      {sections.map((section) => (
        <section key={section.id}>
          <h4>{section.title}</h4>
          <dl className="inventory-facts">
            {section.rows.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}

export function ShopExpensesPage() {
  const { t, i18n } = useTranslation();
  const [params] = useSearchParams();
  const initialReference = params.get("reference") ?? "";
  const api = window.shopExpenses;
  const initialPtr = readPointer();

  const [search, setSearch] = useState(initialReference);
  const [filterCategory, setFilterCategory] = useState("");
  const [workspace, setWorkspace] = useState<ExpenseWorkspace | null>(null);
  const [prepared, setPrepared] = useState<PreparedExpense | null>(null);
  const [available, setAvailable] = useState(false);
  const [saved, setSaved] = useState<SavedExpense | null>(null);
  const [uncertain, setUncertain] = useState(!!initialPtr.id);
  const [storageBlocked, setStorageBlocked] = useState(initialPtr.blocked);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [category, setCategory] = useState<ExpenseCategoryId>(
    (expensePolicy.defaultCategory as ExpenseCategoryId) ?? "utilities",
  );
  const [payee, setPayee] = useState("");
  const [description, setDescription] = useState("");
  const [totalMmk, setTotalMmk] = useState("");
  const [cash, setCash] = useState("");
  const [cashAutoSync, setCashAutoSync] = useState(true);
  const [mmqr, setMmqr] = useState("0");
  const [bank, setBank] = useState("0");
  const [provider, setProvider] = useState("");
  const [electronicVerified, setElectronicVerified] = useState(false);
  const [reviewed, setReviewed] = useState(false);

  const inFlight = useRef(false);
  const language = i18n.resolvedLanguage === "my" ? "my" : "en";
  const { secret, setSecret, canAuthorize, showPassphrase } =
    useOwnerCredential();

  useEffect(() => {
    const refParam = params.get("reference") ?? "";
    if (refParam) {
      setSearch(refParam);
    }
  }, [params]);

  const ownerAttempt = useOwnerAttempt(() => {
    inFlight.current = false;
    setBusy(false);
    setReviewed(false);
    if (prepared) setUncertain(true);
  });

  function savePointer(id: string | null): boolean {
    try {
      if (id) localStorage.setItem(pointerKey, id);
      else localStorage.removeItem(pointerKey);
      return true;
    } catch {
      setStorageBlocked(true);
      setError("expense_storage_unavailable");
      return false;
    }
  }

  function pointerId(): string | null {
    const p = readPointer();
    if (p.blocked) setStorageBlocked(true);
    return p.id;
  }

  const hasElectronic = (() => {
    const m = normalizeWeightDigits(mmqr).trim();
    const b = normalizeWeightDigits(bank).trim();
    return (
      (/^[1-9][0-9]*$/.test(m) && BigInt(m) > 0n) ||
      (/^[1-9][0-9]*$/.test(b) && BigInt(b) > 0n)
    );
  })();

  async function run<T>(
    work: (pass: string) => Promise<ExpenseResult<T>>,
    done: (v: T) => void,
    mayWrite = false,
    initial = false,
  ) {
    const sessionValid = ownerAttempt();
    if (!canAuthorize || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    const pass = secret;
    setSecret("");
    try {
      const r = await work(pass);
      if (!sessionValid()) return;
      if (r.ok) {
        inFlight.current = false;
        setBusy(false);
        done(r.value);
      } else {
        setError(r.error);
        if (mayWrite && r.error === "expense_storage_unavailable")
          setUncertain(true);
        else if (initial) {
          setUncertain(false);
          savePointer(null);
        }
      }
    } catch {
      if (!sessionValid()) return;
      setError("expense_storage_unavailable");
      if (mayWrite) setUncertain(true);
    } finally {
      if (sessionValid()) {
        inFlight.current = false;
        setBusy(false);
      }
    }
  }

  function acceptRecovery(r: ExpenseRecovery | null) {
    setReviewed(false);
    if (r?.status === "prepared") {
      if (!savePointer(r.prepared.id)) return;
      setPrepared(r.prepared);
      setAvailable(r.available);
      setUncertain(false);
    } else {
      if (!savePointer(null)) return;
      setPrepared(null);
      setUncertain(false);
      if (r?.status === "committed") {
        setSaved(r.record);
      }
    }
  }

  function load(overrideSearch = search, overrideCategory = filterCategory) {
    if (!api) return;
    void run(
      (pass) =>
        api.read(
          {
            search: overrideSearch,
            category: overrideCategory,
            pendingId: prepared?.id ?? pointerId(),
          },
          pass,
        ),
      (v) => {
        setWorkspace(v);
        acceptRecovery(v.pending);
        const refParam = overrideSearch.trim();
        if (refParam) {
          const match = v.records.find(
            (item) =>
              item.record.reference.toLowerCase() === refParam.toLowerCase(),
          );
          if (match) setSaved(match.record);
        }
      },
    );
  }

  function resetDraft() {
    setPayee("");
    setDescription("");
    setTotalMmk("");
    setCash("");
    setCashAutoSync(true);
    setMmqr("0");
    setBank("0");
    setProvider("");
    setElectronicVerified(false);
    setReviewed(false);
  }

  function handlePrepare() {
    if (!api || !workspace || storageBlocked || prepared || uncertain) return;
    let cmd: ExpenseCommand;
    try {
      cmd = captureExpenseCommand({
        policyVersion: EXPENSE_POLICY_VERSION,
        categoryPolicyVersion: expensePolicy.version,
        retryId: crypto.randomUUID(),
        date: workspace.today,
        category,
        payee,
        description,
        totalMmk,
        payment: {
          cash,
          mmqr,
          bank,
          provider: hasElectronic ? provider : null,
          electronicVerified: hasElectronic ? electronicVerified : false,
        },
      });
    } catch {
      setError("invalid_expense");
      return;
    }
    if (!savePointer(cmd.retryId)) return;
    setUncertain(true);
    void run(
      (pass) => api.prepare(cmd, pass),
      (p) => {
        setPrepared(p);
        setAvailable(true);
        setUncertain(false);
        setSaved(null);
        setReviewed(false);
      },
      true,
      true,
    );
  }

  function handleRecover() {
    const id = prepared?.id ?? pointerId();
    if (!api || !id) {
      load();
      return;
    }
    void run(
      (pass) => api.recover(id, pass),
      (r) => acceptRecovery(r),
    );
  }

  function handleCommit() {
    const id = prepared?.id ?? pointerId();
    if (
      !api ||
      !id ||
      !prepared ||
      !reviewed ||
      !available ||
      uncertain ||
      storageBlocked
    )
      return;
    void run(
      (pass) => api.commit(id, true, pass),
      (record) => {
        if (!savePointer(null)) return;
        setSaved(record);
        setPrepared(null);
        setUncertain(false);
        resetDraft();
        load();
      },
      true,
    );
  }

  function handleAbandon() {
    const id = prepared?.id ?? pointerId();
    if (!api || !id) return;
    void run(
      (pass) => api.abandon(id, pass),
      () => {
        acceptRecovery({ status: "abandoned" });
        load();
      },
      true,
    );
  }

  function handlePrint(recordId: string) {
    if (!api) return;
    void run(
      (pass) => api.print(recordId, language, pass),
      () => setNotice(t("expenses.printDone")),
    );
  }

  function lockView() {
    setWorkspace(null);
    setSaved(null);
    setError("");
    setNotice("");
  }

  const editingLocked = !!prepared || uncertain || storageBlocked;

  return (
    <PageFrame title={t("expenses.title")}>
      <div className="page-stack pawn-page checkout-page" data-shop-expenses>
        <h1>{t("expenses.title")}</h1>
        <p>{t("expenses.notice")}</p>

        {!api ? (
          <p>{t("expenses.desktopOnly")}</p>
        ) : (
          <>
            <form
              className="preview-form"
              onSubmit={(e) => {
                e.preventDefault();
                load();
              }}
            >
              <div className="preview-field">
                <label htmlFor="expense-search">{t("expenses.search")}</label>
                <input
                  id="expense-search"
                  maxLength={160}
                  value={search}
                  disabled={busy}
                  onChange={(e) => setSearch(e.currentTarget.value)}
                />
              </div>
              <div className="preview-field">
                <label htmlFor="expense-filter-category">
                  {t("expenses.category")}
                </label>
                <select
                  id="expense-filter-category"
                  value={filterCategory}
                  disabled={busy}
                  onChange={(e) => setFilterCategory(e.currentTarget.value)}
                >
                  <option value="">{t("expenses.allCategories")}</option>
                  {EXPENSE_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {t(`expenses.categories.${cat}`)}
                    </option>
                  ))}
                </select>
              </div>
              {showPassphrase && (
                <div className="preview-field">
                  <label htmlFor="expense-passphrase">
                    {t("rates.passphrase")}
                  </label>
                  <input
                    id="expense-passphrase"
                    type="password"
                    autoComplete="off"
                    maxLength={1024}
                    value={secret}
                    disabled={busy}
                    onChange={(e) => setSecret(e.currentTarget.value)}
                  />
                </div>
              )}
              <div className="operations-link-row">
                <button
                  id="expense-load"
                  type="submit"
                  disabled={busy || !canAuthorize}
                >
                  {t("expenses.load")}
                </button>
                {uncertain && (
                  <button
                    id="expense-recover"
                    type="button"
                    disabled={busy || !canAuthorize}
                    onClick={handleRecover}
                  >
                    {t("expenses.reload")}
                  </button>
                )}
                {workspace && (
                  <button
                    id="expense-lock"
                    type="button"
                    disabled={busy}
                    onClick={lockView}
                  >
                    {t("expenses.lock")}
                  </button>
                )}
              </div>
            </form>

            {error && <p role="alert">{t(`expenses.errors.${error}`)}</p>}
            {uncertain && <p role="alert">{t("expenses.uncertain")}</p>}
            {notice && <p role="status">{notice}</p>}

            {workspace && (
              <>
                <div className="metric-grid" data-expense-metrics>
                  <section className="metric-card">
                    <h2>{t("expenses.businessDate")}</h2>
                    <p className="operations-value">{workspace.today}</p>
                  </section>
                  <section className="metric-card">
                    <h2>{t("expenses.todayActiveTotal")}</h2>
                    <p className="operations-value">
                      {formatMmk(workspace.todayActiveTotalMmk)}{" "}
                      {t("books.currency")}
                    </p>
                  </section>
                  <section className="metric-card">
                    <h2>{t("expenses.allActiveTotal")}</h2>
                    <p className="operations-value">
                      {formatMmk(workspace.activeTotalMmk)}{" "}
                      {t("books.currency")}
                    </p>
                  </section>
                  <section className="metric-card">
                    <h2>{t("expenses.totalCount")}</h2>
                    <p className="operations-value">{workspace.totalCount}</p>
                  </section>
                </div>

                {(!workspace.postingEnabled || workspace.locked) && (
                  <p role="status">{t("expenses.unavailable")}</p>
                )}

                {prepared && (
                  <section
                    className="sale-voucher"
                    aria-labelledby="expense-prepared-heading"
                    data-expense-prepared
                  >
                    <h2 id="expense-prepared-heading">
                      {t("expenses.preparedTitle")}
                    </h2>
                    {!available && <p role="alert">{t("expenses.stale")}</p>}
                    <ExpenseVoucherCard
                      command={prepared.command}
                      reference={null}
                      atUtc={null}
                      language={language}
                    />
                    {available && (
                      <label className="inventory-check">
                        <input
                          id="expense-reviewed"
                          type="checkbox"
                          checked={reviewed}
                          disabled={busy}
                          onChange={(e) => setReviewed(e.currentTarget.checked)}
                        />
                        {t("expenses.reviewed")}
                      </label>
                    )}
                    <div className="operations-link-row">
                      <button
                        id="expense-commit"
                        type="button"
                        disabled={
                          busy ||
                          !canAuthorize ||
                          !reviewed ||
                          !available ||
                          uncertain ||
                          storageBlocked
                        }
                        onClick={handleCommit}
                      >
                        {t("expenses.commit")}
                      </button>
                      <button
                        id="expense-abandon"
                        type="button"
                        disabled={busy || !canAuthorize}
                        onClick={handleAbandon}
                      >
                        {t("expenses.abandon")}
                      </button>
                    </div>
                  </section>
                )}

                {saved && (
                  <section
                    className="sale-voucher"
                    aria-labelledby="expense-saved-heading"
                    data-expense-saved
                  >
                    <h2 id="expense-saved-heading">
                      {t("expenses.savedTitle")} — {saved.reference}
                    </h2>
                    <ExpenseVoucherCard
                      command={saved.prepared.command}
                      reference={saved.reference}
                      atUtc={saved.atUtc}
                      language={language}
                    />
                    <div className="operations-link-row">
                      <button
                        id="expense-print-saved"
                        type="button"
                        disabled={busy || !canAuthorize}
                        onClick={() => handlePrint(saved.id)}
                      >
                        {t("expenses.print")}
                      </button>
                      <Link
                        className="operations-action-link operations-action-link-secondary"
                        to={`/corrections?kind=expense&reference=${encodeURIComponent(saved.reference)}`}
                      >
                        {t("expenses.openCorrection")}
                      </Link>
                    </div>
                  </section>
                )}

                {!editingLocked &&
                  workspace.postingEnabled &&
                  !workspace.locked && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        handlePrepare();
                      }}
                      data-expense-intake
                    >
                      <fieldset disabled={busy} className="inventory-draft">
                        <legend>{t("expenses.prepare")}</legend>

                        <label htmlFor="expense-category">
                          {t("expenses.category")}
                        </label>
                        <select
                          id="expense-category"
                          value={category}
                          onChange={(e) =>
                            setCategory(
                              e.currentTarget.value as ExpenseCategoryId,
                            )
                          }
                        >
                          {EXPENSE_CATEGORIES.map((cat) => (
                            <option key={cat} value={cat}>
                              {t(`expenses.categories.${cat}`)}
                            </option>
                          ))}
                        </select>

                        <label htmlFor="expense-payee">
                          {t("expenses.payee")}
                        </label>
                        <input
                          id="expense-payee"
                          maxLength={160}
                          value={payee}
                          onChange={(e) => setPayee(e.currentTarget.value)}
                        />

                        <label htmlFor="expense-description">
                          {t("expenses.description")}
                        </label>
                        <input
                          id="expense-description"
                          maxLength={300}
                          value={description}
                          onChange={(e) =>
                            setDescription(e.currentTarget.value)
                          }
                        />

                        <label htmlFor="expense-total">
                          {t("expenses.totalMmk")}
                        </label>
                        <input
                          id="expense-total"
                          inputMode="numeric"
                          maxLength={64}
                          value={totalMmk}
                          onChange={(e) => {
                            const val = e.currentTarget.value;
                            setTotalMmk(val);
                            if (cashAutoSync) setCash(val);
                          }}
                        />

                        <label htmlFor="expense-cash">
                          {t("expenses.cash")}
                        </label>
                        <input
                          id="expense-cash"
                          inputMode="numeric"
                          maxLength={64}
                          value={cash}
                          onChange={(e) => {
                            setCash(e.currentTarget.value);
                            setCashAutoSync(false);
                          }}
                        />

                        <label htmlFor="expense-mmqr">
                          {t("expenses.mmqr")}
                        </label>
                        <input
                          id="expense-mmqr"
                          inputMode="numeric"
                          maxLength={64}
                          value={mmqr}
                          onChange={(e) => {
                            setMmqr(e.currentTarget.value);
                            setCashAutoSync(false);
                            setElectronicVerified(false);
                          }}
                        />

                        <label htmlFor="expense-bank">
                          {t("expenses.bank")}
                        </label>
                        <input
                          id="expense-bank"
                          inputMode="numeric"
                          maxLength={64}
                          value={bank}
                          onChange={(e) => {
                            setBank(e.currentTarget.value);
                            setCashAutoSync(false);
                            setElectronicVerified(false);
                          }}
                        />

                        {hasElectronic && (
                          <>
                            <label htmlFor="expense-provider">
                              {t("expenses.provider")}
                            </label>
                            <input
                              id="expense-provider"
                              maxLength={160}
                              value={provider}
                              onChange={(e) =>
                                setProvider(e.currentTarget.value)
                              }
                            />
                            <label className="inventory-check">
                              <input
                                id="expense-electronic-verified"
                                type="checkbox"
                                checked={electronicVerified}
                                onChange={(e) =>
                                  setElectronicVerified(e.currentTarget.checked)
                                }
                              />
                              {t("expenses.electronicVerified")}
                            </label>
                          </>
                        )}
                      </fieldset>
                      <button
                        id="expense-prepare"
                        type="submit"
                        disabled={busy || !canAuthorize}
                      >
                        {t("expenses.prepare")}
                      </button>
                    </form>
                  )}

                <section aria-labelledby="expense-history-heading">
                  <h2 id="expense-history-heading">{t("expenses.history")}</h2>
                  {workspace.records.length === 0 ? (
                    <p>{t("expenses.empty")}</p>
                  ) : (
                    workspace.records.map((item) => {
                      const cmd = item.record.prepared.command;
                      return (
                        <article
                          key={item.record.id}
                          className="sale-voucher"
                          data-expense-record={item.record.reference}
                        >
                          <h3>
                            {item.record.reference} ·{" "}
                            {t(`expenses.categories.${cmd.category}`)} ·{" "}
                            {formatMmk(cmd.totalMmk)} {t("books.currency")}
                          </h3>
                          <p>
                            {cmd.date} · {item.effectivePayee} —{" "}
                            {item.effectiveDescription}
                          </p>
                          {item.reversed && (
                            <p role="status">
                              <strong>{t("expenses.reversedBadge")}</strong> (
                              {formatMmk(item.refundMmk)} {t("books.currency")})
                            </p>
                          )}
                          {item.hasDescriptiveCorrection && (
                            <p>
                              <em>{t("expenses.annotatedBadge")}:</em>{" "}
                              {t("expenses.originalPayee")}: {cmd.payee} ·{" "}
                              {t("expenses.originalDescription")}:{" "}
                              {cmd.description}
                            </p>
                          )}
                          <div className="operations-link-row">
                            <button
                              type="button"
                              disabled={busy || !canAuthorize}
                              onClick={() => handlePrint(item.record.id)}
                            >
                              {t("expenses.print")}
                            </button>
                            <Link
                              className="operations-action-link operations-action-link-secondary"
                              to={`/corrections?kind=expense&reference=${encodeURIComponent(item.record.reference)}`}
                            >
                              {t("expenses.openCorrection")}
                            </Link>
                          </div>
                        </article>
                      );
                    })
                  )}
                </section>
              </>
            )}
          </>
        )}
      </div>
    </PageFrame>
  );
}
