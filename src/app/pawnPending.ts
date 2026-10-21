import { pawnId } from "../core/pawn/desk";
const key = "gold-shop-pos:pawn-request-pointer-v1";
/** Opaque retry pointer only. Full requests/customer evidence stay encrypted in trusted storage. */
export function readPawnPointer(): { id: string | null; available: boolean } {
  try {
    const raw = localStorage.getItem(key);
    return { id: raw === null ? null : pawnId(raw), available: true };
  } catch {
    return { id: null, available: false };
  }
}
export function writePawnPointer(id: string | null) {
  try {
    if (id === null) localStorage.removeItem(key);
    else localStorage.setItem(key, pawnId(id));
    return true;
  } catch {
    return false;
  }
}
