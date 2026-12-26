import { useOwnerCredential, useOwnerAttempt } from "./OwnerSession";
import { useLiveOperationalMode } from "./useLiveOperationalMode";
import { formatExactPreviewValue } from "./jewelryPreviewModel";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { PageFrame } from "./PageFrame";
import { CsvExportButton } from "./CsvExportButton";
import { PhysicalMeasurementInput } from "./PhysicalMeasurementInput";
import {
  physicalMeasurementForm,
  physicalMeasurementFromForm,
} from "./inventoryForm";
import { inventoryMeasurementNames } from "../core/gold/inventoryRegistration";
import {
  captureBuybackCommand,
  type BuybackEntry,
  type BuybackReview,
  type BuybackCode,
  type BuybackPayment,
} from "../core/gold/customerBuyback";
import { buybackVoucherSections } from "../core/gold/buybackVoucher";
import type {
  PreparedBuyback,
  SavedBuyback,
  BuybackWorkspace,
  BuybackRecovery,
  BuybackResult,
} from "../services/customerBuyback";
import {
  readBuybackPending,
  saveBuybackPending,
  clearBuybackPending,
} from "./buybackPending";
const initialEntry: BuybackEntry = {
  source: "outside",
  description: "",
  purityId: "15-pae",
  measurements: { gross: null, stone: null, netGold: null },
  gradeAndNetVerified: false,
  originalReference: null,
  voucherVerified: false,
  stoneTreatment: "none",
  stoneTransferAgreed: false,
  deductionMmk: "0",
  deductionReason: null,
  zeroDeductionConfirmed: false,
  negotiatedMmk: null,
};
const initialPayment: BuybackPayment = {
  cash: "",
  mmqr: "0",
  bank: "0",
  provider: null,
  electronicVerified: false,
  payoutCompleted: false,
};
const initialWeights = () => ({
  gross: physicalMeasurementForm(null),
  stone: physicalMeasurementForm(null),
  netGold: physicalMeasurementForm(null),
});
function BuybackRows({
  command,
  reference,
  atUtc,
}: {
  command: PreparedBuyback["command"];
  reference?: string | null;
  atUtc?: string | null;
}) {
  const { i18n } = useTranslation();
  return (
    <>
      {buybackVoucherSections(
        command,
        i18n.resolvedLanguage === "my" ? "my" : "en",
        reference,
        atUtc,
      ).map((section) => (
        <section key={section.id} className="operations-section">
          <h3>{section.title}</h3>
          <dl className="inventory-facts">
            {section.rows.map(([k, v], i) => (
              <div key={i}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </>
  );
}
export function SavedBuybackVoucher({ record }: { record: SavedBuyback }) {
  const { t, i18n } = useTranslation(),
    live = useLiveOperationalMode(),
    api = window.customerBuyback;
  const { secret, setSecret, canAuthorize, showPassphrase } =
      useOwnerCredential(),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const active = useRef(false),
    generation = useRef(0);
  useLayoutEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  const ownerAttempt = useOwnerAttempt(() => {
    active.current = false;
    generation.current++;
    setBusy(false);
  });

  async function print() {
    const sessionValid = ownerAttempt();

    if (!api || !canAuthorize || active.current) return;
    active.current = true;
    setBusy(true);
    setMessage("");
    const token = ++generation.current,
      credential = secret;
    setSecret("");
    try {
      const r = await api.print(
        record.id,
        i18n.resolvedLanguage === "my" ? "my" : "en",
        credential,
      );
      if (!sessionValid()) return;

      if (token !== generation.current) return;
      setMessage(
        r.ok
          ? r.value === "printed"
            ? t("buyback.printed")
            : t("buyback.printCancelled")
          : t("buyback.errors." + r.error),
      );
    } catch {
      if (!sessionValid()) return;

      if (token === generation.current)
        setMessage(t("buyback.errors.buyback_storage_unavailable"));
    } finally {
      if (sessionValid()) {
        if (token === generation.current) {
          active.current = false;
          setBusy(false);
        }
      }
    }
  }
  return (
    <section className="sale-voucher" data-buyback-voucher>
      <h2>
        {t("buyback.voucherTitle")} — {record.reference}
      </h2>
      {!live && <p>{t("buyback.voucherNotice")}</p>}
      <BuybackRows
        command={record.prepared.command}
        reference={record.reference}
        atUtc={record.atUtc}
      />
      {record.prepared.linkedSale && (
        <p>
          <Link
            to={`/sale-history/${encodeURIComponent(record.prepared.linkedSale.id)}`}
          >
            {t("corrections.originalRecord")} (
            {record.prepared.linkedSale.reference})
          </Link>
        </p>
      )}
      <p>{t("buyback.holding")}</p>
      <p>{t("buyback.custodyNote")}</p>
      <form
        className="preview-form"
        onSubmit={(e) => {
          e.preventDefault();
          void print();
        }}
      >
        <div className="preview-field">
          {showPassphrase && (
            <>
              <label htmlFor="buyback-print-passphrase">
                {t("buyback.passphrase")}
              </label>
              <input
                id="buyback-print-passphrase"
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
        <button id="buyback-print" disabled={busy || !canAuthorize}>
          {t("buyback.print")}
        </button>
      </form>
      {message && <p role="status">{message}</p>}
    </section>
  );
}
export function CustomerBuybackPage() {
  const { t } = useTranslation(),
    live = useLiveOperationalMode(),
    api = window.customerBuyback,
    [params] = useSearchParams(),
    location = useLocation();
  const [initial] = useState(readBuybackPending),
    [pointer, setPointer] = useState(initial.id),
    [blocked, setBlocked] = useState(initial.blocked),
    [uncertain, setUncertain] = useState(!!initial.id);
  const [workspace, setWorkspace] = useState<BuybackWorkspace>(),
    [prepared, setPrepared] = useState<PreparedBuyback>(),
    [available, setAvailable] = useState(false),
    [saved, setSaved] = useState<SavedBuyback>(),
    [selected, setSelected] = useState<SavedBuyback>();
  const [entry, setEntry] = useState(initialEntry),
    [weights, setWeights] = useState(initialWeights),
    [customer, setCustomer] = useState({ name: "", address: "", phone: "" }),
    [sellerEntitled, setSellerEntitled] = useState(false),
    [payment, setPayment] = useState(initialPayment),
    [review, setReview] = useState<BuybackReview>(),
    [reviewed, setReviewed] = useState(false);
  const { secret, setSecret, canAuthorize, showPassphrase } =
      useOwnerCredential(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<BuybackCode>(),
    [notice, setNotice] = useState(""),
    [search, setSearch] = useState(params.get("reference") ?? "");
  const active = useRef(false),
    generation = useRef(0);
  function lock() {
    generation.current++;
    active.current = false;
    setBusy(false);
    setSecret("");
    setWorkspace(undefined);
    setPrepared(undefined);
    setReview(undefined);
    setSaved(undefined);
    setSelected(undefined);
    setError(undefined);
    setNotice("");
    setReviewed(false);
    setEntry(initialEntry);
    setWeights(initialWeights());
    setCustomer({ name: "", address: "", phone: "" });
    setPayment(initialPayment);
    setSellerEntitled(false);
  }
  useLayoutEffect(() => {
    lock();
    setSearch(params.get("reference") ?? "");
    return () => {
      generation.current++;
      active.current = false;
    };
  }, [location.key]);
  useEffect(
    () =>
      window.goldRates?.onChanged(() => {
        if (!pointer) {
          setReview(undefined);
          setReviewed(false);
        }
        setAvailable(false);
      }),
    [pointer],
  );
  const editingLocked =
    busy ||
    !!pointer ||
    !!prepared ||
    blocked ||
    !workspace ||
    workspace.locked ||
    !workspace.enabled ||
    !!saved;
  function changed() {
    setReview(undefined);
    setReviewed(false);
    setError(undefined);
  }
  function finishPointer() {
    try {
      clearBuybackPending();
      setPointer(null);
      setUncertain(false);
    } catch {
      setBlocked(true);
      setError("buyback_storage_unavailable");
    }
  }
  function accept(r: BuybackRecovery) {
    setReviewed(false);
    if (r.status === "prepared") {
      try {
        saveBuybackPending(r.prepared.id);
      } catch {
        setBlocked(true);
        setError("buyback_storage_unavailable");
        return;
      }
      setPointer(r.prepared.id);
      setPrepared(r.prepared);
      setAvailable(r.available);
      setUncertain(false);
    } else if (r.status === "committed") {
      setSaved(r.record);
      setPrepared(undefined);
      setSelected(undefined);
      setNotice(t("buyback.saved"));
      finishPointer();
    } else {
      setPrepared(undefined);
      setNotice(t("buyback.abandoned"));
      finishPointer();
    }
  }
  const ownerAttempt = useOwnerAttempt(() => {
    generation.current++;
    active.current = false;
    setBusy(false);
    setReviewed(false);
    if (prepared) setUncertain(true);
  });

  async function ownerAction<T>(
    work: (credential: string) => Promise<BuybackResult<T>>,
    success: (value: T) => void,
    denied?: (code: BuybackCode) => void,
  ) {
    const sessionValid = ownerAttempt();

    if (!api || !canAuthorize || active.current || blocked) return;
    active.current = true;
    setBusy(true);
    setError(undefined);
    setNotice("");
    const token = ++generation.current,
      credential = secret;
    setSecret("");
    try {
      const r = await work(credential);
      if (!sessionValid()) return;

      if (token !== generation.current) return;
      if (r.ok) success(r.value);
      else {
        setError(r.error);
        denied?.(r.error);
      }
    } catch {
      if (!sessionValid()) return;

      if (token === generation.current) {
        setError("buyback_storage_unavailable");
        if (pointer || prepared) setUncertain(true);
      }
    } finally {
      if (sessionValid()) {
        if (token === generation.current) {
          active.current = false;
          setBusy(false);
        }
      }
    }
  }
  function load(after: string | null = null) {
    if (!api) return;
    const request = { search, after, pendingId: pointer };
    return ownerAction(
      (c) => api.read(request, c),
      (value) => {
        setWorkspace((previous) =>
          after && previous
            ? { ...value, records: [...previous.records, ...value.records] }
            : value,
        );
        if (value.pending) accept(value.pending);
      },
    );
  }
  async function calculate() {
    const sessionValid = ownerAttempt();

    if (!api || editingLocked || active.current) return;
    active.current = true;
    setBusy(true);
    setError(undefined);
    setReview(undefined);
    setReviewed(false);
    const token = ++generation.current;
    try {
      const r = await api.review({
        ...entry,
        measurements: Object.fromEntries(
          inventoryMeasurementNames.map((k) => [
            k,
            physicalMeasurementFromForm(weights[k]),
          ]),
        ),
      });
      if (!sessionValid()) return;

      if (token !== generation.current) return;
      if (r.ok) setReview(r.value);
      else setError(r.error);
    } catch {
      if (!sessionValid()) return;

      if (token === generation.current) setError("buyback_storage_unavailable");
    } finally {
      if (sessionValid()) {
        if (token === generation.current) {
          active.current = false;
          setBusy(false);
        }
      }
    }
  }
  async function prepare() {
    const sessionValid = ownerAttempt();

    if (!api || editingLocked || !review || !canAuthorize || active.current)
      return;
    let command;
    try {
      command = captureBuybackCommand({
        retryId: crypto.randomUUID(),
        review,
        customer: {
          ...customer,
          phone: customer.phone.trim() ? customer.phone : null,
        },
        sellerEntitled,
        payment,
      });
    } catch {
      if (!sessionValid()) return;

      setError("invalid_buyback");
      return;
    }
    try {
      saveBuybackPending(command.retryId);
    } catch {
      if (!sessionValid()) return;

      setBlocked(true);
      setError("buyback_storage_unavailable");
      return;
    }
    const id = command.retryId;
    setPointer(id);
    setUncertain(true);
    await ownerAction(
      (c) => api.prepare(command, c),
      (value) => {
        setPrepared(value);
        setAvailable(true);
        setUncertain(false);
      },
      (code) => {
        if (code !== "buyback_storage_unavailable") finishPointer();
      },
    );
    if (!sessionValid()) return;
  }
  function commit() {
    const id = prepared?.id ?? pointer;
    if (
      !api ||
      !id ||
      !prepared ||
      !reviewed ||
      !available ||
      workspace?.locked
    )
      return;
    setUncertain(true);
    return ownerAction(
      (c) => api.commit(id, true, c),
      (record) => {
        setSaved(record);
        setPrepared(undefined);
        setNotice(t("buyback.saved"));
        finishPointer();
      },
    );
  }
  function recover() {
    const id = prepared?.id ?? pointer;
    if (!api || !id) return;
    return ownerAction((c) => api.recover(id, c), accept);
  }
  function abandon() {
    const id = prepared?.id ?? pointer;
    if (!api || !id || !prepared || workspace?.locked) return;
    return ownerAction(
      (c) => api.abandon(id, c),
      () => {
        setPrepared(undefined);
        setReview(undefined);
        finishPointer();
        setNotice(t("buyback.abandoned"));
      },
    );
  }
  function textField(
    id: string,
    label: string,
    value: string,
    onChange: (text: string) => void,
    maxLength = 300,
    price = true,
  ) {
    return (
      <div className="preview-field">
        <label htmlFor={id}>{t("buyback." + label)}</label>
        <input
          id={id}
          value={value}
          maxLength={maxLength}
          onChange={(e) => {
            onChange(e.currentTarget.value);
            setReviewed(false);
            setError(undefined);
            if (price) setReview(undefined);
          }}
        />
      </div>
    );
  }
  function check(
    id: string,
    label: string,
    value: boolean,
    onChange: (checked: boolean) => void,
    invalidateReview = true,
  ) {
    return (
      <label className="inventory-check">
        <input
          id={id}
          type="checkbox"
          checked={value}
          onChange={(e) => {
            onChange(e.currentTarget.checked);
            if (invalidateReview) setReviewed(false);
          }}
        />
        {t("buyback." + label)}
      </label>
    );
  }
  return (
    <PageFrame title={t("buyback.title")}>
      <div className="page-container pawn-page checkout-page">
        <h1>{t("buyback.title")}</h1>
        {!live && <p className="offline-note">{t("buyback.testNotice")}</p>}
        {!api ? (
          <p>{t("buyback.desktopOnly")}</p>
        ) : (
          <>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void load();
              }}
              className="preview-form"
            >
              <div className="preview-field">
                <label htmlFor="buyback-search">{t("buyback.search")}</label>
                <input
                  id="buyback-search"
                  value={search}
                  maxLength={160}
                  disabled={busy}
                  onChange={(e) => setSearch(e.currentTarget.value)}
                />
              </div>
              <div className="preview-field">
                {showPassphrase && (
                  <>
                    <label htmlFor="buyback-passphrase">
                      {t("buyback.passphrase")}
                    </label>
                    <input
                      id="buyback-passphrase"
                      type="password"
                      autoComplete="off"
                      value={secret}
                      maxLength={1024}
                      disabled={busy}
                      onChange={(e) => setSecret(e.currentTarget.value)}
                    />
                  </>
                )}
              </div>
              <div className="operations-link-row">
                <button
                  id="buyback-load"
                  disabled={busy || !canAuthorize || blocked}
                >
                  {t("buyback.open")}
                </button>
                <CsvExportButton dataset="buybacks" />
                {(workspace || busy) && (
                  <button id="buyback-lock" type="button" onClick={lock}>
                    {t("buyback.lock")}
                  </button>
                )}
              </div>
            </form>
            {error && (
              <p role="alert" id="buyback-error">
                {t("buyback.errors." + error)}
              </p>
            )}
            {blocked && (
              <p role="alert">
                {t("buyback.errors.buyback_storage_unavailable")}
              </p>
            )}
            {uncertain && <p role="alert">{t("buyback.uncertain")}</p>}
            {notice && <p role="status">{notice}</p>}
            {(pointer || prepared) && (
              <button
                id="buyback-recover"
                onClick={() => void recover()}
                disabled={busy || !canAuthorize || blocked}
              >
                {t("buyback.recover")}
              </button>
            )}
            {prepared && (
              <section className="sale-voucher" data-buyback-prepared>
                <h2>
                  {t(uncertain ? "buyback.uncertain" : "buyback.prepared")}
                </h2>
                <BuybackRows
                  command={prepared.command}
                  reference={uncertain ? t("buyback.referenceUnknown") : null}
                />
                {workspace?.locked ? (
                  <p role="alert">{t("buyback.disabled")}</p>
                ) : (
                  !available && <p role="alert">{t("buyback.stale")}</p>
                )}
                {check(
                  "buyback-reviewed",
                  "reviewed",
                  reviewed,
                  setReviewed,
                  false,
                )}
                <div className="operations-link-row">
                  <button
                    id="buyback-commit"
                    disabled={
                      busy ||
                      !canAuthorize ||
                      !reviewed ||
                      !available ||
                      uncertain ||
                      Boolean(workspace?.locked)
                    }
                    onClick={() => void commit()}
                  >
                    {t(live ? "buyback.commitLive" : "buyback.commit")}
                  </button>
                  <button
                    id="buyback-abandon"
                    disabled={
                      busy ||
                      !canAuthorize ||
                      uncertain ||
                      Boolean(workspace?.locked)
                    }
                    onClick={() => void abandon()}
                  >
                    {t("buyback.abandon")}
                  </button>
                </div>
              </section>
            )}
            {saved && <SavedBuybackVoucher key={saved.id} record={saved} />}
            {workspace && !pointer && !prepared && !saved && (
              <section>
                <h2>{t("buyback.new")}</h2>
                {!workspace.enabled || workspace.locked ? (
                  <p>{t("buyback.disabled")}</p>
                ) : (
                  <>
                    <fieldset
                      disabled={editingLocked}
                      className="inventory-draft"
                    >
                      <div className="preview-field">
                        <label htmlFor="buyback-source">
                          {t("buyback.source")}
                        </label>
                        <select
                          id="buyback-source"
                          value={entry.source}
                          onChange={(e) => {
                            setEntry({
                              ...entry,
                              source: e.currentTarget
                                .value as BuybackEntry["source"],
                              voucherVerified: false,
                            });
                            changed();
                          }}
                        >
                          {(
                            [
                              "own_voucher",
                              "own_unverified",
                              "outside",
                            ] as const
                          ).map((k) => (
                            <option value={k} key={k}>
                              {t("buyback.sources." + k)}
                            </option>
                          ))}
                        </select>
                      </div>
                      {textField(
                        "buyback-description",
                        "description",
                        entry.description,
                        (v) => setEntry({ ...entry, description: v }),
                      )}
                      <div className="preview-field">
                        <label htmlFor="buyback-purity">
                          {t("buyback.purity")}
                        </label>
                        <select
                          id="buyback-purity"
                          value={entry.purityId}
                          onChange={(e) => {
                            setEntry({
                              ...entry,
                              purityId: e.currentTarget
                                .value as BuybackEntry["purityId"],
                            });
                            changed();
                          }}
                        >
                          <option value="15-pae">
                            {t("buyback.purity15")}
                          </option>
                          <option value="16-pae">
                            {t("buyback.purity16")}
                          </option>
                        </select>
                      </div>
                      <div className="inventory-measurements">
                        {inventoryMeasurementNames.map((k) => (
                          <PhysicalMeasurementInput
                            key={k}
                            name={k}
                            value={weights[k]}
                            onChange={(v) => {
                              setWeights({ ...weights, [k]: v });
                              changed();
                            }}
                            error={false}
                            component={undefined}
                            idPrefix="buyback"
                          />
                        ))}
                      </div>
                      {check(
                        "buyback-grade-verified",
                        "gradeAndNetVerified",
                        entry.gradeAndNetVerified,
                        (v) => {
                          setEntry({ ...entry, gradeAndNetVerified: v });
                          changed();
                        },
                      )}
                      {textField(
                        "buyback-original-reference",
                        "originalReference",
                        entry.originalReference ?? "",
                        (v) =>
                          setEntry({
                            ...entry,
                            originalReference: v.trim() ? v : null,
                          }),
                        160,
                      )}
                      {entry.source === "own_voucher" &&
                        check(
                          "buyback-voucher-verified",
                          "voucherVerified",
                          entry.voucherVerified,
                          (v) => {
                            setEntry({ ...entry, voucherVerified: v });
                            changed();
                          },
                        )}
                      <div className="preview-field">
                        <label htmlFor="buyback-stones">
                          {t("buyback.stoneTreatment")}
                        </label>
                        <select
                          id="buyback-stones"
                          value={entry.stoneTreatment}
                          onChange={(e) => {
                            setEntry({
                              ...entry,
                              stoneTreatment: e.currentTarget
                                .value as BuybackEntry["stoneTreatment"],
                              stoneTransferAgreed: false,
                            });
                            changed();
                          }}
                        >
                          {(["none", "returned", "transferred"] as const).map(
                            (k) => (
                              <option value={k} key={k}>
                                {t("buyback.stoneTreatments." + k)}
                              </option>
                            ),
                          )}
                        </select>
                      </div>
                      <p>{t("buyback.stoneNote")}</p>
                      {entry.stoneTreatment === "transferred" &&
                        check(
                          "buyback-stone-agreed",
                          "stoneTransferAgreed",
                          entry.stoneTransferAgreed,
                          (v) => {
                            setEntry({ ...entry, stoneTransferAgreed: v });
                            changed();
                          },
                        )}
                      {textField(
                        "buyback-deduction",
                        "deductionMmk",
                        entry.deductionMmk,
                        (v) => setEntry({ ...entry, deductionMmk: v }),
                        64,
                      )}
                      {textField(
                        "buyback-deduction-reason",
                        "deductionReason",
                        entry.deductionReason ?? "",
                        (v) =>
                          setEntry({
                            ...entry,
                            deductionReason: v.trim() ? v : null,
                          }),
                      )}
                      {check(
                        "buyback-zero-confirmed",
                        "zeroDeductionConfirmed",
                        entry.zeroDeductionConfirmed,
                        (v) => {
                          setEntry({ ...entry, zeroDeductionConfirmed: v });
                          changed();
                        },
                      )}
                      {textField(
                        "buyback-negotiated",
                        "negotiatedMmk",
                        entry.negotiatedMmk ?? "",
                        (v) =>
                          setEntry({
                            ...entry,
                            negotiatedMmk: v.trim() ? v : null,
                          }),
                        64,
                      )}
                      <button
                        id="buyback-calculate"
                        type="button"
                        onClick={() => void calculate()}
                      >
                        {t("buyback.calculate")}
                      </button>
                    </fieldset>
                    {review && (
                      <section data-buyback-price>
                        <h3>{t("buyback.amounts")}</h3>
                        <dl className="inventory-facts">
                          {(
                            [
                              "physicalGrams",
                              "physicalYway",
                              "goldMmk",
                              "deductionMmk",
                              "afterDeductionMmk",
                              "defaultRoundedMmk",
                              "roundingAdjustmentMmk",
                              "negotiatedAdjustmentMmk",
                              "payableMmk",
                            ] as const
                          ).map((k) => (
                            <div key={k}>
                              <dt>{t("buyback." + k)}</dt>
                              <dd>
                                {formatExactPreviewValue(review.calculation[k])}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      </section>
                    )}
                    <fieldset
                      disabled={editingLocked}
                      className="inventory-draft"
                    >
                      {textField(
                        "buyback-seller",
                        "sellerName",
                        customer.name,
                        (v) => setCustomer({ ...customer, name: v }),
                        160,
                        false,
                      )}
                      {textField(
                        "buyback-address",
                        "address",
                        customer.address,
                        (v) => setCustomer({ ...customer, address: v }),
                        300,
                        false,
                      )}
                      {textField(
                        "buyback-phone",
                        "phone",
                        customer.phone,
                        (v) => setCustomer({ ...customer, phone: v }),
                        80,
                        false,
                      )}
                      {check(
                        "buyback-entitled",
                        "sellerEntitled",
                        sellerEntitled,
                        setSellerEntitled,
                      )}
                      {(["cash", "mmqr", "bank"] as const).map((k) => (
                        <div key={k} className="preview-field">
                          <label htmlFor={"buyback-" + k}>
                            {t("buyback." + k)}
                          </label>
                          <input
                            id={"buyback-" + k}
                            inputMode="numeric"
                            maxLength={64}
                            value={payment[k]}
                            onChange={(e) => {
                              setPayment({
                                ...payment,
                                [k]: e.currentTarget.value,
                              });
                              setReviewed(false);
                            }}
                          />
                        </div>
                      ))}
                      {textField(
                        "buyback-provider",
                        "provider",
                        payment.provider ?? "",
                        (v) =>
                          setPayment({
                            ...payment,
                            provider: v.trim() ? v : null,
                          }),
                        100,
                        false,
                      )}
                      {check(
                        "buyback-electronic",
                        "electronicVerified",
                        payment.electronicVerified,
                        (v) =>
                          setPayment({ ...payment, electronicVerified: v }),
                      )}
                      {check(
                        "buyback-paid",
                        "payoutCompleted",
                        payment.payoutCompleted,
                        (v) => setPayment({ ...payment, payoutCompleted: v }),
                      )}
                      <button
                        id="buyback-prepare"
                        type="button"
                        disabled={!review || !canAuthorize}
                        onClick={() => void prepare()}
                      >
                        {t("buyback.prepare")}
                      </button>
                    </fieldset>
                  </>
                )}
              </section>
            )}
            {workspace && (
              <section data-buyback-history>
                <h2>{t("buyback.history")}</h2>
                <p>{t("buyback.holding")}</p>
                <ul className="record-list">
                  {workspace.records.map((r) => (
                    <li key={r.id}>
                      <button
                        type="button"
                        data-buyback-id={r.id}
                        onClick={() => setSelected(r)}
                      >
                        {r.reference} — {r.prepared.command.customer.name} —{" "}
                        {r.prepared.command.review.entry.description}
                      </button>
                    </li>
                  ))}
                </ul>
                {workspace.nextAfter && (
                  <button
                    id="buyback-more"
                    disabled={busy || !canAuthorize}
                    onClick={() => void load(workspace.nextAfter)}
                  >
                    {t("buyback.more")}
                  </button>
                )}
              </section>
            )}
            {selected && !saved && (
              <SavedBuybackVoucher key={selected.id} record={selected} />
            )}
          </>
        )}
      </div>
    </PageFrame>
  );
}
