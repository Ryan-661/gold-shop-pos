const key = "pos-buyback-pending-v1";
const valid = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
export function readBuybackPending() {
  try {
    const id = localStorage.getItem(key);
    return id === null
      ? { id: null, blocked: false }
      : valid(id)
        ? { id, blocked: false }
        : { id: null, blocked: true };
  } catch {
    return { id: null, blocked: true };
  }
}
export function saveBuybackPending(id: string) {
  if (!valid(id)) throw Error("buyback_storage_unavailable");
  localStorage.setItem(key, id);
  if (localStorage.getItem(key) !== id)
    throw Error("buyback_storage_unavailable");
}
export function clearBuybackPending() {
  localStorage.removeItem(key);
  if (localStorage.getItem(key) !== null)
    throw Error("buyback_storage_unavailable");
}
