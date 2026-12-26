import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import type { PhysicalGoldPoolSummary } from "../core/operations/operationsDesk";
import { useDisplayPreferences } from "./DisplayPreferences";
import {
  formatGoldPoolPrimary,
  formatOperationsMmk,
} from "./operationsPresentation";
import { PageFrame } from "./PageFrame";
import { useOperationsInspection } from "./useOperationsInspection";

export function ReportsPage({
  mode = "reports",
}: {
  readonly mode?: "reports" | "payments";
}) {
  const { t, i18n } = useTranslation();
  const language = i18n.resolvedLanguage === "my" ? "my" : "en";
  const { showPhysicalGrams } = useDisplayPreferences();
  const api = window.operationsDesk;
  const title = mode === "payments" ? t("nav.payments") : t("nav.reports");

  const [dateInput, setDateInput] = useState("");
  const {
    secret,
    setSecret,
    canAuthorize,
    showPassphrase,
    busy,
    error,
    inspection,
    lock,
    load,
  } = useOperationsInspection(mode);

  function loadReport() {
    return load({
      date: dateInput.trim() || null,
      customerSearch: "",
      customerId: null,
    });
  }

  function renderGoldPoolCard(
    heading: string,
    pool: PhysicalGoldPoolSummary,
    testAttr: string,
  ) {
    return (
      <div className="operations-card" data-gold-pool={testAttr}>
        <h3>{heading}</h3>
        <p className="operations-value">
          {formatGoldPoolPrimary(t, pool, showPhysicalGrams)}
        </p>
        <p className="operations-subtle">
          {t("operations.readiness.stockCount", { count: pool.itemCount })}
        </p>
        <p className="operations-subtle">
          {pool.unknownNetGoldCount > 0
            ? t("operations.unknownNetNotice", {
                count: pool.unknownNetGoldCount,
              })
            : t("operations.completeNetNotice", { count: pool.itemCount })}
        </p>
      </div>
    );
  }

  const ownershipSection = inspection && (
    <section className="operations-section" data-report-ownership>
      <h2>{t("operations.reports.ownershipHeading")}</h2>
      <p className="operations-subtle">
        {t("operations.reports.ownershipRule")}
      </p>
      <div className="operations-grid">
        {renderGoldPoolCard(
          t("operations.reports.shopPoolTitle"),
          inspection.goldOwnership.shopOwnedStock,
          "shop",
        )}
        {inspection.goldOwnership.usedGoldHolding &&
          renderGoldPoolCard(
            t("buyback.holding"),
            inspection.goldOwnership.usedGoldHolding,
            "used",
          )}
        {renderGoldPoolCard(
          t("operations.reports.pawnPoolTitle"),
          inspection.goldOwnership.heldPawnCollateral,
          "pawn",
        )}
        {renderGoldPoolCard(
          t("operations.reports.combinedPoolTitle"),
          inspection.goldOwnership.combinedOnSiteGold,
          "combined",
        )}
      </div>
    </section>
  );

  const channelsSection = inspection && (
    <section className="operations-section" data-report-channels>
      <h2>
        {t("operations.reports.channelsHeading", {
          date: inspection.selectedDate,
        })}
      </h2>
      <div className="operations-grid">
        <div className="operations-card" data-payment-channel="cash">
          <h3>{t("operations.reports.cashChannelTitle")}</h3>
          <dl className="operations-dl">
            <dt>{t("operations.reports.cashSalesIn")}</dt>
            <dd>
              {formatOperationsMmk(
                t,
                inspection.selectedPaymentChannels.cash.salesInMmk,
              )}
            </dd>
            <dt>{t("operations.reports.cashPawnIn")}</dt>
            <dd>
              {formatOperationsMmk(
                t,
                inspection.selectedPaymentChannels.cash.pawnRepaymentsInMmk,
              )}
            </dd>
            <dt>{t("operations.reports.cashManualIn")}</dt>
            <dd>
              {formatOperationsMmk(
                t,
                inspection.selectedPaymentChannels.cash.manualInMmk,
              )}
            </dd>
            <dt>{t("operations.reports.cashTotalIn")}</dt>
            <dd>
              {formatOperationsMmk(
                t,
                inspection.selectedPaymentChannels.cash.totalInMmk,
              )}
            </dd>
            {inspection.selectedPaymentChannels.cash.buybackPayoutsOutMmk !==
              undefined && (
              <>
                <dt>{t("buyback.cashOut")}</dt>
                <dd>
                  {formatOperationsMmk(
                    t,
                    inspection.selectedPaymentChannels.cash
                      .buybackPayoutsOutMmk,
                  )}
                </dd>
              </>
            )}
            {inspection.selectedPaymentChannels.cash.expensesOutMmk !==
              undefined && (
              <>
                <dt>{t("shopExpenses.cashOutLabel")}</dt>
                <dd>
                  {formatOperationsMmk(
                    t,
                    inspection.selectedPaymentChannels.cash.expensesOutMmk,
                  )}
                </dd>
              </>
            )}
            <dt>{t("operations.reports.cashLoansOut")}</dt>
            <dd>
              {formatOperationsMmk(
                t,
                inspection.selectedPaymentChannels.cash.loanPayoutsOutMmk,
              )}
            </dd>
            <dt>{t("operations.reports.cashSaleRefundsOut")}</dt>
            <dd>
              {formatOperationsMmk(
                t,
                inspection.selectedPaymentChannels.cash.saleRefundsOutMmk,
              )}
            </dd>
            <dt>{t("operations.reports.cashPawnRefundsOut")}</dt>
            <dd>
              {formatOperationsMmk(
                t,
                inspection.selectedPaymentChannels.cash.pawnRefundsOutMmk,
              )}
            </dd>
            <dt>{t("operations.reports.cashManualOut")}</dt>
            <dd>
              {formatOperationsMmk(
                t,
                inspection.selectedPaymentChannels.cash.manualOutMmk,
              )}
            </dd>
            <dt>{t("operations.reports.cashTotalOut")}</dt>
            <dd>
              {formatOperationsMmk(
                t,
                inspection.selectedPaymentChannels.cash.totalOutMmk,
              )}
            </dd>
            <dt>{t("operations.reports.netChannelMovement")}</dt>
            <dd>
              {formatOperationsMmk(
                t,
                inspection.selectedPaymentChannels.cash.netMovementMmk,
              )}
            </dd>
          </dl>
        </div>

        <div className="operations-card" data-payment-channel="mmqr">
          <h3>{t("operations.reports.mmqrChannelTitle")}</h3>
          <dl className="operations-dl">
            <dt>{t("operations.reports.electronicIn")}</dt>
            <dd>
              {formatOperationsMmk(
                t,
                inspection.selectedPaymentChannels.mmqr.inMmk,
              )}
            </dd>
            <dt>{t("operations.reports.electronicOut")}</dt>
            <dd>
              {formatOperationsMmk(
                t,
                inspection.selectedPaymentChannels.mmqr.outMmk,
              )}
            </dd>
            <dt>{t("operations.reports.netChannelMovement")}</dt>
            <dd>
              {formatOperationsMmk(
                t,
                inspection.selectedPaymentChannels.mmqr.netMovementMmk,
              )}
            </dd>
          </dl>
          <p className="operations-subtle">
            {t("operations.reports.electronicRefundRule")}
          </p>
        </div>

        <div className="operations-card" data-payment-channel="bank">
          <h3>{t("operations.reports.bankChannelTitle")}</h3>
          <dl className="operations-dl">
            <dt>{t("operations.reports.electronicIn")}</dt>
            <dd>
              {formatOperationsMmk(
                t,
                inspection.selectedPaymentChannels.bank.inMmk,
              )}
            </dd>
            <dt>{t("operations.reports.electronicOut")}</dt>
            <dd>
              {formatOperationsMmk(
                t,
                inspection.selectedPaymentChannels.bank.outMmk,
              )}
            </dd>
            <dt>{t("operations.reports.netChannelMovement")}</dt>
            <dd>
              {formatOperationsMmk(
                t,
                inspection.selectedPaymentChannels.bank.netMovementMmk,
              )}
            </dd>
          </dl>
          <p className="operations-subtle">
            {t("operations.reports.electronicRefundRule")}
          </p>
        </div>

        <div className="operations-card" data-daily-book-reconciliation>
          <h3>
            {t("operations.reports.dailyBookCardTitle", {
              date: inspection.selectedDailyBook.date,
            })}
          </h3>
          <dl className="operations-dl">
            <dt>{t("operations.reports.openingCash")}</dt>
            <dd>
              {inspection.selectedDailyBook.openingCashMmk === null
                ? t("operations.unknownCash")
                : formatOperationsMmk(
                    t,
                    inspection.selectedDailyBook.openingCashMmk,
                  )}
            </dd>
            <dt>{t("operations.reports.expectedCash")}</dt>
            <dd>
              {inspection.selectedDailyBook.expectedCashMmk === null
                ? t("operations.unknownCash")
                : formatOperationsMmk(
                    t,
                    inspection.selectedDailyBook.expectedCashMmk,
                  )}
            </dd>
            <dt>{t("operations.reports.lastClosingCash")}</dt>
            <dd>
              {inspection.selectedDailyBook.lastClosingActualMmk === null
                ? t("operations.reports.notClosedYet")
                : formatOperationsMmk(
                    t,
                    inspection.selectedDailyBook.lastClosingActualMmk,
                  )}
            </dd>
            <dt>{t("operations.reports.discrepancy")}</dt>
            <dd>
              {inspection.selectedDailyBook.lastDiscrepancyMmk === null
                ? t("operations.notProvided")
                : formatOperationsMmk(
                    t,
                    inspection.selectedDailyBook.lastDiscrepancyMmk,
                  )}
            </dd>
          </dl>
          <div className="operations-badge-row">
            <span
              className={`operations-badge ${
                inspection.selectedDailyBook.lastClosingActualMmk === null
                  ? "operations-badge-warn"
                  : inspection.selectedDailyBook.closeStale
                    ? "operations-badge-alert"
                    : "operations-badge-ok"
              }`}
            >
              {inspection.selectedDailyBook.lastClosingActualMmk === null
                ? t("operations.reports.notClosedYet")
                : inspection.selectedDailyBook.closeStale
                  ? t("operations.reports.closeStale")
                  : t("operations.reports.closeFresh")}
            </span>
            <Link
              className="operations-action-link operations-action-link-secondary"
              to="/daily-books"
            >
              {t("operations.readiness.quickDailyBooks")}
            </Link>
          </div>
        </div>
      </div>
    </section>
  );

  const activitySection = inspection && (
    <section className="operations-section" data-report-activity>
      <h2>
        {t("operations.reports.activityHeading", {
          date: inspection.selectedActivity.date,
        })}
      </h2>
      <p className="operations-subtle">
        {t("operations.reports.activityRule")}
      </p>
      <dl className="operations-dl">
        {inspection.selectedActivity.exchangeOffsetMmk !== undefined && (
          <>
            <dt>{t("exchange.offsetTotal")}</dt>
            <dd>
              {formatOperationsMmk(
                t,
                inspection.selectedActivity.exchangeOffsetMmk,
              )}
            </dd>
          </>
        )}
        {inspection.selectedActivity.buybackPurchasesMmk !== undefined && (
          <>
            <dt>{t("exchange.buybackGross")}</dt>
            <dd>
              {formatOperationsMmk(
                t,
                inspection.selectedActivity.buybackPurchasesMmk,
              )}
            </dd>
          </>
        )}
        {inspection.selectedActivity.expensesMmk !== undefined && (
          <>
            <dt>{t("shopExpenses.totalLabel")}</dt>
            <dd>
              {formatOperationsMmk(t, inspection.selectedActivity.expensesMmk)}
            </dd>
          </>
        )}
        <dt>
          {t("operations.reports.grossSales", {
            count: inspection.selectedActivity.grossSalesCount,
          })}
        </dt>
        <dd>
          {formatOperationsMmk(t, inspection.selectedActivity.grossSalesMmk)}
        </dd>
        <dt>
          {t("operations.reports.saleRefunds", {
            count: inspection.selectedActivity.saleRefundCount,
          })}
        </dt>
        <dd>
          {formatOperationsMmk(
            t,
            inspection.selectedActivity.cashSaleRefundsMmk,
          )}
        </dd>
        <dt>{t("operations.reports.netSales")}</dt>
        <dd>
          {formatOperationsMmk(t, inspection.selectedActivity.netSalesMmk)}
        </dd>
        <dt>
          {t("operations.reports.loansIssued", {
            count: inspection.selectedActivity.pawnLoansIssuedCount,
          })}
        </dt>
        <dd>
          {formatOperationsMmk(t, inspection.selectedActivity.loanPayoutsMmk)}
        </dd>
        <dt>
          {t("operations.reports.principalRepaid", {
            count: inspection.selectedActivity.pawnRepaymentCount,
          })}
        </dt>
        <dd>
          {formatOperationsMmk(
            t,
            inspection.selectedActivity.principalRepaidMmk,
          )}
        </dd>
        <dt>
          {t("operations.reports.principalRefunded", {
            count: inspection.selectedActivity.pawnPaymentRefundCount,
          })}
        </dt>
        <dd>
          {formatOperationsMmk(
            t,
            inspection.selectedActivity.principalRefundedMmk,
          )}
        </dd>
        <dt>{t("operations.reports.interestReceived")}</dt>
        <dd>
          {formatOperationsMmk(
            t,
            inspection.selectedActivity.interestReceivedMmk,
          )}
        </dd>
        <dt>{t("operations.reports.interestRefunded")}</dt>
        <dd>
          {formatOperationsMmk(
            t,
            inspection.selectedActivity.interestRefundedMmk,
          )}
        </dd>
        <dt>{t("operations.reports.netPawnInterest")}</dt>
        <dd>
          {formatOperationsMmk(
            t,
            inspection.selectedActivity.netPawnInterestMmk,
          )}
        </dd>
      </dl>
    </section>
  );

  const portfolioSection = inspection && (
    <section className="operations-section" data-report-portfolio>
      <h2>
        {t("operations.reports.portfolioHeading", {
          date: inspection.pawnPortfolio.asOfDate,
        })}
      </h2>
      <p className="operations-subtle">
        {t("operations.reports.portfolioCounts", {
          open: inspection.pawnPortfolio.openLoanCount,
          active: inspection.pawnPortfolio.activeCount,
          overdue: inspection.pawnPortfolio.overdueCount,
          awaiting: inspection.pawnPortfolio.awaitingReturnCount,
          redeemed: inspection.pawnPortfolio.redeemedCount,
        })}
      </p>
      <p className="operations-value">
        {t("operations.reports.outstandingPrincipal", {
          amount: formatOperationsMmk(
            t,
            inspection.pawnPortfolio.outstandingPrincipalMmk,
          ),
        })}
      </p>

      {inspection.pawnPortfolio.attentionItems.length === 0 ? (
        <p className="operations-subtle" role="status">
          {t("operations.reports.attentionEmpty")}
        </p>
      ) : (
        <ul className="operations-list">
          {inspection.pawnPortfolio.attentionItems.map((item) => (
            <li
              key={item.contractId}
              className="operations-card"
              data-attention-pawn={item.reference}
            >
              <div className="operations-badge-row">
                <strong>
                  {t("operations.reports.attentionReference")}: {item.reference}
                </strong>
                <span
                  className={`operations-badge ${
                    item.status === "overdue"
                      ? "operations-badge-alert"
                      : "operations-badge-warn"
                  }`}
                >
                  {t("operations.reports.attentionStatus")}:{" "}
                  {t(`operations.customers.pawnStatus.${item.status}`)}
                </span>
              </div>
              <dl className="operations-dl">
                <dt>{t("operations.reports.attentionCustomer")}</dt>
                <dd>
                  {item.customerName}
                  {item.customerPhone ? ` (${item.customerPhone})` : ""}
                </dd>
                <dt>{t("operations.reports.attentionCollateral")}</dt>
                <dd>
                  {item.description} — {item.location}
                </dd>
                <dt>
                  {t("operations.customers.dueDateLabel", { date: "" }).trim()}
                </dt>
                <dd>{item.dueDate}</dd>
                <dt>{t("operations.reports.attentionAmounts")}</dt>
                <dd>
                  {formatOperationsMmk(t, item.principalMmk)} /{" "}
                  {formatOperationsMmk(t, item.roundedInterestDueMmk)}
                </dd>
              </dl>
              <div className="operations-link-row">
                <Link
                  className="operations-action-link operations-action-link-secondary"
                  to={`/pawn?reference=${encodeURIComponent(item.reference)}`}
                >
                  {t("operations.customers.openPawnDesk")}
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}
      {inspection.selectedActivity.expensesByCategory &&
        inspection.selectedActivity.expensesByCategory.length > 0 && (
          <div className="operations-card" data-expense-breakdown>
            <h3>{t("shopExpenses.categoryBreakdownTitle")}</h3>
            <dl className="operations-dl">
              {inspection.selectedActivity.expensesByCategory.map((cat) => (
                <div key={cat.categoryCode}>
                  <dt>
                    {language === "my"
                      ? cat.categoryLabelMy
                      : cat.categoryLabelEn}{" "}
                    ({cat.count})
                  </dt>
                  <dd>{formatOperationsMmk(t, cat.totalMmk)}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
      {inspection.pawnPortfolio.hasMoreAttentionItems && (
        <div className="operations-link-row">
          <button
            id="attention-load-more"
            type="button"
            className="operations-button operations-button-secondary"
            disabled={busy || !canAuthorize}
            onClick={() =>
              void load(
                {
                  date: dateInput.trim() || null,
                  customerSearch: "",
                  customerId: null,
                  attentionOffset: inspection.pawnPortfolio.nextAttentionOffset,
                },
                "attention",
              )
            }
          >
            {t("operations.loadMore", {
              remaining:
                inspection.pawnPortfolio.totalAttentionCount -
                inspection.pawnPortfolio.attentionItems.length,
            })}
          </button>
        </div>
      )}
    </section>
  );

  return (
    <PageFrame title={title}>
      <div className="page-container">
        <p className="eyebrow">{t("app.title")}</p>
        <h1>{title}</h1>
        <p className="operations-subtle">
          {mode === "payments"
            ? t("operations.reports.paymentsSubtitle")
            : t("operations.reports.reportsSubtitle")}
        </p>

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
                  void loadReport();
                }}
              >
                <div className="operations-field">
                  <label htmlFor="report-date">
                    {t("operations.reports.dateLabel")}
                  </label>
                  <input
                    id="report-date"
                    value={dateInput}
                    maxLength={10}
                    placeholder="YYYY-MM-DD"
                    disabled={busy}
                    onChange={(event) =>
                      setDateInput(event.currentTarget.value)
                    }
                  />
                </div>

                {inspection &&
                  inspection.selectedDailyBook.availableDates.length > 0 && (
                    <div className="operations-field">
                      <label htmlFor="report-saved-date">
                        {t("operations.reports.savedDatesLabel")}
                      </label>
                      <select
                        id="report-saved-date"
                        value={dateInput}
                        disabled={busy}
                        onChange={(event) =>
                          setDateInput(event.currentTarget.value)
                        }
                      >
                        <option value="">
                          {t("operations.reports.todayOption", {
                            date: inspection.today,
                          })}
                        </option>
                        {inspection.selectedDailyBook.availableDates.map(
                          (recordedDate) => (
                            <option key={recordedDate} value={recordedDate}>
                              {recordedDate}
                            </option>
                          ),
                        )}
                      </select>
                    </div>
                  )}

                <div className="operations-field">
                  {showPassphrase && (
                    <>
                      <label htmlFor="report-passphrase">
                        {t("operations.passphraseLabel")}
                      </label>
                      <input
                        id="report-passphrase"
                        type="password"
                        autoComplete="off"
                        maxLength={1024}
                        value={secret}
                        disabled={busy}
                        onChange={(event) =>
                          setSecret(event.currentTarget.value)
                        }
                      />
                    </>
                  )}
                </div>
                <div className="operations-link-row">
                  <button
                    id="report-load"
                    type="submit"
                    className="operations-button"
                    disabled={busy || !canAuthorize}
                  >
                    {t("operations.reports.loadButton")}
                  </button>
                  {(inspection || busy) && (
                    <button
                      id="report-lock"
                      type="button"
                      className="operations-button operations-button-secondary"
                      onClick={lock}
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

            {mode === "payments" ? (
              <>
                {channelsSection}
                {activitySection}
                {ownershipSection}
                {portfolioSection}
              </>
            ) : (
              <>
                {ownershipSection}
                {channelsSection}
                {activitySection}
                {portfolioSection}
              </>
            )}
          </>
        )}
      </div>
    </PageFrame>
  );
}
