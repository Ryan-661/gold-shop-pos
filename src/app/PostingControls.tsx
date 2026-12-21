import { useOwnerCredential, useOwnerAttempt } from "./OwnerSession";
import { notifyPostingChanged } from "./useLiveOperationalMode";
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type {
  PostingCommand,
  PostingReadiness,
  PostingRecovery,
  PostingReview,
  PostingStatus,
} from "../services/operationalPosting";

export const postingPendingKey = "gold-shop-posting-pending-v1";
const readinessKeys = [
  "technical",
  "recovery",
  "human",
  "opening",
  "singleWriter",
] as const;
const emptyReadiness: PostingReadiness = {
  technical: "",
  recovery: "",
  human: "",
  opening: "",
  singleWriter: "",
};
function CapturedActivationReview({ review }: { review: PostingReview }) {
  const { t } = useTranslation();
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    heading.current?.focus();
  }, [review]);
  const fields: readonly (readonly [string, string])[] = [
    ["profile", review.instanceId],
    ["revision", review.revision],
    ["pendingDigest", review.expectedDigest],
    ["pendingSource", review.sourceCommit],
    ...readinessKeys.map(
      (key) => [`readiness.${key}`, review.readiness[key]] as const,
    ),
    ["contextDigest", review.contextDigest],
    ["reviewDigest", review.digest],
  ];
  return (
    <section
      className="sale-voucher"
      aria-labelledby="posting-pending-review-title"
    >
      <h3 id="posting-pending-review-title" ref={heading} tabIndex={-1}>
        {t("posting.pendingReview")}
      </h3>
      <p>{t("posting.pendingReviewHint")}</p>
      <dl>
        {fields.map(([key, value]) => (
          <Fragment key={key}>
            <dt>{t(`posting.${key}`)}</dt>
            <dd>{value}</dd>
          </Fragment>
        ))}
      </dl>
    </section>
  );
}
export function PostingControls() {
  const { t } = useTranslation(),
    api = window.operationalPosting;
  const [status, setStatus] = useState<PostingStatus>(),
    { secret, setSecret, canAuthorize, generation } = useOwnerCredential(),
    [digest, setDigest] = useState("");
  const [reason, setReason] = useState(""),
    [readiness, setReadiness] = useState(emptyReadiness),
    [review, setReview] = useState<PostingReview>();
  const [action, setAction] = useState<PostingCommand["action"]>("designate"),
    [confirmed, setConfirmed] = useState(false),
    [liveNote, setLiveNote] = useState(""),
    [liveConfirmed, setLiveConfirmed] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null),
    [recovery, setRecovery] = useState<PostingRecovery>();
  const [storageBlocked, setStorageBlocked] = useState(false),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  const running = useRef(false),
    resultRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!api) return;
    let live = true;
    try {
      const id = localStorage.getItem(postingPendingKey);
      if (id !== null && !/^[a-f0-9-]{36}$/.test(id))
        throw new Error("pending_invalid");
      setPendingId(id);
    } catch {
      setStorageBlocked(true);
    }
    void api
      .status()
      .then((r) => {
        if (!live) return;
        if (r.ok) {
          setStatus(r.value);
          setAction(
            r.value.state === "active"
              ? "deactivate"
              : r.value.purpose === "operational"
                ? "activate"
                : "designate",
          );
          setPendingId((id) => id ?? r.value.pendingIds[0] ?? null);
        } else setMessage(r.error);
      })
      .catch(() => {
        if (live) setMessage("posting_storage");
      });
    return () => {
      live = false;
    };
  }, [api, generation]);
  const ownerAttempt = useOwnerAttempt(() => {
    running.current = false;
    setBusy(false);
    setConfirmed(false);
    setLiveConfirmed(false);
  });
  if (!api) return null;
  function savePointer(id: string) {
    localStorage.setItem(postingPendingKey, id);
    if (localStorage.getItem(postingPendingKey) !== id)
      throw new Error("pending_unavailable");
    setPendingId(id);
  }
  function accept(r: PostingRecovery) {
    setRecovery(r);
    setStatus(r.current);
    setReview(undefined);
    setConfirmed(false);
    if (r.outcome !== "prepared") {
      localStorage.removeItem(postingPendingKey);
      if (localStorage.getItem(postingPendingKey) !== null)
        throw new Error("pending_unavailable");
      setPendingId(r.current.pendingIds[0] ?? null);
      setAction(
        r.current.state === "active"
          ? "deactivate"
          : r.current.purpose === "operational"
            ? "activate"
            : "designate",
      );
      notifyPostingChanged();
    }
  }

  async function run(work: (credential: string) => Promise<void>) {
    const sessionValid = ownerAttempt();

    if (running.current || !canAuthorize) return;
    running.current = true;
    setBusy(true);
    setMessage("");
    const credential = secret;
    setSecret("");
    try {
      await work(credential);
      if (!sessionValid()) return;
    } catch {
      if (!sessionValid()) return;

      setMessage("posting_storage");
    } finally {
      if (sessionValid()) {
        running.current = false;
        setBusy(false);
        resultRef.current?.focus();
      }
    }
  }
  const hasSimpleLive = Boolean(api.activateLive && api.deactivateLive);
  const canSimpleActivate =
    hasSimpleLive &&
    !!status &&
    !storageBlocked &&
    !pendingId &&
    status.purpose !== "synthetic" &&
    status.blocked !== "namespace" &&
    status.blocked !== "continuity" &&
    (status.state !== "active" || Boolean(status.updatePending));
  const canSimpleDeactivate =
    hasSimpleLive &&
    !!status &&
    !storageBlocked &&
    !pendingId &&
    status.purpose !== "synthetic" &&
    status.blocked !== "namespace" &&
    status.state === "active";
  const canPrepare =
    !!status &&
    !storageBlocked &&
    !pendingId &&
    status.purpose !== "synthetic" &&
    status.blocked !== "namespace" &&
    !!reason.trim() &&
    confirmed &&
    (action !== "activate" || !!review);
  const capturedReviewMissing =
    recovery?.command?.action === "activate" && !recovery.command.review;
  return (
    <section
      className="sale-voucher posting-controls"
      aria-labelledby="posting-title"
    >
      <h2 id="posting-title">{t("posting.title")}</h2>
      <p>{t("posting.scope")}</p>
      {status && (
        <dl>
          <dt>{t("posting.profile")}</dt>
          <dd>{status.instanceId}</dd>
          {status.branchId && (
            <>
              <dt>{t("posting.branch")}</dt>
              <dd>{status.branchId}</dd>
            </>
          )}
          <dt>{t("posting.purpose")}</dt>
          <dd>{t(`posting.${status.purpose}`)}</dd>
          <dt>{t("posting.saved")}</dt>
          <dd>{t(`posting.${status.state}`)}</dd>
          <dt>{t("posting.effective")}</dt>
          <dd>
            {t(
              status.effective && !pendingId && !storageBlocked
                ? "posting.active"
                : "posting.disabled",
            )}
          </dd>
          {status.blocked && (
            <>
              <dt>{t("posting.blocked")}</dt>
              <dd>{t(`posting.block.${status.blocked}`)}</dd>
            </>
          )}
          {status.workstationId && (
            <>
              <dt>{t("posting.workstation")}</dt>
              <dd>{status.workstationId}</dd>
            </>
          )}
        </dl>
      )}
      {status && (status.expectedDigest || status.sourceCommit) && (
        <section aria-labelledby="posting-accepted-title">
          <h3 id="posting-accepted-title">{t("posting.previousCandidate")}</h3>
          <dl>
            {status.expectedDigest && (
              <>
                <dt>{t("posting.acceptedDigest")}</dt>
                <dd className="posting-digest">{status.expectedDigest}</dd>
              </>
            )}
            {status.sourceCommit && (
              <>
                <dt>{t("posting.source")}</dt>
                <dd className="posting-digest">{status.sourceCommit}</dd>
              </>
            )}
          </dl>
        </section>
      )}
      <label>
        {t("posting.passphrase")}
        <input
          id="posting-passphrase"
          type="password"
          autoComplete="off"
          value={secret}
          disabled={busy}
          onChange={(e) => setSecret(e.target.value)}
        />
      </label>
      {!pendingId && hasSimpleLive && status && (
        <section
          className="posting-live-card"
          aria-labelledby="posting-live-title"
        >
          <h3 id="posting-live-title">{t("posting.liveModeTitle")}</h3>
          <p>{t("posting.liveModeHint")}</p>
          {status.updatePending && (
            <p role="status">{t("posting.updateBanner")}</p>
          )}
          {(canSimpleActivate || canSimpleDeactivate) && (
            <>
              <label>
                {t("posting.liveNote")}
                <input
                  id="posting-live-reason"
                  value={liveNote}
                  maxLength={300}
                  disabled={busy}
                  placeholder={t("posting.liveNotePlaceholder")}
                  onChange={(e) => setLiveNote(e.target.value)}
                />
              </label>
              <label className="inventory-check">
                <input
                  id="posting-live-confirm"
                  type="checkbox"
                  checked={liveConfirmed}
                  disabled={busy}
                  onChange={(e) => setLiveConfirmed(e.target.checked)}
                />
                {t("posting.liveConfirm")}
              </label>
              <div>
                {canSimpleActivate && (
                  <button
                    id="posting-live-activate"
                    type="button"
                    disabled={busy || !secret || !liveConfirmed}
                    onClick={() =>
                      void run(async (credential) => {
                        const sessionValid = ownerAttempt();
                        const result = await api.activateLive!(
                          liveNote,
                          credential,
                        );
                        if (!sessionValid()) return;
                        if (result.ok) {
                          setStatus(result.value);
                          setLiveConfirmed(false);
                          setLiveNote("");
                          setAction("deactivate");
                          setMessage("live_activated");
                          notifyPostingChanged();
                        } else setMessage(result.error);
                      })
                    }
                  >
                    {t(
                      status.updatePending
                        ? "posting.liveUpdateActivate"
                        : "posting.liveActivate",
                    )}
                  </button>
                )}
                {canSimpleDeactivate && (
                  <button
                    id="posting-live-deactivate"
                    type="button"
                    disabled={busy || !secret || !liveConfirmed}
                    onClick={() =>
                      void run(async (credential) => {
                        const sessionValid = ownerAttempt();
                        const result = await api.deactivateLive!(
                          liveNote,
                          credential,
                        );
                        if (!sessionValid()) return;
                        if (result.ok) {
                          setStatus(result.value);
                          setLiveConfirmed(false);
                          setLiveNote("");
                          setAction("activate");
                          setMessage("live_deactivated");
                          notifyPostingChanged();
                        } else setMessage(result.error);
                      })
                    }
                  >
                    {t("posting.liveDeactivate")}
                  </button>
                )}
              </div>
            </>
          )}
        </section>
      )}
      {!pendingId && (
        <details id="posting-advanced" open={!hasSimpleLive}>
          <summary>{t("posting.advancedToggle")}</summary>
          <label>
            {t("posting.action")}
            <select
              id="posting-action"
              value={action}
              disabled={busy}
              onChange={(e) => {
                setAction(e.target.value as PostingCommand["action"]);
                setReview(undefined);
                setConfirmed(false);
              }}
            >
              {(["designate", "activate", "deactivate"] as const).map((a) => (
                <option key={a} value={a}>
                  {t(`posting.${a}`)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("posting.reason")}
            <input
              id="posting-reason"
              value={reason}
              maxLength={300}
              disabled={busy}
              onChange={(e) => {
                setReason(e.target.value);
                setConfirmed(false);
              }}
            />
          </label>
          {action === "activate" && (
            <>
              <p>{t("posting.independentDigest")}</p>
              <label>
                {t("posting.expectedDigest")}
                <input
                  id="posting-digest"
                  value={digest}
                  maxLength={64}
                  autoComplete="off"
                  disabled={busy}
                  onChange={(e) => {
                    setDigest(e.target.value);
                    setReview(undefined);
                    setConfirmed(false);
                  }}
                />
              </label>
              {readinessKeys.map((key) => (
                <label key={key}>
                  {t(`posting.readiness.${key}`)}
                  <input
                    id={`posting-${key}`}
                    value={readiness[key]}
                    maxLength={300}
                    disabled={busy}
                    onChange={(e) => {
                      setReadiness({ ...readiness, [key]: e.target.value });
                      setReview(undefined);
                      setConfirmed(false);
                    }}
                  />
                </label>
              ))}
              <button
                id="posting-review"
                disabled={
                  busy ||
                  !canAuthorize ||
                  storageBlocked ||
                  !/^[a-f0-9]{64}$/.test(digest) ||
                  readinessKeys.some((k) => !readiness[k].trim())
                }
                onClick={() =>
                  void run(async (credential) => {
                    const sessionValid = ownerAttempt();

                    const result = await api.review(
                      digest,
                      readiness,
                      credential,
                    );
                    if (!sessionValid()) return;

                    if (result.ok) {
                      setReview(result.value);
                      setMessage("reviewed");
                    } else setMessage(result.error);
                  })
                }
              >
                {t("posting.review")}
              </button>
            </>
          )}
          <label className="inventory-check">
            <input
              id="posting-confirm"
              type="checkbox"
              checked={confirmed}
              disabled={busy}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            {t("posting.confirm")}
          </label>
          <button
            id="posting-prepare"
            disabled={busy || !secret || !canPrepare}
            onClick={() =>
              void run(async (credential) => {
                const sessionValid = ownerAttempt();

                if (!status) return;
                const command: PostingCommand = {
                  requestId: crypto.randomUUID(),
                  action,
                  instanceId: status.instanceId,
                  expectedRevision: status.revision,
                  reason,
                  review: action === "activate" ? (review ?? null) : null,
                };
                savePointer(command.requestId); // Persist before any request can reach main.
                const result = await api.prepare(command, credential);
                if (!sessionValid()) return;

                if (result.ok) {
                  accept(result.value);
                  setMessage("prepared");
                } else {
                  if (
                    [
                      "authorization_denied",
                      "posting_invalid",
                      "posting_blocked",
                      "posting_stale",
                    ].includes(result.error)
                  ) {
                    localStorage.removeItem(postingPendingKey);
                    setPendingId(null);
                  }
                  setMessage(result.error);
                }
              })
            }
          >
            {t("posting.prepare")}
          </button>
        </details>
      )}
      {pendingId && (
        <>
          <p role="status">{t("posting.pending")}</p>
          <p>{pendingId}</p>
          <button
            id="posting-recover"
            disabled={busy || !canAuthorize}
            onClick={() =>
              void run(async (credential) => {
                const sessionValid = ownerAttempt();

                const result = await api.recover(pendingId, credential);
                if (!sessionValid()) return;

                if (result.ok) {
                  accept(result.value);
                  setMessage(result.value.outcome);
                } else setMessage(result.error);
              })
            }
          >
            {t("posting.recover")}
          </button>
          {recovery?.outcome === "prepared" && recovery.command && (
            <>
              <p>
                {t(`posting.${recovery.command.action}`)}:{" "}
                {recovery.command.reason}
              </p>
              {recovery.command.action === "activate" &&
                (recovery.command.review ? (
                  <CapturedActivationReview review={recovery.command.review} />
                ) : (
                  <p role="alert">{t("posting.reviewUnavailable")}</p>
                ))}
              <label className="inventory-check">
                <input
                  id="posting-final-confirm"
                  type="checkbox"
                  checked={confirmed}
                  disabled={busy || capturedReviewMissing}
                  onChange={(e) => setConfirmed(e.target.checked)}
                />
                {t("posting.confirm")}
              </label>
              <button
                id="posting-commit"
                disabled={
                  busy ||
                  !secret ||
                  !confirmed ||
                  storageBlocked ||
                  capturedReviewMissing
                }
                onClick={() =>
                  void run(async (credential) => {
                    const sessionValid = ownerAttempt();

                    const result = await api.commit(pendingId, credential);
                    if (!sessionValid()) return;

                    if (result.ok) {
                      accept(result.value);
                      setMessage(result.value.outcome);
                    } else setMessage(result.error);
                  })
                }
              >
                {t("posting.commit")}
              </button>
              <button
                id="posting-abandon"
                disabled={busy || !secret || status?.blocked === "continuity"}
                onClick={() =>
                  void run(async (credential) => {
                    const sessionValid = ownerAttempt();

                    const result = await api.abandon(pendingId, credential);
                    if (!sessionValid()) return;

                    if (result.ok) {
                      accept(result.value);
                      setMessage("abandoned");
                    } else setMessage(result.error);
                  })
                }
              >
                {t("posting.abandon")}
              </button>
            </>
          )}
        </>
      )}
      <div ref={resultRef} tabIndex={-1} role="status" aria-live="polite">
        {storageBlocked
          ? t("posting.storageBlocked")
          : message
            ? t(`posting.message.${message}`)
            : ""}
      </div>
    </section>
  );
}
