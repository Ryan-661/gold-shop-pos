// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import { JewelryCheckoutPage } from "./JewelryCheckoutPage";
import {
  JewelrySaleHistoryPage,
  SavedSaleVoucher,
} from "./JewelrySaleHistoryPage";
import type { JewelrySaleApi, SavedJewelrySale } from "../services/jewelrySale";
import {
  fixtureSaleCommand,
  fixtureSaleReview,
} from "../core/gold/jewelryCheckout.test-support";
import {
  clearSalePending,
  readSalePending,
  saveSalePending,
} from "./salePending";
import { i18n } from "../locales/i18n";
const review = fixtureSaleReview(),
  command = fixtureSaleCommand(review),
  envelope = "YWJjZA==";
const saved: SavedJewelrySale = {
  version: "JEWELRY-SALE-V1",
  id: command.retryId,
  reference: "SALE-000001",
  counter: "1",
  actorId: "owner",
  branchId: "branch-1",
  deviceId: "device",
  atUtc: review.atUtc,
  command,
  checkout: review.checkout,
};
const finalize = vi.fn<JewelrySaleApi["finalize"]>(),
  recover = vi.fn<JewelrySaleApi["recover"]>(),
  protect = vi.fn<JewelrySaleApi["protect"]>(),
  print = vi.fn<JewelrySaleApi["print"]>(),
  history = vi.fn<JewelrySaleApi["history"]>(),
  detail = vi.fn<JewelrySaleApi["detail"]>();

function ChangeSaleReference() {
  const navigate = useNavigate();
  return (
    <button
      type="button"
      id="change-sale-reference"
      onClick={() => navigate("/sale-history?reference=SALE-000002")}
    />
  );
}
let changed: () => void;
const mount = () =>
  render(
    <MemoryRouter>
      <JewelryCheckoutPage />
    </MemoryRouter>,
  );
const change = (id: string, value: string) =>
  fireEvent.change(document.getElementById(id)!, { target: { value } });
