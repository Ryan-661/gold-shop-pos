export declare const SIGNIN_SETTLE_MS: 250;
export declare const OWNER_AUTH_COOLDOWN_MS: 1100;

export declare function delay(ms: number): Promise<void>;

export declare function remainingAuthCooldownMs(
  lastAttemptAt: number,
  nowMs: number,
  cooldownMs?: number,
): number;

export interface WaitForAuthCooldownOptions {
  lastAttemptAt?: number;
  settleMs?: number;
  cooldownMs?: number;
  now?: () => number;
  wait?: (ms: number) => Promise<void>;
}

export declare function waitForAuthCooldown(
  options?: WaitForAuthCooldownOptions,
): Promise<number>;

export interface AuthCooldownOptions {
  settleMs?: number;
  cooldownMs?: number;
  now?: () => number;
  wait?: (ms: number) => Promise<void>;
}

export interface AuthCooldownTracker {
  readonly lastAttemptAt: number;
  remainingMs(at?: number): number;
  waitUntilReady(): Promise<number>;
  markAttempt(at?: number): void;
}

export declare function createAuthCooldownTracker(
  options?: AuthCooldownOptions,
): AuthCooldownTracker;
