import { useOwnerCredential, useOwnerAttempt } from "./OwnerSession";
import { useLiveOperationalMode } from "./useLiveOperationalMode";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router-dom";
import { PageFrame } from "./PageFrame";
import { CsvExportButton } from "./CsvExportButton";
import { ItemPhotoPanel } from "./ItemPhotoPanel";
import { PhysicalMeasurementInput } from "./PhysicalMeasurementInput";
import { InventoryMeasurementView } from "./InventoryShared";
import { PawnSummary } from "./PawnSummary";
import {
  pawnForm,
  pawnCommandFromForm,
  pawnSuggestedCash,
  pawnFieldId,
  type PawnForm,
} from "./pawnForm";
import { readPawnPointer, writePawnPointer } from "./pawnPending";
import { PawnError, type PawnOperation } from "../core/pawn/desk";
import { pawnPreparedRows, pawnTicketSections } from "../core/pawn/ticket";
import type {
  PawnDetail,
  PawnPrepared,
  PawnResult,
} from "../services/pawnDesk";
import type { InventoryTraditionalComponent } from "../core/gold/inventoryRegistration";
import purityDefinitions from "../config/purity-grades.json";

export function PawnDeskPage() {
  const { t, i18n } = useTranslation(),
    live = useLiveOperationalMode(),
    [params] = useSearchParams(),
    initialReference = params.get("reference")?.trim() ?? "",
    language = i18n.resolvedLanguage === "my" ? "my" : "en";
  const [status, setStatus] = useState({
      enabled: false,
      date: "",
      locked: false,
    }),
    [loaded, setLoaded] = useState(false),
    [items, setItems] = useState<readonly PawnDetail[]>([]),
    [selected, setSelected] = useState<PawnDetail | null>(null),
    [form, setForm] = useState<PawnForm>(() => pawnForm()),
    [pending, setPending] = useState<PawnPrepared | null>(null),
    [uncertain, setUncertain] = useState(false),
    [search, setSearch] = useState(initialReference),
    [reviewed, setReviewed] = useState(false),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [error, setError] = useState<{ code: string; field: string } | null>(null);
  const inFlight = useRef(false),
    container = useRef<HTMLDivElement>(null),
    previousReference = useRef(initialReference);
  const api = window.pawnDesk,
    locked = !!pending || uncertain;
  useEffect(() => {
    if (previousReference.current === initialReference) return;
    previousReference.current = initialReference;
    setSearch(initialReference);
    if (!locked) {
      setSelected(null);
      setForm(pawnForm());
      setReviewed(false);
      setError(null);
      setMessage("");
    }
  }, [initialReference, locked]);
  useEffect(() => {
    let live = true;
    const refresh = () => {
      void api
        ?.status()
        .then((v) => {
          if (live) setStatus(v);
        })
        .catch(() => {
          if (live)
            setError({ code: "pawn_storage_unavailable", field: "record" });
        });
    };
    refresh();
    window.addEventListener("focus", refresh);
    return () => {
      live = false;
      window.removeEventListener("focus", refresh);
    };
  }, [api]);
  useEffect(() => {
    if (!error) return;
    const target =
      container.current?.querySelector<HTMLInputElement | HTMLSelectElement>(
        '[aria-invalid="true"]:not(:disabled)',
      ) ??
      document.getElementById(
        error.code === "authorization_denied"
          ? "pawn-passphrase"
          : pawnFieldId(error.field, form),
      );
    if (
      target instanceof HTMLElement &&
      !(target as HTMLInputElement).disabled
    ) {
      target.focus();
      target.scrollIntoView?.({ block: "center", inline: "nearest" });
    }
  }, [error, form]);
  function update<K extends keyof PawnForm>(key: K, value: PawnForm[K]) {
    if (locked) return;
    setForm((f) => ({ ...f, [key]: value }));
    setReviewed(false);
    setError(null);
    setMessage("");
  }
  const freshAction = pending?.command.operation === "return";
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
    work: (pass: string) => Promise<PawnResult<T>>,
    success: (value: T) => void,
    preparing = false,
  ) {
    const sessionValid = ownerAttempt();

    if (inFlight.current || !canAuthorize || !api) return;
    const wasUncertain = uncertain;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    setMessage("");
    const pass = secret;
    setSecret("");
    if (preparing) setUncertain(true);
    try {
      const result = await work(pass);
      if (!sessionValid()) return;

      if (result.ok) success(result.value);
      else {
        setError({ code: result.error, field: result.field });
        if (
          preparing &&
          !wasUncertain &&
          !pending &&
          [
            "authorization_denied",
            "invalid_pawn_input",
            "pawn_date_changed",
            "pawn_stale",
            "pawn_payment_mismatch",
            "pawn_unavailable",
            "pawn_disabled",
          ].includes(result.error)
        ) {
          setUncertain(false);
          writePawnPointer(null);
        }
      }
    } catch {
      if (!sessionValid()) return;

      setError({ code: "pawn_storage_unavailable", field: "record" });
      if (preparing || pending) setUncertain(true);
    } finally {
      if (sessionValid()) {
        inFlight.current = false;
        setBusy(false);
      }
    }
  }
  function openDetail(d: PawnDetail | null) {
    if (locked) return;
    setSelected(d);
    setForm(pawnForm(d));
    setReviewed(false);
    setError(null);
    setMessage("");
  }
  function load() {
    if (!api) return;
    void run(
      (pass) => api.list(search, pass),
      (value) => {
        setItems(value.items);
        setLoaded(true);
        setStatus((s) => ({ ...s, date: value.date }));
        if (selected) {
          const refreshed =
            value.items.find(
              (d) => d.state.contract.id === selected.state.contract.id,
            ) ?? null;
          setSelected(refreshed);
          setForm(pawnForm(refreshed));
          setReviewed(false);
        } else if (initialReference && search.trim() === initialReference) {
          const matched =
            value.items.find(
              (d) => d.state.contract.reference === initialReference,
            ) ?? null;
          if (matched) {
            setSelected(matched);
            setForm(pawnForm(matched));
            setReviewed(false);
          }
        }
        const pointer = readPawnPointer(),
          p =
            value.pending[0] ??
            (pointer.id
              ? value.recent?.id === pointer.id
                ? value.recent
                : null
              : !pointer.available
                ? value.recent
                : null);
        if (p) {
          setPending(p);
          setUncertain(true);
          setReviewed(false);
        } else {
          setPending(null);
          setUncertain(false);
          writePawnPointer(null);
        }
      },
    );
  }
  function prepare() {
    if (
      !api ||
      locked ||
      !loaded ||
      !status.enabled ||
      status.locked ||
      inFlight.current ||
      !canWrite
    )
      return;
    try {
      const command = pawnCommandFromForm(form, selected, status.date, {
        retryId: crypto.randomUUID(),
        contractId: crypto.randomUUID(),
      });
      writePawnPointer(command.retryId);
      void run(
        (pass) => api.prepare(command, pass),
        (p) => {
          setPending(p);
          setUncertain(false);
          setReviewed(false);
        },
        true,
      );
    } catch (e) {
      setError({
        code: e instanceof PawnError ? e.code : "invalid_pawn_input",
        field: e instanceof PawnError ? e.field : "record",
      });
    }
  }
  function recover() {
    if (!api) return;
    if (!pending) {
      load();
      return;
    }
    void run(
      (pass) => api.recover(pending.id, pass),
      (value) => {
        if (value.status === "committed") {
          setSelected(value.outcome.detail);
          setItems((old) => [
            value.outcome.detail,
            ...old.filter(
              (d) => d.state.contract.id !== value.outcome.contract.id,
            ),
          ]);
          setForm(pawnForm(value.outcome.detail));
          setPending(null);
          setUncertain(false);
          writePawnPointer(null);
          setMessage("replayed");
        } else {
          setPending(value.prepared);
          setUncertain(false);
          setReviewed(false);
          if (!value.availableToday)
            setError({ code: "pawn_date_changed", field: "date" });
        }
      },
    );
  }
  function commit() {
    if (
      !api ||
      !pending ||
      !reviewed ||
      uncertain ||
      inFlight.current ||
      !canWrite
    )
      return;
    setUncertain(true);
    void run(
      (pass) => api.commit(pending.id, true, pass),
      (value) => {
        setSelected(value.detail);
        setForm(pawnForm(value.detail));
        setItems((old) => [
          value.detail,
          ...old.filter((d) => d.state.contract.id !== value.contract.id),
        ]);
        setPending(null);
        setUncertain(false);
        setReviewed(false);
        writePawnPointer(null);
        setMessage(value.replayed ? "replayed" : "saved");
      },
    );
  }
  function abandon() {
    if (!api || !pending) return;
    void run(
      (pass) => api.abandon(pending.id, pass),
      () => {
        setPending(null);
        setUncertain(false);
        setReviewed(false);
        writePawnPointer(null);
        setMessage("abandoned");
      },
    );
  }
  function fillCash() {
    try {
      const cash = pawnSuggestedCash(form, selected);
      setForm((f) => ({
        ...f,
        cash,
        tender: cash,
        mmqr: "0",
        bank: "0",
        electronicVerified: false,
      }));
      setReviewed(false);
    } catch (e) {
      setError({
        code: "invalid_pawn_input",
        field: e instanceof PawnError ? e.field : "amount",
      });
    }
  }
  const operations: readonly PawnOperation[] = !selected
    ? ["create"]
    : selected.assessment.status === "paid_awaiting_return"
      ? ["return"]
      : selected.assessment.status === "redeemed"
        ? []
        : ["payment", "extend", "redeem"];
  const [errorField, errorComponent] = error?.field.split(".") ?? [];
  const measurementComponent = ["kyattha", "pae", "yway"].includes(
    errorComponent ?? "",
  )
    ? (errorComponent as InventoryTraditionalComponent)
    : undefined;
  const invalid = (key: string) =>
    error !== null &&
    (error.field === key ||
      (error.field === "amount" &&
        key === (form.operation === "create" ? "principal" : "cash")));
  const input = (
    key:
      | "name"
      | "address"
      | "phone"
      | "description"
      | "location"
      | "principal"
      | "principalIntent"
      | "cash"
      | "tender"
      | "mmqr"
      | "bank",
    numeric = false,
  ) => (
    <div className="preview-field" key={key}>
      <label htmlFor={`pawn-${key}`}>{t(`pawnDesk.${key}`)}</label>
      <input
        id={`pawn-${key}`}
        value={form[key]}
        maxLength={
          numeric
            ? 64
            : key === "description"
              ? 500
              : key === "address"
                ? 300
                : 160
        }
        inputMode={numeric ? "decimal" : "text"}
        aria-invalid={invalid(key)}
        aria-describedby={invalid(key) ? "pawn-field-error" : undefined}
        onChange={(e) => update(key, e.currentTarget.value)}
      />
    </div>
  );
  return (
    <PageFrame title={t("pawnDesk.title")}>
      <div
        className="page-container inventory-page pawn-page"
        ref={container}
        data-pawn-desk
      >
        <h1>{t("pawnDesk.title")}</h1>
        <div className="operations-link-row">
          <CsvExportButton dataset="pawns" />
        </div>
        {!live && <p className="offline-note">{t("pawnDesk.intro")}</p>}
        {!status.enabled && <p>{t("pawnDesk.disabled")}</p>}
        {status.locked && <p role="status">{t("pawnDesk.locked")}</p>}
        <p data-pawn-date>
          {t("pawnDesk.date")}: <strong>{status.date}</strong>
        </p>
        <p>{t("pawnDesk.dateHint")}</p>
        <form
          className="inventory-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!loaded) load();
            else if (pending) commit();
            else if (uncertain) recover();
            else prepare();
          }}
        >
          <div className="preview-field">
            <label htmlFor="pawn-search">{t("pawnDesk.search")}</label>
            <input
              id="pawn-search"
              value={search}
              maxLength={160}
              disabled={busy || locked}
              onChange={(e) => setSearch(e.currentTarget.value)}
            />
          </div>
          <div className="preview-field">
            {(showPassphrase || freshAction) && (
              <>
                <label htmlFor="pawn-passphrase">
                  {t("pawnDesk.passphrase")}
                </label>
                <input
                  id="pawn-passphrase"
                  type="password"
                  autoComplete="off"
                  maxLength={1024}
                  value={secret}
                  disabled={busy}
                  onChange={(e) => setSecret(e.currentTarget.value)}
                />
              </>
            )}
          </div>
          <button
            type="button"
            id="pawn-load"
            onClick={load}
            disabled={busy || !canAuthorize}
          >
            {t("pawnDesk.load")}
          </button>
          {error && (
            <p id="pawn-field-error" role="alert">
              {t(`pawnDesk.errors.${error.code}`)}
            </p>
          )}
          {message && <p role="status">{t(`pawnDesk.${message}`)}</p>}
          {uncertain && <p role="alert">{t("pawnDesk.uncertain")}</p>}
          {loaded && (
            <>
              <h2>{t("pawnDesk.ledger")}</h2>
              <p>{t("pawnDesk.limit")}</p>
              {items.length === 0 ? (
                <p>{t("pawnDesk.empty")}</p>
              ) : (
                <ul className="record-list">
                  {items.map((d) => (
                    <li key={d.state.contract.id}>
                      <button
                        type="button"
                        className="pawn-ledger-row"
                        disabled={locked || busy}
                        onClick={() => openDetail(d)}
                      >
                        {d.state.contract.reference} —{" "}
                        {d.state.contract.draft.customer.name} —{" "}
                        {t(`pawnDesk.statuses.${d.assessment.status}`)}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <button
                id="pawn-new"
                type="button"
                disabled={locked || busy || !status.enabled || status.locked}
                onClick={() => openDetail(null)}
              >
                {t("pawnDesk.new")}
              </button>
              {selected && (
                <article className="sale-voucher" data-pawn-detail>
                  <h2>{selected.state.contract.reference}</h2>
                  <PawnSummary detail={selected} />
                  <Link
                    to={`/corrections?kind=pawn&reference=${encodeURIComponent(selected.state.contract.reference)}`}
                  >
                    {t("corrections.title")}
                  </Link>
                  <p>{t("pawnDesk.customerOwned")}</p>
                  {pawnTicketSections(selected, language).map((s) => (
                    <section key={s.id}>
                      <h3>{s.title}</h3>
                      <dl className="inventory-facts">
                        {s.rows.map(([k, v], i) => (
                          <div
                            key={i}
                            id={s.rowIds?.[i]}
                            tabIndex={s.rowIds?.[i] ? -1 : undefined}
                          >
                            <dt>{k}</dt>
                            <dd>{v}</dd>
                          </div>
                        ))}
                      </dl>
                    </section>
                  ))}
                  <h3>{t("inventory.originalEvidence")}</h3>
                  {(["gross", "stone", "netGold"] as const).map((k) => (
                    <div key={k}>
                      <h4>{t(`inventory.fields.${k}`)}</h4>
                      <InventoryMeasurementView
                        measurement={selected.state.contract.measurements[k]}
                      />
                    </div>
                  ))}
                  <ItemPhotoPanel
                    targetKind="pawn"
                    targetId={selected.state.contract.id}
                  />
                  <button
                    type="button"
                    id="pawn-print"
                    disabled={busy || !canAuthorize}
                    onClick={() => {
                      if (api)
                        void run(
                          (pass) =>
                            api.print(
                              selected.state.contract.id,
                              language,
                              pass,
                            ),
                          (v) =>
                            setMessage(
                              v.printed ? "printed" : "cancelledPrint",
                            ),
                        );
                    }}
                  >
                    {t("pawnDesk.print")}
                  </button>
                </article>
              )}
              {pending ? (
                <article data-pawn-prepared className="sale-voucher">
                  <h2>
                    {t(
                      uncertain
                        ? "pawnDesk.outcomeUnknownTitle"
                        : "pawnDesk.reviewTitle",
                    )}
                  </h2>
                  <p>{t("pawnDesk.pendingHint")}</p>
                  <p>
                    {t(
                      uncertain ? "pawnDesk.uncertain" : "pawnDesk.reviewHint",
                    )}
                  </p>
                  <dl className="inventory-facts">
                    {pawnPreparedRows(pending, language, uncertain).map(
                      ([k, v], i) => (
                        <div key={i}>
                          <dt>{k}</dt>
                          <dd>{v}</dd>
                        </div>
                      ),
                    )}
                  </dl>
                  <h3>{t("pawnDesk.collateral")}</h3>
                  {(["gross", "stone", "netGold"] as const).map((k) => (
                    <div key={k}>
                      <h4>{t(`inventory.fields.${k}`)}</h4>
                      <InventoryMeasurementView
                        measurement={pending.state.contract.measurements[k]}
                      />
                    </div>
                  ))}
                  <label className="inventory-check">
                    <input
                      id="pawn-reviewed"
                      type="checkbox"
                      checked={reviewed}
                      disabled={busy || uncertain}
                      onChange={(e) => setReviewed(e.currentTarget.checked)}
                    />
                    {t("pawnDesk.reviewed")}
                  </label>
                  <button
                    id="pawn-commit"
                    type="submit"
                    disabled={
                      busy ||
                      !canWrite ||
                      !reviewed ||
                      uncertain ||
                      status.locked ||
                      !status.enabled
                    }
                  >
                    {t("pawnDesk.commit")}
                  </button>
                  <button
                    id="pawn-recover"
                    type="button"
                    disabled={busy || !canAuthorize}
                    onClick={recover}
                  >
                    {t("pawnDesk.recover")}
                  </button>
                  <button
                    id="pawn-abandon"
                    type="button"
                    disabled={busy || !canAuthorize || status.locked}
                    onClick={abandon}
                  >
                    {t("pawnDesk.abandon")}
                  </button>
                </article>
              ) : uncertain ? (
                <button
                  type="button"
                  id="pawn-recover"
                  disabled={busy || !canAuthorize}
                  onClick={recover}
                >
                  {t("pawnDesk.recover")}
                </button>
              ) : (
                operations.length > 0 &&
                status.enabled && (
                  <>
                    <fieldset
                      disabled={busy || locked || status.locked}
                      className="inventory-draft"
                    >
                      <legend>{t("pawnDesk.form")}</legend>
                      <div className="preview-field">
                        <label htmlFor="pawn-operation">
                          {t("pawnDesk.operation")}
                        </label>
                        <select
                          id="pawn-operation"
                          value={form.operation}
                          onChange={(e) =>
                            update(
                              "operation",
                              e.currentTarget.value as PawnOperation,
                            )
                          }
                        >
                          {operations.map((op) => (
                            <option value={op} key={op}>
                              {t(`pawnDesk.actions.${op}`)}
                            </option>
                          ))}
                        </select>
                      </div>
                      {form.operation === "create" && (
                        <>
                          {input("name")}
                          {input("address")}
                          {input("phone")}
                          {input("description")}
                          {input("location")}
                          <div className="preview-field">
                            <label htmlFor="pawn-purityId">
                              {t("pawnDesk.purityId")}
                            </label>
                            <select
                              id="pawn-purityId"
                              value={form.purityId}
                              onChange={(e) =>
                                update("purityId", e.currentTarget.value)
                              }
                            >
                              <option value="">{t("pawnDesk.unknown")}</option>
                              {purityDefinitions.map((g) => (
                                <option value={g.id} key={g.id}>
                                  {t("inventory.purityLabel", g.nominalPaeYway)}
                                </option>
                              ))}
                            </select>
                          </div>
                          {input("principal", true)}
                          <div className="inventory-measurements">
                            {(["gross", "stone", "netGold"] as const).map(
                              (k) => (
                                <PhysicalMeasurementInput
                                  key={k}
                                  name={k}
                                  value={form.measurements[k]}
                                  idPrefix="pawn"
                                  errorId="pawn-field-error"
                                  error={
                                    errorField === k ||
                                    errorField === "measurements"
                                  }
                                  component={
                                    errorField === k
                                      ? measurementComponent
                                      : undefined
                                  }
                                  onChange={(v) =>
                                    update("measurements", {
                                      ...form.measurements,
                                      [k]: v,
                                    })
                                  }
                                />
                              ),
                            )}
                          </div>
                        </>
                      )}
                      {form.operation === "payment" && (
                        <>
                          <label className="inventory-check">
                            <input
                              id="pawn-settleInterest"
                              type="checkbox"
                              checked={form.settleInterest}
                              onChange={(e) => {
                                update(
                                  "settleInterest",
                                  e.currentTarget.checked,
                                );
                              }}
                            />
                            {t("pawnDesk.settleInterest")}
                          </label>
                          <p>{t("pawnDesk.partialHint")}</p>
                          {input("principalIntent", true)}
                        </>
                      )}
                      {form.operation !== "return" ? (
                        <>
                          {input("cash", true)}
                          {input("tender", true)}
                          {input("mmqr", true)}
                          {input("bank", true)}
                          <button
                            id="pawn-fill-cash"
                            type="button"
                            onClick={fillCash}
                          >
                            {t("pawnDesk.fillCash")}
                          </button>
                          <label className="inventory-check">
                            <input
                              id="pawn-electronicVerified"
                              type="checkbox"
                              checked={form.electronicVerified}
                              onChange={(e) =>
                                update(
                                  "electronicVerified",
                                  e.currentTarget.checked,
                                )
                              }
                            />
                            {t("pawnDesk.electronicVerified")}
                          </label>
                        </>
                      ) : (
                        <>
                          {(
                            [
                              "originalTicketVerified",
                              "customerVerified",
                            ] as const
                          ).map((k) => (
                            <label className="inventory-check" key={k}>
                              <input
                                id={`pawn-${k}`}
                                type="checkbox"
                                checked={form[k]}
                                onChange={(e) =>
                                  update(k, e.currentTarget.checked)
                                }
                              />
                              {t(`pawnDesk.${k}`)}
                            </label>
                          ))}
                        </>
                      )}
                    </fieldset>
                    <p>{t("pawnDesk.adjustmentPending")}</p>
                    <button
                      id="pawn-prepare"
                      type="submit"
                      disabled={busy || locked || status.locked || !canWrite}
                    >
                      {t("pawnDesk.prepare")}
                    </button>
                  </>
                )
              )}
            </>
          )}
        </form>
      </div>
    </PageFrame>
  );
}
