import { useOwnerCredential, useOwnerAttempt } from "./OwnerSession";
import { monthlyRatePercent, pawnFinancialRows } from "../core/pawn/ticket";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router-dom";
import { PageFrame } from "./PageFrame";
import {
  captureCorrectionCommand,
  correctionOriginalText,
  type CorrectionCommand,
  type CorrectionKind,
  type CorrectionField,
  type CorrectionRecord,
} from "../core/operations/ownerCorrections";
import { bookId } from "../core/operations/dailyBooks";
import { exactRational } from "../core/common";
import { normalizeWeightDigits } from "../core/gold/manualWeightInput";
import { formatExactPreviewValue } from "./jewelryPreviewModel";
import { formatSaleVoucherTime } from "../core/gold/saleVoucher";
import type {
  CorrectionPrepared,
  CorrectionRecovery,
  CorrectionResult,
  CorrectionWorkspace,
} from "../services/ownerCorrections";
const pointerKey = "pos-owner-correction-pending-v1";
function pointer() {
  try {
    const v = localStorage.getItem(pointerKey);
    return v === null ? null : bookId(v);
  } catch {
    return null;
  }
}
function savePointer(id: string | null) {
  try {
    if (id) localStorage.setItem(pointerKey, id);
    else localStorage.removeItem(pointerKey);
  } catch {
    /* The protected main-process journal is authoritative. */
  }
}
const money = (v: string) =>
  formatExactPreviewValue(exactRational(normalizeWeightDigits(v).trim(), "1"));
