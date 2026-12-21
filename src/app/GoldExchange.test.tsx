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
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { i18n } from "../locales/i18n";
import en from "../locales/en.json";
import my from "../locales/my.json";
import { fixtureExchangeCommand } from "../core/gold/goldExchange.test-support";
import { createInventoryRegistration } from "../core/gold/inventoryRegistration";
import { fixtureInventoryDraft } from "../core/gold/inventoryRegistration.test-support";
import {
  fixtureBuybackCommand,
  fixtureBuybackEntry,
} from "../core/gold/customerBuyback.test-support";
import {
  captureExchangeCommand,
  exchangeReview,
} from "../core/gold/goldExchange";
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
      "keeps reference assignments unknown through lost commit and denied recovery in " +
        lang,
      async () => {
        await i18n.changeLanguage(lang);
        mount();
        auth();
        await screen.findByText(c.customer.name);
        const labels = lang === "my" ? my : en;
        expect(screen.getAllByText(labels.buyback.unassigned)).toHaveLength(2);
        click("exchange-review");
        commit.mockRejectedValueOnce(Error("synthetic_lost_response"));
        auth("exchange-commit");
        await screen.findByText(labels.exchange.uncertain);
        expect(screen.queryByText(labels.buyback.unassigned)).toBeNull();
        expect(
          screen.getAllByText(labels.buyback.referenceUnknown),
        ).toHaveLength(2);
        read.mockResolvedValueOnce({
          ok: false,
          error: "authorization_denied",
        });
        auth();
        await screen.findByText(labels.exchange.errors.authorization_denied);
        await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
        expect(
          screen.getAllByText(labels.buyback.referenceUnknown),
        ).toHaveLength(2);
        expect(localStorage.getItem("pos-gold-exchange-pending-v1")).toBe(
          c.retryId,
        );
        expect(document.getElementById("exchange-description")).toBeNull();
        read.mockResolvedValueOnce({ ok: true, value: w });
        auth();
        await waitFor(() =>
          expect(
            screen.queryByText(labels.buyback.referenceUnknown),
          ).toBeNull(),
        );
        expect(screen.getAllByText(labels.buyback.unassigned)).toHaveLength(2);
        expect(
          (document.getElementById("exchange-review") as HTMLInputElement)
            .checked,
        ).toBe(false);
      },
    );
    it(
      "identifies the saved new item and original old-gold source/voucher in recovered review in " +
        lang,
      async () => {
        await i18n.changeLanguage(lang);
        const entry = fixtureBuybackEntry({
          source: "own_voucher",
          originalReference: "TEST paper book 4 / page 2",
          voucherVerified: true,
        });
        const original = captureExchangeCommand({
          ...c,
          review: exchangeReview(
            c.review.sale,
            fixtureBuybackCommand(entry).review,
            c.review.atUtc,
          ),
        });
        read.mockResolvedValueOnce({
          ok: true,
          value: {
            ...w,
            pending: {
              status: "prepared",
              available: true,
              prepared: { ...p, command: original },
            },
          },
        });
        mount();
        auth();
        await screen.findByText(c.customer.name);
        const labels = lang === "my" ? my : en;
        const rows = within(
          document.querySelector("[data-exchange-prepared]") as HTMLElement,
        );
        expect(
          rows.getByText(labels.inventory.lookupCode).nextElementSibling
            ?.textContent,
        ).toBe(original.review.sale.item.lookupCode);
        expect(
          rows.getByText(labels.exchange.source).nextElementSibling
            ?.textContent,
        ).toBe(labels.buyback.sources.own_voucher);
        expect(
          rows.getByText(labels.buyback.originalReference).nextElementSibling
            ?.textContent,
        ).toBe(entry.originalReference);
        expect(rows.getAllByText(labels.buyback.unassigned)).toHaveLength(2);
        expect(
          (document.getElementById("exchange-commit") as HTMLButtonElement)
            .disabled,
        ).toBe(true);
        expect(prepare).not.toHaveBeenCalled();
        expect(commit).not.toHaveBeenCalled();
      },
    );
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
        const labels = lang === "my" ? my : en;
        expect(
          screen.getAllByText(labels.buyback.referenceUnknown),
        ).toHaveLength(2);
        expect(screen.queryByText(labels.buyback.unassigned)).toBeNull();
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
    it(
      "preselects an eligible shop item when navigated to /exchange?item=<id> in " +
        lang,
      async () => {
        await i18n.changeLanguage(lang);
        const itemId = "11111111-1111-4111-8111-111111111111";
        const preselected = createInventoryRegistration(
          fixtureInventoryDraft({
            title: "Preselected 15P Ring",
            purityId: "15-pae",
            measurements: {
              gross: null,
              stone: null,
              netGold: {
                unit: "traditional",
                components: { kyattha: "0", pae: "1", yway: "3" },
              },
            },
          }),
          {
            id: itemId,
            actorId: "owner",
            deviceId: "device",
            branchId: "branch-1",
            atUtc: "2026-10-18T01:00:00Z",
          },
        );
        const detail = vi.fn().mockResolvedValue({
          ok: true,
          value: { item: preselected, history: [], sale: null },
        });
        Object.defineProperty(window, "inventory", {
          configurable: true,
          value: {
            list: vi.fn().mockResolvedValue({
              ok: true,
              value: {
                items: [preselected],
                nextAfter: null,
                totals: {
                  knownNetGoldGrams:
                    preselected.measurements.netGold!.conversion.exactValue,
                  missingNetGold: 0,
                  itemCount: 1,
                },
              },
            }),
            detail,
            register: vi.fn(),
          },
        });
        read.mockResolvedValue({
          ok: true,
          value: { ...w, pending: null },
        });
        render(
          <MemoryRouter initialEntries={[`/exchange?item=${itemId}`]}>
            <GoldExchangePage />
          </MemoryRouter>,
        );
        auth();
        await waitFor(() => expect(detail).toHaveBeenCalledWith(itemId));
        expect(await screen.findByText("Preselected 15P Ring")).toBeTruthy();
        Reflect.deleteProperty(window, "inventory");
      },
    );
  }
});
