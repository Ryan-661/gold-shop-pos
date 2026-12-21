// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { DailyBooksPage } from "./DailyBooksPage";
import { i18n } from "../locales/i18n";
import {
  totalBookTransactions,
  type BookTransaction,
} from "../core/operations/dailyBooks";
import type {
  BookPrepared,
  BookWorkspace,
  DailyBooksApi,
} from "../services/dailyBooks";
const read = vi.fn<DailyBooksApi["read"]>(),
  prepare = vi.fn<DailyBooksApi["prepare"]>(),
  commit = vi.fn<DailyBooksApi["commit"]>(),
  recover = vi.fn<DailyBooksApi["recover"]>(),
  abandon = vi.fn<DailyBooksApi["abandon"]>();
const snapshot = {
  date: "2026-01-01",
  basis: "a".repeat(64),
  revision: "0",
  sourceIds: [],
  sourceDigest: "b".repeat(64),
  opening: null,
  cashIn: "0",
  cashOut: "0",
  expected: null,
  totals: totalBookTransactions([]),
};
const workspace: BookWorkspace = {
  today: snapshot.date,
  locked: false,
  day: {
    snapshot,
    events: [],
    entries: [],
    entryCount: 0,
    lastClose: null,
    closeStale: false,
  },
  dates: [snapshot.date],
  pending: null,
};
const prepared: BookPrepared = {
  id: "00000000-0000-0000-0000-000000000001",
  command: {
    retryId: "00000000-0000-0000-0000-000000000001",
    date: snapshot.date,
    operation: "open",
    amount: "1000",
    reason: "",
    expectedBasis: snapshot.basis,
    expectedRevision: "0",
  },
  snapshot,
};
const input = (id: string, value: string) =>
    fireEvent.change(document.getElementById(id)!, { target: { value } }),
  click = (id: string) => fireEvent.click(document.getElementById(id)!);
const mount = () =>
  render(
    <MemoryRouter>
      <DailyBooksPage />
    </MemoryRouter>,
  );
