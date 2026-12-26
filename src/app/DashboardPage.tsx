import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import type { OperationsDeskErrorCode } from "../core/operations/operationsDesk";
import type { OperationsReadiness } from "../services/operationsDesk";
import { useDisplayPreferences } from "./DisplayPreferences";
import {
  formatGoldPoolPrimary,
  formatOperationsMmk,
  formatOperationsRationalMmk,
} from "./operationsPresentation";
import { PageFrame } from "./PageFrame";
import { useOperationsInspection } from "./useOperationsInspection";

const metricKeys = [
  "todaySales",
  "shopGold",
  "pawnGold",
  "activePawns",
  "pawnPrincipal",
  "cash",
] as const;

export function DashboardPage() {
  const { t } = useTranslation();
  const { showPhysicalGrams } = useDisplayPreferences();
  const title = t("nav.dashboard");
  const api = window.operationsDesk;

  const [readiness, setReadiness] = useState<OperationsReadiness | null>(null);
  const [readinessBusy, setReadinessBusy] = useState(false);
  const [readinessError, setReadinessError] =
    useState<OperationsDeskErrorCode | null>(null);

  const {
    secret,
    setSecret,
    canAuthorize,
    showPassphrase,
    busy: inspectBusy,
    error: inspectError,
    inspection,
    lock,
    load,
  } = useOperationsInspection("dashboard");

  const loadReadiness = useCallback(() => {
    if (!api) return () => {};
    let active = true;
    setReadinessBusy(true);
    setReadinessError(null);
    void api
      .readiness()
      .then(
        (result) => {
          if (!active) return;
          if (result.ok) setReadiness(result.value);
          else {
            setReadiness(null);
            setReadinessError(result.error);
          }
        },
        () => {
          if (active) {
            setReadiness(null);
            setReadinessError("operations_storage_unavailable");
          }
        },
      )
      .finally(() => {
        if (active) setReadinessBusy(false);
      });
    return () => {
      active = false;
    };
  }, [api]);

  useEffect(() => loadReadiness(), [loadReadiness]);

  function unlockSummary() {
    return load({ date: null, customerSearch: "", customerId: null });
  }

  function metricDisplay(key: (typeof metricKeys)[number]): {
    primary: string;
    secondary: string | null;
  } {
    if (key === "shopGold") {
      const pool =
        inspection?.goldOwnership.shopOwnedStock ??
        readiness?.shopOwnedStock ??
        null;
      if (!pool)
        return { primary: t("dashboard.unavailable"), secondary: null };
      return {
        primary: formatGoldPoolPrimary(t, pool, showPhysicalGrams),
        secondary:
          pool.unknownNetGoldCount > 0
            ? t("operations.unknownNetNotice", {
                count: pool.unknownNetGoldCount,
              })
            : t("operations.readiness.stockCount", { count: pool.itemCount }),
      };
    }

    if (!inspection)
      return { primary: t("dashboard.unavailable"), secondary: null };

    switch (key) {
      case "todaySales":
        return {
          primary: formatOperationsMmk(t, inspection.todayActivity.netSalesMmk),
          secondary: t("operations.dashboardSummary.todaySalesDetail", {
            sales: inspection.todayActivity.grossSalesCount,
            refunds: inspection.todayActivity.saleRefundCount,
          }),
        };
      case "pawnGold": {
        const pool = inspection.goldOwnership.heldPawnCollateral;
        return {
          primary: formatGoldPoolPrimary(t, pool, showPhysicalGrams),
          secondary:
            pool.unknownNetGoldCount > 0
              ? t("operations.unknownNetNotice", {
                  count: pool.unknownNetGoldCount,
                })
              : null,
        };
      }
      case "activePawns":
        return {
          primary: String(inspection.pawnPortfolio.openLoanCount),
          secondary: t("operations.dashboardSummary.activePawnsDetail", {
            open: inspection.pawnPortfolio.openLoanCount,
            overdue: inspection.pawnPortfolio.overdueCount,
            awaiting: inspection.pawnPortfolio.awaitingReturnCount,
          }),
        };
      case "pawnPrincipal":
        return {
          primary: formatOperationsMmk(
            t,
            inspection.pawnPortfolio.outstandingPrincipalMmk,
          ),
          secondary: null,
        };
      case "cash":
        return {
          primary:
            inspection.todayDailyBook.expectedCashMmk === null
              ? t("operations.unknownCash")
              : formatOperationsMmk(
                  t,
                  inspection.todayDailyBook.expectedCashMmk,
                ),
          secondary:
            inspection.todayDailyBook.expectedCashMmk === null
              ? t("operations.dashboardSummary.cashOpeningMissing")
              : t("operations.dashboardSummary.cashExpectedLabel", {
                  amount: formatOperationsMmk(
                    t,
                    inspection.todayDailyBook.expectedCashMmk,
                  ),
                }),
        };
    }
  }

  return (
    <PageFrame title={title}>
      <div className="page-container">
        <p className="eyebrow">{t("app.title")}</p>
        <h1>{title}</h1>

        {!api ? (
          <p className="offline-note" role="status">
            {t("operations.desktopOnly")}
          </p>
        ) : (
          <>
            <section
              className="operations-section"
              aria-labelledby="morning-readiness-heading"
              data-operations-readiness
            >
              <h2 id="morning-readiness-heading">
                {t("operations.readiness.heading")}
              </h2>

              {readinessBusy && (
                <p role="status">{t("operations.loadingReadiness")}</p>
              )}
              {readinessError && (
                <p
                  className="operations-alert operations-alert-error"
                  role="alert"
                >
                  {t(`operations.errors.${readinessError}`)}
                </p>
              )}

              {readiness && (
                <>
                  <div className="operations-badge-row">
                    <span className="operations-badge">
                      {t("operations.readiness.businessDate", {
                        date: readiness.today,
                      })}
                    </span>
                    <span
                      className={`operations-badge ${
                        readiness.postingPurpose === "synthetic"
                          ? "operations-badge-warn"
                          : readiness.postingActive
                            ? "operations-badge-ok"
                            : "operations-badge-alert"
                      }`}
                    >
                      {readiness.postingPurpose === "synthetic"
                        ? t("operations.readiness.postingSynthetic")
                        : readiness.postingActive
                          ? t("operations.readiness.postingOperationalActive")
                          : t(
                              "operations.readiness.postingOperationalBlocked",
                              {
                                reason: t(
                                  `posting.block.${readiness.postingBlockedReason ?? "disabled"}`,
                                  {
                                    defaultValue: t("posting.block.disabled"),
                                  },
                                ),
                              },
                            )}
                    </span>
                    <button
                      id="dashboard-refresh-readiness"
                      type="button"
                      className="operations-button operations-button-secondary"
                      disabled={readinessBusy}
                      onClick={() => {
                        loadReadiness();
                      }}
                    >
                      {t("operations.refreshReadiness")}
                    </button>
                  </div>

                  {readiness.backedUpToday === false && (
                    <p
                      className="operations-alert backup-reminder-banner"
                      role="status"
                      data-backup-reminder
                    >
                      {readiness.lastBackupDate
                        ? t("operations.readiness.backupReminderLast", {
                            date: readiness.lastBackupDate,
                          })
                        : t("operations.readiness.backupReminderNever")}{" "}
                      <Link to="/settings">
                        {t("operations.readiness.backupReminderAction")}
                      </Link>
                    </p>
                  )}

                  {!readiness.enrolled && (
                    <p className="operations-alert" role="alert">
                      {t("operations.notEnrolledBanner")}
                    </p>
                  )}
                  {readiness.clockBlocked && (
                    <p
                      className="operations-alert operations-alert-error"
                      role="alert"
                    >
                      {t("operations.clockBlockedBanner")}
                    </p>
                  )}
                  {readiness.recoveryLocked && (
                    <p className="operations-alert" role="status">
                      {t("operations.recoveryLockedBanner")}
                    </p>
                  )}

                  <h3>
                    {t("operations.readiness.ratesHeading", {
                      confirmed: readiness.confirmedRateCount,
                      total: readiness.rates.length,
                      date: readiness.today,
                    })}
                  </h3>
                  <div className="operations-grid">
                    {readiness.rates.map((slot) => (
                      <div
                        className="operations-card"
                        key={`${slot.purityGradeId}-${slot.purpose}`}
                        data-rate-slot={`${slot.purityGradeId}-${slot.purpose}`}
                      >
                        <div className="operations-badge-row">
                          <strong>
                            {t(
                              `operations.readiness.purity.${slot.purityGradeId}`,
                            )}{" "}
                            —{" "}
                            {t(`operations.readiness.purpose.${slot.purpose}`)}
                          </strong>
                          <span
                            className={`operations-badge ${
                              slot.validToday
                                ? "operations-badge-ok"
                                : "operations-badge-warn"
                            }`}
                          >
                            {slot.validToday
                              ? t("operations.readiness.rateValidToday")
                              : slot.mmkPerKyattha
                                ? t("operations.readiness.rateUnconfirmed")
                                : t("operations.readiness.rateNeverPublished")}
                          </span>
                        </div>
                        <p className="operations-value">
                          {slot.mmkPerKyattha
                            ? formatOperationsRationalMmk(t, slot.mmkPerKyattha)
                            : t("operations.noneRecorded")}
                        </p>
                        {slot.confirmedRateDate && (
                          <p className="operations-subtle">
                            {t("operations.readiness.rateLastConfirmed", {
                              date: slot.confirmedRateDate,
                            })}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>

                  <div className="operations-link-row">
                    <Link
                      className="operations-action-link operations-action-link-secondary"
                      to="/rates"
                    >
                      {t("operations.readiness.openRatesLink")}
                    </Link>
                  </div>

                  <h3>{t("operations.readiness.stockHeading")}</h3>
                  <p className="operations-value">
                    {t("operations.readiness.stockCount", {
                      count: readiness.shopOwnedStock.itemCount,
                    })}{" "}
                    —{" "}
                    {formatGoldPoolPrimary(
                      t,
                      readiness.shopOwnedStock,
                      showPhysicalGrams,
                    )}
                  </p>
                  <p className="operations-subtle">
                    {readiness.shopOwnedStock.unknownNetGoldCount > 0
                      ? t("operations.unknownNetNotice", {
                          count: readiness.shopOwnedStock.unknownNetGoldCount,
                        })
                      : t("operations.completeNetNotice", {
                          count: readiness.shopOwnedStock.itemCount,
                        })}
                  </p>

                  <h3>{t("operations.readiness.quickActionsHeading")}</h3>
                  <div className="operations-link-row">
                    <Link className="operations-action-link" to="/checkout">
                      {t("operations.readiness.quickCheckout")}
                    </Link>
                    <Link
                      className="operations-action-link operations-action-link-secondary"
                      to="/buy-gold"
                    >
                      {t("nav.buyGold")}
                    </Link>
                    <Link
                      className="operations-action-link operations-action-link-secondary"
                      to="/exchange"
                    >
                      {t("nav.exchange")}
                    </Link>
                    <Link
                      className="operations-action-link operations-action-link-secondary"
                      to="/pawn"
                    >
                      {t("operations.readiness.quickPawn")}
                    </Link>
                    <Link
                      className="operations-action-link operations-action-link-secondary"
                      to="/inventory/new"
                    >
                      {t("operations.readiness.quickInventory")}
                    </Link>
                    <Link
                      className="operations-action-link operations-action-link-secondary"
                      to="/stocktaking"
                    >
                      {t("nav.stocktaking")}
                    </Link>
                    <Link
                      className="operations-action-link operations-action-link-secondary"
                      to="/daily-books"
                    >
                      {t("operations.readiness.quickDailyBooks")}
                    </Link>
                    <Link
                      className="operations-action-link operations-action-link-secondary"
                      to="/sale-history"
                    >
                      {t("checkout.history")}
                    </Link>
                    <Link
                      className="operations-action-link operations-action-link-secondary"
                      to="/corrections"
                    >
                      {t("nav.corrections")}
                    </Link>
                    <Link
                      className="operations-action-link operations-action-link-secondary"
                      to="/customers"
                    >
                      {t("operations.readiness.quickCustomers")}
                    </Link>
                    <Link
                      className="operations-action-link operations-action-link-secondary"
                      to="/reports"
                    >
                      {t("operations.readiness.quickReports")}
                    </Link>
                  </div>
                </>
              )}
            </section>

            <section
              className="operations-section"
              aria-labelledby="protected-summary-heading"
              data-operations-summary
            >
              <h2 id="protected-summary-heading">
                {t("operations.dashboardSummary.heading", {
                  date: inspection?.today ?? readiness?.today ?? "—",
                })}
              </h2>
              <p className="operations-subtle">
                {readiness && !readiness.canInspectProtected
                  ? t("operations.postingUnavailable")
                  : t("operations.dashboardSummary.lockedNote")}
              </p>

              {(!readiness || readiness.canInspectProtected) && (
                <form
                  className="operations-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void unlockSummary();
                  }}
                >
                  <div className="operations-field">
                    {showPassphrase && (
                      <>
                        <label htmlFor="dashboard-passphrase">
                          {t("operations.passphraseLabel")}
                        </label>
                        <input
                          id="dashboard-passphrase"
                          type="password"
                          autoComplete="off"
                          maxLength={1024}
                          value={secret}
                          disabled={inspectBusy}
                          onChange={(event) =>
                            setSecret(event.currentTarget.value)
                          }
                        />
                      </>
                    )}
                  </div>
                  <div className="operations-link-row">
                    <button
                      id="dashboard-unlock"
                      type="submit"
                      className="operations-button"
                      disabled={inspectBusy || !canAuthorize}
                    >
                      {t("operations.unlockButton")}
                    </button>
                    {(inspection || inspectBusy) && (
                      <button
                        id="dashboard-lock"
                        type="button"
                        className="operations-button operations-button-secondary"
                        onClick={lock}
                      >
                        {t("operations.clearUnlocked")}
                      </button>
                    )}
                  </div>
                </form>
              )}

              {inspectBusy && (
                <p role="status">{t("operations.loadingInspection")}</p>
              )}
              {inspectError && (
                <p
                  className="operations-alert operations-alert-error"
                  role="alert"
                >
                  {t(`operations.errors.${inspectError}`)}
                </p>
              )}

              {inspection?.todayDailyBook.closeStale && (
                <p className="operations-alert" role="alert">
                  {t("operations.dashboardSummary.staleCloseAlert")}
                </p>
              )}
              {inspection && inspection.pawnPortfolio.overdueCount > 0 && (
                <p className="operations-alert" role="status">
                  {t("operations.dashboardSummary.overdueAlert", {
                    count: inspection.pawnPortfolio.overdueCount,
                    date: inspection.today,
                  })}
                </p>
              )}
              {inspection &&
                inspection.pawnPortfolio.awaitingReturnCount > 0 && (
                  <p className="operations-alert" role="status">
                    {t("operations.dashboardSummary.awaitingReturnAlert", {
                      count: inspection.pawnPortfolio.awaitingReturnCount,
                    })}
                  </p>
                )}
            </section>
          </>
        )}

        <div className="metric-grid">
          {metricKeys.map((key) => {
            const metric = metricDisplay(key);
            return (
              <section
                className="metric-card"
                key={key}
                aria-label={t(`dashboard.${key}`)}
                data-metric-key={key}
              >
                <h2>{t(`dashboard.${key}`)}</h2>
                <p className="operations-value">{metric.primary}</p>
                {metric.secondary && <p>{metric.secondary}</p>}
              </section>
            );
          })}
          <section
            className="metric-card"
            aria-label={t("buyback.holding")}
            data-metric-key="usedGold"
          >
            <h2>{t("buyback.holding")}</h2>
            <p className="operations-value">
              {inspection
                ? inspection.goldOwnership.usedGoldHolding
                  ? formatGoldPoolPrimary(
                      t,
                      inspection.goldOwnership.usedGoldHolding,
                      showPhysicalGrams,
                    )
                  : t("operations.noItemsInPool")
                : t("dashboard.unavailable")}
            </p>
            {inspection?.goldOwnership.usedGoldHolding && (
              <p>
                {t("operations.readiness.stockCount", {
                  count: inspection.goldOwnership.usedGoldHolding.itemCount,
                })}
              </p>
            )}
          </section>
          <section
            className="metric-card"
            aria-label={t("exchange.buybackGross")}
            data-metric-key="todayBuybacks"
          >
            <h2>{t("exchange.buybackGross")}</h2>
            <p className="operations-value">
              {inspection
                ? formatOperationsMmk(
                    t,
                    inspection.todayActivity.buybackPurchasesMmk ?? "0",
                  )
                : t("dashboard.unavailable")}
            </p>
            {inspection && (
              <p>
                {t("exchange.offsetTotal")}:{" "}
                {formatOperationsMmk(
                  t,
                  inspection.todayActivity.exchangeOffsetMmk ?? "0",
                )}
              </p>
            )}
          </section>
        </div>
      </div>
    </PageFrame>
  );
}
