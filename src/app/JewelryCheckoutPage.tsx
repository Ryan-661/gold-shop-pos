import { useOwnerCredential, useOwnerAttempt } from "./OwnerSession";
import { useLiveOperationalMode } from "./useLiveOperationalMode";
import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { PageFrame } from "./PageFrame";
import { formatExactPreviewValue } from "./jewelryPreviewModel";
import {
  captureSaleCommand,
  validateSalePayment,
  type SalePricingInput,
  type SaleReview,
  type SaleCommand,
  type SaleErrorCode,
} from "../core/gold/jewelryCheckout";
import type { InventoryRegistration } from "../core/gold/inventoryRegistration";
import type { SavedJewelrySale } from "../services/jewelrySale";
import {
  readSalePending,
  saveSalePending,
  clearSalePending,
} from "./salePending";
import { SavedSaleVoucher } from "./JewelrySaleHistoryPage";
import { CheckoutItemLookup } from "./CheckoutItemLookup";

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
export function JewelryCheckoutPage() {
  const { t, i18n } = useTranslation(),
    api = window.jewelrySales,
    live = useLiveOperationalMode();
  const [params] = useSearchParams();
  const [enabled, setEnabled] = useState(false);
  const [selectedItem, setSelectedItem] =
    useState<InventoryRegistration | null>(null);
  const [itemId, setItemId] = useState(""),
    [pricing, setPricing] = useState(initialPricing);
  const [customer, setCustomer] = useState({
    name: "",
    address: "",
    phone: "",
  });
  const [payment, setPayment] = useState({
    cash: "0",
    tender: "0",
    mmqr: "0",
    bank: "0",
    provider: "",
    electronicReceived: false,
  });
  const [review, setReview] = useState<SaleReview>(),
    [reviewed, setReviewed] = useState("");
  const { secret, setSecret, canAuthorize, showPassphrase } =
      useOwnerCredential(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<SaleErrorCode | "storage">();
  const [initial] = useState(readSalePending),
    [envelope, setEnvelope] = useState<string | null>(initial.envelope),
    [blocked, setBlocked] = useState(initial.blocked);
  const [uncertain, setUncertain] = useState(!!initial.envelope),
    [saved, setSaved] = useState<SavedJewelrySale>();
  const [recovered, setRecovered] = useState<SaleCommand>(),
    [recoveryReviewed, setRecoveryReviewed] = useState(false);
  const locked = busy || !!envelope || blocked || !!saved;
  const key = JSON.stringify({ itemId, pricing, customer, payment, review });
  const paymentSummary = (() => {
    if (!review) return undefined;
    try {
      return validateSalePayment(
        { ...payment, provider: payment.provider || null },
        review.checkout.payable,
      );
    } catch {
      return undefined;
    }
  })();
  useEffect(() => {
    let active = true;
    void api?.enabled().then(
      (value) => {
        if (active) setEnabled(value);
      },
      () => {},
    );
    return () => {
      active = false;
    };
  }, [api]);
  const selectItem = useCallback((item: InventoryRegistration | null) => {
    setItemId(item?.id ?? "");
    setSelectedItem(item);
    setReview(undefined);
    setReviewed("");
  }, []);
  useEffect(
    () =>
      window.goldRates?.onChanged(() => {
        setReview(undefined);
        setReviewed("");
        setRecovered(undefined);
        setRecoveryReviewed(false);
      }),
    [],
  );
  function changePricing(next: SalePricingInput) {
    setPricing(next);
    setReview(undefined);
    setReviewed("");
  }
  function acceptSaved(sale: SavedJewelrySale) {
    setSaved(sale);
    try {
      clearSalePending();
      setEnvelope(null);
    } catch {
      setBlocked(true);
      setError("storage");
    }
  }
  const ownerAttempt = useOwnerAttempt(() => {
    setBusy(false);
    setReviewed("");
    setRecoveryReviewed(false);
    if (envelope) setUncertain(true);
  });

  async function recover() {
    const sessionValid = ownerAttempt();

    if (!api || !envelope || busy || blocked || saved) return;
    setBusy(true);
    setError(undefined);
    setRecovered(undefined);
    setRecoveryReviewed(false);
    const passphrase = secret;
    setSecret("");
    try {
      const result = await api.recover(envelope, passphrase);
      if (!sessionValid()) return;

      if (!result.ok) setError(result.error);
      else if (result.value.status === "committed")
        acceptSaved(result.value.sale);
      else {
        const command = result.value.command;
        setRecovered(command);
        setItemId(command.review.item.id);
        setSelectedItem(command.review.item);
        setPricing(command.review.pricing);
        setCustomer({
          ...command.customer,
          phone: command.customer.phone ?? "",
        });
        setPayment({
          ...command.payment,
          provider: command.payment.provider ?? "",
        });
        setReview(command.review);
      }
    } catch {
      if (!sessionValid()) return;

      setError("sale_storage_unavailable");
    } finally {
      if (sessionValid()) {
        setBusy(false);
      }
    }
  }
  async function calculate() {
    const sessionValid = ownerAttempt();

    if (!api || locked || !selectedItem) return;
    setBusy(true);
    setError(undefined);
    setReview(undefined);
    setReviewed("");
    try {
      const result = await api.review({ itemId, pricing });
      if (!sessionValid()) return;

      if (result.ok) setReview(result.value);
      else setError(result.error);
    } catch {
      if (!sessionValid()) return;

      setError("sale_storage_unavailable");
    } finally {
      if (sessionValid()) {
        setBusy(false);
      }
    }
  }
  async function finalize() {
    const sessionValid = ownerAttempt();

    if (
      !api ||
      busy ||
      blocked ||
      saved ||
      (!!envelope && (!recovered || !recoveryReviewed)) ||
      (!envelope && (!review || reviewed !== key))
    )
      return;
    setBusy(true);
    setError(undefined);
    let pending = envelope;
    const passphrase = secret;
    setSecret("");
    try {
      if (!pending) {
        const command = captureSaleCommand({
          operation: "finalize_jewelry_sale",
          retryId: crypto.randomUUID(),
          review,
          customer: { ...customer, phone: customer.phone || null },
          payment: { ...payment, provider: payment.provider || null },
        });
        const protectedResult = await api.protect(command);
        if (!sessionValid()) return;

        if (!protectedResult.ok) {
          setError(protectedResult.error);
          return;
        }
        pending = protectedResult.value;
        try {
          saveSalePending(pending);
        } catch {
          if (!sessionValid()) return;

          setBlocked(true);
          setError("storage");
          return;
        }
        setEnvelope(pending);
      }
      const result = await api.finalize(pending, passphrase);
      if (!sessionValid()) return;

      if (result.ok) {
        acceptSaved(result.value.sale);
      } else {
        setError(result.error);
        if (
          !uncertain &&
          [
            "authorization_denied",
            "invalid_sale_input",
            "sale_unavailable",
            "sale_conflict",
            "sale_rate_changed",
            "sale_clock_blocked",
            "sale_not_enrolled",
            "sale_disabled",
          ].includes(result.error)
        ) {
          try {
            clearSalePending();
            setEnvelope(null);
            setReviewed("");
            if (result.error !== "authorization_denied") setReview(undefined);
          } catch {
            if (!sessionValid()) return;

            setBlocked(true);
            setError("storage");
          }
        } else {
          setUncertain(true);
          setRecovered(undefined);
          setRecoveryReviewed(false);
        }
      }
    } catch {
      if (!sessionValid()) return;

      if (pending) {
        setUncertain(true);
        setRecovered(undefined);
        setRecoveryReviewed(false);
      }
      setError(pending ? "sale_storage_unavailable" : "invalid_sale_input");
    } finally {
      if (sessionValid()) {
        setBusy(false);
      }
    }
  }
  return (
    <PageFrame title={t(live ? "checkout.liveTitle" : "checkout.title")}>
      <div className="page-container inventory-page checkout-page">
        <h1>{t(live ? "checkout.liveTitle" : "checkout.title")}</h1>
        {!live && <p>{t("checkout.warning")}</p>}
        <Link to="/sales">{t("nav.sales")}</Link>
        {" · "}
        <Link to="/sale-history">{t("checkout.history")}</Link>
        {enabled && !saved && (
          <CheckoutItemLookup
            initialItemId={params.get("item")}
            selected={selectedItem}
            locked={locked}
            onSelect={selectItem}
          />
        )}
        {!enabled ? (
          <p role="status">{t("checkout.disabled")}</p>
        ) : saved ? (
          <>
            <p role="status" data-sale-saved>
              {t("checkout.saved")}
            </p>
            <SavedSaleVoucher sale={saved} />
          </>
        ) : (
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              void finalize();
            }}
          >
            <fieldset disabled={locked} className="inventory-draft">
              <label htmlFor="sale-mode">{t("checkout.mode")}</label>
              <select
                id="sale-mode"
                value={pricing.mode}
                onChange={(e) =>
                  changePricing({
                    ...pricing,
                    mode: e.currentTarget.value as SalePricingInput["mode"],
                    making: e.currentTarget.value === "separate" ? "" : null,
                    profit: e.currentTarget.value === "separate" ? "" : null,
                    combined: e.currentTarget.value === "combined" ? "" : null,
                  })
                }
              >
                <option value="combined">{t("checkout.combinedOption")}</option>
                <option value="separate">{t("checkout.separateOption")}</option>
              </select>
              <p>{t("checkout.combinedHint")}</p>
              {(pricing.mode === "separate"
                ? (["making", "profit"] as const)
                : (["combined"] as const)
              ).map((field) => (
                <label key={field} htmlFor={`sale-${field}`}>
                  {t(`checkout.${field === "combined" ? "allowance" : field}`)}
                  <input
                    id={`sale-${field}`}
                    inputMode="decimal"
                    maxLength={64}
                    value={pricing[field] ?? ""}
                    onChange={(e) =>
                      changePricing({
                        ...pricing,
                        [field]: e.currentTarget.value,
                      })
                    }
                  />
                </label>
              ))}
              {(
                [
                  "stoneCharge",
                  "extraCharge",
                  "discount",
                  "negotiated",
                ] as const
              ).map((field) => (
                <label key={field} htmlFor={`sale-${field}`}>
                  {t(`checkout.${field}`)}
                  <input
                    id={`sale-${field}`}
                    inputMode="decimal"
                    maxLength={64}
                    value={pricing[field] ?? ""}
                    onChange={(e) =>
                      changePricing({
                        ...pricing,
                        [field]:
                          field === "negotiated" && !e.currentTarget.value
                            ? null
                            : e.currentTarget.value,
                      })
                    }
                  />
                </label>
              ))}
              <p>{t("checkout.extraHint")}</p>
              {(["name", "address", "phone"] as const).map((field) => (
                <label key={field} htmlFor={`sale-${field}`}>
                  {t(`checkout.${field}`)}
                  <input
                    id={`sale-${field}`}
                    maxLength={
                      field === "address" ? 300 : field === "phone" ? 80 : 160
                    }
                    value={customer[field]}
                    onChange={(e) => {
                      setReviewed("");
                      setCustomer({
                        ...customer,
                        [field]: e.currentTarget.value,
                      });
                    }}
                  />
                </label>
              ))}
              <button
                type="button"
                id="sale-calculate"
                disabled={!selectedItem}
                onClick={() => void calculate()}
              >
                {t("checkout.calculate")}
              </button>
              {!review ? (
                <p role="status">{t("checkout.refresh")}</p>
              ) : (
                <dl className="inventory-facts" data-sale-review>
                  <div>
                    <dt>{t("checkout.item")}</dt>
                    <dd>
                      {review.item.draft.title} — {review.item.lookupCode}
                    </dd>
                  </div>
                  <div>
                    <dt>{t("checkout.purity")}</dt>
                    <dd>
                      {
                        review.item.purity!.names[
                          i18n.resolvedLanguage === "my" ? "my" : "en"
                        ]
                      }
                    </dd>
                  </div>
                  <div>
                    <dt>{t("checkout.rate")}</dt>
                    <dd>
                      {formatExactPreviewValue(
                        review.rate.current!.quote.mmkPerKyattha,
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>
                      {t("rates.today", {
                        date: review.rate.confirmation!.rateDate,
                      })}
                    </dt>
                    <dd>{review.rate.current!.publicationId}</dd>
                  </div>
                  {(
                    [
                      "goldMmk",
                      "physicalYway",
                      "allowanceYway",
                      "sellingYway",
                      "subtotal",
                      "defaultRounded",
                      "roundingDifference",
                      "negotiatedAdjustment",
                      "payable",
                    ] as const
                  ).map((field) => (
                    <div key={field}>
                      <dt>{t(`checkout.${field}`)}</dt>
                      <dd data-sale-value={field}>
                        {formatExactPreviewValue(review.checkout[field])}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
              {(["cash", "tender", "mmqr", "bank", "provider"] as const).map(
                (field) => (
                  <label key={field} htmlFor={`sale-${field}`}>
                    {t(`checkout.${field}`)}
                    <input
                      id={`sale-${field}`}
                      maxLength={field === "provider" ? 100 : 64}
                      inputMode={field === "provider" ? "text" : "decimal"}
                      value={payment[field]}
                      onChange={(e) => {
                        setReviewed("");
                        setPayment({
                          ...payment,
                          [field]: e.currentTarget.value,
                        });
                      }}
                    />
                  </label>
                ),
              )}
              {paymentSummary && (
                <p data-sale-change>
                  {t("checkout.change")}:{" "}
                  {formatExactPreviewValue(paymentSummary.change)}
                </p>
              )}
              <label className="inventory-check">
                <input
                  id="sale-electronicReceived"
                  type="checkbox"
                  checked={payment.electronicReceived}
                  onChange={(e) => {
                    setReviewed("");
                    setPayment({
                      ...payment,
                      electronicReceived: e.currentTarget.checked,
                    });
                  }}
                />
                {t("checkout.electronicReceived")}
              </label>
              <label className="inventory-check">
                <input
                  id="sale-reviewed"
                  type="checkbox"
                  checked={reviewed === key}
                  onChange={(e) =>
                    setReviewed(e.currentTarget.checked ? key : "")
                  }
                />
                {t("checkout.reviewed")}
              </label>
            </fieldset>
            {envelope && <p role="status">{t("checkout.uncertain")}</p>}
            {envelope && (
              <>
                <p>{t("checkout.recoveryHint")}</p>
                {recovered && (
                  <label className="inventory-check">
                    <input
                      id="sale-recovery-reviewed"
                      type="checkbox"
                      disabled={busy || blocked}
                      checked={recoveryReviewed}
                      onChange={(e) =>
                        setRecoveryReviewed(e.currentTarget.checked)
                      }
                    />
                    {t("checkout.recoveryReviewed")}
                  </label>
                )}
                <button
                  id="sale-recover"
                  type="button"
                  disabled={busy || blocked || !canAuthorize}
                  onClick={() => void recover()}
                >
                  {t("checkout.recover")}
                </button>
              </>
            )}

            {showPassphrase && (
              <>
                <label htmlFor="sale-passphrase">{t("rates.passphrase")}</label>
                <input
                  id="sale-passphrase"
                  type="password"
                  autoComplete="off"
                  maxLength={1024}
                  value={secret}
                  disabled={busy || blocked}
                  onChange={(e) => setSecret(e.currentTarget.value)}
                />
              </>
            )}

            <button
              id="sale-finalize"
              disabled={
                busy ||
                blocked ||
                !canAuthorize ||
                (!!envelope && (!recovered || !recoveryReviewed)) ||
                (!envelope && (!review || reviewed !== key))
              }
            >
              {t(
                envelope
                  ? "checkout.retry"
                  : live
                    ? "checkout.finalizeLive"
                    : "checkout.finalize",
              )}
            </button>
          </form>
        )}
        {busy && <p role="status">{t("checkout.loading")}</p>}
        {error && <p role="alert">{t(`checkout.${error}`)}</p>}
      </div>
    </PageFrame>
  );
}