async function load() {
  input("book-passphrase", "synthetic-owner-password");
  click("book-load");
  await screen.findByText("Owner cash-book action");
}
beforeEach(async () => {
  localStorage.clear();
  await i18n.changeLanguage("en");
  vi.resetAllMocks();
  Object.defineProperty(window, "dailyBooks", {
    configurable: true,
    value: { read, prepare, commit, recover, abandon },
  });
  read.mockResolvedValue({ ok: true, value: workspace });
  prepare.mockResolvedValue({ ok: true, value: prepared });
  commit.mockResolvedValue({ ok: false, error: "authorization_denied" });
  recover.mockResolvedValue({ ok: false, error: "authorization_denied" });
});
afterEach(cleanup);
it("links cash sale refunds to their original sale and retains pawn destinations in both languages", async () => {
  const entries: BookTransaction[] = (
    ["sale", "sale_refund", "pawn_in", "pawn_refund"] as const
  ).map((kind) => ({
    id: kind,
    recordId: prepared.id,
    reference: kind,
    atUtc: "2026-01-01T05:00:00Z",
    customer: "TEST customer",
    item: "TEST ring",
    kind,
    cash: "220000",
    mmqr: "0",
    bank: "0",
    total: "220000",
    principal: kind.startsWith("pawn") ? "200000" : "0",
    interest: kind.startsWith("pawn") ? "20000" : "0",
  }));
  read.mockResolvedValue({
    ok: true,
    value: {
      ...workspace,
      day: { ...workspace.day, entries, entryCount: entries.length },
    },
  });
  mount();
  await load();
  for (const language of ["en", "my"]) {
    await act(() => i18n.changeLanguage(language));
    for (const entry of entries)
      expect(
        screen
          .getByRole("link", { name: entry.reference })
          .getAttribute("href"),
      ).toBe(
        entry.kind === "sale" || entry.kind === "sale_refund"
          ? `/sale-history/${entry.recordId}`
          : `/pawn?reference=${encodeURIComponent(entry.reference)}`,
      );
  }
});
it.each(["pawn_out", "pawn_in"] as const)(
  "renders preserved Myanmar/mixed-digit %s allocations in both languages",
  async (kind) => {
    const entry: BookTransaction = Object.freeze({
      id: "synthetic-payment",
      recordId: prepared.id,
      reference: "PAWN-000001",
      atUtc: "2026-01-01T05:00:00Z",
      customer: "TEST customer",
      item: "TEST ring",
      kind,
      cash: "၁000000",
      mmqr: "၂၀000",
      bank: "၃0000",
      total: "၁050000",
      principal: "၁050000",
      interest: "0",
    });
    const original = JSON.stringify(entry);
    read.mockResolvedValue({
      ok: true,
      value: {
        ...workspace,
        day: {
          ...workspace.day,
          snapshot: { ...snapshot, totals: totalBookTransactions([entry]) },
          entries: [entry],
          entryCount: 1,
        },
      },
    });
    mount();
    await load();
    for (const language of ["en", "my"]) {
      await act(() => i18n.changeLanguage(language));
      const row = screen
        .getByRole("link", { name: entry.reference })
        .closest("li")!;
      for (const amount of ["1,050,000", "1,000,000", "20,000", "30,000"])
        expect(row.textContent).toContain(amount);
    }
    expect(JSON.stringify(entry)).toBe(original);
  },
);
it("ignores an invalid browser pointer and recovers the authoritative encrypted pending journal", async () => {
  localStorage.setItem("pos-daily-books-pending-v1", "invalid pointer");
  read.mockResolvedValue({
    ok: true,
    value: {
      ...workspace,
      pending: { status: "prepared", prepared, available: true },
    },
  });
  mount();
  input("book-passphrase", "synthetic-owner-password");
  click("book-load");
  await screen.findByText("Review the original request");
  expect(read.mock.calls[0]![0].pendingId).toBeNull();
  expect(localStorage.getItem("pos-daily-books-pending-v1")).toBe(prepared.id);
});
it.each(["read", "recover"] as const)(
  "clears a lost-cancellation pointer only after authenticated %s verifies abandonment on restart",
  async (method) => {
    read.mockResolvedValueOnce({
      ok: true,
      value: {
        ...workspace,
        pending: { status: "prepared", prepared, available: true },
      },
    });
    mount();
    input("book-passphrase", "synthetic-owner-password");
    click("book-load");
    await screen.findByText("Review the original request");
    abandon.mockRejectedValueOnce(new Error("synthetic_lost_cancel_response"));
    input("book-passphrase", "synthetic-owner-password");
    click("book-abandon");
    await screen.findByText(/Outcome unknown/);
    expect(localStorage.getItem("pos-daily-books-pending-v1")).toBe(
      prepared.id,
    );
    cleanup();
    mount();
    if (method === "read")
      read.mockResolvedValueOnce({ ok: false, error: "authorization_denied" });
    input("book-passphrase", "incorrect-synthetic-password");
    click(method === "read" ? "book-load" : "book-recover");
    await screen.findByText(i18n.t("books.errors.authorization_denied"));
    expect(localStorage.getItem("pos-daily-books-pending-v1")).toBe(
      prepared.id,
    );
    expect(document.getElementById("book-prepare")).toBeNull();
    if (method === "read")
      read.mockResolvedValueOnce({
        ok: true,
        value: { ...workspace, pending: { status: "abandoned" } },
      });
    else
      recover.mockResolvedValueOnce({
        ok: true,
        value: { status: "abandoned" },
      });
    input("book-passphrase", "synthetic-owner-password");
    click(method === "read" ? "book-load" : "book-recover");
    await screen.findByText(i18n.t("books.cancelled"));
    expect(localStorage.getItem("pos-daily-books-pending-v1")).toBeNull();
    expect(document.getElementById("book-recover")).toBeNull();
    expect(document.querySelector("[data-book-review]")).toBeNull();
    expect(commit).not.toHaveBeenCalled();
    if (method === "recover") await load();
    expect(document.getElementById("book-prepare")).not.toBeNull();
  },
);
it.each(["book_unavailable", "book_storage_unavailable"] as const)(
  "keeps missing or contradictory recovery evidence locked through %s",
  async (error) => {
    localStorage.setItem("pos-daily-books-pending-v1", prepared.id);
    recover.mockResolvedValue({ ok: false, error });
    read.mockResolvedValue({ ok: false, error });
    mount();
    for (const action of ["book-recover", "book-load"]) {
      input("book-passphrase", "synthetic-owner-password");
      click(action);
      await screen.findByText(i18n.t(`books.errors.${error}`));
      expect(localStorage.getItem("pos-daily-books-pending-v1")).toBe(
        prepared.id,
      );
      expect(document.getElementById("book-prepare")).toBeNull();
    }
    expect(commit).not.toHaveBeenCalled();
  },
);
it("requires fresh owner input, captures complete request and requires review after prepare", async () => {
  mount();
  expect(
    (document.getElementById("book-load") as HTMLButtonElement).disabled,
  ).toBe(true);
  await load();
  input("book-amount", "၁00၀");
  input("book-passphrase", "synthetic-owner-password");
  click("book-prepare");
  await screen.findByText("Review the original request");
  expect(prepare.mock.calls[0]![0]).toMatchObject({
    date: snapshot.date,
    amount: "1000",
    expectedRevision: "0",
    expectedBasis: snapshot.basis,
  });
  expect(
    (document.getElementById("book-passphrase") as HTMLInputElement).value,
  ).toBe("");
  expect(
    (document.getElementById("book-commit") as HTMLButtonElement).disabled,
  ).toBe(true);
  expect(document.getElementById("book-amount")).toBeNull();
  click("book-reviewed");
  input("book-passphrase", "synthetic-owner-password");
  click("book-commit");
  await waitFor(() => expect(commit).toHaveBeenCalledTimes(1));
  expect(document.getElementById("book-review")).toBeNull();
  expect(document.querySelector("[data-book-review]")).not.toBeNull();
});
it("normal initial denial clears uncertainty but failed recovery after a lost response retains identity and lock", async () => {
  mount();
  await load();
  input("book-amount", "1000");
  input("book-passphrase", "synthetic-owner-password");
  prepare.mockResolvedValueOnce({ ok: false, error: "authorization_denied" });
  click("book-prepare");
  await screen.findByRole("alert");
  expect(document.getElementById("book-amount")).not.toBeNull();
  expect(localStorage.getItem("pos-daily-books-pending-v1")).toBeNull();
  input("book-passphrase", "synthetic-owner-password");
  prepare.mockRejectedValueOnce(new Error("synthetic_lost_response"));
  click("book-prepare");
  await screen.findByText(/Outcome unknown/);
  const id = localStorage.getItem("pos-daily-books-pending-v1");
  expect(id).toBeTruthy();
  input("book-passphrase", "incorrect-synthetic-password");
  click("book-recover");
  await waitFor(() =>
    expect(recover).toHaveBeenCalledWith(id, "incorrect-synthetic-password"),
  );
  expect(localStorage.getItem("pos-daily-books-pending-v1")).toBe(id);
  expect(document.getElementById("book-amount")).toBeNull();
});
it("recovers original prepared evidence on restart, keeps review explicit and language changes preserve it", async () => {
  localStorage.setItem("pos-daily-books-pending-v1", prepared.id);
  read.mockResolvedValue({
    ok: true,
    value: {
      ...workspace,
      pending: { status: "prepared", prepared, available: true },
    },
  });
  mount();
  input("book-passphrase", "synthetic-owner-password");
  click("book-load");
  await screen.findByText("Review the original request");
  expect(read.mock.calls[0]![0].pendingId).toBe(prepared.id);
  expect(
    (document.getElementById("book-reviewed") as HTMLInputElement).checked,
  ).toBe(false);
  await act(() => i18n.changeLanguage("my"));
  expect(document.querySelector("[data-book-review]")?.textContent).toContain(
    "1,000",
  );
  expect(localStorage.getItem("pos-daily-books-pending-v1")).toBe(prepared.id);
});
it("displays saved discrepancy and stale-close warning without changing transaction totals under search", async () => {
  const event = {
    id: prepared.id,
    revision: "1",
    command: {
      ...prepared.command,
      operation: "close" as const,
      amount: "900",
    },
    actorId: "owner",
    branchId: "branch",
    deviceId: "device",
    atUtc: "2026-01-01T05:00:00Z",
    before: { ...snapshot, opening: "1000", expected: "1000" },
    discrepancy: "-100",
  };
  read.mockResolvedValue({
    ok: true,
    value: {
      ...workspace,
      day: {
        ...workspace.day,
        snapshot: { ...snapshot, opening: "1000", expected: "1100" },
        lastClose: event,
        closeStale: true,
        events: [event],
      },
    },
  });
  mount();
  await load();
  expect(screen.getByText(/Out of date:/)).toBeTruthy();
  expect(document.querySelector("[data-book-close]")?.textContent).toContain(
    "-100",
  );
  input("book-search", "TEST");
  input("book-passphrase", "synthetic-owner-password");
  click("book-load");
  await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  expect(read.mock.calls[1]![0].search).toBe("TEST");
  expect(document.querySelector("[data-book-totals]")?.textContent).toContain(
    "1,100",
  );
});
it("empty/busy guards prevent duplicate actions and restore locks hide new writes", async () => {
  let finish!: (value: Awaited<ReturnType<DailyBooksApi["read"]>>) => void;
  read.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  mount();
  input("book-passphrase", "synthetic-owner-password");
  click("book-load");
  click("book-load");
  expect(read).toHaveBeenCalledTimes(1);
  await act(() => {
    finish({ ok: true, value: { ...workspace, locked: true } });
  });
  expect(document.getElementById("book-prepare")).toBeNull();
  expect(screen.getByText(/Recovery continuity is not confirmed/)).toBeTruthy();
});
