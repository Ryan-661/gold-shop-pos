import { useCallback, useEffect, useRef, useState } from "react";
import { useOwnerView } from "./OwnerSession";
import type {
  RateApiError,
  RateBoard,
  RateEntry,
} from "../services/goldRateManagement";

export function rateEntryKey(entry: RateEntry | undefined): string {
  return JSON.stringify([
    entry?.current ?? null,
    entry?.confirmation ?? null,
    entry?.valid ?? false,
  ]);
}

/** Main-process clock and database decide validity; renderer polling only refreshes display. */
export function useRateBoard() {
  const { allowed, generation } = useOwnerView();
  const api = window.goldRates;
  const [board, setBoard] = useState<RateBoard>();
  const [error, setError] = useState<RateApiError>();
  const serial = useRef(0);
  const refresh = useCallback(async () => {
    if (!api || !allowed) return undefined;
    const id = ++serial.current;
    try {
      const result = await api.read();
      if (id !== serial.current) return undefined;
      if (!result.ok) {
        setError(result.error);
        return undefined;
      }
      setBoard(result.value);
      setError(undefined);
      return result.value;
    } catch {
      if (id === serial.current) {
        setError("rate_storage_unavailable");
      }
      return undefined;
    }
  }, [api, allowed, generation]);
  useEffect(() => {
    if (!api || !allowed) return;
    void refresh();
    const cleanup = api.onChanged(() => {
      void refresh();
    });
    const timer = window.setInterval(() => {
      void refresh();
    }, 1000);
    const focus = () => {
      void refresh();
    };
    window.addEventListener("focus", focus);
    return () => {
      ++serial.current;
      cleanup();
      window.clearInterval(timer);
      window.removeEventListener("focus", focus);
    };
  }, [api, refresh, allowed]);
  return { api, board, error, refresh };
}
