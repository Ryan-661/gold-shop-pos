import { useOwnerCredential, useOwnerAttempt } from "./OwnerSession";
import { useLiveOperationalMode } from "./useLiveOperationalMode";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { PageFrame } from "./PageFrame";
import { CsvExportButton } from "./CsvExportButton";
import { CheckoutItemLookup } from "./CheckoutItemLookup";
import { PhysicalMeasurementInput } from "./PhysicalMeasurementInput";
import {
  physicalMeasurementForm,
  physicalMeasurementFromForm,
} from "./inventoryForm";
import {
  inventoryMeasurementNames,
  type InventoryRegistration,
} from "../core/gold/inventoryRegistration";
import type { BuybackEntry } from "../core/gold/customerBuyback";
import type { SalePricingInput } from "../core/gold/jewelryCheckout";
import {
  captureExchangeCommand,
  type ExchangePayment,
  type ExchangeReview,
} from "../core/gold/goldExchange";
import {
  exchangeStatementSections,
  formatExchangeMmk,
} from "../core/gold/exchangeStatement";
import type {
  PreparedExchange,
  SavedExchange,
  ExchangeWorkspace,
  ExchangeRecovery,
  ExchangeResult,
} from "../services/goldExchange";
const key = "pos-gold-exchange-pending-v1";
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
const initialPricing: SalePricingInput = {
  mode: "combined",
  making: null,
  profit: null,
  combined: "",
  stoneCharge: "0",
  extraCharge: "0",
  discount: "0",
  negotiated: null,
};
const initialPayment: ExchangePayment = {
  cash: "0",
  tender: "0",
  mmqr: "0",
  bank: "0",
  provider: null,
  electronicVerified: false,
  completed: false,
};
const initialWeights = () => ({
  gross: physicalMeasurementForm(null),
  stone: physicalMeasurementForm(null),
  netGold: physicalMeasurementForm(null),
});
export function ExchangeRows({
  command,
  record,
  referenceStatus,
}: {
  command: PreparedExchange["command"];
  record?: SavedExchange;
  referenceStatus?: "unassigned" | "unknown";
}) {
  const { i18n } = useTranslation();
  return (
    <>
      {exchangeStatementSections(
        command,
        i18n.resolvedLanguage === "my" ? "my" : "en",
        record,
        referenceStatus,
      ).map((s) => (
        <section className={"operations-section " + s.id} key={s.id}>
          <h3>{s.title}</h3>
          <dl className="inventory-facts">
            {s.rows.map(([k, v], i) => (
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
function SavedExchangeStatement({ record }: { record: SavedExchange }) {
  const { t, i18n } = useTranslation(),
    { secret, setSecret, canAuthorize, showPassphrase } = useOwnerCredential(),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const active = useRef(false),
    generation = useRef(0);
  useEffect(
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

    if (!window.goldExchange || active.current || !canAuthorize) return;
    active.current = true;
    setBusy(true);
    setMessage("");
    const credential = secret,
      token = generation.current;
    setSecret("");
    try {
      const r = await window.goldExchange.print(
        record.id,
        i18n.resolvedLanguage === "my" ? "my" : "en",
        credential,
      );
      if (!sessionValid()) return;

      if (token === generation.current)
        setMessage(r.ok ? "exchange.printDone" : "exchange.error");
    } catch {
      if (!sessionValid()) return;

      if (token === generation.current) setMessage("exchange.error");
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
    <section data-exchange-saved>
      <h2>{t("exchange.saved")}</h2>
      <ExchangeRows command={record.prepared.command} record={record} />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void print();
        }}
        className="preview-form"
      >
        <div className="preview-field">
          {showPassphrase && (
            <>
              <label htmlFor="exchange-print-owner">
                {t("exchange.passphrase")}
              </label>
              <input
                id="exchange-print-owner"
                type="password"
                autoComplete="off"
                value={secret}
                onChange={(e) => setSecret(e.currentTarget.value)}
                maxLength={1024}
              />
            </>
          )}
        </div>
        <button id="exchange-print" disabled={busy || !canAuthorize}>
          {t("exchange.print")}
        </button>
      </form>
      {message && <p role="status">{t(message)}</p>}
    </section>
  );
}
export function GoldExchangePage() {
  const { t } = useTranslation(),
    live = useLiveOperationalMode(),
    location = useLocation(),
    api = window.goldExchange;
  const [workspace, setWorkspace] = useState<ExchangeWorkspace>(),
    [prepared, setPrepared] = useState<PreparedExchange>(),
    [saved, setSaved] = useState<SavedExchange>(),
    [review, setReview] = useState<ExchangeReview>();
  const { secret, setSecret, canAuthorize, showPassphrase } =
      useOwnerCredential(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [uncertain, setUncertain] = useState(false),
    [reviewed, setReviewed] = useState(false),
    [search, setSearch] = useState("");
  const [item, setItem] = useState<InventoryRegistration | null>(null),
    [entry, setEntry] = useState<BuybackEntry>(initialEntry),
    [pricing, setPricing] = useState<SalePricingInput>(initialPricing),
    [weights, setWeights] = useState(initialWeights),
    [customer, setCustomer] = useState({
      name: "",
      address: "",
      phone: null as string | null,
    }),
    [payment, setPayment] = useState<ExchangePayment>(initialPayment),
    [entitled, setEntitled] = useState(false),
    [newVerified, setNewVerified] = useState(false);
  const generation = useRef(0),
    active = useRef(false),
    pointer = useRef<string | null>(null),
    uncertainRef = useRef(false);
  useLayoutEffect(() => {
    lock();
    setSearch(new URLSearchParams(location.search).get("reference") ?? "");
  }, [location.key]);
  useEffect(() => {
    const off = window.goldRates?.onChanged?.(() => {
      setReview(undefined);
      setReviewed(false);
    });
    return () => {
      off?.();
      generation.current++;
      active.current = false;
    };
  }, []);
  const pending = !!prepared || uncertain;
  const applicable =
    workspace?.pending?.status !== "prepared" || workspace.pending.available;
  function changed() {
    setReview(undefined);
    setReviewed(false);
    setError("");
  }
  function lock() {
    generation.current++;
    active.current = false;
    setBusy(false);
    setWorkspace(undefined);
    setPrepared(undefined);
    setSaved(undefined);
    setReview(undefined);
    setSecret("");
    setError("");
    setReviewed(false);
    setCustomer({ name: "", address: "", phone: null });
  }
  function remember(id: string | null) {
    if (id) localStorage.setItem(key, id);
    else localStorage.removeItem(key);
    pointer.current = id;
  }
  function accepted(r: ExchangeRecovery | null) {
    if (!r) return;
    if (r.status === "prepared") {
      remember(r.prepared.id);
      setPrepared(r.prepared);
      setReviewed(false);
      setUncertain(false);
      uncertainRef.current = false;
    } else {
      remember(null);
      setPrepared(undefined);
      setUncertain(false);
      uncertainRef.current = false;
      if (r.status === "committed") setSaved(r.record);
    }
  }
  const ownerAttempt = useOwnerAttempt(() => {
    generation.current++;
    active.current = false;
    setBusy(false);
    setReviewed(false);
    if (prepared) {
      setUncertain(true);
      uncertainRef.current = true;
    }
  });

  function exchangeErrorKey(code: string) {
    return [
      "invalid_exchange",
      "exchange_unavailable",
      "exchange_stale",
      "exchange_storage_unavailable",
      "authorization_denied",
    ].includes(code)
      ? `exchange.errors.${code}`
      : "exchange.error";
  }
  async function action<T>(
    work: (credential: string) => Promise<ExchangeResult<T>>,
    success: (value: T) => void,
    failed?: (code: string) => void,
  ) {
    const sessionValid = ownerAttempt();

    if (!api || active.current || !canAuthorize) return;
    active.current = true;
    setBusy(true);
    setError("");
    const token = generation.current,
      credential = secret;
    setSecret("");
    try {
      const r = await work(credential);
      if (!sessionValid()) return;

      if (token !== generation.current) return;
      if (!r.ok) {
        failed?.(r.error);
        setError(exchangeErrorKey(r.error));
        return;
      }
      success(r.value);
    } catch {
      if (!sessionValid()) return;

      if (token === generation.current) setError("exchange.error");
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
    void action(
      (credential) => {
        const stored = localStorage.getItem(key);
        pointer.current = stored;
        return api!.read({ search, after, pendingId: stored }, credential);
      },
      (w) => {
        setWorkspace(w);
        accepted(w.pending);
      },
    );
  }
  async function calculate() {
    const sessionValid = ownerAttempt();

    if (!api || active.current || pending || !item) return;
    const token = generation.current;
    active.current = true;
    setBusy(true);
    setError("");
    setReview(undefined);
    setReviewed(false);
    try {
      const selectedEntry = {
        ...entry,
        measurements: {
          gross: physicalMeasurementFromForm(weights.gross),
          stone: physicalMeasurementFromForm(weights.stone),
          netGold: physicalMeasurementFromForm(weights.netGold),
        },
      };
      const r = await api.review({
        itemId: item.id,
        pricing,
        entry: selectedEntry,
      });
      if (!sessionValid()) return;

      if (token !== generation.current) return;
      if (r.ok) setReview(r.value);
      else setError(exchangeErrorKey(r.error));
    } catch {
      if (!sessionValid()) return;

      if (token === generation.current) setError("exchange.error");
    } finally {
      if (sessionValid()) {
        if (token === generation.current) {
          active.current = false;
          setBusy(false);
        }
      }
    }
  }
  function prepare() {
    if (!review || !reviewed || pending || !canAuthorize) return;
    let command: PreparedExchange["command"];
    try {
      command = captureExchangeCommand({
        retryId: crypto.randomUUID(),
        review,
        customer,
        payment,
        sellerEntitled: entitled,
        newItemVerified: newVerified,
      });
      remember(command.retryId);
    } catch {
      setError("exchange.error");
      return;
    }
    uncertainRef.current = true;
    setUncertain(true);
    void action(
      (c) => api!.prepare(command, c),
      (p) => {
        setPrepared(p);
        setReviewed(false);
        uncertainRef.current = false;
        setUncertain(false);
      },
      (code) => {
        // Only the initial, definitively rejected prepare may release its pointer.
        // Commit/recovery denials never resolve a previously uncertain outcome.
        if (
          code === "authorization_denied" ||
          code === "invalid_exchange" ||
          code === "exchange_stale"
        ) {
          remember(null);
          uncertainRef.current = false;
          setUncertain(false);
        }
      },
    );
  }
  function commit() {
    if (
      !prepared ||
      !reviewed ||
      !workspace?.enabled ||
      workspace.locked ||
      !applicable
    )
      return;
    uncertainRef.current = true;
    setUncertain(true);
    void action(
      (c) => api!.commit(prepared.id, true, c),
      (r) => {
        setSaved(r);
        setPrepared(undefined);
        remember(null);
        setReview(undefined);
        uncertainRef.current = false;
        setUncertain(false);
        setReviewed(false);
        setWorkspace(undefined);
      },
    );
  }
  const check = (
    id: string,
    label: string,
    value: boolean,
    update: (v: boolean) => void,
  ) => (
    <label className="inventory-check" htmlFor={id}>
      <input
        id={id}
        type="checkbox"
        checked={value}
        onChange={(e) => {
          update(e.currentTarget.checked);
          if (id !== "exchange-review" && id !== "exchange-draft-review")
            setReviewed(false);
        }}
      />
      {t(label)}
    </label>
  );
  const field = (
    id: string,
    label: string,
    value: string,
    update: (v: string) => void,
    numeric = false,
  ) => (
    <div className="preview-field">
      <label htmlFor={id}>{t(label)}</label>
      <input
        id={id}
        value={value}
        maxLength={numeric ? 64 : 300}
        inputMode={numeric ? "decimal" : undefined}
        onChange={(e) => {
          update(e.currentTarget.value);
          setReviewed(false);
        }}
      />
    </div>
  );
  return (
    <PageFrame title={t("exchange.title")}>
      <main className="page-container pawn-page checkout-page exchange-page">
        <h1>{t("exchange.title")}</h1>
        {!live && <p className="inventory-missing">{t("exchange.notice")}</p>}
        {!api ? (
          <p>{t("recovery.desktopOnly")}</p>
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
                <label htmlFor="exchange-search">{t("exchange.search")}</label>
                <input
                  id="exchange-search"
                  maxLength={120}
                  value={search}
                  onChange={(e) => {
                    generation.current++;
                    active.current = false;
                    setBusy(false);
                    setWorkspace(undefined);
                    setSaved(undefined);
                    setPrepared(undefined);
                    setSearch(e.currentTarget.value);
                  }}
                />
              </div>
              <div className="preview-field">
                {showPassphrase && (
                  <>
                    <label htmlFor="exchange-owner">
                      {t("exchange.passphrase")}
                    </label>
                    <input
                      id="exchange-owner"
                      type="password"
                      autoComplete="off"
                      maxLength={1024}
                      disabled={busy}
                      value={secret}
                      onChange={(e) => setSecret(e.currentTarget.value)}
                    />
                  </>
                )}
              </div>
              <div className="operations-link-row">
                <button id="exchange-load" disabled={busy || !canAuthorize}>
                  {t("exchange.load")}
                </button>
                <CsvExportButton dataset="exchanges" />
              </div>
              <button type="button" id="exchange-lock" onClick={lock}>
                {t("exchange.lock")}
              </button>
            </form>
            {error && <p role="alert">{t(error)}</p>}
            {uncertain && <p role="alert">{t("exchange.uncertain")}</p>}
            {saved && <SavedExchangeStatement key={saved.id} record={saved} />}
            {workspace && (
              <>
                <p>
                  {!workspace.enabled || workspace.locked
                    ? t("exchange.unavailable")
                    : ""}
                </p>
                {prepared ? (
                  <section data-exchange-prepared>
                    <h2>{t("exchange.prepared")}</h2>
                    <ExchangeRows
                      command={prepared.command}
                      referenceStatus={uncertain ? "unknown" : "unassigned"}
                    />
                    {check(
                      "exchange-review",
                      "exchange.reviewed",
                      reviewed,
                      setReviewed,
                    )}
                    <button
                      id="exchange-commit"
                      disabled={
                        busy ||
                        !canAuthorize ||
                        !reviewed ||
                        !workspace.enabled ||
                        workspace.locked ||
                        !applicable
                      }
                      onClick={commit}
                    >
                      {t(live ? "exchange.commitLive" : "exchange.commit")}
                    </button>
                    <button
                      id="exchange-abandon"
                      disabled={busy || !canAuthorize || workspace.locked}
                      onClick={() =>
                        void action(
                          (c) => api.abandon(prepared.id, c),
                          () => {
                            remember(null);
                            setPrepared(undefined);
                            setWorkspace(undefined);
                            setUncertain(false);
                            uncertainRef.current = false;
                          },
                        )
                      }
                    >
                      {t("exchange.abandon")}
                    </button>
                  </section>
                ) : (
                  !uncertain &&
                  workspace.enabled &&
                  !workspace.locked && (
                    <section>
                      <fieldset disabled={busy} className="inventory-draft">
                        <legend>{t("exchange.newItem")}</legend>
                        <CheckoutItemLookup
                          initialItemId={new URLSearchParams(
                            location.search,
                          ).get("item")}
                          selected={item}
                          locked={busy || pending}
                          onSelect={(v) => {
                            setItem(v);
                            changed();
                          }}
                        />
                        <div className="preview-form">
                          {field(
                            "exchange-allowance",
                            "exchange.allowance",
                            pricing.combined ?? "",
                            (v) => {
                              setPricing({ ...pricing, combined: v });
                              changed();
                            },
                            true,
                          )}
                          {(
                            ["stoneCharge", "extraCharge", "discount"] as const
                          ).map((k) => (
                            <span key={k}>
                              {field(
                                "exchange-" + k,
                                "exchange." + k,
                                pricing[k],
                                (v) => {
                                  setPricing({ ...pricing, [k]: v });
                                  changed();
                                },
                                true,
                              )}
                            </span>
                          ))}
                          {field(
                            "exchange-sale-negotiated",
                            "exchange.negotiatedSale",
                            pricing.negotiated ?? "",
                            (v) => {
                              setPricing({ ...pricing, negotiated: v || null });
                              changed();
                            },
                            true,
                          )}
                        </div>
                        {check(
                          "exchange-new-verified",
                          "exchange.newVerified",
                          newVerified,
                          setNewVerified,
                        )}
                      </fieldset>
                      <fieldset disabled={busy} className="inventory-draft">
                        <legend>{t("exchange.oldGold")}</legend>
                        <div className="preview-form">
                          {field(
                            "exchange-description",
                            "exchange.description",
                            entry.description,
                            (v) => {
                              setEntry({ ...entry, description: v });
                              changed();
                            },
                          )}
                          <div className="preview-field">
                            <label htmlFor="exchange-purity">
                              {t("exchange.purity")}
                            </label>
                            <select
                              id="exchange-purity"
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
                              {(["15-pae", "16-pae"] as const).map((k) => (
                                <option key={k} value={k}>
                                  {t(
                                    k === "15-pae"
                                      ? "buyback.purity15"
                                      : "buyback.purity16",
                                  )}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="preview-field">
                            <label htmlFor="exchange-source">
                              {t("exchange.source")}
                            </label>
                            <select
                              id="exchange-source"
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
                                  "outside",
                                  "own_unverified",
                                  "own_voucher",
                                ] as const
                              ).map((k) => (
                                <option key={k} value={k}>
                                  {t("buyback.sources." + k)}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                        <div className="inventory-measurements">
                          {inventoryMeasurementNames.map((name) => (
                            <PhysicalMeasurementInput
                              key={name}
                              name={name}
                              idPrefix="exchange"
                              value={weights[name]}
                              error={false}
                              component={undefined}
                              onChange={(v) => {
                                setWeights({ ...weights, [name]: v });
                                changed();
                              }}
                            />
                          ))}
                        </div>
                        {check(
                          "exchange-old-verified",
                          "buyback.gradeAndNetVerified",
                          entry.gradeAndNetVerified,
                          (v) => {
                            setEntry({ ...entry, gradeAndNetVerified: v });
                            changed();
                          },
                        )}
                        {field(
                          "exchange-voucher",
                          "buyback.originalReference",
                          entry.originalReference ?? "",
                          (v) => {
                            setEntry({
                              ...entry,
                              originalReference: v || null,
                            });
                            changed();
                          },
                        )}
                        {entry.source === "own_voucher" &&
                          check(
                            "exchange-voucher-verified",
                            "buyback.voucherVerified",
                            entry.voucherVerified,
                            (v) => {
                              setEntry({ ...entry, voucherVerified: v });
                              changed();
                            },
                          )}
                        <div className="preview-field">
                          <label htmlFor="exchange-stones">
                            {t("buyback.stoneTreatment")}
                          </label>
                          <select
                            id="exchange-stones"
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
                                <option key={k} value={k}>
                                  {t("buyback.stoneTreatments." + k)}
                                </option>
                              ),
                            )}
                          </select>
                        </div>
                        {entry.stoneTreatment === "transferred" &&
                          check(
                            "exchange-stone-agreed",
                            "buyback.stoneTransferAgreed",
                            entry.stoneTransferAgreed,
                            (v) => {
                              setEntry({ ...entry, stoneTransferAgreed: v });
                              changed();
                            },
                          )}
                        <div className="preview-form">
                          {field(
                            "exchange-deduction",
                            "exchange.deduction",
                            entry.deductionMmk,
                            (v) => {
                              setEntry({ ...entry, deductionMmk: v });
                              changed();
                            },
                            true,
                          )}
                          {field(
                            "exchange-reason",
                            "exchange.reason",
                            entry.deductionReason ?? "",
                            (v) => {
                              setEntry({
                                ...entry,
                                deductionReason: v || null,
                              });
                              changed();
                            },
                          )}
                          {field(
                            "exchange-buy-negotiated",
                            "exchange.negotiatedBuy",
                            entry.negotiatedMmk ?? "",
                            (v) => {
                              setEntry({ ...entry, negotiatedMmk: v || null });
                              changed();
                            },
                            true,
                          )}
                        </div>
                        {check(
                          "exchange-zero-deduction",
                          "buyback.zeroDeductionConfirmed",
                          entry.zeroDeductionConfirmed,
                          (v) => {
                            setEntry({ ...entry, zeroDeductionConfirmed: v });
                            changed();
                          },
                        )}
                        <button
                          type="button"
                          id="exchange-calculate"
                          disabled={!item || busy}
                          onClick={() => void calculate()}
                        >
                          {t("exchange.calculate")}
                        </button>
                      </fieldset>
                      {review && (
                        <section data-exchange-review>
                          <h2>{t("exchange.preview")}</h2>
                          <dl className="inventory-facts">
                            {(
                              [
                                "sale",
                                "buyback",
                                "offset",
                                "customerPays",
                                "shopPays",
                              ] as const
                            ).map((k) => (
                              <div key={k}>
                                <dt>
                                  {t(
                                    "exchange." +
                                      {
                                        sale: "saleTotal",
                                        buyback: "buybackTotal",
                                        offset: "offset",
                                        customerPays: "customerPays",
                                        shopPays: "shopPays",
                                      }[k],
                                  )}
                                </dt>
                                <dd>{formatExchangeMmk(review.amounts[k])}</dd>
                              </div>
                            ))}
                          </dl>
                          <p>{t("exchange." + review.amounts.direction)}</p>
                          <p>{t("exchange.payment")}</p>
                          {review.amounts.direction === "no_payment" && (
                            <p>{t("exchange.zero")}</p>
                          )}
                          <fieldset disabled={busy}>
                            <legend>{t("exchange.customer")}</legend>
                            <div className="preview-form">
                              {field(
                                "exchange-customer",
                                "buyback.sellerName",
                                customer.name,
                                (v) => setCustomer({ ...customer, name: v }),
                              )}
                              {field(
                                "exchange-address",
                                "buyback.address",
                                customer.address,
                                (v) => setCustomer({ ...customer, address: v }),
                              )}
                              {field(
                                "exchange-phone",
                                "buyback.phone",
                                customer.phone ?? "",
                                (v) =>
                                  setCustomer({
                                    ...customer,
                                    phone: v || null,
                                  }),
                              )}
                            </div>
                            {check(
                              "exchange-entitled",
                              "exchange.entitled",
                              entitled,
                              setEntitled,
                            )}
                            <div className="preview-form">
                              {(
                                ["cash", "tender", "mmqr", "bank"] as const
                              ).map((k) => (
                                <span key={k}>
                                  {field(
                                    "exchange-" + k,
                                    k === "tender"
                                      ? "exchange.tender"
                                      : "buyback." + k,
                                    payment[k],
                                    (v) => setPayment({ ...payment, [k]: v }),
                                    true,
                                  )}
                                </span>
                              ))}
                              {field(
                                "exchange-provider",
                                "buyback.provider",
                                payment.provider ?? "",
                                (v) =>
                                  setPayment({
                                    ...payment,
                                    provider: v || null,
                                  }),
                              )}
                            </div>
                            {check(
                              "exchange-electronic",
                              "exchange.electronic",
                              payment.electronicVerified,
                              (v) =>
                                setPayment({
                                  ...payment,
                                  electronicVerified: v,
                                }),
                            )}
                            {check(
                              "exchange-completed",
                              "exchange.completed",
                              payment.completed,
                              (v) => setPayment({ ...payment, completed: v }),
                            )}
                          </fieldset>
                          {check(
                            "exchange-draft-review",
                            "exchange.reviewed",
                            reviewed,
                            setReviewed,
                          )}
                          <button
                            id="exchange-prepare"
                            type="button"
                            onClick={prepare}
                            disabled={busy || !reviewed || !canAuthorize}
                          >
                            {t("exchange.prepare")}
                          </button>
                        </section>
                      )}
                    </section>
                  )
                )}
                <section data-exchange-history>
                  <h2>{t("exchange.history")}</h2>
                  <ul>
                    {workspace.records.map((r) => (
                      <li key={r.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setSaved(r);
                            setReviewed(false);
                          }}
                        >
                          {r.saleReference} / {r.buybackReference} —{" "}
                          {r.prepared.command.customer.name}
                        </button>
                      </li>
                    ))}
                  </ul>
                  {workspace.nextAfter && (
                    <button
                      disabled={busy || !canAuthorize}
                      onClick={() => load(workspace.nextAfter)}
                    >
                      {t("exchange.more")}
                    </button>
                  )}
                </section>
              </>
            )}
          </>
        )}
      </main>
    </PageFrame>
  );
}
