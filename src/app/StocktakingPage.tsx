import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { PageFrame } from "./PageFrame";
import { useOwnerAttempt, useOwnerView } from "./OwnerSession";
import { useLiveOperationalMode } from "./useLiveOperationalMode";
import {
  captureCountCommand,
  countReport,
  type CountCommand,
  type StockCount,
} from "../core/stocktaking";
import { stocktakingRows } from "../core/stocktakingReport";
import type { StocktakingApi } from "../services/stocktaking";
import { formatExactPreviewValue } from "./jewelryPreviewModel";
import { playScannerTone } from "./scannerFeedback";
const pendingKey = "pos-stocktaking-request-v1";
function restoredRequest(): CountCommand | null {
  const text = localStorage.getItem(pendingKey);
  return text === null ? null : captureCountCommand(JSON.parse(text));
}
type History =
  Awaited<ReturnType<StocktakingApi["list"]>> extends {
    ok: true;
    value: infer T;
  }
    ? T
    : readonly { id: string; startedAtUtc: string; finalized: boolean }[];
export function StocktakingPage() {
  const { t, i18n } = useTranslation(),
    live = useLiveOperationalMode(),
    api = window.stocktaking,
    { allowed, generation } = useOwnerView();
  const [history, setHistory] = useState<History>([]),
    [count, setCount] = useState<StockCount>(),
    [code, setCode] = useState(""),
    [reviewed, setReviewed] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(false),
    [limit, setLimit] = useState(false),
    [pending, setPending] = useState<CountCommand | null>(null),
    [canResume, setCanResume] = useState(false),
    [pendingReviewed, setPendingReviewed] = useState(false),
    [storageBlocked, setStorageBlocked] = useState(false),
    [visible, setVisible] = useState(50),
    [historyVisible, setHistoryVisible] = useState(50),
    [scanFlash, setScanFlash] = useState<"ok" | "duplicate" | "error" | null>(
      null,
    );
  const inFlight = useRef(false),
    input = useRef<HTMLInputElement>(null),
    scanQueue = useRef<string[]>([]);
  const begin = useOwnerAttempt(() => {
    inFlight.current = false;
    scanQueue.current = [];
    setCount(undefined);
    setHistory([]);
    setReviewed(false);
    setBusy(false);
    setCanResume(false);
    setPendingReviewed(false);
  });
  useEffect(() => {
    try {
      setPending(restoredRequest());
    } catch {
      setStorageBlocked(true);
    }
  }, []);
  useEffect(() => {
    if (!api || !allowed) return;
    let live = true;
    void api.list().then(
      (r) => {
        if (live) {
          if (r.ok) setHistory(r.value);
          else setError(true);
        }
      },
      () => {
        if (live) setError(true);
      },
    );
    return () => {
      live = false;
    };
  }, [api, allowed, generation]);
  async function open(id: string) {
    if (!api || inFlight.current || pending) return;
    const current = begin();
    inFlight.current = true;
    setBusy(true);
    setError(false);
    setLimit(false);
    setReviewed(false);
    setCount(undefined);
    setVisible(50);
    try {
      const r = await api.detail(id);
      if (current()) {
        if (r.ok) setCount(r.value);
        else setError(true);
      }
    } catch {
      if (current()) setError(true);
    } finally {
      if (current()) {
        inFlight.current = false;
        setBusy(false);
      }
    }
  }
  async function recover() {
    if (!api || !pending || inFlight.current) return;
    const current = begin();
    inFlight.current = true;
    setBusy(true);
    setError(false);
    setLimit(false);
    setPendingReviewed(false);
    try {
      const r = await api.recover(pending);
      if (!current()) return;
      if (!r.ok) {
        setError(true);
        return;
      }
      if (r.value.status === "committed") {
        localStorage.removeItem(pendingKey);
        setPending(null);
        setCanResume(false);
        const d = await api.detail(r.value.outcome.countId);
        if (current() && d.ok) setCount(d.value);
      } else {
        setCount(r.value.count ?? undefined);
        setCode(pending.operation === "scan" ? pending.code : "");
        if (pending.operation === "finalize" && r.value.count?.stale) {
          localStorage.removeItem(pendingKey);
          setPending(null);
          setCanResume(false);
        } else setCanResume(true);
      }
    } catch {
      if (current()) setError(true);
    } finally {
      if (current()) {
        inFlight.current = false;
        setBusy(false);
      }
    }
  }
  async function write(command: CountCommand) {
    if (!api || !allowed || inFlight.current || storageBlocked) return;
    const current = begin();
    inFlight.current = true;
    setBusy(true);
    setError(false);
    setLimit(false);
    setReviewed(false);
    try {
      captureCountCommand(command);
      localStorage.setItem(pendingKey, JSON.stringify(command));
      setPending(command);
      setCanResume(false);
      setPendingReviewed(false);
      const r = await api.write(command);
      if (!current()) return;
      if (!r.ok) {
        if (
          r.error === "stocktaking_stale" ||
          r.error === "stocktaking_limit"
        ) {
          localStorage.removeItem(pendingKey);
          setPending(null);
          if (count && r.error === "stocktaking_stale")
            setCount({ ...count, stale: true });
        }
        setLimit(r.error === "stocktaking_limit");
        setError(true);
        return;
      }
      localStorage.removeItem(pendingKey);
      setPending(null);
      setCode("");
      const detail = await api.detail(r.value.countId);
      if (!current()) return;
      if (detail.ok) {
        setCount(detail.value);
        if (command.operation === "scan") {
          const latestObs = detail.value.observations.at(-1);
          const tone =
            latestObs?.kind === "found"
              ? "ok"
              : latestObs?.kind === "duplicate"
                ? "duplicate"
                : "error";
          playScannerTone(tone);
          setScanFlash(tone);
          window.setTimeout(() => setScanFlash(null), 550);
        }
      } else {
        setError(true);
      }
      const list = await api.list();
      if (current() && list.ok) setHistory(list.value);
      if (current()) input.current?.focus();
    } catch {
      if (current()) {
        setError(true);
        playScannerTone("error");
      }
    } finally {
      if (current()) {
        inFlight.current = false;
        setBusy(false);
        if (
          command.operation === "scan" &&
          scanQueue.current.length > 0 &&
          localStorage.getItem(pendingKey) === null
        ) {
          const nextCode = scanQueue.current.shift()!;
          void write({
            operation: "scan",
            retryId: crypto.randomUUID(),
            countId: command.countId,
            code: nextCode,
          });
        }
      }
    }
  }
  async function print() {
    if (!api || !count || inFlight.current) return;
    const current = begin();
    inFlight.current = true;
    setBusy(true);
    try {
      const r = await api.print(
        count.id,
        i18n.resolvedLanguage === "my" ? "my" : "en",
      );
      if (current() && (!r.ok || !r.value)) setError(true);
    } catch {
      if (current()) setError(true);
    } finally {
      if (current()) {
        inFlight.current = false;
        setBusy(false);
      }
    }
  }
  if (!allowed) return null;
  const report = count ? countReport(count) : null,
    locked = busy || pending !== null || storageBlocked;
  return (
    <PageFrame title={t("stocktaking.title")}>
      <div className="page-container inventory-page stocktaking-page">
        <h1>{t("stocktaking.title")}</h1>
        <p>{t(live ? "stocktaking.boundaryLive" : "stocktaking.boundary")}</p>
        {!api ? (
          <p>{t("stocktaking.desktop")}</p>
        ) : (
          <>
            {(error || storageBlocked) && (
              <p role="alert">
                {t(limit ? "stocktaking.limit" : "stocktaking.error")}
              </p>
            )}
            {pending && (
              <section role="status">
                <p>{t("stocktaking.pending")}</p>
                <button
                  id="stocktaking-retry"
                  disabled={
                    busy ||
                    (canResume &&
                      pending.operation === "finalize" &&
                      !pendingReviewed)
                  }
                  onClick={() => void (canResume ? write(pending) : recover())}
                >
                  {t(canResume ? "stocktaking.resume" : "stocktaking.retry")}
                </button>
                {canResume && pending.operation === "finalize" && (
                  <label>
                    <input
                      id="stocktaking-recovery-reviewed"
                      type="checkbox"
                      checked={pendingReviewed}
                      onChange={(e) => setPendingReviewed(e.target.checked)}
                    />
                    {t("stocktaking.review")}
                  </label>
                )}
              </section>
            )}
            <button
              id="stocktaking-start"
              disabled={locked}
              onClick={() =>
                void write({ operation: "start", retryId: crypto.randomUUID() })
              }
            >
              {t("stocktaking.start")}
            </button>
            {count && report && (
              <section aria-label={count.id}>
                <h2>{count.id}</h2>
                <p role="status">
                  {t(
                    count.finalizedAtUtc
                      ? "stocktaking.finalized"
                      : count.stale
                        ? "stocktaking.stale"
                        : "stocktaking.open",
                  )}
                </p>
                <dl>
                  <dt>{t("stocktaking.expected")}</dt>
                  <dd>{report.expectedTotals.pieces}</dd>
                  <dt>{t("stocktaking.found")}</dt>
                  <dd>{report.foundTotals.pieces}</dd>
                  <dt>{t("stocktaking.missing")}</dt>
                  <dd>{report.missingTotals.pieces}</dd>
                  <dt>{t("stocktaking.knownNet")}</dt>
                  <dd>
                    {formatExactPreviewValue(report.expectedTotals.knownGrams)}
                  </dd>
                  <dt>{t("stocktaking.unknownNet")}</dt>
                  <dd>{report.expectedTotals.unknown}</dd>
                </dl>
                {!count.finalizedAtUtc && (
                  <>
                    <form
                      data-scan-flash={scanFlash ?? undefined}
                      onSubmit={(e) => {
                        e.preventDefault();
                        const trimmed = code.trim();
                        if (!trimmed || storageBlocked) return;
                        if (inFlight.current) {
                          if (scanQueue.current.length < 20) {
                            scanQueue.current.push(trimmed);
                            setCode("");
                          }
                          return;
                        }
                        if (!locked)
                          void write({
                            operation: "scan",
                            retryId: crypto.randomUUID(),
                            countId: count.id,
                            code,
                          });
                      }}
                    >
                      <label htmlFor="stocktaking-code">
                        {t("stocktaking.code")}
                      </label>
                      <input
                        ref={input}
                        id="stocktaking-code"
                        value={code}
                        maxLength={160}
                        disabled={
                          storageBlocked ||
                          (pending !== null && !inFlight.current)
                        }
                        onChange={(e) => {
                          setCode(e.target.value);
                          setReviewed(false);
                        }}
                      />
                      <button disabled={locked || !code.trim()}>
                        {t("stocktaking.scan")}
                      </button>
                    </form>
                    <label>
                      <input
                        id="stocktaking-reviewed"
                        type="checkbox"
                        checked={reviewed}
                        disabled={locked || count.stale}
                        onChange={(e) => setReviewed(e.target.checked)}
                      />
                      {t("stocktaking.review")}
                    </label>
                    <button
                      id="stocktaking-finalize"
                      disabled={locked || !reviewed || count.stale}
                      onClick={() =>
                        void write({
                          operation: "finalize",
                          retryId: crypto.randomUUID(),
                          countId: count.id,
                          reviewed: true,
                        })
                      }
                    >
                      {t("stocktaking.finalize")}
                    </button>
                  </>
                )}
                <button
                  id="stocktaking-print"
                  disabled={locked}
                  onClick={() => void print()}
                >
                  {t("stocktaking.print")}
                </button>
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        {["code", "item", "purity", "netGrams", "result"].map(
                          (k) => (
                            <th key={k}>{t(`stocktaking.${k}`)}</th>
                          ),
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {stocktakingRows(
                        count,
                        i18n.resolvedLanguage === "my" ? "my" : "en",
                      )
                        .slice(0, visible)
                        .map((row, index) => (
                          <tr key={index}>
                            {row.map((v, j) => (
                              <td key={j}>{v}</td>
                            ))}
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
                {visible <
                  count.expected.length + count.observations.length && (
                  <button onClick={() => setVisible((v) => v + 50)}>
                    {t("stocktaking.more")}
                  </button>
                )}
              </section>
            )}
            <h2>{t("stocktaking.history")}</h2>
            <ul>
              {history.slice(0, historyVisible).map((h) => (
                <li key={h.id}>
                  <button disabled={locked} onClick={() => void open(h.id)}>
                    {h.id} — {h.startedAtUtc} —{" "}
                    {t(
                      h.finalized
                        ? "stocktaking.finalized"
                        : "stocktaking.open",
                    )}
                  </button>
                </li>
              ))}
            </ul>
            {historyVisible < history.length && (
              <button onClick={() => setHistoryVisible((n) => n + 50)}>
                {t("stocktaking.more")}
              </button>
            )}
          </>
        )}
      </div>
    </PageFrame>
  );
}
