import { useOwnerCredential, useOwnerAttempt } from "./OwnerSession";
import { useLiveOperationalMode } from "./useLiveOperationalMode";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { PageFrame } from "./PageFrame";
import { formatExactPreviewValue } from "./jewelryPreviewModel";
import { useRateBoard } from "./useRateBoard";
import type {
  GoldRateApi,
  RateBoard,
  RateEntry,
  RateHistoryEntry,
  RateWriteRequest,
} from "../services/goldRateManagement";

function RateCard({
  entry,
  board,
  api,
  refresh,
}: {
  entry: RateEntry;
  board: RateBoard;
  api: GoldRateApi;
  refresh: () => Promise<RateBoard | undefined>;
}) {
  const { t } = useTranslation();
  const [amount, setAmount] = useState("");
  const {
    secret: passphrase,
    setSecret: setPassphrase,
    canAuthorize,
    showPassphrase,
  } = useOwnerCredential();
  const [reviewed, setReviewed] = useState("");
  const [pending, setPending] = useState<{
    readonly request: RateWriteRequest;
    readonly uncertain: boolean;
  }>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [history, setHistory] = useState<readonly RateHistoryEntry[]>();
  const slot = { purityGradeId: entry.purityGradeId, purpose: entry.purpose };
  const key = `${entry.purityGradeId}-${entry.purpose}`;
  const reviewKey = JSON.stringify([board.rateDate, entry.current, amount]);
  const confirmed = reviewed === reviewKey;
  const editsDisabled = busy || !!pending;
  const ownerAttempt = useOwnerAttempt(() => {
    setBusy(false);
    setReviewed("");
    if (pending) setPending({ ...pending, uncertain: true });
  });

  async function submit(operation: RateWriteRequest["operation"]) {
    const sessionValid = ownerAttempt();

    if (busy || (!pending && !confirmed)) return;
    const request = pending?.request ?? {
      ...slot,
      operation,
      retryId: crypto.randomUUID(),
      expectedCurrent: entry.current,
      confirm: true as const,
      confirmDate: board.rateDate,
      ...(operation === "publish_shop_rate" ? { amountText: amount } : {}),
    };
    setPending({ request, uncertain: pending?.uncertain ?? false });
    setBusy(true);
    setMessage("");
    const secret = passphrase;
    setPassphrase("");
    try {
      const result = await api.write(request, secret);
      if (!sessionValid()) return;

      if (result.ok) {
        setPending(undefined);
        setReviewed("");
        setMessage(result.value.replayed ? "recovered" : "saved");
        setHistory(undefined);
        await refresh();
        if (!sessionValid()) return;
      } else {
        setMessage(result.error);
        // A denied retry describes this attempt, not the original operation.
        if (pending?.uncertain || result.error === "rate_storage_unavailable")
          setPending({ request, uncertain: true });
        else setPending(undefined);
        await refresh();
        if (!sessionValid()) return;
      }
    } catch {
      if (!sessionValid()) return;

      setPending({ request, uncertain: true });
      setMessage("rate_storage_unavailable");
    } finally {
      if (sessionValid()) {
        setBusy(false);
      }
    }
  }
  async function loadHistory() {
    const sessionValid = ownerAttempt();

    try {
      const r = await api.history(slot);
      if (!sessionValid()) return;

      if (r.ok) setHistory(r.value);
      else setMessage(r.error);
    } catch {
      if (!sessionValid()) return;

      setMessage("rate_storage_unavailable");
    }
  }
  return (
    <section
      className="rate-card"
      aria-labelledby={`${key}-title`}
      data-rate-slot={key}
    >
      <h2 id={`${key}-title`}>
        {t(`rates.${entry.purityGradeId}`)} · {t(`rates.${entry.purpose}`)}
      </h2>
      <p className="rate-current">
        {entry.current
          ? t("rates.currentAmount", {
              amount: formatExactPreviewValue(
                entry.current.quote.mmkPerKyattha,
              ),
            })
          : t("rates.missing")}
      </p>
      <p className={entry.valid ? "rate-valid" : "preview-field-error"}>
        {t(entry.valid ? "rates.valid" : "rates.notCurrent")}
      </p>
      {entry.confirmation && (
        <p className="rate-metadata">
          {t("rates.confirmedOn", { date: entry.confirmation.rateDate })}
        </p>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit("publish_shop_rate");
        }}
        autoComplete="off"
      >
        <div className="preview-field">
          <label htmlFor={`${key}-amount`}>{t("rates.proposal")}</label>
          <input
            id={`${key}-amount`}
            value={amount}
            onChange={(e) => setAmount(e.currentTarget.value)}
            type="text"
            inputMode="decimal"
            disabled={editsDisabled}
            maxLength={4096}
          />
        </div>
        {(showPassphrase ||
          !!amount ||
          pending?.request.operation === "publish_shop_rate") && (
          <>
            <div className="preview-field">
              <label htmlFor={`${key}-passphrase`}>
                {t("rates.passphrase")}
              </label>
              <input
                id={`${key}-passphrase`}
                type="password"
                autoComplete="off"
                value={passphrase}
                onChange={(e) => setPassphrase(e.currentTarget.value)}
                disabled={busy}
                maxLength={1024}
              />
            </div>
          </>
        )}
        <label className="rate-confirm">
          <input
            type="checkbox"
            checked={!!pending || confirmed}
            disabled={editsDisabled}
            onChange={(e) =>
              setReviewed(e.currentTarget.checked ? reviewKey : "")
            }
          />
          <span>
            {t("rates.confirmIntent", {
              date: pending?.request.confirmDate ?? board.rateDate,
            })}
          </span>
        </label>
        <p className="preview-field-hint">{t("rates.reviewHint")}</p>
        {pending ? (
          <>
            {pending.uncertain && <p role="status">{t("rates.uncertain")}</p>}
            <button
              type="button"
              disabled={
                busy ||
                (pending.request.operation === "publish_shop_rate"
                  ? !passphrase
                  : !canAuthorize)
              }
              onClick={() => void submit(pending.request.operation)}
            >
              {t("rates.retry")}
            </button>
          </>
        ) : (
          <div className="rate-actions">
            <button
              type="submit"
              disabled={
                busy ||
                !confirmed ||
                !passphrase ||
                !amount ||
                !board.enrolled ||
                board.clockBlocked
              }
            >
              {t("rates.publish")}
            </button>
            <button
              type="button"
              disabled={
                busy ||
                !confirmed ||
                !canAuthorize ||
                !entry.current ||
                !board.enrolled ||
                board.clockBlocked
              }
              onClick={() => void submit("reconfirm_shop_rate")}
            >
              {t("rates.reconfirm")}
            </button>
          </div>
        )}
      </form>
      {message && <p role="status">{t(`rates.messages.${message}`)}</p>}
      <button type="button" onClick={() => void loadHistory()}>
        {t("rates.history")}
      </button>
      {history && (
        <ol className="rate-history">
          {history.map((item) => (
            <li key={item.publication.id}>
              <strong>
                {formatExactPreviewValue(item.publication.quote.mmkPerKyattha)}
              </strong>
              <br />
              {t("rates.publishedAt", { at: item.publication.publishedAtUtc })}
              <ul>
                {item.confirmations.map((c, i) => (
                  <li key={i}>
                    {c.rateDate} · {c.confirmedAtUtc}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
export function GoldRatesPage() {
  const { t } = useTranslation();
  const live = useLiveOperationalMode();
  const { api, board, error, refresh } = useRateBoard();
  return (
    <PageFrame title={t("rates.title")}>
      <div className="page-container rate-page">
        <h1>{t("rates.title")}</h1>
        <p>{t("rates.intro")}</p>
        {!live && (
          <p className="preview-limitation">{t("rates.limitations")}</p>
        )}
        {!api ? (
          <p role="status">{t("rates.desktopOnly")}</p>
        ) : error && !board ? (
          <p role="alert">{t(`rates.messages.${error}`)}</p>
        ) : !board ? (
          <p aria-busy="true">{t("rates.loading")}</p>
        ) : (
          <>
            {error && <p role="alert">{t(`rates.messages.${error}`)}</p>}
            <p>{t("rates.today", { date: board.rateDate })}</p>
            {!board.enrolled && <p role="alert">{t("rates.setupRequired")}</p>}
            {board.clockBlocked && (
              <p role="alert">{t("rates.messages.rate_clock_blocked")}</p>
            )}
            <div className="rate-grid">
              {board.rates.map((entry) => (
                <RateCard
                  key={`${entry.purityGradeId}-${entry.purpose}`}
                  entry={error ? { ...entry, valid: false } : entry}
                  board={error ? { ...board, clockBlocked: true } : board}
                  api={api}
                  refresh={refresh}
                />
              ))}
            </div>
          </>
        )}
      </div>
    </PageFrame>
  );
}
