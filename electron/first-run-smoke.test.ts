import { describe, expect, it } from "vitest";
import {
  OWNER_AUTH_COOLDOWN_MS,
  SIGNIN_SETTLE_MS,
  createAuthCooldownTracker,
  remainingAuthCooldownMs,
  waitForAuthCooldown,
} from "../scripts/first-run-auth.mjs";
import {
  SmokeFailure,
  main,
  runOwnerSignIn,
  type SmokeWindowAdapter,
} from "../scripts/first-run-smoke.mjs";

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

function createSimulatedLoginWindow(options: {
  clock: ReturnType<typeof makeVirtualClock>;
  expectedSecret: string;
  scryptMs?: number;
  events?: string[];
}) {
  const { clock, expectedSecret, scryptMs = 180, events = [] } = options;
  let blockedUntil = 0;
  let formVisible = true;
  let submittedValue = "";
  let disabled = true;
  let alertVisible = false;
  let sessionActive = false;

  const adapter: SmokeWindowAdapter = {
    async send(method) {
      events.push(`send:${method}`);
    },
    async evaluate(expression) {
      if (
        expression.includes(
          "document.querySelector('#owner-session-passphrase')')",
        )
      ) {
        throw new Error("unexpected_expression");
      }
      if (
        expression === "!!document.querySelector('#owner-session-passphrase')"
      ) {
        events.push(`check:form:${formVisible}`);
        return formVisible;
      }
      if (expression.includes("HTMLInputElement.prototype,'value'")) {
        const match = expression.match(/call\(i,(".*?")\)/);
        submittedValue = match ? (JSON.parse(match[1]!) as string) : "";
        disabled = submittedValue.length === 0;
        events.push(`fill:${clock.now()}`);
        return undefined;
      }
      if (
        expression ===
        "!document.querySelector('#owner-session-sign-in').disabled"
      ) {
        return !disabled;
      }
      if (
        expression ===
        "document.querySelector('#owner-session-sign-in').click()"
      ) {
        const attemptAt = clock.now();
        events.push(`click:${attemptAt}`);
        if (attemptAt < blockedUntil) {
          alertVisible = true;
          sessionActive = false;
          return undefined;
        }
        blockedUntil = attemptAt + 1000;
        clock.advanceBy(scryptMs);
        if (submittedValue === expectedSecret) {
          alertVisible = false;
          sessionActive = true;
          formVisible = false;
        } else {
          alertVisible = true;
          sessionActive = false;
        }
        return undefined;
      }
      if (
        expression === "!!document.querySelector('.owner-sign-in [role=alert]')"
      ) {
        return alertVisible;
      }
      if (expression === "window.ownerSession.status()") {
        return { active: sessionActive };
      }
      if (
        expression === "!document.querySelector('#owner-session-passphrase')"
      ) {
        return !formVisible;
      }
      throw new Error(`Unhandled expression in test mock: ${expression}`);
    },
  };

  return {
    adapter,
    resetAfterRestart() {
      formVisible = true;
      submittedValue = "";
      disabled = true;
      alertVisible = false;
      sessionActive = false;
    },
    get blockedUntil() {
      return blockedUntil;
    },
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
    expect(remainingAuthCooldownMs(1000, Number.NaN)).toBe(1100);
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

  it("keeps waiting across early timer wakeups and fractional remainders", async () => {
    let calls = 0;
    const clock = makeVirtualClock(20_000, (ms) => {
      calls += 1;
      if (calls === 1) return Math.max(1, ms - 45.4);
      if (calls === 2) return ms - 0.7;
      return ms;
    });
    const lastAttemptAt = 20_000;
    clock.advanceBy(500);

    const waited = await waitForAuthCooldown({
      lastAttemptAt,
      now: clock.now,
      wait: clock.wait,
    });
    expect(waited).toBeCloseTo(600.9, 5);
    expect(clock.waits).toEqual([600, 46, 1]);
    expect(clock.now() - lastAttemptAt).toBeGreaterThanOrEqual(1100);
  });

  it("recovers from a transient backward clock step and finishes waiting out cooldown", async () => {
    let tick = 0;
    const waits: number[] = [];
    let current = 10_800;
    const waited = await waitForAuthCooldown({
      lastAttemptAt: 10_000,
      now: () => current,
      wait: async (ms) => {
        waits.push(ms);
        tick += 1;
        current = tick === 1 ? current - 200 : current + ms;
      },
    });
    expect(waits).toEqual([300, 500]);
    expect(current - 10_000).toBe(1100);
    expect(waited).toBe(500);
  });

  it("fails closed instead of allowing early retry on a stalled or invalid clock", async () => {
    const waited: number[] = [];
    await expect(
      waitForAuthCooldown({
        lastAttemptAt: 1000,
        now: () => 1500,
        wait: async (ms) => {
          waited.push(ms);
        },
      }),
    ).rejects.toThrow("auth_cooldown_clock_stalled");
    expect(waited).toEqual([600, 600, 600]);

    await expect(
      waitForAuthCooldown({
        lastAttemptAt: 1000,
        now: () => Number.NaN,
        wait: async () => undefined,
      }),
    ).rejects.toThrow("auth_cooldown_clock_stalled");
  });

  it("rejects invalid CLI arguments safely without running smoke processes on import", async () => {
    await expect(main(["node", "scripts/first-run-smoke.mjs"])).rejects.toThrow(
      "invalid_first_run_smoke_arguments",
    );
  });

  it("exercises first-run-smoke.mjs sign-in wiring across rapid relaunch without hitting cooldown", async () => {
    const secret = "စမ်းသပ်-synthetic-test-secret";
    const events: string[] = [];
    const clock = makeVirtualClock(10_000);
    const authCooldown = createAuthCooldownTracker({
      now: clock.now,
      wait: async (ms) => {
        events.push(`wait:${ms}`);
        await clock.wait(ms);
      },
    });
    const sim = createSimulatedLoginWindow({
      clock,
      expectedSecret: secret,
      events,
    });
    const until = async <T>(fn: () => Promise<T>, name: string): Promise<T> => {
      const value = await fn();
      if (!value) throw new SmokeFailure(name);
      return value;
    };
    const check = (value: unknown, name: string) => {
      if (!value) throw new SmokeFailure(name);
    };

    // First sign-in completes and records timestamp cleanly.
    await runOwnerSignIn({
      window: sim.adapter,
      secret,
      authCooldown,
      until,
      check,
    });
    const firstDone = authCooldown.lastAttemptAt;
    expect(firstDone).toBe(10_430);
    expect(JSON.stringify(authCooldown)).not.toContain(secret);

    // Rapid close + relaunch arrives only 768 ms later (before 1,000 ms blocked_until expires).
    sim.resetAfterRestart();
    clock.advanceBy(768);
    await runOwnerSignIn({
      window: sim.adapter,
      secret,
      authCooldown,
      until,
      check,
    });

    const clickTimestamps = events
      .filter((e) => e.startsWith("click:"))
      .map((e) => Number(e.slice("click:".length)));
    expect(clickTimestamps).toHaveLength(2);
    expect(clickTimestamps[1]! - clickTimestamps[0]!).toBeGreaterThanOrEqual(
      1100,
    );
    expect(events).toContain("wait:250");
    expect(events).toContain("wait:332");
    expect(events.indexOf("wait:332")).toBeLessThan(
      events.indexOf(`fill:${firstDone + 1100}`),
    );
  });

  it("preserves signin_denied failures cleanly across consecutive retries without masking errors", async () => {
    const realSecret = "စမ်းသပ်-valid-secret";
    const wrongSecret = "wrong-passphrase-never-logged";
    const events: string[] = [];
    const clock = makeVirtualClock(50_000);
    const authCooldown = createAuthCooldownTracker({
      now: clock.now,
      wait: async (ms) => {
        events.push(`wait:${ms}`);
        await clock.wait(ms);
      },
    });
    const sim = createSimulatedLoginWindow({
      clock,
      expectedSecret: realSecret,
      events,
    });
    const until = async <T>(fn: () => Promise<T>, name: string): Promise<T> => {
      const value = await fn();
      if (!value) throw new SmokeFailure(name);
      return value;
    };
    const check = (value: unknown, name: string) => {
      if (!value) throw new SmokeFailure(name);
    };

    // 1. First denial surfaces SmokeFailure("signin_denied") without catching or leaking secret.
    const err1 = await runOwnerSignIn({
      window: sim.adapter,
      secret: wrongSecret,
      authCooldown,
      until,
      check,
    }).catch((error: unknown) => error);
    expect(err1).toBeInstanceOf(SmokeFailure);
    expect((err1 as Error).message).toBe("signin_denied");
    expect(String(err1)).not.toContain(wrongSecret);
    const failedAt1 = authCooldown.lastAttemptAt;
    expect(failedAt1).toBeGreaterThan(0);

    // 2. Immediate consecutive failed attempt 100 ms later still waits full remaining cooldown.
    sim.resetAfterRestart();
    clock.advanceBy(100);
    await expect(
      runOwnerSignIn({
        window: sim.adapter,
        secret: wrongSecret,
        authCooldown,
        until,
        check,
      }),
    ).rejects.toThrow("signin_denied");
    const failedAt2 = authCooldown.lastAttemptAt;
    expect(failedAt2 - failedAt1).toBeGreaterThanOrEqual(1100);

    // 3. Subsequent valid attempt waits cooldown from second failure before succeeding.
    sim.resetAfterRestart();
    clock.advanceBy(500);
    await runOwnerSignIn({
      window: sim.adapter,
      secret: realSecret,
      authCooldown,
      until,
      check,
    });
    expect(clock.now() - failedAt2).toBeGreaterThanOrEqual(1100);
  });
});
