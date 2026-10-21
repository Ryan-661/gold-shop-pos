import { expect, it } from "vitest";
import { pawnPreparedRows, pawnTicketHtml, pawnTicketSections } from "./ticket";
import { pawnFixtureCommand, pawnFixtureState } from "./desk.test-support";
import { assessPawn, initialPawnState, planPawnAction } from "./desk";
import { exactRational } from "../common";
import en from "../../locales/en.json";
import my from "../../locales/my.json";
import type { PawnDetail } from "../../services/pawnDesk";
it.each(["en", "my"] as const)(
  "marks new creation unassigned and formats its captured fractional rate exactly (%s)",
  (language) => {
    const original = pawnFixtureState().contract;
    const contract = {
      ...original,
      reference: "",
      counter: "0",
      policy: {
        ...original.policy,
        monthlyInterestRate: exactRational("1", "30"),
      },
    };
    const command = pawnFixtureCommand();
    const plan = planPawnAction(
      initialPawnState(contract),
      command,
      "2026-01-01T05:00:00Z",
    );
    const t = (language === "my" ? my : en).pawnDesk;
    const rows = pawnPreparedRows(
      { id: command.retryId, command, ...plan },
      language,
    );
    expect(rows).toContainEqual([
      t.reference,
      language === "en"
        ? "Unassigned — assigned only when saved"
        : "မသတ်မှတ်ရသေး — သိမ်းဆည်းချိန်မှသာ သတ်မှတ်မည်",
    ]);
    expect(rows).toContainEqual([t.rate, "10/3"]);
    expect(contract.reference).toBe("");
    expect(contract.counter).toBe("0");
  },
);
it("uses saved exact evidence and dedicated bilingual labels, escaping customer text without form instructions or internal costing", () => {
  const state = pawnFixtureState();
  const detail: PawnDetail = {
    state,
    assessment: assessPawn(state, "2026-01-01"),
    events: [],
  };
  for (const lang of ["en", "my"] as const) {
    const rows = pawnTicketSections(detail, lang).flatMap((s) => s.rows);
    expect(rows.some(([, v]) => v.startsWith("1.4033013671875 g"))).toBe(true);
    const html = pawnTicketHtml(
      {
        ...detail,
        state: {
          ...state,
          contract: {
            ...state.contract,
            draft: {
              ...state.contract.draft,
              description: "<script>TEST</script>",
            },
          },
        },
      },
      lang,
      "data:font/woff2;base64,AA==",
    );
    expect(html).toContain("PAWN-000001");
    expect(html).toContain("counter(pages)");
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("<script>");
    expect(html).not.toMatch(
      /supplier|workshop cost|profit equivalent|name \(required\)|optional/i,
    );
  }
  expect(pawnFixtureCommand().draft!.customer.name).toBe(
    state.contract.draft.customer.name,
  );
});
