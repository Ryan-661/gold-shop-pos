import { useEffect, useState } from "react";
import { useOwnerView } from "./OwnerSession";

export const POSTING_CHANGED_EVENT = "pos-posting-changed";

export function notifyPostingChanged() {
  window.dispatchEvent(new Event(POSTING_CHANGED_EVENT));
}

/** Returns true only when this packaged operational profile currently has live posting active. */
export function useLiveOperationalMode(): boolean {
  const { generation } = useOwnerView();
  const [live, setLive] = useState(false);

  useEffect(() => {
    const api = window.operationalPosting;
    if (!api) {
      setLive(false);
      return;
    }
    let mounted = true;
    const refresh = () => {
      void api
        .status()
        .then((result) => {
          if (!mounted) return;
          setLive(
            result.ok &&
              result.value.purpose === "operational" &&
              result.value.state === "active" &&
              result.value.effective,
          );
        })
        .catch(() => {
          if (mounted) setLive(false);
        });
    };
    refresh();
    window.addEventListener(POSTING_CHANGED_EVENT, refresh);
    return () => {
      mounted = false;
      window.removeEventListener(POSTING_CHANGED_EVENT, refresh);
    };
  }, [generation]);

  return live;
}
