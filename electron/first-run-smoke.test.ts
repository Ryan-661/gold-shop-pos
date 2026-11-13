import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  OWNER_AUTH_COOLDOWN_MS,
  SIGNIN_SETTLE_MS,
  createAuthCooldownTracker,
  remainingAuthCooldownMs,
  waitForAuthCooldown,
} from "../scripts/first-run-auth.mjs";

function makeVirtualClock(
  start = 10_000,
  advance: (ms: number) => number = (ms) => ms,
) {
  let current = start;
  const waits: number[] = [];
  return {
    now: () => current,
    wait: async (ms: number) => {
      waits.push(ms);
      current += advance(ms);
    },
    advanceBy(ms: number) {
      current += ms;
    },
    waits,
  };
}

describe("packaged first-run smoke auth cooldown", () => {
  it("uses the 1,100 ms project cooldown convention and 250 ms settle window", () => {
    expect(SIGNIN_SETTLE_MS).toBe(250);
    expect(OWNER_AUTH_COOLDOWN_MS).toBe(1100);
  });

  it("computes remaining cooldown accurately across edge cases", () => {
    expect(remainingAuthCooldownMs(0, 5000)).toBe(0);
    expect(remainingAuthCooldownMs(Number.NaN, 5000)).toBe(0);
    expect(remainingAuthCooldownMs(1000, 1968)).toBe(132);
    expect(remainingAuthCooldownMs(1000, 2100)).toBe(0);
    expect(remainingAuthCooldownMs(1000, 2500)).toBe(0);
    expect(remainingAuthCooldownMs(1000, 900)).toBe(1100);
    expect(remainingAuthCooldownMs(1000, 1200, 0)).toBe(0);
  });

  it("waits only the settle window on the initial sign-in", async () => {
    const clock = makeVirtualClock(10_000);
    const waited = await waitForAuthCooldown({
      lastAttemptAt: 0,
      now: clock.now,
      wait: clock.wait,
    });
    expect(waited).toBe(250);
    expect(clock.waits).toEqual([250]);
    expect(clock.now()).toBe(10_250);
  });

  it("waits past the 1,000 ms throttle when a restart reaches sign-in early", async () => {
    const clock = makeVirtualClock(10_000);
    const lastAttemptAt = 10_000;
    // Fast restart arrives 768 ms later, 232 ms before 1,000 ms cooldown expires.
    clock.advanceBy(768);
    const waited = await waitForAuthCooldown({
      lastAttemptAt,
      now: clock.now,
      wait: clock.wait,
    });
    expect(waited).toBe(332);
    expect(clock.waits).toEqual([332]);
    expect(clock.now() - lastAttemptAt).toBe(1100);
  });

  it("honors the 250 ms lock settle floor even when cooldown almost expired", async () => {
    const clock = makeVirtualClock(10_000);
    const lastAttemptAt = 10_000;
    // Arriving 968 ms after prior auth still respects the 250 ms UI settle and clears 1,000 ms cooldown.
    clock.advanceBy(968);
    const waited = await waitForAuthCooldown({
      lastAttemptAt,
      now: clock.now,
      wait: clock.wait,
    });
    expect(waited).toBe(250);
    expect(clock.waits).toEqual([250]);
    expect(clock.now() - lastAttemptAt).toBe(1218);
  });

  it("keeps waiting across early timer wakeups until cooldown truly expires", async () => {
    let calls = 0;
    const clock = makeVirtualClock(20_000, (ms) => {
      calls += 1;
      return calls === 1 ? Math.max(1, ms - 45) : ms;
    });
    const lastAttemptAt = 20_000;
    clock.advanceBy(500);

    const waited = await waitForAuthCooldown({
      lastAttemptAt,
      now: clock.now,
      wait: clock.wait,
    });
    expect(waited).toBe(600);
    expect(clock.waits).toEqual([600, 45]);
    expect(clock.now() - lastAttemptAt).toBe(1100);
  });

  it("exits safely instead of spinning forever on a stalled clock", async () => {
    const waited: number[] = [];
    const total = await waitForAuthCooldown({
      lastAttemptAt: 1000,
      now: () => 1500,
      wait: async (ms) => {
        waited.push(ms);
      },
    });
    expect(total).toBe(0);
    expect(waited).toEqual([600, 600, 600]);
  });

  it("tracks consecutive sign-in and restart cycles including failed attempts", async () => {
    const clock = makeVirtualClock(50_000);
    const tracker = createAuthCooldownTracker({
      now: clock.now,
      wait: clock.wait,
    });

    // 1. normal_signin_routine_lock initial sign-in
    expect(await tracker.waitUntilReady()).toBe(250);
    tracker.markAttempt();
    clock.advanceBy(180); // scrypt + completion
    tracker.markAttempt();
    const firstDone = clock.now();

    // 2. normal_restart pre-close sign-in (only 400 ms elapsed since first sign-in completed)
    clock.advanceBy(400);
    expect(await tracker.waitUntilReady()).toBe(700);
    expect(clock.now() - firstDone).toBe(1100);
    tracker.markAttempt();
    clock.advanceBy(160);
    tracker.markAttempt();
    const secondDone = clock.now();

    // 3. normal_restart post-relaunch sign-in after fast 768 ms restart
    clock.advanceBy(768);
    expect(tracker.remainingMs()).toBe(332);
    expect(await tracker.waitUntilReady()).toBe(332);
    expect(clock.now() - secondDone).toBe(1100);

    // 4. Subsequent attempt after an unsuccessful attempt still waits full cooldown
    tracker.markAttempt();
    clock.advanceBy(100);
    expect(await tracker.waitUntilReady()).toBe(1000);
    expect(tracker.lastAttemptAt).toBeGreaterThan(0);
  });

  it("wires first-run-smoke.mjs sign-in through the cooldown tracker", () => {
    const driver = readFileSync(
      path.resolve(process.cwd(), "scripts/first-run-smoke.mjs"),
      "utf8",
    );
    expect(driver).toContain("createAuthCooldownTracker");
    expect(driver).toContain("await authCooldown.waitUntilReady()");
    expect(driver).toContain("authCooldown.markAttempt()");
    expect(driver).not.toContain("await delay(250)");
  });
});
