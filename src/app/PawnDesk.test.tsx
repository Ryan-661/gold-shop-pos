// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MemoryRouter, useNavigate } from "react-router-dom";
import { PawnDeskPage } from "./PawnDeskPage";
import { i18n } from "../locales/i18n";
import {
  pawnFixtureCommand,
  pawnFixtureState,
} from "../core/pawn/desk.test-support";
import {
  assessPawn,
  initialPawnState,
  planPawnAction,
} from "../core/pawn/desk";
import { exactRational } from "../core/common";
import type {
  PawnDeskApi,
  PawnPrepared,
  PawnDetail,
} from "../services/pawnDesk";
import { PawnSummary } from "./PawnSummary";
import { pawnTicketSections } from "../core/pawn/ticket";
const pass = "synthetic-ui-pawn-passphrase";
const prepare = vi.fn<PawnDeskApi["prepare"]>();
const commit = vi.fn<PawnDeskApi["commit"]>();
const recover = vi.fn<PawnDeskApi["recover"]>();
const list = vi.fn<PawnDeskApi["list"]>();
const scroll = vi.fn();
const command = pawnFixtureCommand();
const plan = planPawnAction(
  initialPawnState(pawnFixtureState().contract),
  command,
  "2026-01-01T05:00:00Z",
);
const prepared: PawnPrepared = { id: command.retryId, command, ...plan };
function input(id: string, value: string) {
  fireEvent.change(document.getElementById(id)!, { target: { value } });
}
function click(id: string) {
  fireEvent.click(document.getElementById(id)!);
}
async function load() {
  input("pawn-passphrase", pass);
  click("pawn-load");
  await screen.findByText("New pawn contract");
}
function mount() {
  return render(
    <MemoryRouter>
      <PawnDeskPage />
    </MemoryRouter>,
  );
}
function fill() {
  input("pawn-name", "TEST customer");
  input("pawn-address", "TEST village");
  input("pawn-description", "TEST ring");
  input("pawn-location", "TEST pouch");
  input("pawn-principal", "1000000");
  click("pawn-fill-cash");
  input("pawn-passphrase", pass);
}
beforeEach(async () => {
  window.localStorage.clear();
  await i18n.changeLanguage("en");
  vi.resetAllMocks();
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
    configurable: true,
    value: scroll,
  });
  list.mockResolvedValue({
    ok: true,
    value: { items: [], pending: [], recent: null, date: "2026-01-01" },
  });
  prepare.mockResolvedValue({ ok: true, value: prepared });
  commit.mockResolvedValue({
    ok: false,
    error: "authorization_denied",
    field: "record",
  });
  recover.mockResolvedValue({
    ok: false,
    error: "authorization_denied",
    field: "record",
  });
  Object.defineProperty(window, "pawnDesk", {
    configurable: true,
    value: {
      status: async () => ({
        enabled: true,
        date: "2026-01-01",
        locked: false,
      }),
      list,
      prepare,
      commit,
      recover,
    },
  });
});
afterEach(cleanup);
it.each(["en", "my"] as const)(
  "shows only outcome-unknown guidance after a lost commit response and denied recovery (%s)",
  async (language) => {
    commit.mockRejectedValue(new Error("synthetic_response_lost"));
    mount();
    await load();
    fill();
    click("pawn-prepare");
    await screen.findByRole("checkbox", { name: /reviewed/ });
    await act(() => i18n.changeLanguage(language));
    const readyHint = i18n.t("pawnDesk.reviewHint");
    expect(
      document.querySelector("[data-pawn-prepared]")?.textContent,
    ).toContain(readyHint);
    click("pawn-reviewed");
    input("pawn-passphrase", pass);
    click("pawn-commit");
    await waitFor(() =>
      expect(document.getElementById("pawn-field-error")).not.toBeNull(),
    );
    const review = () =>
      document.querySelector("[data-pawn-prepared]")!.textContent;
    expect(review()).not.toContain(readyHint);
    expect(review()).toContain(i18n.t("pawnDesk.uncertain"));
    expect(review()).toContain(i18n.t("pawnDesk.referenceUnknown"));
    expect(review()).not.toContain(i18n.t("pawnDesk.unassignedReference"));
    expect(
      document.getElementById("pawn-reviewed")?.hasAttribute("disabled"),
    ).toBe(true);
    input("pawn-passphrase", pass);
    click("pawn-recover");
    await waitFor(() =>
      expect(recover).toHaveBeenCalledWith(prepared.id, pass),
    );
    expect(review()).not.toContain(readyHint);
    expect(review()).toContain(i18n.t("pawnDesk.uncertain"));
    expect(commit).toHaveBeenCalledTimes(1);
  },
);
it.each(["en", "my"] as const)(
  "identifies the saved contract and captured rate while recovering a payment after restart (%s)",
  async (language) => {
    const contract = {
      ...pawnFixtureState().contract,
      policy: {
        ...pawnFixtureState().contract.policy,
        monthlyInterestRate: exactRational("1", "40"),
      },
    };
    const state = planPawnAction(
      initialPawnState(contract),
      command,
      "2026-01-01T05:00:00Z",
    ).state;
    const payment = pawnFixtureCommand("payment", 35, state.revision, "37500");
    const projected = planPawnAction(state, payment, "2026-02-05T05:00:00Z");
    const original: PawnPrepared = {
      id: payment.retryId,
      command: payment,
      ...projected,
    };
    list.mockResolvedValue({
      ok: true,
      value: {
        items: [],
        pending: [original],
        recent: original,
        date: "2026-02-05",
      },
    });
    recover.mockResolvedValue({
      ok: true,
      value: { status: "prepared", prepared: original, availableToday: true },
    });
    mount();
    await load();
    await act(() => i18n.changeLanguage(language));
    const review = () => document.querySelector("[data-pawn-prepared]")!;
    const expectIdentity = () => {
      const values = Array.from(review().querySelectorAll("dt"), (dt) => [
        dt.textContent,
        dt.nextElementSibling?.textContent,
      ]);
      expect(values).toContainEqual([
        i18n.t("pawnDesk.reference"),
        "PAWN-000001",
      ]);
      expect(values).toContainEqual([i18n.t("pawnDesk.rate"), "2.5"]);
    };
    expectIdentity();
    expect(review().textContent).not.toContain(i18n.t("pawnDesk.reviewHint"));
    input("pawn-passphrase", pass);
    click("pawn-recover");
    await waitFor(() =>
      expect(
        document.getElementById("pawn-reviewed")?.hasAttribute("disabled"),
      ).toBe(false),
    );
    expectIdentity();
    expect(review().textContent).toContain(i18n.t("pawnDesk.reviewHint"));
    expect(commit).not.toHaveBeenCalled();
    expect(prepare).not.toHaveBeenCalled();
  },
);
it("focuses and scrolls the actual invalid Yway component without marking valid components", async () => {
  mount();
  await load();
  fill();
  click("pawn-netGold-known");
  input("pawn-netGold-unit", "traditional");
  input("pawn-netGold-yway", "11.05");
  click("pawn-prepare");
  await waitFor(() =>
    expect(document.activeElement?.id).toBe("pawn-netGold-yway"),
  );
  expect(scroll).toHaveBeenCalled();
  expect(
    document.getElementById("pawn-netGold-yway")?.getAttribute("aria-invalid"),
  ).toBe("true");
  expect(
    document
      .getElementById("pawn-netGold-kyattha")
      ?.getAttribute("aria-invalid"),
  ).not.toBe("true");
  expect(prepare).not.toHaveBeenCalled();
});
it("requires a second review and fresh passphrase, uses form Enter semantics and prevents duplicate busy submissions", async () => {
  mount();
  await load();
  fill();
  fireEvent.submit(document.querySelector("form")!);
  await screen.findByRole("checkbox", { name: /reviewed/ });
  expect(
    (document.getElementById("pawn-passphrase") as HTMLInputElement).value,
  ).toBe("");
  expect(commit).not.toHaveBeenCalled();
  input("pawn-passphrase", pass);
  fireEvent.submit(document.querySelector("form")!);
  expect(commit).not.toHaveBeenCalled();
  click("pawn-reviewed");
  let resolve!: (v: Awaited<ReturnType<PawnDeskApi["commit"]>>) => void;
  commit.mockImplementation(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  fireEvent.submit(document.querySelector("form")!);
  fireEvent.submit(document.querySelector("form")!);
  expect(commit).toHaveBeenCalledTimes(1);
  await act(async () =>
    resolve({ ok: false, error: "authorization_denied", field: "record" }),
  );
  expect(
    document.getElementById("pawn-reviewed")?.hasAttribute("disabled"),
  ).toBe(true);
  expect(screen.getAllByRole("alert")[0]!.textContent).toBeTruthy();
  input("pawn-passphrase", pass);
  click("pawn-recover");
  await waitFor(() => expect(recover).toHaveBeenCalledWith(prepared.id, pass));
  expect(commit).toHaveBeenCalledTimes(1);
});
it("recovers encrypted-main-process pending evidence after restart without committing and preserves language changes", async () => {
  list.mockResolvedValue({
    ok: true,
    value: {
      items: [],
      pending: [prepared],
      recent: prepared,
      date: "2026-01-01",
    },
  });
  recover.mockResolvedValue({
    ok: true,
    value: { status: "prepared", prepared, availableToday: true },
  });
  mount();
  await load();
  expect(
    document.getElementById("pawn-reviewed")?.hasAttribute("disabled"),
  ).toBe(true);
  input("pawn-passphrase", pass);
  click("pawn-recover");
  await waitFor(() =>
    expect(
      document.getElementById("pawn-reviewed")?.hasAttribute("disabled"),
    ).toBe(false),
  );
  expect(commit).not.toHaveBeenCalled();
  await act(() => i18n.changeLanguage("my"));
  expect(document.querySelector("[data-pawn-prepared]")?.textContent).toContain(
    command.draft!.customer.name,
  );
  expect(
    document.querySelector("[data-pawn-prepared]")?.textContent,
  ).not.toContain("pawnDesk.");
  expect(
    window.localStorage.getItem("gold-shop-pos:pawn-request-pointer-v1") ?? "",
  ).not.toContain(command.draft!.customer.name);
});

function summaryFixture(): PawnDetail {
  const state = pawnFixtureState();
  const payment = {
    ...pawnFixtureCommand("payment", 0, "1", "220000"),
    principalIntent: "200000",
  };
  const paid = planPawnAction(state, payment, "2026-01-01T05:00:00Z");
  return {
    state: { ...state, revision: "3" },
    assessment: assessPawn(state, "2026-01-01"),
    events: [
      {
        id: "test-payment-1",
        contractId: payment.contractId,
        revision: "2",
        actorId: "test-owner",
        branchId: "test-branch",
        deviceId: "test-device",
        atUtc: "2026-01-01T05:00:00Z",
        command: payment,
        financial: paid.financial,
        dueDateAfter: paid.state.dueDate,
        principalAfter: paid.state.principal,
      },
    ],
    paymentReversals: [
      {
        id: "test-reversal-1",
        paymentEventId: "test-payment-1",
        revision: "3",
        atUtc: "2026-01-01T05:01:00Z",
        reason: "TEST pawn payment reversal",
        refund: "220000",
        principalRefunded: "200000",
        interestRefunded: "20000",
        principalAfter: "1000000",
        dueDateAfter: state.dueDate,
      },
    ],
  };
}

it.each(["en", "my"] as const)(
  "places current principal first and links the reversed payment to original full history (%s)",
  async (language) => {
    const detail = summaryFixture();
    const original = JSON.stringify(detail);
    list.mockResolvedValue({
      ok: true,
      value: { items: [detail], pending: [], recent: null, date: "2026-01-01" },
    });
    mount();
    await load();
    await act(() => i18n.changeLanguage(language));
    fireEvent.click(document.querySelector(".pawn-ledger-row")!);
    const summary = screen.getByRole("region", {
      name: i18n.t("pawnDesk.summaryTitle"),
    });
    expect(summary.querySelector("dt")?.textContent).toBe(
      i18n.t("pawnDesk.currentPrincipal"),
    );
    expect(summary.querySelector("dd")?.textContent).toBe("1,000,000");
    expect(
      summary.querySelector("[data-summary-historical]")?.textContent,
    ).toBe("800,000");
    expect(summary.querySelector("[data-summary-refund]")?.textContent).toBe(
      "220,000",
    );
    expect(summary.textContent).toContain(
      i18n.t("pawnDesk.latestReversedPayment"),
    );
    expect(summary.textContent).toContain(
      i18n.t("pawnDesk.reversedPaymentPrincipal"),
    );
    const links = within(summary).getAllByRole("link");
    expect(links.map((a) => a.getAttribute("href"))).toEqual([
      "#pawn-event-test-payment-1",
      "#pawn-reversal-test-reversal-1",
    ]);
    for (const link of links) {
      const target = document.querySelector(link.getAttribute("href")!)!;
      expect(
        summary.compareDocumentPosition(target) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      fireEvent.click(link);
      expect(document.activeElement).toBe(target);
    }
    const history = pawnTicketSections(detail, language).find(
      (s) => s.id === "history",
    )!;
    for (const [index, id] of history.rowIds!.entries()) {
      expect(
        document.getElementById(id)?.querySelector("dt")?.textContent,
      ).toBe(history.rows[index]![0]);
      expect(
        document.getElementById(id)?.querySelector("dd")?.textContent,
      ).toBe(history.rows[index]![1]);
    }
    expect(JSON.stringify(detail)).toBe(original);
    expect(prepare).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();
    expect(summary.textContent).not.toContain("pawnDesk.");
  },
);

it.each(["en", "my"] as const)(
  "omits reversal fields without a reversal, including absent history (%s)",
  async (language) => {
    await i18n.changeLanguage(language);
    const fixture = summaryFixture();
    const detail: PawnDetail = {
      state: fixture.state,
      assessment: fixture.assessment,
      events: fixture.events,
    };
    const view = render(<PawnSummary detail={{ ...detail, events: [] }} />);
    expect(
      view.container.querySelector("[data-summary-current]")?.textContent,
    ).toBe("1,000,000");
    expect(
      view.container.querySelector("[data-summary-historical]"),
    ).toBeNull();
    expect(view.container.querySelector("[data-summary-refund]")).toBeNull();
    view.rerender(<PawnSummary detail={{ ...detail, paymentReversals: [] }} />);
    expect(view.container.querySelectorAll("dd")).toHaveLength(1);
    expect(screen.queryByRole("link")).toBeNull();
  },
);

it.each(["en", "my"] as const)(
  "shows missing linked payment evidence as unknown rather than a zero or another payment (%s)",
  async (language) => {
    await i18n.changeLanguage(language);
    const detail = summaryFixture();
    const other = {
      ...detail.events[0]!,
      id: "different-payment",
      principalAfter: "0",
    };
    const view = render(
      <PawnSummary detail={{ ...detail, events: [other] }} />,
    );
    expect(
      view.container.querySelector("[data-summary-historical]")?.textContent,
    ).toBe(i18n.t("pawnDesk.unknown"));
    expect(
      view.container.querySelector("[data-summary-refund]")?.textContent,
    ).toBe("220,000");
    expect(view.container.textContent).toContain("test-payment-1");
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.getByRole("link").getAttribute("href")).toBe(
      "#pawn-reversal-test-reversal-1",
    );
  },
);

it.each(["en", "my"] as const)(
  "uses the latest reversal by revision and its exact payment, independent of later events or array order (%s)",
  async (language) => {
    await i18n.changeLanguage(language);
    const detail = summaryFixture();
    const first = detail.events[0]!;
    const latest = {
      ...first,
      id: "latest-reversed-payment",
      revision: "8",
      principalAfter: "600000",
    };
    const view = render(
      <PawnSummary
        detail={{
          ...detail,
          state: { ...detail.state, principal: "700000" },
          events: [
            first,
            latest,
            {
              ...first,
              id: "later-payment",
              revision: "11",
              principalAfter: "700000",
            },
          ],
          paymentReversals: [
            {
              ...detail.paymentReversals![0]!,
              id: "latest-reversal",
              paymentEventId: latest.id,
              revision: "9",
              refund: "420000",
            },
            ...detail.paymentReversals!,
          ],
        }}
      />,
    );
    expect(
      view.container.querySelector("[data-summary-current]")?.textContent,
    ).toBe("700,000");
    expect(
      view.container.querySelector("[data-summary-historical]")?.textContent,
    ).toBe("600,000");
    expect(
      view.container.querySelector("[data-summary-refund]")?.textContent,
    ).toBe("420,000");
    expect(screen.getAllByRole("link")[0]?.getAttribute("href")).toBe(
      "#pawn-event-latest-reversed-payment",
    );
  },
);

it.each(["en", "my"] as const)(
  "retains known zero principal and the original history link for a reversed full settlement (%s)",
  async (language) => {
    const original = summaryFixture();
    const command = pawnFixtureCommand("redeem", 0, "1", "1020000");
    const settlement = planPawnAction(
      pawnFixtureState(),
      command,
      "2026-01-01T05:00:00Z",
    );
    expect(settlement.state.principal).toBe("0");
    const detail: PawnDetail = {
      ...original,
      events: [
        {
          ...original.events[0]!,
          command,
          financial: settlement.financial,
          principalAfter: settlement.state.principal,
        },
      ],
      paymentReversals: [
        {
          ...original.paymentReversals![0]!,
          refund: "1020000",
          principalRefunded: "1000000",
          interestRefunded: "20000",
        },
      ],
    };
    const before = JSON.stringify(detail);
    list.mockResolvedValue({
      ok: true,
      value: { items: [detail], pending: [], recent: null, date: "2026-01-01" },
    });
    mount();
    await load();
    await act(() => i18n.changeLanguage(language));
    fireEvent.click(document.querySelector(".pawn-ledger-row")!);
    const summary = screen.getByRole("region", {
      name: i18n.t("pawnDesk.summaryTitle"),
    });
    expect(summary.querySelector("[data-summary-current]")?.textContent).toBe(
      "1,000,000",
    );
    expect(summary.querySelector("[data-summary-refund]")?.textContent).toBe(
      "1,020,000",
    );
    expect(
      summary.querySelector("[data-summary-historical]")?.textContent,
    ).toBe("0");
    expect(summary.textContent).not.toContain(i18n.t("pawnDesk.unknown"));
    const link = within(summary)
      .getAllByRole("link")
      .find((a) => a.getAttribute("href") === "#pawn-event-test-payment-1");
    expect(link).toBeDefined();
    const target = document.getElementById("pawn-event-test-payment-1");
    expect(target?.textContent).toContain(
      i18n.t("pawnDesk.eventLabels.redeem"),
    );
    expect(target?.textContent).toContain(
      `${i18n.t("pawnDesk.historicalPrincipal")}: 0`,
    );
    fireEvent.click(link!);
    expect(document.activeElement).toBe(target);
    expect(JSON.stringify(detail)).toBe(before);
    expect(prepare).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();
  },
);

it.each(["en", "my"] as const)(
  "pre-populates search from ?reference=, auto-selects the matching pawn contract on load, and links to Owner Corrections (%s)",
  async (language) => {
    await act(() => i18n.changeLanguage(language));
    const detail = summaryFixture();
    list.mockResolvedValue({
      ok: true,
      value: { items: [detail], pending: [], recent: null, date: "2026-01-01" },
    });
    render(
      <MemoryRouter initialEntries={["/pawn?reference=PAWN-000001"]}>
        <PawnDeskPage />
      </MemoryRouter>,
    );
    expect(
      (document.getElementById("pawn-search") as HTMLInputElement).value,
    ).toBe("PAWN-000001");
    input("pawn-passphrase", pass);
    click("pawn-load");
    await waitFor(() =>
      expect(document.querySelector("[data-pawn-detail]")).not.toBeNull(),
    );
    expect(list).toHaveBeenCalledWith("PAWN-000001", pass);
    const detailSection = document.querySelector(
      "[data-pawn-detail]",
    ) as HTMLElement;
    expect(detailSection.querySelector("h2")?.textContent).toBe("PAWN-000001");
    const correctionsLink = within(detailSection).getByRole("link", {
      name: i18n.t("corrections.title"),
    });
    expect(correctionsLink.getAttribute("href")).toBe(
      "/corrections?kind=pawn&reference=PAWN-000001",
    );
  },
);

function ChangePawnReference() {
  const navigate = useNavigate();
  return (
    <button
      type="button"
      id="change-pawn-reference"
      onClick={() => navigate("/pawn?reference=PAWN-000002")}
    />
  );
}

it.each(["en", "my"] as const)(
  "synchronizes pawn search and clears stale selection when ?reference= changes while mounted (%s)",
  async (language) => {
    await act(() => i18n.changeLanguage(language));
    const first = summaryFixture();
    const second: PawnDetail = {
      ...first,
      state: {
        ...first.state,
        contract: {
          ...first.state.contract,
          id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          reference: "PAWN-000002",
        },
      },
    };
    list.mockImplementation(async (query) => ({
      ok: true,
      value: {
        items: query === "PAWN-000002" ? [second] : [first],
        pending: [],
        recent: null,
        date: "2026-01-01",
      },
    }));
    render(
      <MemoryRouter initialEntries={["/pawn?reference=PAWN-000001"]}>
        <ChangePawnReference />
        <PawnDeskPage />
      </MemoryRouter>,
    );
    expect(
      (document.getElementById("pawn-search") as HTMLInputElement).value,
    ).toBe("PAWN-000001");
    input("pawn-passphrase", pass);
    click("pawn-load");
    await waitFor(() =>
      expect(document.querySelector("[data-pawn-detail] h2")?.textContent).toBe(
        "PAWN-000001",
      ),
    );

    click("change-pawn-reference");
    await waitFor(() =>
      expect(
        (document.getElementById("pawn-search") as HTMLInputElement).value,
      ).toBe("PAWN-000002"),
    );
    expect(document.querySelector("[data-pawn-detail]")).toBeNull();

    input("pawn-passphrase", pass);
    click("pawn-load");
    await waitFor(() =>
      expect(document.querySelector("[data-pawn-detail] h2")?.textContent).toBe(
        "PAWN-000002",
      ),
    );
    expect(list).toHaveBeenLastCalledWith("PAWN-000002", pass);
  },
);