export function OwnerCorrectionsPage() {
  const { t, i18n } = useTranslation(),
    [params] = useSearchParams(),
    api = window.ownerCorrections;
  const [kind, setKind] = useState<CorrectionKind>(
      params.get("kind") === "pawn"
        ? "pawn"
        : params.get("kind") === "expense"
          ? "expense"
          : "sale",
    ),
    [reference, setReference] = useState(params.get("reference") ?? ""),
    [workspace, setWorkspace] = useState<CorrectionWorkspace | null>(null),
    [pending, setPending] = useState<CorrectionPrepared | null>(null),
    [outcome, setOutcome] = useState<CorrectionRecord | null>(null),
    [uncertain, setUncertain] = useState(!!pointer()),
    [available, setAvailable] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  const [operation, setOperation] =
      useState<CorrectionCommand["operation"]>("describe"),
    [field, setField] = useState<CorrectionField>("customer_name"),
    [replacement, setReplacement] = useState(""),
    [reason, setReason] = useState(""),
    [cash, setCash] = useState(false),
    [item, setItem] = useState(false),
    [sameCustomer, setSameCustomer] = useState(false),
    [reviewed, setReviewed] = useState(false);
  const inFlight = useRef(false),
    locked = !!pending || uncertain,
    language = i18n.resolvedLanguage === "my" ? "my" : "en",
    context = workspace?.context;
  const freshAction = pending?.command.operation === "reverse";
  const { secret, setSecret, canAuthorize, showPassphrase } =
    useOwnerCredential();
  const canWrite = canAuthorize && (!freshAction || !!secret);
  const ownerAttempt = useOwnerAttempt(() => {
    inFlight.current = false;
    setBusy(false);
    setReviewed(false);
    if (pending) setUncertain(true);
  });

  async function run<T>(
    work: (pass: string) => Promise<CorrectionResult<T>>,
    done: (v: T) => void,
    mayWrite = false,
    initial = false,
  ) {
    const sessionValid = ownerAttempt();

    if (!canAuthorize || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    const pass = secret;
    setSecret("");
    try {
      const r = await work(pass);
      if (!sessionValid()) return;

      if (r.ok) done(r.value);
      else {
        setError(r.error);
        if (mayWrite && r.error === "correction_storage_unavailable")
          setUncertain(true);
        else if (initial) {
          setUncertain(false);
          savePointer(null);
        }
      }
    } catch {
      if (!sessionValid()) return;

      setError("correction_storage_unavailable");
      if (mayWrite) setUncertain(true);
    } finally {
      if (sessionValid()) {
        inFlight.current = false;
        setBusy(false);
      }
    }
  }
  function accept(r: CorrectionRecovery | null) {
    setReviewed(false);
    if (r?.status === "prepared") {
      setPending(r.prepared);
      setAvailable(r.available);
      setUncertain(false);
      savePointer(r.prepared.id);
    } else {
      setPending(null);
      setUncertain(false);
      savePointer(null);
      if (r?.status === "committed") {
        setOutcome(r.record);
        setWorkspace(null);
        setMessage("recovered");
      } else if (r?.status === "abandoned") setMessage("cancelled");
    }
  }
  function load() {
    if (!api) return;
    void run(
      (pass) => api.read({ kind, reference, pendingId: pointer() }, pass),
      (v) => {
        setWorkspace(v);
        setOutcome(null);
        setMessage("");
        accept(v.pending);
      },
    );
  }
  function prepare() {
    if (!api || !context || !workspace || !canWrite || locked) return;
    let c: CorrectionCommand;
    try {
      c = captureCorrectionCommand({
        retryId: crypto.randomUUID(),
        kind: context.kind,
        targetId: context.targetId,
        date: workspace.today,
        expectedBasis: workspace.basis,
        operation,
        reason,
        field: operation === "describe" ? field : null,
        replacement: operation === "describe" ? replacement : null,
        sameCustomer: operation === "describe" ? sameCustomer : false,
        cashHandedOver: operation === "reverse" ? cash : false,
        originalItemReceived:
          operation === "reverse" && context.kind === "sale" ? item : false,
      });
    } catch {
      setError("invalid_correction");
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
        setMessage("");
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
      (r) => accept(r),
    );
  }
  function commit() {
    if (!api || !pending || !reviewed || !available || uncertain || !canWrite)
      return;
    void run(
      (pass) => api.commit(pending.id, true, pass),
      (v) => {
        setOutcome(v);
        setPending(null);
        setWorkspace(null);
        savePointer(null);
        setUncertain(false);
        setReviewed(false);
        setMessage("saved");
      },
      true,
    );
  }
  function abandon() {
    if (!api || !pending) return;
    void run(
      (pass) => api.abandon(pending.id, pass),
      () => {
        accept({ status: "abandoned" });
        setWorkspace(null);
      },
      true,
    );
  }
  const fieldLabel = (cKind: CorrectionKind, k: CorrectionField): string =>
    cKind === "expense"
      ? k === "customer_name"
        ? t("corrections.expensePayeeField")
        : t("corrections.expenseDescField")
      : t(`corrections.fields.${k}`);
  const facts = (c: NonNullable<typeof context>) => (
    <dl className="inventory-facts" data-correction-context>
      <div>
        <dt>{t("corrections.reference")}</dt>
        <dd>{c.reference}</dd>
      </div>
      {(c.kind === "expense"
        ? (["customer_name", "item_description"] as const)
        : ([
            "customer_name",
            "customer_address",
            "customer_phone",
            "item_description",
          ] as const)
      ).map((k) => (
        <div key={k}>
          <dt>{fieldLabel(c.kind, k)}</dt>
          <dd>{correctionOriginalText(c, k) || t("corrections.unrecorded")}</dd>
        </div>
      ))}
      {c.kind === "sale" ? (
        <>
          <div>
            <dt>{t("corrections.applied")}</dt>
            <dd>
              {money(c.sale.command.payment.cash)} {t("books.currency")}
            </dd>
          </div>
          <div>
            <dt>{t("corrections.status")}</dt>
            <dd>
              {t(c.reversed ? "corrections.reversed" : "corrections.original")}
            </dd>
          </div>
        </>
      ) : c.kind === "expense" ? (
        <>
          <div>
            <dt>{t("expenses.category")}</dt>
            <dd>
              {t(`expenses.categories.${c.expense.prepared.command.category}`)}
            </dd>
          </div>
          <div>
            <dt>{t("corrections.applied")}</dt>
            <dd>
              {money(c.expense.prepared.command.payment.cash)}{" "}
              {t("books.currency")}
            </dd>
          </div>
          <div>
            <dt>{t("corrections.status")}</dt>
            <dd>
              {t(
                c.reversed
                  ? "corrections.expenseReversed"
                  : "corrections.expenseOriginal",
              )}
            </dd>
          </div>
        </>
      ) : (
        <>
          <div>
            <dt>{t("corrections.principal")}</dt>
            <dd>
              {money(c.state.principal)} {t("books.currency")}
            </dd>
          </div>
          <div>
            <dt>{t("pawnDesk.rate")}</dt>
            <dd>{monthlyRatePercent(c.state.contract)}</dd>
          </div>
          <div>
            <dt>{t("corrections.paymentReference")}</dt>
            <dd>{c.lastEvent.id}</dd>
          </div>
          <div>
            <dt>{t("pawnDesk.date")}</dt>
            <dd>{c.lastEvent.command.date}</dd>
          </div>
          {pawnFinancialRows(c.lastEvent.financial, language).map(
            ([label, value], i) => (
              <div key={i}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ),
          )}
        </>
      )}
    </dl>
  );
  const plan = (p: CorrectionPrepared | CorrectionRecord) => (
    <>
      <h3>
        {p.context.reference} ·{" "}
        {t(`corrections.operations.${p.command.operation}`)}
      </h3>
      <p>
        {p.command.date} · {p.command.reason}
      </p>
      {p.command.field && (
        <p>
          {fieldLabel(p.context.kind, p.command.field)}: {p.plan.previousText} →{" "}
          {p.command.replacement}
        </p>
      )}
      <p>
        {t("corrections.refund")}: {money(p.plan.refund)} {t("books.currency")}
      </p>
      {p.plan.debtAfter && (
        <dl className="inventory-facts">
          <div>
            <dt>{t("corrections.principal")}</dt>
            <dd>
              {money(p.plan.debtAfter.principal)} {t("books.currency")}
            </dd>
          </div>
          <div>
            <dt>{t("corrections.interest")}</dt>
            <dd>
              {money(p.plan.debtAfter.interest)} {t("books.currency")}
            </dd>
          </div>
        </dl>
      )}
      {p.plan.stockRestored && <p>{t("corrections.stockRestored")}</p>}
    </>
  );
  return (
    <PageFrame title={t("corrections.title")}>
      <div className="page-stack pawn-page checkout-page" data-corrections>
        <h1>{t("corrections.title")}</h1>
        <p>{t("corrections.notice")}</p>
        <p>{t("corrections.limits")}</p>
        {!api ? (
          <p>{t("corrections.desktop")}</p>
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
                <label htmlFor="correction-kind">{t("corrections.kind")}</label>
                <select
                  id="correction-kind"
                  value={kind}
                  disabled={busy || locked}
                  onChange={(e) => {
                    const nextKind = e.target.value as CorrectionKind;
                    setKind(nextKind);
                    if (
                      nextKind === "expense" &&
                      field !== "customer_name" &&
                      field !== "item_description"
                    ) {
                      setField("customer_name");
                    }
                    setWorkspace(null);
                    setReviewed(false);
                  }}
                >
                  <option value="sale">{t("corrections.sale")}</option>
                  <option value="pawn">{t("corrections.pawn")}</option>
                  <option value="expense">{t("corrections.expense")}</option>
                </select>
              </div>
              <div className="preview-field">
                <label htmlFor="correction-reference">
                  {t("corrections.reference")}
                </label>
                <input
                  id="correction-reference"
                  maxLength={160}
                  value={reference}
                  disabled={busy || locked}
                  onChange={(e) => {
                    setReference(e.target.value);
                    setWorkspace(null);
                    setReviewed(false);
                  }}
                />
              </div>
              <div className="preview-field">
                {(showPassphrase || freshAction) && (
                  <>
                    <label htmlFor="correction-passphrase">
                      {t("rates.passphrase")}
                    </label>
                    <input
                      id="correction-passphrase"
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
              <button id="correction-load" disabled={busy || !canAuthorize}>
                {t("corrections.load")}
              </button>
            </form>
            {error && <p role="alert">{t(`corrections.errors.${error}`)}</p>}
            {uncertain && <p role="alert">{t("corrections.uncertain")}</p>}
            {message && <p role="status">{t(`corrections.${message}`)}</p>}
            {context && workspace && (
              <>
                <p>
                  {workspace.today} · {t("books.myanmarTime")}
                </p>
                {facts(context)}
                <Link
                  to={
                    context.kind === "sale"
                      ? `/sale-history/${context.targetId}`
                      : context.kind === "pawn"
                        ? `/pawn?reference=${encodeURIComponent(context.reference)}`
                        : `/expenses?reference=${encodeURIComponent(context.reference)}`
                  }
                >
                  {t("corrections.originalRecord")}
                </Link>
                {workspace.locked && <p role="alert">{t("books.locked")}</p>}
                {!locked &&
                  !workspace.locked &&
                  workspace.postingEnabled !== false && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        prepare();
                      }}
                    >
                      <fieldset disabled={busy} className="inventory-draft">
                        <legend>{t("corrections.new")}</legend>
                        <label htmlFor="correction-operation">
                          {t("corrections.action")}
                        </label>
                        <select
                          id="correction-operation"
                          value={operation}
                          onChange={(e) => {
                            setOperation(
                              e.target.value as CorrectionCommand["operation"],
                            );
                            setReviewed(false);
                            setCash(false);
                            setItem(false);
                            setSameCustomer(false);
                          }}
                        >
                          <option value="describe">
                            {t("corrections.operations.describe")}
                          </option>
                          <option value="reverse">
                            {t("corrections.operations.reverse")}
                          </option>
                        </select>
                        {operation === "describe" ? (
                          <>
                            <label htmlFor="correction-field">
                              {t("corrections.field")}
                            </label>
                            <select
                              id="correction-field"
                              value={field}
                              onChange={(e) => {
                                setField(e.target.value as CorrectionField);
                                setReviewed(false);
                                setSameCustomer(false);
                              }}
                            >
                              {(context.kind === "expense"
                                ? ([
                                    "customer_name",
                                    "item_description",
                                  ] as const)
                                : ([
                                    "customer_name",
                                    "customer_address",
                                    "customer_phone",
                                    "item_description",
                                  ] as const)
                              ).map((k) => (
                                <option key={k} value={k}>
                                  {fieldLabel(context.kind, k)}
                                </option>
                              ))}
                            </select>
                            <label htmlFor="correction-replacement">
                              {t("corrections.replacement")}
                            </label>
                            <input
                              id="correction-replacement"
                              value={replacement}
                              maxLength={500}
                              onChange={(e) => {
                                setReplacement(e.target.value);
                                setReviewed(false);
                                setSameCustomer(false);
                              }}
                            />
                            <label className="inventory-check">
                              <input
                                id="correction-same-customer"
                                type="checkbox"
                                checked={sameCustomer}
                                onChange={(e) =>
                                  setSameCustomer(e.target.checked)
                                }
                              />
                              {t(
                                context.kind === "expense"
                                  ? "corrections.expenseSamePayee"
                                  : "corrections.sameCustomer",
                              )}
                            </label>
                          </>
                        ) : (
                          <>
                            <p>{t("corrections.cashRule")}</p>
                            <label className="inventory-check">
                              <input
                                id="correction-cash"
                                type="checkbox"
                                checked={cash}
                                onChange={(e) => setCash(e.target.checked)}
                              />
                              {t(
                                context.kind === "expense"
                                  ? "corrections.expenseCashReturn"
                                  : "corrections.cashHandover",
                              )}
                            </label>
                            {context.kind === "sale" && (
                              <label className="inventory-check">
                                <input
                                  id="correction-item"
                                  type="checkbox"
                                  checked={item}
                                  onChange={(e) => setItem(e.target.checked)}
                                />
                                {t("corrections.itemReceived")}
                              </label>
                            )}
                          </>
                        )}
                        <label htmlFor="correction-reason">
                          {t("corrections.reason")}
                        </label>
                        <input
                          id="correction-reason"
                          value={reason}
                          maxLength={300}
                          onChange={(e) => {
                            setReason(e.target.value);
                            setReviewed(false);
                          }}
                        />
                      </fieldset>
                      <button
                        id="correction-prepare"
                        disabled={busy || !canAuthorize}
                      >
                        {t("corrections.prepare")}
                      </button>
                    </form>
                  )}
                <h2>{t("corrections.history")}</h2>
                {workspace.history.map((r) => (
                  <section key={r.id} className="sale-voucher">
                    {plan(r)}
                    <p>
                      {formatSaleVoucherTime(r.atUtc, language)} ·{" "}
                      {t("books.myanmarTime")}
                    </p>
                    <p>{r.id}</p>
                  </section>
                ))}
              </>
            )}
            {pending && (
              <section className="sale-voucher" data-correction-review>
                <h2>{t("corrections.review")}</h2>
                {facts(pending.context)}
                {plan(pending)}
                {!available && <p role="alert">{t("corrections.stale")}</p>}
                <label className="inventory-check">
                  <input
                    id="correction-reviewed"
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
                  {t("corrections.reviewed")}
                </label>
                <button
                  id="correction-commit"
                  disabled={
                    busy ||
                    !canWrite ||
                    !reviewed ||
                    uncertain ||
                    !available ||
                    workspace?.postingEnabled === false ||
                    workspace?.locked
                  }
                  onClick={commit}
                >
                  {t("corrections.commit")}
                </button>
                <button
                  id="correction-abandon"
                  disabled={busy || !canAuthorize || workspace?.locked}
                  onClick={abandon}
                >
                  {t("corrections.abandon")}
                </button>
              </section>
            )}
            {outcome && (
              <section data-correction-outcome className="sale-voucher">
                {plan(outcome)}
                <p>{outcome.id}</p>
              </section>
            )}
            {locked && (
              <button
                id="correction-recover"
                disabled={busy || !canAuthorize}
                onClick={recover}
              >
                {t("corrections.recover")}
              </button>
            )}
          </>
        )}
      </div>
    </PageFrame>
  );
}
