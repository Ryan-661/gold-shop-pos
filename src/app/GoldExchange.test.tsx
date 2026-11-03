// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { i18n } from "../locales/i18n";
import en from "../locales/en.json";
import my from "../locales/my.json";
import { fixtureExchangeCommand } from "../core/gold/goldExchange.test-support";
import type {
  GoldExchangeApi,
  PreparedExchange,
  SavedExchange,
  ExchangeWorkspace,
} from "../services/goldExchange";
import { GoldExchangePage } from "./GoldExchangePage";
const c = fixtureExchangeCommand(),
  p: PreparedExchange = {
    id: c.retryId,
    command: c,
    actorId: "owner",
    branchId: "branch-1",
    deviceId: "device",
    preparedAtUtc: c.review.atUtc,
  },
  record: SavedExchange = {
    id: p.id,
    prepared: p,
    saleId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    buybackId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    saleReference: "SALE-000001",
    buybackReference: "BUY-000001",
    atUtc: c.review.atUtc,
  };
const w: ExchangeWorkspace = {
  enabled: true,
  locked: false,
  records: [],
  pending: { status: "prepared", prepared: p, available: true },
  nextAfter: null,
};
const enter = (id: string, v: string) =>
    fireEvent.change(document.getElementById(id)!, { target: { value: v } }),
  click = (id: string) => fireEvent.click(document.getElementById(id)!);
const mount = () =>
  render(
    <MemoryRouter>
      <GoldExchangePage />
    </MemoryRouter>,
  );
function auth(id = "exchange-load") {
  enter("exchange-owner", "synthetic-owner-passphrase");
  click(id);
}
describe("bilingual protected exchange desk", () => {
  const read = vi.fn<GoldExchangeApi["read"]>(),
    review = vi.fn<GoldExchangeApi["review"]>(),
    prepare = vi.fn<GoldExchangeApi["prepare"]>(),
    commit = vi.fn<GoldExchangeApi["commit"]>(),
    recover = vi.fn<GoldExchangeApi["recover"]>(),
    abandon = vi.fn<GoldExchangeApi["abandon"]>(),
    print = vi.fn<GoldExchangeApi["print"]>();
  beforeEach(() => {
    localStorage.clear();
    for (const m of [read, review, prepare, commit, recover, abandon, print])
      m.mockReset();
    Object.defineProperty(window, "goldExchange", {
      configurable: true,
      value: { read, review, prepare, commit, recover, abandon, print },
    });
    read.mockResolvedValue({ ok: true, value: w });
  });
  afterEach(cleanup);
  for (const lang of ["en", "my"] as const) {
    it(
      "recovers complete original details and requires review/fresh authorization in " +
        lang,
      async () => {
        await i18n.changeLanguage(lang);
        mount();
        expect(screen.queryByText(c.customer.name)).toBeNull();
        auth();
        await screen.findByText(c.customer.name);
        const labels = (lang === "my" ? my : en).exchange;
        expect(screen.getByText(labels.offset)).toBeTruthy();
        expect(
          (document.getElementById("exchange-commit") as HTMLButtonElement)
            .disabled,
        ).toBe(true);
        click("exchange-review");
        commit.mockResolvedValue({ ok: true, value: record });
        auth("exchange-commit");
        await screen.findByText("SALE-000001");
        expect(screen.getByText("BUY-000001")).toBeTruthy();
        expect(commit).toHaveBeenCalledWith(
          c.retryId,
          true,
          "synthetic-owner-passphrase",
        );
        expect(document.querySelector("[data-exchange-prepared]")).toBeNull();
      },
    );
    it(
      "hides data and invalidates a delayed owner read on Lock in " + lang,
      async () => {
        await i18n.changeLanguage(lang);
        let finish!: (v: Awaited<ReturnType<GoldExchangeApi["read"]>>) => void;
        read.mockReturnValue(
          new Promise((r) => {
            finish = r;
          }),
        );
        mount();
        auth();
        click("exchange-lock");
        await act(async () => finish({ ok: true, value: w }));
        expect(screen.queryByText(c.customer.name)).toBeNull();
        expect(document.querySelector("[data-exchange-prepared]")).toBeNull();
      },
    );
    it(
      "keeps an uncertain commit locked through a denied retry and resolves after restart in " +
        lang,
      async () => {
        await i18n.changeLanguage(lang);
        const view = mount();
        auth();
        await screen.findByText(c.customer.name);
        click("exchange-review");
        commit.mockRejectedValueOnce(Error("synthetic_lost_response"));
        auth("exchange-commit");
        await screen.findByText((lang === "my" ? my : en).exchange.uncertain);
        commit.mockResolvedValueOnce({
          ok: false,
          error: "authorization_denied",
        });
        auth("exchange-commit");
        await waitFor(() => expect(commit).toHaveBeenCalledTimes(2));
        expect(document.querySelector("[data-exchange-prepared]")).toBeTruthy();
        expect(document.getElementById("exchange-description")).toBeNull();
        expect(localStorage.getItem("pos-gold-exchange-pending-v1")).toBe(
          c.retryId,
        );
        view.unmount();
        read.mockResolvedValue({
          ok: true,
          value: { ...w, pending: { status: "committed", record } },
        });
        mount();
        auth();
        await screen.findByText("SALE-000001");
        expect(screen.getByText("BUY-000001")).toBeTruthy();
        expect(commit).toHaveBeenCalledTimes(2);
        expect(localStorage.getItem("pos-gold-exchange-pending-v1")).toBeNull();
      },
    );
    it(
      "shows a restored request but keeps commit disabled before continuity in " +
        lang,
      async () => {
        await i18n.changeLanguage(lang);
        read.mockResolvedValue({
          ok: true,
          value: {
            ...w,
            locked: true,
            pending: { status: "prepared", prepared: p, available: false },
          },
        });
        mount();
        auth();
        await screen.findByText(c.customer.name);
        click("exchange-review");
        enter("exchange-owner", "synthetic-owner-passphrase");
        expect(
          (document.getElementById("exchange-commit") as HTMLButtonElement)
            .disabled,
        ).toBe(true);
        expect(prepare).not.toHaveBeenCalled();
        expect(commit).not.toHaveBeenCalled();
      },
    );
    it(
      "uses an Enter-submit print form with empty/busy guards in " + lang,
      async () => {
        await i18n.changeLanguage(lang);
        read.mockResolvedValue({
          ok: true,
          value: { ...w, pending: { status: "committed", record } },
        });
        mount();
        auth();
        await screen.findByText("SALE-000001");
        const button = document.getElementById(
          "exchange-print",
        ) as HTMLButtonElement;
        expect(button.disabled).toBe(true);
        let finish!: (v: Awaited<ReturnType<GoldExchangeApi["print"]>>) => void;
        print.mockReturnValue(
          new Promise((r) => {
            finish = r;
          }),
        );
        enter("exchange-print-owner", "synthetic-private-print-passphrase");
        const form = button.closest("form")!;
        fireEvent.submit(form);
        fireEvent.submit(form);
        expect(print).toHaveBeenCalledTimes(1);
        expect(print).toHaveBeenCalledWith(
          c.retryId,
          lang,
          "synthetic-private-print-passphrase",
        );
        expect(
          (document.getElementById("exchange-print-owner") as HTMLInputElement)
            .value,
        ).toBe("");
        await act(async () => finish({ ok: true, value: "cancelled" }));
        expect(button.disabled).toBe(true);
      },
    );
  }
});
