import { useOwnerCredential, useOwnerAttempt } from "./OwnerSession";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import type {
  OperationsDeskErrorCode,
  OperationsInspection,
  OperationsInspectRequest,
} from "../core/operations/operationsDesk";

/** A view's protected response is valid only until Lock, navigation or unmount. */
export function useOperationsInspection(target: string) {
  const api = window.operationsDesk;
  const { key: routeKey } = useLocation();
  const { secret, setSecret, canAuthorize, showPassphrase } =
    useOwnerCredential();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<OperationsDeskErrorCode | null>(null);
  const [inspection, setInspection] = useState<OperationsInspection | null>(
    null,
  );
  const generation = useRef(0);
  const inFlight = useRef<number | null>(null);

  const lock = useCallback(() => {
    generation.current++;
    inFlight.current = null;
    setInspection(null);
    setSecret("");
    setError(null);
    setBusy(false);
  }, []);
  useOwnerAttempt(lock);

  // Clear before painting a different route/target, even if React reuses the page.
  useLayoutEffect(() => {
    lock();
    return () => {
      generation.current++;
      inFlight.current = null;
    };
  }, [api, routeKey, target, lock]);

  async function load(request: OperationsInspectRequest) {
    if (!api || !canAuthorize || inFlight.current !== null) return;
    const token = ++generation.current;
    inFlight.current = token;
    setBusy(true);
    setError(null);
    const passphrase = secret;
    setSecret("");
    try {
      const result = await api.inspect(request, passphrase);
      if (generation.current !== token) return;
      if (result.ok) setInspection(result.value);
      else setError(result.error);
    } catch {
      if (generation.current === token)
        setError("operations_storage_unavailable");
    } finally {
      if (generation.current === token) {
        inFlight.current = null;
        setBusy(false);
      }
    }
  }

  return {
    secret,
    setSecret,
    canAuthorize,
    showPassphrase,
    busy,
    error,
    inspection,
    lock,
    load,
  };
}
