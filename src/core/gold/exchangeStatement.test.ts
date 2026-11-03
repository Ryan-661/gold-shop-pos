import { describe, it, expect } from "vitest";
import { fixtureExchangeCommand } from "./goldExchange.test-support";
import {
  exchangeStatementSections,
  exchangeStatementHtml,
} from "./exchangeStatement";
import type { SavedExchange } from "../../services/goldExchange";
import en from "../../locales/en.json";
import my from "../../locales/my.json";
const command = fixtureExchangeCommand(),
  record: SavedExchange = {
    id: command.retryId,
    saleId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    buybackId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    saleReference: "SALE-000001",
    buybackReference: "BUY-000001",
    atUtc: command.review.atUtc,
    prepared: {
      id: command.retryId,
      command,
      actorId: "owner",
      branchId: "branch-1",
      deviceId: "device",
      preparedAtUtc: command.review.atUtc,
    },
  };
describe("customer-safe exchange statement", () => {
  for (const lang of ["en", "my"] as const) {
    it(
      "keeps both references, physical/chargeable values, offset and actual settlement in " +
        lang,
      () => {
        const t = (lang === "my" ? my : en).exchange,
          sections = exchangeStatementSections(command, lang, record),
          rows = sections.flatMap((s) => s.rows);
        expect(rows).toContainEqual([t.saleReference, "SALE-000001"]);
        expect(rows).toContainEqual([t.buybackReference, "BUY-000001"]);
        expect(rows).toContainEqual([t.netYway, "11"]);
        expect(rows).toContainEqual([t.chargeable, "15"]);
        expect(rows).toContainEqual([t.offset, "640,000"]);
        expect(rows).toContainEqual([t.customerPays, "297,500"]);
        expect(rows).toContainEqual([t.roundAdjustment, "-31.25"]);
      },
    );
    it(
      "uses receipt labels, escapes customer input and excludes internal costs in " +
        lang,
      () => {
        const c = {
            ...command,
            customer: {
              ...command.customer,
              name: "<script>PRIVATE_INPUT</script>",
            },
          },
          r = { ...record, prepared: { ...record.prepared, command: c } },
          html = exchangeStatementHtml(r, lang, "data:font/woff2;base64,AA==");
        expect(html).toContain("&lt;script&gt;PRIVATE_INPUT&lt;/script&gt;");
        expect(html).not.toContain("<script>");
        expect(html).not.toContain("required");
        expect(html).not.toContain("workshopCost");
        expect(html).not.toContain("supplierNote");
        expect(html).not.toContain("makingYway");
        expect(html).not.toContain("profitYway");
        expect(html).toContain("counter(page)");
        expect(html).toContain("SALE-000001 / BUY-000001");
        expect(html).toContain('class="payments"');
      },
    );
  }
  it("labels an unsaved review as unassigned rather than allocating references", () => {
    const rows = exchangeStatementSections(command, "en").flatMap(
      (s) => s.rows,
    );
    expect(rows).toContainEqual([
      en.exchange.saleReference,
      en.buyback.unassigned,
    ]);
    expect(rows).toContainEqual([
      en.exchange.buybackReference,
      en.buyback.unassigned,
    ]);
  });
});