const click = (id: string) => fireEvent.click(document.getElementById(id)!);
async function reviewedForm() {
  await waitFor(() =>
    expect(
      document.getElementById(`sale-select-${review.item.id}`),
    ).toBeTruthy(),
  );
  click(`sale-select-${review.item.id}`);
  await waitFor(() =>
    expect(
      (document.getElementById("sale-calculate") as HTMLButtonElement).disabled,
    ).toBe(false),
  );
  change("sale-combined", "4");
  change("sale-name", command.customer.name);
  change("sale-address", command.customer.address);
  click("sale-calculate");
  await waitFor(() =>
    expect(
      document.querySelector('[data-sale-value="payable"]')?.textContent,
    ).toBe("937,500"),
  );
  change("sale-cash", "937500");
  change("sale-tender", "1000000");
  click("sale-reviewed");
  change("sale-passphrase", "synthetic-private-passphrase");
}
beforeEach(async () => {
  localStorage.clear();
  await i18n.changeLanguage("en");
  vi.resetAllMocks();
  changed = () => {};
  finalize.mockResolvedValue({
    ok: true,
    value: { scope: "committed_jewelry_sale", replayed: false, sale: saved },
  });
  protect.mockResolvedValue({ ok: true, value: envelope });
  recover.mockResolvedValue({
    ok: true,
    value: { status: "not_committed", command },
  });
  print.mockResolvedValue({ ok: true, value: { printed: false } });
  history.mockResolvedValue({
    ok: true,
    value: { items: [saved], nextAfter: null },
  });
  detail.mockResolvedValue({ ok: true, value: saved });
  Object.defineProperty(window, "jewelrySales", {
    configurable: true,
    value: {
      enabled: async () => true,
      review: async () => ({ ok: true, value: review }),
      protect,
      recover,
      finalize,
      print,
      history,
      detail,
    } satisfies JewelrySaleApi,
  });
  Object.defineProperty(window, "inventory", {
    configurable: true,
    value: {
      detail: async () => ({
        ok: true,
        value: { item: review.item, history: [], sale: null },
      }),
      list: async () => ({
        ok: true,
        value: { items: [review.item], nextAfter: null },
      }),
    },
  });
  Object.defineProperty(window, "goldRates", {
    configurable: true,
    value: {
      onChanged: (listener: () => void) => {
        changed = listener;
        return () => {};
      },
    },
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
describe("development checkout and protected recovery", () => {
  it("requires authenticated recovery before a restarted pending checkout can finalize", async () => {
    saveSalePending(envelope);
    mount();
    await waitFor(() =>
      expect(document.getElementById("sale-passphrase")).toBeTruthy(),
    );
    expect(document.getElementById("sale-recover")).toBeTruthy();
    change("sale-passphrase", "synthetic-private-passphrase");
    click("sale-finalize");
    expect(finalize).not.toHaveBeenCalled();
    expect(protect).not.toHaveBeenCalled();
  });
  it.each(["en", "my"])(
    "requires complete reviewed payment, saves a protected command and renders a safe %s receipt",
    async (language) => {
      await i18n.changeLanguage(language);
      mount();
      await reviewedForm();
      click("sale-finalize");
      await screen.findByText(i18n.t("checkout.saved"));
      expect(protect).toHaveBeenCalledOnce();
      expect(protect.mock.calls[0]![0].review.pricing).toMatchObject({
        mode: "combined",
        making: null,
        profit: null,
      });
      expect(finalize).toHaveBeenCalledWith(
        envelope,
        "synthetic-private-passphrase",
      );
      expect(localStorage.length).toBe(0);
      expect(
        document.querySelector("[data-sale-voucher]")!.textContent,
      ).toContain("SALE-000001");
      expect(
        document.querySelector("[data-sale-voucher]")!.textContent,
      ).not.toContain(i18n.t("checkout.making"));
    },
  );
  it("invalidates review on pricing edits and rate events without silently changing payment", async () => {
    mount();
    await reviewedForm();
    change("sale-combined", "4.1");
    expect(document.querySelector("[data-sale-review]")).toBeNull();
    expect(
      (document.getElementById("sale-finalize") as HTMLButtonElement).disabled,
    ).toBe(true);
    click("sale-calculate");
    await waitFor(() =>
      expect(document.querySelector("[data-sale-review]")).toBeTruthy(),
    );
    click("sale-reviewed");
    act(() => changed());
    expect(document.querySelector("[data-sale-review]")).toBeNull();
    expect(
      (document.getElementById("sale-cash") as HTMLInputElement).value,
    ).toBe("937500");
  });
  it("retains the identical encrypted request across lost response, denial and remount", async () => {
    finalize.mockRejectedValueOnce(new Error("synthetic-lost-response"));
    const view = mount();
    await reviewedForm();
    click("sale-finalize");
    await screen.findByText(i18n.t("checkout.sale_storage_unavailable"));
    expect(readSalePending().envelope).toBe(envelope);
    expect(localStorage.getItem("pos-jewelry-sale-pending-v1")).not.toContain(
      command.customer.name,
    );
    expect(
      (document.getElementById("sale-name") as HTMLInputElement).matches(
        ":disabled",
      ),
    ).toBe(true);
    view.unmount();
    recover.mockResolvedValueOnce({
      ok: false,
      error: "authorization_denied",
    });
    mount();
    await waitFor(() =>
      expect(document.getElementById("sale-passphrase")).toBeTruthy(),
    );
    change("sale-passphrase", "incorrect-synthetic-passphrase");
    click("sale-recover");
    await screen.findByText(i18n.t("checkout.authorization_denied"));
    expect(readSalePending().envelope).toBe(envelope);
    expect(
      (document.getElementById("sale-name") as HTMLInputElement).matches(
        ":disabled",
      ),
    ).toBe(true);
    expect(recover.mock.calls[0]![0]).toBe(envelope);
    expect(protect).toHaveBeenCalledOnce();
  });
  it("displays the authenticated original pending command before explicit review/finalization without reprotection", async () => {
    recover.mockResolvedValue({
      ok: true,
      value: {
        status: "not_committed",
        command: {
          ...command,
          payment: { ...command.payment, tender: "1000000" },
        },
      },
    });
    saveSalePending(envelope);
    mount();
    await waitFor(() =>
      expect(document.getElementById("sale-recover")).toBeTruthy(),
    );
    expect(
      (document.getElementById("sale-name") as HTMLInputElement).value,
    ).toBe("");
    change("sale-passphrase", "synthetic-private-passphrase");
    click("sale-recover");
    await waitFor(() =>
      expect(document.getElementById("sale-recovery-reviewed")).toBeTruthy(),
    );
    expect(
      (document.getElementById("sale-name") as HTMLInputElement).value,
    ).toBe(command.customer.name);
    expect(
      (document.getElementById("sale-address") as HTMLInputElement).value,
    ).toBe(command.customer.address);
    expect(
      (document.getElementById("sale-cash") as HTMLInputElement).value,
    ).toBe(command.payment.cash);
    expect(
      document.querySelector('[data-sale-value="payable"]')?.textContent,
    ).toBe("937,500");
    expect(screen.getByText(/62,500/)).toBeTruthy();
    expect(finalize).not.toHaveBeenCalled();
    change("sale-passphrase", "synthetic-private-passphrase");
    expect(
      (document.getElementById("sale-finalize") as HTMLButtonElement).disabled,
    ).toBe(true);
    click("sale-recovery-reviewed");
    click("sale-finalize");
    await screen.findByText(i18n.t("checkout.saved"));
    expect(finalize).toHaveBeenCalledExactlyOnceWith(
      envelope,
      "synthetic-private-passphrase",
    );
    expect(protect).not.toHaveBeenCalled();
  });
  it("recovers a committed outcome without calling finalization again", async () => {
    saveSalePending(envelope);
    recover.mockResolvedValue({
      ok: true,
      value: { status: "committed", sale: saved },
    });
    mount();
    await waitFor(() =>
      expect(document.getElementById("sale-recover")).toBeTruthy(),
    );
    change("sale-passphrase", "synthetic-private-passphrase");
    click("sale-recover");
    await screen.findByText(i18n.t("checkout.saved"));
    expect(finalize).not.toHaveBeenCalled();
    expect(protect).not.toHaveBeenCalled();
    expect(readSalePending().envelope).toBeNull();
  });
  it("retains the recovered original payload and lock through a denied finalization", async () => {
    saveSalePending(envelope);
    finalize.mockResolvedValue({ ok: false, error: "authorization_denied" });
    mount();
    await waitFor(() =>
      expect(document.getElementById("sale-recover")).toBeTruthy(),
    );
    change("sale-passphrase", "synthetic-private-passphrase");
    click("sale-recover");
    await waitFor(() =>
      expect(document.getElementById("sale-recovery-reviewed")).toBeTruthy(),
    );
    click("sale-recovery-reviewed");
    change("sale-passphrase", "incorrect-synthetic-passphrase");
    click("sale-finalize");
    await screen.findByText(i18n.t("checkout.authorization_denied"));
    expect(readSalePending().envelope).toBe(envelope);
    expect(
      (document.getElementById("sale-name") as HTMLInputElement).matches(
        ":disabled",
      ),
    ).toBe(true);
    expect(document.getElementById("sale-recovery-reviewed")).toBeNull();
    expect(
      (document.getElementById("sale-finalize") as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(protect).not.toHaveBeenCalled();
    expect(finalize).toHaveBeenCalledExactlyOnceWith(
      envelope,
      "incorrect-synthetic-passphrase",
    );
  });
  it("keeps incomplete-history recovery locked with encrypted evidence intact across remount", async () => {
    saveSalePending(envelope);
    recover.mockResolvedValue({ ok: false, error: "sale_storage_unavailable" });
    const view = mount();
    await waitFor(() =>
      expect(document.getElementById("sale-recover")).toBeTruthy(),
    );
    change("sale-passphrase", "synthetic-private-passphrase");
    click("sale-recover");
    await screen.findByText(i18n.t("checkout.sale_storage_unavailable"));
    expect(readSalePending().envelope).toBe(envelope);
    expect(
      (document.getElementById("sale-name") as HTMLInputElement).value,
    ).toBe("");
    view.unmount();
    mount();
    await waitFor(() =>
      expect(document.getElementById("sale-recover")).toBeTruthy(),
    );
    expect(
      (document.getElementById("sale-finalize") as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(finalize).not.toHaveBeenCalled();
  });
  it("unlocks an initially definite authorization denial and requires another review", async () => {
    finalize.mockResolvedValue({ ok: false, error: "authorization_denied" });
    mount();
    await reviewedForm();
    click("sale-finalize");
    await screen.findByText(i18n.t("checkout.authorization_denied"));
    expect(readSalePending().envelope).toBeNull();
    expect(
      (document.getElementById("sale-name") as HTMLInputElement).matches(
        ":disabled",
      ),
    ).toBe(false);
    expect(
      (document.getElementById("sale-reviewed") as HTMLInputElement).checked,
    ).toBe(false);
  });
  it("blocks saving when protected pending storage is unavailable", async () => {
    mount();
    await reviewedForm();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("synthetic-storage-failure");
    });
    click("sale-finalize");
    await screen.findByText(i18n.t("checkout.storage"));
    expect(finalize).not.toHaveBeenCalled();
  });
  it("preserves calculation and draft through language switching", async () => {
    mount();
    await reviewedForm();
    await act(() => i18n.changeLanguage("my"));
    expect(
      (document.getElementById("sale-name") as HTMLInputElement).value,
    ).toBe(command.customer.name);
    expect(
      document.querySelector('[data-sale-value="payable"]')?.textContent,
    ).toBe("937,500");
  });
  it("keeps failed/cancelled printing separate from committed state", async () => {
    render(
      <MemoryRouter>
        <SavedSaleVoucher sale={saved} />
      </MemoryRouter>,
    );
    change("sale-print-passphrase", "synthetic-private-passphrase");
    click("sale-print");
    await screen.findByText(i18n.t("checkout.printFailed"));
    expect(finalize).not.toHaveBeenCalled();
    expect(
      document.querySelector("[data-sale-voucher]")!.textContent,
    ).toContain("SALE-000001");
  });
  it("submits printing through the password form, guards empty/busy submits and requires fresh credentials", async () => {
    let complete!: (
      value: Awaited<ReturnType<JewelrySaleApi["print"]>>,
    ) => void;
    print.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
    );
    render(
      <MemoryRouter>
        <SavedSaleVoucher sale={saved} />
      </MemoryRouter>,
    );
    const input = document.getElementById(
      "sale-print-passphrase",
    ) as HTMLInputElement;
    const button = document.getElementById("sale-print") as HTMLButtonElement;
    const form = input.closest("form")!;
    expect(form).toBeTruthy();
    expect(button.type).toBe("submit");
    expect(form.getAttribute("aria-label")).toBe(i18n.t("checkout.print"));
    fireEvent.submit(form);
    expect(print).not.toHaveBeenCalled();
    change(input.id, "synthetic-print-credential");
    act(() => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });
    expect(print).toHaveBeenCalledExactlyOnceWith(
      { id: saved.id, language: "en" },
      "synthetic-print-credential",
    );
    expect(input.value).toBe("");
    expect(input.disabled).toBe(true);
    expect(button.disabled).toBe(true);
    fireEvent.submit(form);
    expect(print).toHaveBeenCalledTimes(1);
    await act(async () => {
      complete({ ok: false, error: "authorization_denied" });
    });
    expect(input.disabled).toBe(false);
    expect(button.disabled).toBe(true);
    fireEvent.submit(form);
    expect(print).toHaveBeenCalledTimes(1);
    change(input.id, "fresh-synthetic-print-credential");
    click(button.id);
    await screen.findByText(i18n.t("checkout.printFailed"));
    expect(print).toHaveBeenLastCalledWith(
      { id: saved.id, language: "en" },
      "fresh-synthetic-print-credential",
    );
    expect(print).toHaveBeenCalledTimes(2);
    expect(input.value).toBe("");
    expect(finalize).not.toHaveBeenCalled();
  });
  it.each(["en", "my"] as const)(
    "shows dedicated %s voucher labels and four sections in the saved view",
    async (language) => {
      await i18n.changeLanguage(language);
      render(
        <MemoryRouter>
          <SavedSaleVoucher sale={saved} />
        </MemoryRouter>,
      );
      const voucher = document.querySelector("[data-sale-voucher]")!;
      expect(voucher.querySelectorAll(".voucher-section")).toHaveLength(4);
      expect(voucher.textContent).toContain(i18n.t("voucher.title"));
      expect(voucher.textContent).toContain(i18n.t("voucher.testNotice"));
      expect(voucher.textContent).not.toContain(i18n.t("checkout.name"));
      expect(voucher.textContent).not.toContain(i18n.t("checkout.provider"));
      expect(voucher.textContent).toContain("937,500");
      expect(voucher.textContent).toContain(i18n.t("voucher.allowanceYway"));
    },
  );
  it("does not request sensitive history until fresh credentials are submitted", async () => {
    render(
      <MemoryRouter>
        <JewelrySaleHistoryPage />
      </MemoryRouter>,
    );
    expect(history).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain(command.customer.name);
    change("sale-history-passphrase", "synthetic-private-passphrase");
    click("sale-history-load");
    await screen.findByText(new RegExp("SALE-000001"));
    expect(history).toHaveBeenCalledWith(
      { search: "", after: null },
      "synthetic-private-passphrase",
    );
    expect(
      (document.getElementById("sale-history-passphrase") as HTMLInputElement)
        .value,
    ).toBe("");
  });
  it.each(["en", "my"] as const)(
    "pre-populates search from ?reference=, auto-opens the matching sale voucher on load, and syncs when ?reference= changes while mounted (%s)",
    async (language) => {
      await i18n.changeLanguage(language);
      const second: SavedJewelrySale = {
        ...saved,
        id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        reference: "SALE-000002",
      };
      history.mockImplementation(async ({ search }) => ({
        ok: true,
        value: {
          items: search === "SALE-000002" ? [second] : [saved],
          nextAfter: null,
        },
      }));
      render(
        <MemoryRouter initialEntries={["/sale-history?reference=SALE-000001"]}>
          <ChangeSaleReference />
          <JewelrySaleHistoryPage />
        </MemoryRouter>,
      );
      expect(
        (document.getElementById("sale-search") as HTMLInputElement).value,
      ).toBe("SALE-000001");
      change("sale-history-passphrase", "synthetic-private-passphrase");
      click("sale-history-load");
      await waitFor(() =>
        expect(document.querySelector("[data-sale-voucher]")).not.toBeNull(),
      );
      expect(history).toHaveBeenCalledWith(
        { search: "SALE-000001", after: null },
        "synthetic-private-passphrase",
      );
      expect(
        document.querySelector("[data-sale-voucher]")?.textContent,
      ).toContain("SALE-000001");

      click("change-sale-reference");
      await waitFor(() =>
        expect(
          (document.getElementById("sale-search") as HTMLInputElement).value,
        ).toBe("SALE-000002"),
      );
      expect(document.querySelector("[data-sale-voucher]")).toBeNull();

      change("sale-history-passphrase", "synthetic-private-passphrase");
      click("sale-history-load");
      await waitFor(() =>
        expect(
          document.querySelector("[data-sale-voucher]")?.textContent,
        ).toContain("SALE-000002"),
      );
      expect(history).toHaveBeenLastCalledWith(
        { search: "SALE-000002", after: null },
        "synthetic-private-passphrase",
      );
    },
  );
  it.each(["en", "my"] as const)(
    "loads a verified sale voucher directly by route :id via api.detail (%s)",
    async (language) => {
      await i18n.changeLanguage(language);
      render(
        <MemoryRouter initialEntries={[`/sale-history/${saved.id}`]}>
          <Routes>
            <Route
              path="/sale-history/:id"
              element={<JewelrySaleHistoryPage />}
            />
          </Routes>
        </MemoryRouter>,
      );
      change("sale-history-passphrase", "synthetic-private-passphrase");
      click("sale-history-load");
      await waitFor(() =>
        expect(
          document.querySelector("[data-sale-voucher]")?.textContent,
        ).toContain("SALE-000001"),
      );
      expect(detail).toHaveBeenCalledWith(
        saved.id,
        "synthetic-private-passphrase",
      );
      expect(history).not.toHaveBeenCalled();
    },
  );
  it("fails closed on corrupt/unavailable pending storage without discarding evidence", () => {
    saveSalePending(envelope);
    expect(readSalePending().envelope).toBe(envelope);
    clearSalePending();
    localStorage.setItem("pos-jewelry-sale-pending-v1", "invalid");
    expect(readSalePending().blocked).toBe(false);
    localStorage.setItem("pos-jewelry-sale-pending-v1", "not an envelope");
    expect(readSalePending().blocked).toBe(true);
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("synthetic-storage-failure");
    });
    expect(readSalePending().blocked).toBe(true);
  });
});
