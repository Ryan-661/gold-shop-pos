import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router-dom";
import { formatSaleVoucherTime } from "../core/gold/saleVoucher";
import type {
  OperationsDeskErrorCode,
  OperationsInspection,
} from "../core/operations/operationsDesk";
import { useDisplayPreferences } from "./DisplayPreferences";
import {
  formatExactGoldGrams,
  formatOperationsMmk,
} from "./operationsPresentation";
import { PageFrame } from "./PageFrame";

export function CustomersPage() {
  const { t, i18n } = useTranslation();
  const language = i18n.resolvedLanguage === "my" ? "my" : "en";
  const { id } = useParams<{ id?: string }>();
  const { showPhysicalGrams } = useDisplayPreferences();
  const api = window.operationsDesk;
  const title = t("nav.customers");

  const [search, setSearch] = useState("");
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<OperationsDeskErrorCode | null>(null);
  const [inspection, setInspection] = useState<OperationsInspection | null>(
    null,
  );
  const inFlight = useRef(false);

  useEffect(() => {
    setInspection(null);
    setError(null);
  }, [id]);

  async function loadCustomers() {
    if (!api || !secret || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    const passphrase = secret;
    setSecret("");
    try {
      const result = await api.inspect(
        {
          date: null,
          customerSearch: id ? "" : search,
          customerId: id ?? null,
        },
        passphrase,
      );
      if (result.ok) setInspection(result.value);
      else setError(result.error);
    } catch {
      setError("operations_storage_unavailable");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <PageFrame title={title}>
      <div className="page-container">
        <p className="eyebrow">{t("app.title")}</p>
        <h1>{title}</h1>
        <p className="operations-subtle">
          {t("operations.customers.subtitle")}
        </p>

        {id && (
          <Link className="detail-back-link" to="/customers">
            {t("operations.customers.backToDirectory")}
          </Link>
        )}

        {!api ? (
          <p className="offline-note" role="status">
            {t("operations.desktopOnly")}
          </p>
        ) : (
          <>
            <section className="operations-section">
              <p className="operations-subtle">
                {t("operations.privacyBoundary")}
              </p>
              <form
                className="operations-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  void loadCustomers();
                }}
              >
                {!id && (
                  <div className="operations-field">
                    <label htmlFor="customer-search">
                      {t("operations.customers.searchLabel")}
                    </label>
                    <input
                      id="customer-search"
                      value={search}
                      maxLength={160}
                      placeholder={t("operations.customers.searchPlaceholder")}
                      disabled={busy}
                      onChange={(event) => setSearch(event.currentTarget.value)}
                    />
                  </div>
                )}
                <div className="operations-field">
                  <label htmlFor="customer-passphrase">
                    {t("operations.passphraseLabel")}
                  </label>
                  <input
                    id="customer-passphrase"
                    type="password"
                    autoComplete="off"
                    maxLength={1024}
                    value={secret}
                    disabled={busy}
                    onChange={(event) => setSecret(event.currentTarget.value)}
                  />
                </div>
                <div className="operations-link-row">
                  <button
                    id="customer-load"
                    type="submit"
                    className="operations-button"
                    disabled={busy || !secret}
                  >
                    {t("operations.customers.loadButton")}
                  </button>
                  {inspection && (
                    <button
                      id="customer-lock"
                      type="button"
                      className="operations-button operations-button-secondary"
                      onClick={() => setInspection(null)}
                    >
                      {t("operations.clearUnlocked")}
                    </button>
                  )}
                </div>
              </form>

              {busy && <p role="status">{t("operations.loadingInspection")}</p>}
              {error && (
                <p
                  className="operations-alert operations-alert-error"
                  role="alert"
                >
                  {t(`operations.errors.${error}`)}
                </p>
              )}
              {inspection?.recoveryLocked && (
                <p className="operations-alert" role="status">
                  {t("operations.recoveryLockedBanner")}
                </p>
              )}
            </section>

            {inspection && !id && (
              <section className="operations-section" data-customer-directory>
                <h2>
                  {t("operations.customers.countSummary", {
                    shown: inspection.customers.length,
                    total: inspection.totalCustomerCount,
                  })}
                </h2>
                {inspection.customers.length === 0 ? (
                  <p className="operations-subtle" role="status">
                    {t("operations.customers.emptyDirectory")}
                  </p>
                ) : (
                  <ul className="operations-list">
                    {inspection.customers.map((entry, index) => (
                      <li
                        key={entry.id}
                        className="operations-card"
                        data-customer-card={entry.id}
                      >
                        <div className="operations-badge-row">
                          <strong>{entry.customer.name}</strong>
                          {entry.annotationCount > 0 && (
                            <span className="operations-badge operations-badge-warn">
                              {t("operations.customers.annotationsBadge", {
                                count: entry.annotationCount,
                              })}
                            </span>
                          )}
                        </div>
                        <dl className="operations-dl">
                          <dt>{t("operations.customers.phoneLabel")}</dt>
                          <dd>
                            {entry.customer.phone ??
                              t("operations.notProvided")}
                          </dd>
                          <dt>{t("operations.customers.addressLabel")}</dt>
                          <dd>
                            {entry.customer.address ??
                              t("operations.notProvided")}
                          </dd>
                          <dt>{t("operations.customers.salesColumn")}</dt>
                          <dd>
                            {formatOperationsMmk(t, entry.netSalesAppliedMmk)} (
                            {t("operations.customers.activeSalesCount", {
                              active: entry.activeSaleCount,
                              reversed: entry.reversedSaleCount,
                            })}
                            )
                          </dd>
                          <dt>{t("operations.customers.pawnsColumn")}</dt>
                          <dd>
                            {t("operations.customers.pawnCountsSummary", {
                              open: entry.openPawnCount,
                              overdue: entry.overduePawnCount,
                              awaiting: entry.awaitingReturnPawnCount,
                              redeemed: entry.redeemedPawnCount,
                            })}
                          </dd>
                          <dt>{t("operations.customers.principalColumn")}</dt>
                          <dd>
                            {formatOperationsMmk(
                              t,
                              entry.outstandingPawnPrincipalMmk,
                            )}
                          </dd>
                          <dt>
                            {t("operations.customers.latestActivityColumn")}
                          </dt>
                          <dd>
                            {formatSaleVoucherTime(
                              entry.latestActivityAtUtc,
                              language,
                            )}
                          </dd>
                        </dl>
                        <div className="operations-link-row">
                          <Link
                            id={`customer-open-${index}`}
                            className="operations-action-link operations-action-link-secondary"
                            to={`/customers/${entry.id}`}
                          >
                            {t("operations.customers.viewDetail")}
                          </Link>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}

            {inspection && id && (
              <section className="operations-section" data-customer-detail>
                {!inspection.selectedCustomer ? (
                  <p
                    className="operations-alert operations-alert-error"
                    role="alert"
                  >
                    {t("operations.customers.notFound")}
                  </p>
                ) : (
                  <>
                    <h2>{inspection.selectedCustomer.customer.name}</h2>
                    <dl className="operations-dl">
                      <dt>{t("operations.customers.phoneLabel")}</dt>
                      <dd>
                        {inspection.selectedCustomer.customer.phone ??
                          t("operations.notProvided")}
                      </dd>
                      <dt>{t("operations.customers.addressLabel")}</dt>
                      <dd>
                        {inspection.selectedCustomer.customer.address ??
                          t("operations.notProvided")}
                      </dd>
                      <dt>{t("operations.customers.salesColumn")}</dt>
                      <dd>
                        {formatOperationsMmk(
                          t,
                          inspection.selectedCustomer.netSalesAppliedMmk,
                        )}
                      </dd>
                      <dt>{t("operations.customers.principalColumn")}</dt>
                      <dd>
                        {formatOperationsMmk(
                          t,
                          inspection.selectedCustomer
                            .outstandingPawnPrincipalMmk,
                        )}
                      </dd>
                    </dl>

                    {inspection.selectedCustomer.annotations.length > 0 && (
                      <div
                        className="operations-section"
                        data-customer-annotations
                      >
                        <h3>{t("operations.customers.annotationsHeading")}</h3>
                        <ul className="operations-list">
                          {inspection.selectedCustomer.annotations.map(
                            (note) => (
                              <li
                                key={note.correctionId}
                                className="operations-card"
                              >
                                {t("operations.customers.annotationEntry", {
                                  reference: note.reference,
                                  field: note.field,
                                  before: note.previousText,
                                  after: note.replacement,
                                  reason: note.reason,
                                })}
                              </li>
                            ),
                          )}
                        </ul>
                      </div>
                    )}

                    <div className="operations-section" data-customer-sales>
                      <h3>
                        {t("operations.customers.salesHeading", {
                          count: inspection.selectedCustomer.sales.length,
                        })}
                      </h3>
                      {inspection.selectedCustomer.sales.length === 0 ? (
                        <p className="operations-subtle">
                          {t("operations.customers.noSales")}
                        </p>
                      ) : (
                        <ul className="operations-list">
                          {inspection.selectedCustomer.sales.map((sale) => (
                            <li
                              key={sale.saleId}
                              className="operations-card"
                              data-customer-sale={sale.reference}
                            >
                              <div className="operations-badge-row">
                                <strong>
                                  {sale.reference} — {sale.itemTitle} (
                                  {sale.lookupCode})
                                </strong>
                                <span
                                  className={`operations-badge ${
                                    sale.reversed
                                      ? "operations-badge-alert"
                                      : "operations-badge-ok"
                                  }`}
                                >
                                  {sale.reversed
                                    ? t("operations.customers.saleReversed", {
                                        amount: formatOperationsMmk(
                                          t,
                                          sale.refundMmk,
                                        ),
                                      })
                                    : t("operations.customers.saleActive")}
                                </span>
                              </div>
                              <p className="operations-value">
                                {formatOperationsMmk(t, sale.payableMmk)}
                              </p>
                              <p className="operations-subtle">
                                {formatSaleVoucherTime(sale.atUtc, language)}
                                {sale.physicalNetGoldGrams
                                  ? ` · ${formatExactGoldGrams(
                                      t,
                                      sale.physicalNetGoldGrams,
                                      showPhysicalGrams,
                                    )}`
                                  : ""}
                              </p>
                              {sale.originalCustomer.name !==
                                sale.effectiveCustomer.name && (
                                <p className="operations-subtle">
                                  {t(
                                    "operations.customers.originalNameRetained",
                                    { name: sale.originalCustomer.name },
                                  )}
                                </p>
                              )}
                              <div className="operations-link-row">
                                <Link
                                  className="operations-action-link operations-action-link-secondary"
                                  to={`/sale-history/${sale.saleId}`}
                                >
                                  {t("operations.customers.openSaleVoucher")}
                                </Link>
                                <Link
                                  className="operations-action-link operations-action-link-secondary"
                                  to={`/corrections?kind=sale&reference=${encodeURIComponent(
                                    sale.reference,
                                  )}`}
                                >
                                  {t("operations.customers.openCorrections")}
                                </Link>
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <div className="operations-section" data-customer-pawns>
                      <h3>
                        {t("operations.customers.pawnsHeading", {
                          count: inspection.selectedCustomer.pawns.length,
                        })}
                      </h3>
                      {inspection.selectedCustomer.pawns.length === 0 ? (
                        <p className="operations-subtle">
                          {t("operations.customers.noPawns")}
                        </p>
                      ) : (
                        <ul className="operations-list">
                          {inspection.selectedCustomer.pawns.map((pawn) => (
                            <li
                              key={pawn.contractId}
                              className="operations-card"
                              data-customer-pawn={pawn.reference}
                            >
                              <div className="operations-badge-row">
                                <strong>
                                  {pawn.reference} — {pawn.description}
                                </strong>
                                <span
                                  className={`operations-badge ${
                                    pawn.status === "overdue"
                                      ? "operations-badge-alert"
                                      : pawn.status === "paid_awaiting_return"
                                        ? "operations-badge-warn"
                                        : "operations-badge-ok"
                                  }`}
                                >
                                  {t(
                                    `operations.customers.pawnStatus.${pawn.status}`,
                                  )}
                                </span>
                              </div>
                              <p className="operations-value">
                                {formatOperationsMmk(
                                  t,
                                  pawn.currentPrincipalMmk,
                                )}
                              </p>
                              <p className="operations-subtle">
                                {t("operations.customers.dueDateLabel", {
                                  date: pawn.dueDate,
                                })}{" "}
                                ·{" "}
                                {t("operations.customers.interestDueLabel", {
                                  amount: formatOperationsMmk(
                                    t,
                                    pawn.roundedInterestDueMmk,
                                  ),
                                })}{" "}
                                ·{" "}
                                {pawn.collateralHeld
                                  ? t(
                                      "operations.customers.collateralHeldYes",
                                      { location: pawn.location },
                                    )
                                  : t("operations.customers.collateralHeldNo")}
                                {pawn.physicalNetGoldGrams
                                  ? ` · ${formatExactGoldGrams(
                                      t,
                                      pawn.physicalNetGoldGrams,
                                      showPhysicalGrams,
                                    )}`
                                  : ""}
                              </p>
                              <div className="operations-link-row">
                                <Link
                                  className="operations-action-link operations-action-link-secondary"
                                  to="/pawn"
                                >
                                  {t("operations.customers.openPawnDesk")}
                                </Link>
                                <Link
                                  className="operations-action-link operations-action-link-secondary"
                                  to={`/corrections?kind=pawn&reference=${encodeURIComponent(
                                    pawn.reference,
                                  )}`}
                                >
                                  {t("operations.customers.openCorrections")}
                                </Link>
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </>
                )}
              </section>
            )}
          </>
        )}
      </div>
    </PageFrame>
  );
}
