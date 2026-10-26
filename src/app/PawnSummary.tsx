import { useTranslation } from "react-i18next";
import type { PawnDetail, PawnPaymentReversal } from "../services/pawnDesk";
import { pawnDisplayMoney } from "../core/pawn/ticket";
import { formatSaleVoucherTime } from "../core/gold/saleVoucher";

/** Presentation of saved evidence only; never derives a balance from a refund. */
export function PawnSummary({ detail }: { readonly detail: PawnDetail }) {
  const { t, i18n } = useTranslation();
  const language = i18n.resolvedLanguage === "my" ? "my" : "en";
  const reversal = detail.paymentReversals?.reduce<
    PawnPaymentReversal | undefined
  >(
    (latest, next) =>
      !latest || BigInt(next.revision) > BigInt(latest.revision)
        ? next
        : latest,
    undefined,
  );
  const payment = reversal
    ? detail.events.find(
        (event) =>
          event.id === reversal.paymentEventId &&
          (event.command.operation === "payment" ||
            event.command.operation === "redeem"),
      )
    : undefined;
  function historyLink(id: string, label: string) {
    return (
      <a
        href={`#${id}`}
        onClick={(event) => {
          event.preventDefault();
          document.getElementById(id)?.focus();
        }}
      >
        {label}
      </a>
    );
  }
  return (
    <section className="pawn-summary" aria-labelledby="pawn-summary-title">
      <h3 id="pawn-summary-title">{t("pawnDesk.summaryTitle")}</h3>
      <dl className="pawn-summary-current">
        <div>
          <dt>{t("pawnDesk.currentPrincipal")}</dt>
          <dd data-summary-current>
            {pawnDisplayMoney(detail.state.principal)}
          </dd>
        </div>
      </dl>
      {reversal && (
        <section aria-labelledby="pawn-summary-reversal-title">
          <h4 id="pawn-summary-reversal-title">
            {t("pawnDesk.latestReversedPayment")}
          </h4>

          <dl className="pawn-summary-amounts">
            <div>
              <dt>{t("pawnDesk.reversedPaymentPrincipal")}</dt>
              <dd data-summary-historical>
                {payment
                  ? pawnDisplayMoney(payment.principalAfter)
                  : t("pawnDesk.unknown")}
              </dd>
            </div>
            <div>
              <dt>{t("pawnDesk.refundCash")}</dt>
              <dd data-summary-refund>{pawnDisplayMoney(reversal.refund)}</dd>
            </div>
          </dl>
          <p className="pawn-summary-links">
            {payment ? (
              historyLink(
                `pawn-event-${payment.id}`,
                `${t("pawnDesk.originalPayment")}: ${payment.id} — ${formatSaleVoucherTime(payment.atUtc, language)}`,
              )
            ) : (
              <span>
                {t("pawnDesk.originalPayment")}: {reversal.paymentEventId} —{" "}
                {t("pawnDesk.unknown")}
              </span>
            )}
            {historyLink(
              `pawn-reversal-${reversal.id}`,
              `${t("pawnDesk.reversedBy")}: ${reversal.id}`,
            )}
          </p>
        </section>
      )}
    </section>
  );
}
