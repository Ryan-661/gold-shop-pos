// External test driver cooldown helper only. Never copied into the application package.
import { setTimeout } from "node:timers";

export const SIGNIN_SETTLE_MS = 250;
// Match the persisted 1,000 ms owner-authentication cooldown in electron/localOwner.ts plus buffer.
export const OWNER_AUTH_COOLDOWN_MS = 1100;

/** Delay helper shared by smoke drivers. */
export const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function assertFiniteTimestamp(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error("auth_cooldown_clock_stalled");
  }
  return value;
}

/** Compute milliseconds remaining before the next owner sign-in attempt clears cooldown. */
export function remainingAuthCooldownMs(
  lastAttemptAt,
  nowMs,
  cooldownMs = OWNER_AUTH_COOLDOWN_MS,
) {
  if (!Number.isFinite(cooldownMs) || cooldownMs <= 0) return 0;
  if (
    typeof lastAttemptAt !== "number" ||
    !Number.isFinite(lastAttemptAt) ||
    lastAttemptAt <= 0
  ) {
    return 0;
  }
  if (typeof nowMs !== "number" || !Number.isFinite(nowMs)) {
    return cooldownMs;
  }
  const elapsed = Math.max(0, nowMs - lastAttemptAt);
  return Math.max(0, cooldownMs - elapsed);
}

/** Wait until both UI lock settling and any active owner-authentication cooldown have elapsed. */
export async function waitForAuthCooldown({
  lastAttemptAt = 0,
  settleMs = SIGNIN_SETTLE_MS,
  cooldownMs = OWNER_AUTH_COOLDOWN_MS,
  now = Date.now,
  wait = delay,
} = {}) {
  const safeSettle = Number.isFinite(settleMs) && settleMs > 0 ? settleMs : 0;
  const safeCooldown =
    Number.isFinite(cooldownMs) && cooldownMs > 0 ? cooldownMs : 0;
  const enteredAt = assertFiniteTimestamp(now());
  const settleUntil = enteredAt + safeSettle;
  let waitedMs = 0;
  let stalled = 0;

  for (;;) {
    const current = assertFiniteTimestamp(now());
    const settleRemaining = Math.max(0, settleUntil - current);
    const cooldownRemaining = remainingAuthCooldownMs(
      lastAttemptAt,
      current,
      safeCooldown,
    );
    const remaining = Math.max(settleRemaining, cooldownRemaining);
    if (remaining <= 0) return waitedMs;
    await wait(Math.ceil(remaining));
    const after = assertFiniteTimestamp(now());
    if (after <= current) {
      stalled += 1;
      // Fail closed rather than proceeding with authentication before cooldown can be verified.
      if (stalled >= 3) throw new Error("auth_cooldown_clock_stalled");
      continue;
    }
    stalled = 0;
    waitedMs += after - current;
  }
}

/** Track consecutive owner authentication timestamps so retries and fast restarts respect cooldown. */
export function createAuthCooldownTracker({
  settleMs = SIGNIN_SETTLE_MS,
  cooldownMs = OWNER_AUTH_COOLDOWN_MS,
  now = Date.now,
  wait = delay,
} = {}) {
  let lastAttemptAt = 0;
  return {
    get lastAttemptAt() {
      return lastAttemptAt;
    },
    remainingMs(at = now()) {
      return remainingAuthCooldownMs(lastAttemptAt, at, cooldownMs);
    },
    waitUntilReady() {
      return waitForAuthCooldown({
        lastAttemptAt,
        settleMs,
        cooldownMs,
        now,
        wait,
      });
    },
    markAttempt(at = now()) {
      if (typeof at === "number" && Number.isFinite(at) && at > 0) {
        lastAttemptAt = Math.max(lastAttemptAt, at);
      }
    },
  };
}
