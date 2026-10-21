import { describe, it, expect } from "vitest";
import { exactRational } from "../common";
import {
  assessPawn,
  capturePawnCommand,
  capturePawnDraft,
  pawnMoney,
  pawnDate,
  pawnAddDays,
  pawnElapsed,
  planPawnAction,
  roundPawnInterest,
} from "./desk";
import {
  pawnFixtureState,
  pawnFixtureCommand,
  pawnFixtureAt,
  pawnFixtureDraft,
} from "./desk.test-support";
describe("confirmed Pawn Desk exact charging and custody", () => {
  it.each([
    [0, "20000"],
    [1, "20000"],
    [15, "20000"],
    [30, "20000"],
    [31, "30000"],
    [35, "30000"],
    [45, "30000"],
    [46, "40000"],
    [60, "40000"],
    [61, "50000"],
    [165, "110000"],
    [166, "120000"],
    [180, "120000"],
    [181, "130000"],
    [195, "130000"],
    [196, "140000"],
  ] as const)("day %i has cumulative exact interest %s", (day, amount) => {
    const s = pawnFixtureState(),
      a = assessPawn(s, pawnFixtureAt(day).slice(0, 10));
    expect(a.exactInterest).toEqual(exactRational(amount, "1"));
    expect(a.status).toBe(day > 180 ? "overdue" : "active");
    expect(s.contract.ownership).toBe("customer");
  });
  it("retains original boundaries after Day-35 principal reduction", () => {
    const s = pawnFixtureState(),
      cmd = pawnFixtureCommand("payment", 35, s.revision, "230000", {
        principalIntent: "200000",
      });
    const result = planPawnAction(s, cmd, pawnFixtureAt(35));
    expect(result.state.principal).toBe("800000");
    expect(
      assessPawn(result.state, pawnFixtureAt(45).slice(0, 10)).roundedInterest,
    ).toBe("0");
    const day46 = assessPawn(result.state, pawnFixtureAt(46).slice(0, 10));
    expect(day46.roundedInterest).toBe("8000");
    expect(day46.brackets[0]!.principal).toBe("1000000");
    expect(day46.brackets.at(-1)!.principal).toBe("800000");
    expect(s.principal).toBe("1000000");
  });
  it("carries exact unpaid interest through partial payments without crystallizing the provisional adjustment", () => {
    const s = pawnFixtureState("1005000"),
      a = assessPawn(s, pawnFixtureAt(35).slice(0, 10));
    expect(a.exactInterest).toEqual(exactRational("30150", "1"));
    expect(a.roundedInterest).toBe("30200");
    const p = planPawnAction(
      s,
      pawnFixtureCommand("payment", 35, s.revision, "10000", {
        settleInterest: false,
      }),
      pawnFixtureAt(35),
    );
    expect(p.financial.roundingAdjustment).toEqual(exactRational("0", "1"));
    expect(p.financial.adjustmentFinal).toBe(false);
    expect(p.state.brackets.every((b) => !b.settled)).toBe(true);
    expect(
      assessPawn(p.state, pawnFixtureAt(35).slice(0, 10)).exactInterest,
    ).toEqual(exactRational("20150", "1"));
    const due = assessPawn(p.state, pawnFixtureAt(46).slice(0, 10));
    expect(due.exactInterest).toEqual(exactRational("30200", "1"));
    const settled = planPawnAction(
      p.state,
      pawnFixtureCommand("payment", 46, p.state.revision, "30200"),
      pawnFixtureAt(46),
    );
    expect(settled.state.principal).toBe("1005000");
    expect(
      assessPawn(settled.state, pawnFixtureAt(46).slice(0, 10)).roundedInterest,
    ).toBe("0");
  });
  it("never allocates intended principal before unpaid interest", () => {
    const s = pawnFixtureState();
    expect(() =>
      planPawnAction(
        s,
        pawnFixtureCommand("payment", 35, s.revision, "200000", {
          principalIntent: "200000",
        }),
        pawnFixtureAt(35),
      ),
    ).toThrow("pawn_payment_mismatch");
    expect(() =>
      planPawnAction(
        s,
        pawnFixtureCommand("payment", 35, s.revision, "10000", {
          principalIntent: "1000",
          settleInterest: false,
        }),
        pawnFixtureAt(35),
      ),
    ).toThrow("pawn_payment_mismatch");
  });
  it.each([
    ["49", "1", "0"],
    ["50", "1", "100"],
    ["51", "1", "100"],
    ["149", "1", "100"],
    ["150", "1", "200"],
    ["151", "1", "200"],
    ["99", "2", "0"],
    ["101", "2", "100"],
  ])("rounds %s/%s exactly to %s", (n, d, want) =>
    expect(roundPawnInterest(exactRational(n, d))).toBe(want),
  );
  it("does not leave a phantom exact balance after rounded settlement", () => {
    for (const principal of ["1002500", "1002400", "1"]) {
      const s = pawnFixtureState(principal),
        a = assessPawn(s, s.contract.issueDate);
      const settled = planPawnAction(
        s,
        pawnFixtureCommand("payment", 0, s.revision, a.roundedInterest),
        pawnFixtureAt(0),
      );
      expect(
        assessPawn(settled.state, s.contract.issueDate).exactInterest,
      ).toEqual(exactRational("0", "1"));
      expect(settled.state.brackets.every((b) => b.settled)).toBe(true);
    }
  });
  it("keeps late fixed-cycle extensions on the original anchor without duplicate interest", () => {
    const s = pawnFixtureState(),
      r = planPawnAction(
        s,
        pawnFixtureCommand("extend", 181, s.revision, "130000"),
        pawnFixtureAt(181),
      );
    expect(r.state.dueDate).toBe(pawnAddDays(s.dueDate, 180));
    expect(r.state.contract.policy.monthlyInterestRate).toEqual(
      s.contract.policy.monthlyInterestRate,
    );
    expect(
      assessPawn(r.state, pawnFixtureAt(195).slice(0, 10)).roundedInterest,
    ).toBe("0");
    expect(
      assessPawn(r.state, pawnFixtureAt(196).slice(0, 10)).roundedInterest,
    ).toBe("10000");
    const late = planPawnAction(
      s,
      pawnFixtureCommand(
        "extend",
        400,
        s.revision,
        assessPawn(s, pawnFixtureAt(400).slice(0, 10)).roundedInterest,
      ),
      pawnFixtureAt(400),
    );
    expect(assessPawn(late.state, pawnFixtureAt(400).slice(0, 10)).status).toBe(
      "overdue",
    );
  });
  it("separates full settlement from original-ticket physical return", () => {
    const s = pawnFixtureState(),
      paid = planPawnAction(
        s,
        pawnFixtureCommand("redeem", 35, s.revision, "1030000"),
        pawnFixtureAt(35),
      );
    expect(assessPawn(paid.state, pawnFixtureAt(36).slice(0, 10)).status).toBe(
      "paid_awaiting_return",
    );
    expect(paid.state.returnedAtUtc).toBeNull();
    expect(
      assessPawn(paid.state, pawnFixtureAt(200).slice(0, 10)).roundedInterest,
    ).toBe("0");
    const cmd = pawnFixtureCommand("return", 36, paid.state.revision, "0");
    expect(() =>
      planPawnAction(
        paid.state,
        { ...cmd, originalTicketVerified: false },
        pawnFixtureAt(36),
      ),
    ).toThrow("pawn_unavailable");
    const returned = planPawnAction(paid.state, cmd, pawnFixtureAt(36));
    expect(returned.state.contract.ownership).toBe("customer");
    expect(
      assessPawn(returned.state, pawnFixtureAt(36).slice(0, 10)).status,
    ).toBe("redeemed");
    expect(returned.financial.direction).toBe("none");
  });
  it("requires exact mixed allocations, verified transfers and cash change", () => {
    const s = pawnFixtureState(),
      cmd = pawnFixtureCommand("payment", 35, s.revision, "30000", {
        payment: {
          cash: "10000",
          tender: "20000",
          mmqr: "10000",
          bank: "10000",
          electronicVerified: true,
        },
      });
    expect(planPawnAction(s, cmd, pawnFixtureAt(35)).financial.cashChange).toBe(
      "10000",
    );
    expect(() =>
      planPawnAction(
        s,
        { ...cmd, payment: { ...cmd.payment!, electronicVerified: false } },
        pawnFixtureAt(35),
      ),
    ).toThrow("pawn_payment_mismatch");
    expect(() =>
      planPawnAction(
        s,
        { ...cmd, payment: { ...cmd.payment!, bank: "10001" } },
        pawnFixtureAt(35),
      ),
    ).toThrow("pawn_payment_mismatch");
  });
  it("supports exact large strings and Myanmar/mixed digits without changing source text", () => {
    const raw = { ...pawnFixtureDraft, principal: "၁၀0၅၀၀၀" };
    expect(capturePawnDraft(raw).principal).toBe(raw.principal);
    expect(pawnMoney(raw.principal)).toBe("1005000");
    const principal = "9007199254740993123456789",
      s = pawnFixtureState(principal);
    expect(s.principal).toBe(principal);
    expect(assessPawn(s, s.contract.issueDate).exactInterest).toEqual(
      exactRational(principal, "50"),
    );
    expect(Object.isFrozen(s.contract.measurements)).toBe(true);
  });
  it("uses exact elapsed dates and 180-day arithmetic including leap/year crossings", () => {
    expect(pawnElapsed("2026-10-20", "2026-10-21")).toBe(1);
    expect(pawnAddDays("2027-03-23", 180)).toBe("2027-09-19");
    expect(pawnAddDays("2027-08-31", 180)).toBe("2028-02-27");
    expect(pawnAddDays("2028-02-29", 180)).toBe("2028-08-27");
    expect(() => pawnDate("2027-02-29")).toThrow("invalid_pawn_input");
  });
  it("rejects stale revisions, incorrect captured dates and whole-MMK violations", () => {
    const s = pawnFixtureState();
    expect(() =>
      planPawnAction(
        s,
        pawnFixtureCommand("payment", 35, "9", "30000"),
        pawnFixtureAt(35),
      ),
    ).toThrow("pawn_stale");
    expect(() =>
      planPawnAction(
        s,
        pawnFixtureCommand("payment", 35, s.revision, "30000"),
        pawnFixtureAt(36),
      ),
    ).toThrow("pawn_date_changed");
    for (const v of [
      "1.5",
      1,
      1n,
      Object("1"),
      null,
      undefined,
      [],
      {},
      NaN,
      Infinity,
    ])
      expect(() => pawnMoney(v)).toThrow("invalid_pawn_input");
  });
  it("rejects runtime accessors, inherited/coercible inputs without calling hooks", () => {
    let calls = 0;
    const bad = {
      get value() {
        calls++;
        throw new Error("secret");
      },
      toString() {
        calls++;
        throw new Error("secret");
      },
    };
    for (const v of [
      bad,
      { ...pawnFixtureCommand(), principalIntent: bad },
      Object.create(pawnFixtureCommand()),
      { ...pawnFixtureCommand(), extra: true },
    ])
      expect(() => capturePawnCommand(v)).toThrow("invalid_pawn_input");
    expect(() => pawnDate(bad)).toThrow();
    expect(() => pawnMoney(bad)).toThrow();
    expect(calls).toBe(0);
  });
});
