import type { BrowserWindow } from "electron";
import type { LocalOwnerAuthority } from "./localOwner.js";
/** Called only after the endpoint's existing sender/origin guard. No renderer session token exists. */
export function ownerSessionRequest<T>(
  owner: LocalOwnerAuthority | undefined,
  window: BrowserWindow,
  channel: string,
  input: unknown,
  work: (captured: unknown) => T | Promise<T>,
): T | Promise<T> {
  return owner?.sessions
    ? owner.sessions.request(window.id, channel, input, work)
    : work(input);
}
