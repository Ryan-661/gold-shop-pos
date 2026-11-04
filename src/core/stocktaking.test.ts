import { expect, it, vi } from "vitest";
import { captureCountCommand, countReport } from "./stocktaking";
import { stocktakingHtml, stocktakingRows } from "./stocktakingReport";
import { fixtureStockCount } from "./stocktaking.test-support";
const retryId = "33333333-3333-4333-8333-333333333333";
it.each([
  null,
  undefined,
  true,
  12,
  () => {},
  Symbol("x"),
  [],
  new String("start"),
  { operation: "start", retryId, extra: true },
  { operation: "finalize", retryId, countId: retryId, reviewed: false },
  { operation: "scan", retryId, countId: retryId, code: "\n" },
])("rejects malformed count commands without coercion", (input) => {
  expect(() => captureCountCommand(input)).toThrow();
});
it("never invokes ordinary getters or conversion hooks and rejects inherited fields", () => {
  const hook = vi.fn(() => {
    throw Error("must_not_run");
  });
  for (const input of [
    {
      get operation() {
        return hook();
      },
    },
    {
      operation: "scan",
      retryId,
      countId: retryId,
      code: { toString: hook, valueOf: hook, [Symbol.toPrimitive]: hook },
    },
    Object.assign(Object.create({ operation: "start" }), { retryId }),
  ])
    expect(() => captureCountCommand(input)).toThrow();
  expect(hook).not.toHaveBeenCalled();
});
it("copies commands, retains original scan text and counts duplicate scans only once", () => {
  const input = {
      operation: "scan",
      retryId,
      countId: retryId,
      code: "  TEST မြန်မာ  ",
    },
    c = captureCountCommand(input);
  input.code = "changed";
  expect(c).toMatchObject({ code: "  TEST မြန်မာ  " });
  expect(Object.isFrozen(c)).toBe(true);
  const count = fixtureStockCount(),
    item = count.expected[0]!;
  const report = countReport({
    ...count,
    observations: [
      {
        id: retryId,
        code: item.lookupCode,
        kind: "found",
        itemId: item.id,
        atUtc: count.startedAtUtc,
      },
      {
        id: retryId,
        code: item.lookupCode,
        kind: "duplicate",
        itemId: item.id,
        atUtc: count.startedAtUtc,
      },
    ],
  });
  expect(report.foundTotals).toEqual({
    pieces: 1,
    knownGrams: { numerator: "1403", denominator: "1000" },
    unknown: 0,
  });
  expect(report.missing).toHaveLength(0);
});
it.each(["en", "my"] as const)(
  "prints complete %s report with safe labels and no supplier/cost/profit fields",
  (language) => {
    const count = fixtureStockCount(),
      rows = stocktakingRows(count, language),
      html = stocktakingHtml(
        count,
        language,
        "data:font/woff2;base64,dGVzdA==",
      );
    expect(rows[0]![3]).toBe("1.403");
    expect(html).toContain(count.id);
    expect(html).toContain("counter(page)");
    expect(html).toContain("counter(pages)");
    expect(html).toContain(count.expected[0]!.lookupCode);
    expect(html).not.toContain("PRIVATE supplier");
    expect(html).not.toContain("10000");
    expect(html).not.toContain("workshopCost");
    expect(html).toContain(
      language === "en" ? "Stocktaking" : "လက်ကျန်ပစ္စည်း စာရင်းစစ်ခြင်း",
    );
    const escaped = stocktakingHtml(
      {
        ...count,
        expected: [
          {
            ...count.expected[0]!,
            draft: {
              ...count.expected[0]!.draft,
              title: "<script>private()</script>",
            },
          },
        ],
      },
      language,
      "",
    );
    expect(escaped).toContain("&lt;script&gt;");
    expect(escaped).not.toContain("<script>");
  },
);
