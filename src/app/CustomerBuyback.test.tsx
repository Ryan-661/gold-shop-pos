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
import {
  fixtureBuybackCommand,
  fixtureBuybackEntry,
} from "../core/gold/customerBuyback.test-support";
import type {
  CustomerBuybackApi,
  PreparedBuyback,
  SavedBuyback,
  BuybackWorkspace,
} from "../services/customerBuyback";
import {
  CustomerBuybackPage,
  SavedBuybackVoucher,
} from "./CustomerBuybackPage";
import { DisplayPreferencesProvider } from "./DisplayPreferences";
import { saveBuybackPending, readBuybackPending } from "./buybackPending";
const c = fixtureBuybackCommand();
const p: PreparedBuyback = {
  id: c.retryId,
  command: c,
  linkedSale: null,
  actorId: "owner",
  branchId: "branch-1",
  deviceId: "device",
  preparedAtUtc: c.review.atUtc,
};
const record: SavedBuyback = {
  id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  holdingId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  reference: "BUY-000001",
  counter: "1",
  prepared: p,
  atUtc: c.review.atUtc,
};
const workspace: BuybackWorkspace = {
  today: c.review.date,
  enabled: true,
  locked: false,
  records: [],
  count: 0,
  nextAfter: null,
  pending: null,
};
function mount() {
  return render(
    <MemoryRouter>
      <DisplayPreferencesProvider>
        <CustomerBuybackPage />
      </DisplayPreferencesProvider>
    </MemoryRouter>,
  );
}
function enter(id: string, value: string) {
  fireEvent.change(document.getElementById(id)!, { target: { value } });
}
function click(id: string) {
  fireEvent.click(document.getElementById(id)!);
}
function password() {
  enter("buyback-passphrase", "synthetic-owner-passphrase");
}
describe("Customer buyback bilingual unsaved / protected flow", () => {
  const read = vi.fn<CustomerBuybackApi["read"]>(),
    review = vi.fn<CustomerBuybackApi["review"]>(),
    prepare = vi.fn<CustomerBuybackApi["prepare"]>(),
    commit = vi.fn<CustomerBuybackApi["commit"]>(),
    recover = vi.fn<CustomerBuybackApi["recover"]>(),
    abandon = vi.fn<CustomerBuybackApi["abandon"]>(),
    print = vi.fn<CustomerBuybackApi["print"]>();
  beforeEach(() => {
    localStorage.clear();
    for (const mock of [read, review, prepare, commit, recover, abandon, print])
      mock.mockReset();
    Object.defineProperty(window, "customerBuyback", {
      configurable: true,
      value: { read, review, prepare, commit, recover, abandon, print },
    });
    read.mockResolvedValue({ ok: true, value: workspace });
    review.mockResolvedValue({ ok: true, value: c.review });
    prepare.mockImplementation(async (command) => ({
      ok: true,
      value: { ...p, id: command.retryId, command },
    }));
    commit.mockResolvedValue({ ok: true, value: record });
  });
  afterEach(() => {
    cleanup();
    delete (window as { customerBuyback?: CustomerBuybackApi }).customerBuyback;
  });
  for (const language of ["en", "my"] as const) {
    it(`${language}: requires owner inspection, reviews exact price, retains price on customer/payment edits and saves once`, async () => {
      await i18n.changeLanguage(language);
      mount();
      expect(document.getElementById("buyback-description")).toBeNull();
      password();
      click("buyback-load");
      await waitFor(() =>
        expect(document.getElementById("buyback-description")).toBeTruthy(),
      );
      enter("buyback-description", "TEST used ring");
      click("buyback-netGold-known");
      enter("buyback-netGold-unit", "traditional");
      enter("buyback-netGold-pae", "1");
      enter("buyback-netGold-yway", "3");
      click("buyback-grade-verified");
      enter("buyback-deduction", "4500");
      enter("buyback-deduction-reason", "TEST deduction");
      click("buyback-calculate");
      await waitFor(() =>
        expect(
          document.querySelector("[data-buyback-price]")!.textContent,
        ).toContain("640,000"),
      );
      expect(review.mock.calls[0]![0]).toMatchObject({
        measurements: {
          gross: null,
          stone: null,
          netGold: {
            unit: "traditional",
            components: { kyattha: "0", pae: "1", yway: "3" },
          },
        },
      });
      enter("buyback-seller", "TEST seller");
      enter("buyback-address", "TEST village");
      enter("buyback-cash", "၆40000");
      click("buyback-entitled");
      click("buyback-paid");
      expect(document.querySelector("[data-buyback-price]")).toBeTruthy();
      password();
      click("buyback-prepare");
      await waitFor(() =>
        expect(document.querySelector("[data-buyback-prepared]")).toBeTruthy(),
      );
      expect(prepare.mock.calls[0]![0].payment.cash).toBe("၆40000");
      expect(document.getElementById("buyback-description")).toBeNull();
      expect(
        (document.getElementById("buyback-commit") as HTMLButtonElement)
          .disabled,
      ).toBe(true);
      click("buyback-reviewed");
      password();
      click("buyback-commit");
      await waitFor(() =>
        expect(document.querySelector("[data-buyback-voucher]")).toBeTruthy(),
      );
      expect(screen.getAllByText(/BUY-000001/).length).toBeGreaterThan(0);
      expect(commit).toHaveBeenCalledTimes(1);
      expect(localStorage.getItem("pos-buyback-pending-v1")).toBeNull();
      expect(
        (document.getElementById("buyback-passphrase") as HTMLInputElement)
          .value,
      ).toBe("");
    });
    it(`${language}: calculation edits invalidate the price and malformed net/grade evidence cannot prepare`, async () => {
      await i18n.changeLanguage(language);
      mount();
      password();
      click("buyback-load");
      await waitFor(() =>
        expect(document.getElementById("buyback-description")).toBeTruthy(),
      );
      click("buyback-calculate");
      await waitFor(() =>
        expect(document.querySelector("[data-buyback-price]")).toBeTruthy(),
      );
      enter("buyback-negotiated", "640500");
      expect(document.querySelector("[data-buyback-price]")).toBeNull();
      password();
      click("buyback-prepare");
      expect(prepare).not.toHaveBeenCalled();
    });
    it(`${language}: restart recovery shows the original evidence, preserves uncertainty through denials and does not finalize`, async () => {
      await i18n.changeLanguage(language);
      saveBuybackPending(p.id);
      recover
        .mockResolvedValueOnce({ ok: false, error: "authorization_denied" })
        .mockResolvedValueOnce({
          ok: true,
          value: { status: "prepared", prepared: p, available: true },
        });
      read.mockResolvedValue({
        ok: true,
        value: {
          ...workspace,
          pending: { status: "prepared", prepared: p, available: true },
        },
      });
      mount();
      expect(document.getElementById("buyback-description")).toBeNull();
      password();
      click("buyback-recover");
      await waitFor(() =>
        expect(
          screen.getByText(i18n.t("buyback.errors.authorization_denied")),
        ).toBeTruthy(),
      );
      expect(localStorage.getItem("pos-buyback-pending-v1")).toBe(p.id);
      expect(screen.getByText(i18n.t("buyback.uncertain"))).toBeTruthy();
      password();
      click("buyback-recover");
      await waitFor(() =>
        expect(
          document.querySelector("[data-buyback-prepared]")!.textContent,
        ).toContain("TEST seller"),
      );
      expect(
        document.querySelector("[data-buyback-prepared]")!.textContent,
      ).toContain("640,000");
      expect(commit).not.toHaveBeenCalled();
      expect(document.getElementById("buyback-description")).toBeNull();
    });
    it(`${language}: lost commit response stays locked and authenticated recovery returns the original saved purchase`, async () => {
      await i18n.changeLanguage(language);
      saveBuybackPending(p.id);
      read.mockResolvedValue({
        ok: true,
        value: {
          ...workspace,
          pending: { status: "prepared", prepared: p, available: true },
        },
      });
      commit.mockRejectedValueOnce(Error("synthetic response lost"));
      recover
        .mockResolvedValueOnce({ ok: false, error: "authorization_denied" })
        .mockResolvedValueOnce({
          ok: true,
          value: { status: "committed", record },
        });
      mount();
      password();
      click("buyback-load");
      await waitFor(() =>
        expect(document.getElementById("buyback-reviewed")).toBeTruthy(),
      );
      click("buyback-reviewed");
      password();
      click("buyback-commit");
      await waitFor(() =>
        expect(
          screen.getAllByText(i18n.t("buyback.uncertain")).length,
        ).toBeGreaterThan(0),
      );
      expect(localStorage.getItem("pos-buyback-pending-v1")).toBe(p.id);
      password();
      click("buyback-recover");
      await waitFor(() =>
        expect(
          screen.getByText(i18n.t("buyback.errors.authorization_denied")),
        ).toBeTruthy(),
      );
      expect(localStorage.getItem("pos-buyback-pending-v1")).toBe(p.id);
      password();
      click("buyback-recover");
      await waitFor(() =>
        expect(document.querySelector("[data-buyback-voucher]")).toBeTruthy(),
      );
      expect(commit).toHaveBeenCalledTimes(1);
      expect(prepare).not.toHaveBeenCalled();
    });
    it(`${language}: restored profile without localStorage pointer synchronizes pending journal, keeps intake locked and finalizes once`, async () => {
      await i18n.changeLanguage(language);
      expect(localStorage.getItem("pos-buyback-pending-v1")).toBeNull();
      read
        .mockResolvedValueOnce({
          ok: true,
          value: {
            ...workspace,
            locked: true,
            pending: { status: "prepared", prepared: p, available: false },
          },
        })
        .mockResolvedValueOnce({
          ok: true,
          value: {
            ...workspace,
            locked: false,
            pending: { status: "prepared", prepared: p, available: true },
          },
        });
      mount();
      password();
      click("buyback-load");
      await waitFor(() =>
        expect(document.querySelector("[data-buyback-prepared]")).toBeTruthy(),
      );
      expect(localStorage.getItem("pos-buyback-pending-v1")).toBe(p.id);
      expect(document.getElementById("buyback-description")).toBeNull();
      click("buyback-reviewed");
      password();
      expect(
        (document.getElementById("buyback-commit") as HTMLButtonElement)
          .disabled,
      ).toBe(true);
      expect(
        (document.getElementById("buyback-abandon") as HTMLButtonElement)
          .disabled,
      ).toBe(true);
      click("buyback-load");
      await waitFor(() =>
        expect(
          (document.getElementById("buyback-reviewed") as HTMLInputElement)
            .checked,
        ).toBe(false),
      );
      click("buyback-reviewed");
      password();
      click("buyback-commit");
      await waitFor(() =>
        expect(document.querySelector("[data-buyback-voucher]")).toBeTruthy(),
      );
      expect(commit).toHaveBeenCalledWith(
        p.id,
        true,
        "synthetic-owner-passphrase",
      );
      expect(localStorage.getItem("pos-buyback-pending-v1")).toBeNull();
    });
    it(`${language}: a delayed protected read cannot reopen a locked view`, async () => {
      await i18n.changeLanguage(language);
      let resolve!: (
        result: Awaited<ReturnType<CustomerBuybackApi["read"]>>,
      ) => void;
      read.mockReturnValueOnce(
        new Promise((yes) => {
          resolve = yes;
        }),
      );
      mount();
      password();
      click("buyback-load");
      click("buyback-lock");
      await act(async () =>
        resolve({ ok: true, value: { ...workspace, records: [record] } }),
      );
      expect(document.querySelector("[data-buyback-history]")).toBeNull();
      expect(screen.queryByText(/TEST seller/)).toBeNull();
    });
    it(`${language}: Enter prints only the saved voucher with empty/busy guards and fresh credential clearing`, async () => {
      await i18n.changeLanguage(language);
      let resolve!: (
        result: Awaited<ReturnType<CustomerBuybackApi["print"]>>,
      ) => void;
      print.mockReturnValueOnce(
        new Promise((yes) => {
          resolve = yes;
        }),
      );
      render(
        <MemoryRouter>
          <SavedBuybackVoucher record={record} />
        </MemoryRouter>,
      );
      const input = document.getElementById(
          "buyback-print-passphrase",
        ) as HTMLInputElement,
        form = input.closest("form")!;
      fireEvent.submit(form);
      expect(print).not.toHaveBeenCalled();
      enter("buyback-print-passphrase", "synthetic-owner-passphrase");
      fireEvent.submit(form);
      fireEvent.submit(form);
      expect(print).toHaveBeenCalledTimes(1);
      expect(input.value).toBe("");
      await act(async () => resolve({ ok: true, value: "cancelled" }));
      expect(screen.getByText(i18n.t("buyback.printCancelled"))).toBeTruthy();
      expect(commit).not.toHaveBeenCalled();
    });
    it(`${language}: links verified own-shop buybacks directly to their saved software sale`, async () => {
      await i18n.changeLanguage(language);
      const ownShopCommand = fixtureBuybackCommand(
        fixtureBuybackEntry({
          source: "own_voucher",
          originalReference: "SALE-000001",
          voucherVerified: true,
        }),
      );
      const ownShopRecord: SavedBuyback = {
        ...record,
        prepared: {
          ...record.prepared,
          command: ownShopCommand,
          linkedSale: {
            id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
            reference: "SALE-000001",
            digest: "synthetic-linked-sale-digest",
          },
        },
      };
      render(
        <MemoryRouter>
          <SavedBuybackVoucher record={ownShopRecord} />
        </MemoryRouter>,
      );
      const link = screen.getByRole("link", {
        name: `${i18n.t("corrections.originalRecord")} (SALE-000001)`,
      });
      expect(link.getAttribute("href")).toBe(
        "/sale-history/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      );
    });
    it(`${language}: shows a known paper voucher reference without linking it to software history`, async () => {
      await i18n.changeLanguage(language);
      const paperRecord: SavedBuyback = {
        ...record,
        prepared: {
          ...record.prepared,
          command: fixtureBuybackCommand(
            fixtureBuybackEntry({
              source: "own_unverified",
              originalReference: "BOOK-12",
              voucherVerified: false,
            }),
          ),
          linkedSale: null,
        },
      };
      render(
        <MemoryRouter>
          <SavedBuybackVoucher record={paperRecord} />
        </MemoryRouter>,
      );
      expect(document.body.textContent).toContain("BOOK-12");
      expect(document.querySelector('a[href^="/sale-history/"]')).toBeNull();
      expect(
        document.querySelector('a[href*="/sale-history?reference="]'),
      ).toBeNull();
    });
  }
  it("has Unicode Burmese key parity and fails closed on corrupt or unavailable pointer storage", () => {
    expect(Object.keys(en.buyback)).toEqual(Object.keys(my.buyback));
    expect(JSON.stringify(my.buyback)).not.toMatch(/\uFFFD|\?\?\?/);
    localStorage.setItem("pos-buyback-pending-v1", "not a request");
    expect(readBuybackPending().blocked).toBe(true);
    const get = vi
      .spyOn(Storage.prototype, "getItem")
      .mockImplementation(() => {
        throw Error("synthetic storage unavailable");
      });
    expect(readBuybackPending().blocked).toBe(true);
    get.mockRestore();
  });
});
