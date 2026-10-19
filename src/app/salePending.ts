/** DPAPI-encrypted complete command only. No plaintext customer data or passphrase. */
const key = "pos-jewelry-sale-pending-v1";
function capture(value: unknown): string {
  if (
    typeof value !== "string" ||
    value.length > 180000 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(value)
  )
    throw new Error("invalid_sale_pending");
  return value;
}
export function readSalePending(): {
  readonly blocked: boolean;
  readonly envelope: string | null;
} {
  try {
    const value = localStorage.getItem(key);
    return { blocked: false, envelope: value === null ? null : capture(value) };
  } catch {
    return { blocked: true, envelope: null };
  }
}
export function saveSalePending(value: string) {
  localStorage.setItem(key, capture(value));
}
export function clearSalePending() {
  localStorage.removeItem(key);
}
