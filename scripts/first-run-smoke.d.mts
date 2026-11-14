import type { AuthCooldownTracker } from "./first-run-auth.mjs";

export declare class SmokeFailure extends Error {}

export interface SmokeWindowAdapter {
  send(method: string, params?: Record<string, unknown>): Promise<unknown>;
  evaluate(expression: string): Promise<unknown>;
}

export interface RunOwnerSignInOptions {
  window: SmokeWindowAdapter;
  secret: string;
  authCooldown: AuthCooldownTracker;
  until: <T>(fn: () => Promise<T>, name: string) => Promise<T>;
  check: (value: unknown, name: string) => void;
}

export declare function runOwnerSignIn(
  options: RunOwnerSignInOptions,
): Promise<void>;

export declare function main(argv?: string[]): Promise<void>;
