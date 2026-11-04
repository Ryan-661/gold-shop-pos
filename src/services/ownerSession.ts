export type OwnerLockReason =
  | "sign_in_required"
  | "manual"
  | "idle"
  | "absolute"
  | "windows_lock"
  | "suspend"
  | "window"
  | "profile"
  | "revoked";
export interface OwnerSessionState {
  readonly active: boolean;
  readonly enrolled: boolean;
  readonly generation: number;
  readonly reason: OwnerLockReason;
  readonly idleMilliseconds: number;
  readonly absoluteMilliseconds: number;
}
export type OwnerSessionResult =
  | { readonly ok: true; readonly value: OwnerSessionState }
  | { readonly ok: false; readonly error: "authorization_denied" };
export interface OwnerSessionApi {
  status(): Promise<OwnerSessionState>;
  signIn(passphrase: string): Promise<OwnerSessionResult>;
  lock(): Promise<void>;
  onChanged(listener: (state: OwnerSessionState) => void): () => void;
}
declare global {
  interface Window {
    readonly ownerSession?: OwnerSessionApi;
  }
}
