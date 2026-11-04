import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import type { OwnerSessionState } from "../services/ownerSession";
import { LanguageSelector } from "./LanguageSelector";
import { BackupControls } from "./BackupControls";
const Context = createContext({
  enforced: false,
  active: false,
  generation: 0,
});
export function useOwnerCredential(fresh = false) {
  const state = useContext(Context),
    [secret, setSecret] = useState("");
  useLayoutEffect(() => {
    setSecret("");
  }, [state.generation]);
  return {
    generation: state.generation,
    secret,
    setSecret,
    canAuthorize: state.enforced
      ? state.active && (!fresh || !!secret)
      : !!secret,
    showPassphrase: !state.enforced || fresh,
  };
}
export function useOwnerView() {
  const state = useContext(Context);
  return {
    allowed: !state.enforced || state.active,
    generation: state.generation,
  };
}
/** Invalidate old callbacks without discarding drafts or protected retry identities. */
export function useOwnerAttempt(invalidate: () => void) {
  const { generation } = useContext(Context);
  const epoch = useRef(0),
    reset = useRef(invalidate);
  reset.current = invalidate;
  useLayoutEffect(() => {
    reset.current();
    return () => {
      epoch.current++;
    };
  }, [generation]);
  return () => {
    const captured = epoch.current;
    return () => captured === epoch.current;
  };
}
export function OwnerSessionProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation(),
    api = window.ownerSession;
  const [state, setState] = useState<OwnerSessionState>(),
    [opened, setOpened] = useState(false),
    [secret, setSecret] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(false),
    [restore, setRestore] = useState(false);
  const active = useRef(false),
    live = useRef(true);
  useEffect(() => {
    live.current = true;
    if (!api) return;
    const accept = (next: OwnerSessionState) => {
      if (live.current) {
        setState((old) =>
          !old || next.generation >= old.generation ? next : old,
        );
        setSecret("");
      }
    };
    const off = api.onChanged(accept);
    void api
      .status()
      .then(accept)
      .catch(() => {
        if (live.current) setError(true);
      });
    return () => {
      live.current = false;
      off();
    };
  }, [api]);
  useLayoutEffect(() => {
    if (state?.active) setOpened(true);
  }, [state?.active]);
  if (!api) return <>{children}</>;
  const unlocked = state?.active === true;
  function lock() {
    setState((old) =>
      old
        ? {
            ...old,
            active: false,
            generation: old.generation + 1,
            reason: "manual",
          }
        : old,
    );
    setSecret("");
    setRestore(false);
    void api!.lock().catch(() => setError(true));
  }
  async function signIn() {
    if (!secret || active.current) return;
    active.current = true;
    setBusy(true);
    setError(false);
    const credential = secret;
    setSecret("");
    try {
      const result = await api!.signIn(credential);
      if (live.current) {
        if (result.ok) {
          setState((old) =>
            !old || result.value.generation >= old.generation
              ? result.value
              : old,
          );
          setRestore(false);
        } else setError(true);
      }
    } catch {
      if (live.current) setError(true);
    } finally {
      active.current = false;
      if (live.current) setBusy(false);
    }
  }
  return (
    <Context.Provider
      value={{
        enforced: true,
        active: unlocked,
        generation: state?.generation ?? 0,
      }}
    >
      {unlocked && (
        <header className="owner-session-bar">
          <span role="status">{t("ownerSession.signedIn")}</span>
          <button id="owner-session-lock" type="button" onClick={lock}>
            {t("ownerSession.lock")}
          </button>
        </header>
      )}
      <div
        className="owner-session-content"
        hidden={!unlocked}
        inert={!unlocked}
        aria-hidden={!unlocked}
      >
        {opened && children}
      </div>
      {!unlocked && (
        <main className="owner-sign-in" aria-labelledby="owner-session-title">
          <LanguageSelector />
          <h1 id="owner-session-title">{t("ownerSession.locked")}</h1>
          <p>
            {t("ownerSession.reason." + (state?.reason ?? "sign_in_required"))}
          </p>
          {state && (
            <p>
              {t("ownerSession.policy", {
                idleMinutes: state.idleMilliseconds / 60000,
                absoluteHours: state.absoluteMilliseconds / 3600000,
              })}
            </p>
          )}
          {state?.enrolled === false && <p>{t("ownerSession.notEnrolled")}</p>}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void signIn();
            }}
          >
            <label htmlFor="owner-session-passphrase">
              {t("ownerSession.passphrase")}
            </label>
            <input
              id="owner-session-passphrase"
              type="password"
              autoComplete="off"
              autoFocus
              value={secret}
              maxLength={1024}
              onChange={(e) => setSecret(e.currentTarget.value)}
              disabled={busy}
            />
            <button
              id="owner-session-sign-in"
              disabled={busy || !secret || state?.enrolled === false}
            >
              {t("ownerSession.signIn")}
            </button>
          </form>
          {error && <p role="alert">{t("ownerSession.denied")}</p>}
          <p>{t("ownerSession.drafts")}</p>
          {state?.enrolled === false && (
            <>
              <button type="button" onClick={() => setRestore((v) => !v)}>
                {t("ownerSession.restore")}
              </button>
              {restore && <BackupControls restoreOnly />}
            </>
          )}
        </main>
      )}
    </Context.Provider>
  );
}
