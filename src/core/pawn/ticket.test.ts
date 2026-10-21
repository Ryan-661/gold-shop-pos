import { expect, it } from "vitest";
import { pawnTicketHtml, pawnTicketSections } from "./ticket";
import { pawnFixtureCommand, pawnFixtureState } from "./desk.test-support";
import { assessPawn } from "./desk";
import type { PawnDetail } from "../../services/pawnDesk";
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
