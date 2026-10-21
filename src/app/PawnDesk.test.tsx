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
import { PawnDeskPage } from "./PawnDeskPage";
import { i18n } from "../locales/i18n";
import {
  pawnFixtureCommand,
  pawnFixtureState,
} from "../core/pawn/desk.test-support";
import { initialPawnState, planPawnAction } from "../core/pawn/desk";
import { exactRational } from "../core/common";
import type { PawnDeskApi, PawnPrepared } from "../services/pawnDesk";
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
