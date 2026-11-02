// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { StrictMode } from "react";
import my from "../locales/my.json";
import { JewelryCheckoutPage } from "./JewelryCheckoutPage";
import { CheckoutItemLookup } from "./CheckoutItemLookup";
import {
  fixtureSaleReview,
  fixtureSaleCommand,
} from "../core/gold/jewelryCheckout.test-support";
import {
  createInventoryRegistration,
  inventoryPageTotals,
} from "../core/gold/inventoryRegistration";
import { fixtureInventoryDraft } from "../core/gold/inventoryRegistration.test-support";
import type {
  InventoryDraft,
  InventoryRegistration,
} from "../core/gold/inventoryRegistration";
import type { InventoryApi, InventoryDetail } from "../services/inventory";
import type { JewelrySaleApi } from "../services/jewelrySale";
import { saveSalePending } from "./salePending";
import { i18n } from "../locales/i18n";

const base = fixtureSaleReview();
function item(
  n: number,
  title = `TEST ring ${n}`,
  changes: Partial<InventoryDraft> = {},
) {
  return createInventoryRegistration(
    fixtureInventoryDraft({
      measurements: {
        gross: null,
        stone: null,
        netGold: base.item.measurements.netGold!.source,
      },
      ...changes,
      title,
    }),
    {
      id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
      actorId: "owner",
      branchId: "branch-1",
      deviceId: "device",
      atUtc: base.atUtc,
    },
  );
}
const stock = Array.from({ length: 52 }, (_, i) => item(i + 1));
const page = (
  items: readonly InventoryRegistration[],
  nextAfter: string | null = null,
) => ({
  ok: true as const,
  value: { items, nextAfter, totals: inventoryPageTotals(items) },
});
const detailOf = (
  selected: InventoryRegistration,
  sale: InventoryDetail["sale"] = null,
) => ({ ok: true as const, value: { item: selected, history: [], sale } });
function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (reason: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
const list = vi.fn<InventoryApi["list"]>(),
  detail = vi.fn<InventoryApi["detail"]>(),
  review = vi.fn<JewelrySaleApi["review"]>(),
  finalize = vi.fn<JewelrySaleApi["finalize"]>(),
  protect = vi.fn<JewelrySaleApi["protect"]>(),
  recover = vi.fn<JewelrySaleApi["recover"]>();
const field = (id: string) => document.getElementById(id) as HTMLInputElement;
const button = (id: string) => document.getElementById(id) as HTMLButtonElement;
const change = (id: string, value: string) =>
  fireEvent.change(field(id), { target: { value } });
const click = (id: string) => fireEvent.click(button(id));
const enter = (text: string) => {
  change("sale-item-search", text);
  fireEvent.keyDown(field("sale-item-search"), { key: "Enter", code: "Enter" });
};
const mount = (route = "/checkout") =>
  render(
    <MemoryRouter initialEntries={[route]}>
      <JewelryCheckoutPage />
    </MemoryRouter>,
  );
async function ready() {
  await screen.findByText(i18n.t("checkout.lookup.count", { count: 2 }));
}
async function select(selected: InventoryRegistration) {
  click(`sale-select-${selected.id}`);
  await waitFor(() => expect(button("sale-calculate").disabled).toBe(false));
}
beforeEach(async () => {
  localStorage.clear();
  vi.resetAllMocks();
  await i18n.changeLanguage("en");
  list.mockResolvedValue(page(stock.slice(0, 2)));
  detail.mockImplementation(async (id) =>
    detailOf(stock.find((entry) => entry.id === id)!),
  );
  review.mockImplementation(async ({ itemId, pricing }) => ({
    ok: true,
    value: {
      ...base,
      item: stock.find((entry) => entry.id === itemId)!,
      pricing,
    },
  }));
  Object.defineProperty(window, "inventory", {
    configurable: true,
    value: { list, detail },
  });
  Object.defineProperty(window, "jewelrySales", {
    configurable: true,
    value: { enabled: async () => true, review, finalize, protect, recover },
  });
  Object.defineProperty(window, "goldRates", {
    configurable: true,
    value: { onChanged: () => () => {} },
  });
});
afterEach(cleanup);

describe("Fast Checkout Lookup v1 — synthetic UI", () => {
  it("retains actual Unicode Myanmar text in every new Burmese lookup label", () => {
    for (const text of Object.values(my.checkout.lookup)) {
      expect(text).toMatch(/[\u1000-\u109f]/u);
      expect(text).not.toMatch(/\?\?|\uFFFD/u);
    }
  });
  it("shows an inventory-bridge error on a deep link instead of an idle prompt", async () => {
    Object.defineProperty(window, "inventory", {
      configurable: true,
      value: undefined,
    });
    mount(`/checkout?item=${stock[0]!.id}`);
    await screen.findByText(
      i18n.t("inventory.errors.inventory_storage_unavailable"),
    );
    expect(button("sale-calculate").disabled).toBe(true);
    expect(review).not.toHaveBeenCalled();
  });
  it("loads initial matches through the actual application's StrictMode effect replay", async () => {
    render(
      <StrictMode>
        <MemoryRouter>
          <JewelryCheckoutPage />
        </MemoryRouter>
      </StrictMode>,
    );
    await ready();
    expect(button(`sale-select-${stock[0]!.id}`)).toBeTruthy();
  });
  it("clears the old selection/review immediately when a different full code is scanned", async () => {
    mount();
    await ready();
    await select(stock[0]!);
    change("sale-combined", "4");
    click("sale-calculate");
    await waitFor(() =>
      expect(document.querySelector("[data-sale-review]")).toBeTruthy(),
    );
    const pending = deferred<Awaited<ReturnType<InventoryApi["list"]>>>();
    list.mockReturnValueOnce(pending.promise);
    enter(stock[1]!.lookupCode);
    expect(button("sale-calculate").disabled).toBe(true);
    expect(document.querySelector("[data-sale-review]")).toBeNull();
    await act(async () => pending.resolve(page([])));
  });
  it.each(["en", "my"])(
    "finds a code beyond the initial page using scanner-style input and reviews it in %s",
    async (language) => {
      await i18n.changeLanguage(language);
      list.mockImplementation(async ({ search, after }) => {
        const filtered = stock.filter((entry) =>
          `${entry.lookupCode} ${entry.draft.title}`
            .toLowerCase()
            .includes(search.toLowerCase()),
        );
        const offset = after
          ? filtered.findIndex((entry) => entry.id === after) + 1
          : 0;
        return page(
          filtered.slice(offset, offset + 50),
          filtered.length > offset + 50 ? filtered[offset + 49]!.id : null,
        );
      });
      mount();
      await screen.findByText(i18n.t("checkout.lookup.moreHint"));
      const target = stock[51]!;
      expect(button(`sale-select-${target.id}`)).toBeNull();
      let buffer = "";
      for (const key of target.lookupCode.toLowerCase()) {
        buffer += key;
        fireEvent.keyDown(field("sale-item-search"), { key });
        change("sale-item-search", buffer);
      }
      fireEvent.keyDown(field("sale-item-search"), {
        key: "Enter",
        code: "Enter",
      });
      await waitFor(() =>
        expect(button("sale-calculate").disabled).toBe(false),
      );
      expect(list).toHaveBeenLastCalledWith({
        search: target.lookupCode.toLowerCase(),
        after: null,
      });
      expect(
        document.querySelector("[data-checkout-selected]")!.textContent,
      ).toContain(target.lookupCode);
      change("sale-combined", "4");
      click("sale-calculate");
      await waitFor(() =>
        expect(document.querySelector("[data-sale-review]")).toBeTruthy(),
      );
      expect(review).toHaveBeenCalledWith({
        itemId: target.id,
        pricing: expect.objectContaining({ combined: "4" }),
      });
      expect(protect).not.toHaveBeenCalled();
      expect(finalize).not.toHaveBeenCalled();
    },
  );
  it.each(["en", "my"])(
    "keeps descriptions explicit, preserves drafts and invalidates the old review in %s",
    async (language) => {
      await i18n.changeLanguage(language);
      mount();
      await ready();
      await select(stock[0]!);
      change("sale-combined", "4");
      change("sale-name", "TEST customer");
      change("sale-address", "TEST address");
      change("sale-cash", "937500");
      change("sale-tender", "1000000");
      change("sale-provider", "TEST provider");
      click("sale-electronicReceived");
      click("sale-calculate");
      await waitFor(() =>
        expect(document.querySelector("[data-sale-review]")).toBeTruthy(),
      );
      click("sale-reviewed");
      change("sale-passphrase", "synthetic-only");
      list.mockResolvedValueOnce(page([stock[1]!]));
      enter("စမ်းသပ် လက်စွပ်");
      await screen.findByText(i18n.t("checkout.lookup.count", { count: 1 }));
      expect(
        document.querySelector("[data-checkout-selected]")!.textContent,
      ).toContain(stock[0]!.lookupCode);
      expect(review).toHaveBeenCalledTimes(1);
      await select(stock[1]!);
      expect(document.querySelector("[data-sale-review]")).toBeNull();
      expect(field("sale-reviewed").checked).toBe(false);
      expect(button("sale-finalize").disabled).toBe(true);
      for (const [id, value] of [
        ["sale-name", "TEST customer"],
        ["sale-address", "TEST address"],
        ["sale-cash", "937500"],
        ["sale-tender", "1000000"],
        ["sale-provider", "TEST provider"],
        ["sale-combined", "4"],
      ])
        expect(field(id!).value).toBe(value);
      expect(field("sale-electronicReceived").checked).toBe(true);
      expect(finalize).not.toHaveBeenCalled();
    },
  );
  it("requires explicit selection for ambiguous full-code matches, including a further page", async () => {
    mount();
    await ready();
    list.mockResolvedValueOnce(page([stock[0]!], stock[0]!.id));
    enter(stock[0]!.lookupCode);
    await screen.findByText(i18n.t("checkout.lookup.moreHint"));
    expect(detail).not.toHaveBeenCalled();
    expect(button("sale-calculate").disabled).toBe(true);
    list.mockResolvedValueOnce(page([stock[1]!]));
    click("sale-item-more");
    await screen.findByText(i18n.t("checkout.lookup.ambiguous"));
    expect(list).toHaveBeenLastCalledWith({
      search: stock[0]!.lookupCode,
      after: stock[0]!.id,
    });
    expect(button("sale-item-more").disabled).toBe(true);
    await select(stock[1]!);
    expect(review).not.toHaveBeenCalled();
  });
  it.each(["en", "my"])(
    "shows unknown purity/net reasons without inventing zero in %s",
    async (language) => {
      await i18n.changeLanguage(language);
      const unknown = item(99, "TEST unknown", {
        purityId: null,
        measurements: {
          gross: { unit: "gram", enteredText: "5" },
          netGold: null,
          stone: null,
        },
      });
      list.mockResolvedValue(page([unknown]));
      mount();
      await screen.findByText(i18n.t("checkout.lookup.purity"));
      expect(screen.getByText(i18n.t("checkout.lookup.net"))).toBeTruthy();
      expect(button(`sale-select-${unknown.id}`).disabled).toBe(true);
      expect(button("sale-calculate").disabled).toBe(true);
      expect(detail).not.toHaveBeenCalled();
      expect(
        document.querySelector("[data-checkout-match]")!.textContent,
      ).toContain(i18n.t("inventory.unknown"));
      expect(
        document.querySelector("[data-checkout-match]")!.textContent,
      ).not.toContain("0 g");
    },
  );
  it.each(["en", "my"])(
    "explains a scanned sold code omitted by available-stock search in %s",
    async (language) => {
      await i18n.changeLanguage(language);
      mount();
      await ready();
      list.mockResolvedValueOnce(page([]));
      detail.mockResolvedValueOnce(
        detailOf(stock[0]!, {
          saleId: "synthetic",
          reference: "SALE-TEST",
          atUtc: base.atUtc,
        }),
      );
      enter(stock[0]!.lookupCode);
      await screen.findByText(i18n.t("checkout.lookup.sold"));
      expect(detail).toHaveBeenCalledWith(stock[0]!.id);
      expect(button(`sale-select-${stock[0]!.id}`).disabled).toBe(true);
      expect(button("sale-calculate").disabled).toBe(true);
      expect(review).not.toHaveBeenCalled();
    },
  );
  it("rechecks detail when an available match becomes sold before selection", async () => {
    mount();
    await ready();
    detail.mockResolvedValueOnce(
      detailOf(stock[0]!, {
        saleId: "synthetic",
        reference: "SALE-TEST",
        atUtc: base.atUtc,
      }),
    );
    click(`sale-select-${stock[0]!.id}`);
    await screen.findByText(i18n.t("checkout.lookup.sold"));
    expect(button("sale-calculate").disabled).toBe(true);
    expect(review).not.toHaveBeenCalled();
  });
  it("shows loading/empty/error states, redacts thrown errors and permits retry", async () => {
    mount();
    await ready();
    const pending = deferred<Awaited<ReturnType<InventoryApi["list"]>>>();
    list.mockReturnValueOnce(pending.promise);
    enter("no match");
    expect(screen.getByText(i18n.t("checkout.lookup.loading"))).toBeTruthy();
    await act(async () => pending.resolve(page([])));
    expect(screen.getByText(i18n.t("checkout.lookup.empty"))).toBeTruthy();
    list.mockRejectedValueOnce(new Error("private internal database path"));
    enter("error");
    await screen.findByRole("alert");
    expect(document.body.textContent).not.toContain(
      "private internal database path",
    );
    list.mockResolvedValueOnce({ ok: false, error: "inventory_not_enrolled" });
    enter("denied");
    await screen.findByText(i18n.t("inventory.errors.inventory_not_enrolled"));
    list.mockResolvedValueOnce(page([stock[1]!]));
    enter("ring");
    await screen.findByText(i18n.t("checkout.lookup.count", { count: 1 }));
    expect(screen.queryByRole("alert")).toBeNull();
  });
  it("ignores stale pages and failures after query edits and a later successful search", async () => {
    mount();
    await ready();
    list.mockResolvedValueOnce(page([stock[0]!], stock[0]!.id));
    enter("old");
    await screen.findByText(i18n.t("checkout.lookup.moreHint"));
    const old = deferred<Awaited<ReturnType<InventoryApi["list"]>>>();
    list.mockReturnValueOnce(old.promise);
    click("sale-item-more");
    list.mockResolvedValueOnce(page([stock[1]!]));
    enter("new");
    await screen.findByText(i18n.t("checkout.lookup.count", { count: 1 }));
    await act(async () => old.resolve(page([stock[2]!])));
    expect(button(`sale-select-${stock[2]!.id}`)).toBeNull();
    expect(button(`sale-select-${stock[1]!.id}`)).toBeTruthy();
    const failing = deferred<Awaited<ReturnType<InventoryApi["list"]>>>();
    list.mockReturnValueOnce(failing.promise);
    enter("slow error");
    list.mockResolvedValueOnce(page([]));
    enter("latest");
    await screen.findByText(i18n.t("checkout.lookup.empty"));
    await act(async () => failing.reject(new Error("stale private failure")));
    expect(screen.queryByRole("alert")).toBeNull();
  });
  it("ignores a late selection detail response after a different scanner lookup", async () => {
    mount();
    await ready();
    const old = deferred<Awaited<ReturnType<InventoryApi["detail"]>>>();
    detail.mockReturnValueOnce(old.promise);
    click(`sale-select-${stock[0]!.id}`);
    list.mockResolvedValueOnce(page([stock[1]!]));
    enter(stock[1]!.lookupCode);
    await waitFor(() => expect(button("sale-calculate").disabled).toBe(false));
    await act(async () => old.resolve(detailOf(stock[0]!)));
    expect(
      document.querySelector("[data-checkout-selected]")!.textContent,
    ).toContain(stock[1]!.lookupCode);
    expect(
      document.querySelector("[data-checkout-selected]")!.textContent,
    ).not.toContain(stock[0]!.lookupCode);
  });
  it("does not search or submit a financial form on an IME composition Enter", async () => {
    mount();
    await ready();
    list.mockClear();
    change("sale-item-search", "စမ်းသပ်");
    fireEvent.keyDown(field("sale-item-search"), {
      key: "Enter",
      isComposing: true,
      keyCode: 229,
    });
    expect(list).not.toHaveBeenCalled();
    expect(protect).not.toHaveBeenCalled();
    expect(finalize).not.toHaveBeenCalled();
  });
  it("validates a deep link with detail instead of depending on the first page", async () => {
    mount(`/checkout?item=${stock[51]!.id}`);
    await waitFor(() => expect(button("sale-calculate").disabled).toBe(false));
    expect(detail).toHaveBeenCalledWith(stock[51]!.id);
    expect(list).not.toHaveBeenCalled();
  });
  it("keeps pending recovery locked and displays its original item without inventory substitution", async () => {
    saveSalePending("YWJjZA==");
    const command = fixtureSaleCommand();
    recover.mockResolvedValue({
      ok: true,
      value: { status: "not_committed", command },
    });
    mount();
    await screen.findByText(i18n.t("checkout.lookup.locked"));
    expect(field("sale-item-search").matches(":disabled")).toBe(true);
    fireEvent.keyDown(field("sale-item-search"), { key: "Enter" });
    expect(list).not.toHaveBeenCalled();
    expect(detail).not.toHaveBeenCalled();
    change("sale-passphrase", "synthetic-only");
    click("sale-recover");
    await waitFor(() =>
      expect(document.getElementById("sale-recovery-reviewed")).toBeTruthy(),
    );
    expect(
      document.querySelector("[data-checkout-selected]")!.textContent,
    ).toContain(command.review.item.lookupCode);
    expect(field("sale-item-search").matches(":disabled")).toBe(true);
    expect(button("sale-finalize").disabled).toBe(true);
    expect(list).not.toHaveBeenCalled();
    expect(detail).not.toHaveBeenCalled();
    expect(finalize).not.toHaveBeenCalled();
  });
  it("discards an in-flight detail when a pending/busy lock arrives", async () => {
    const pending = deferred<Awaited<ReturnType<InventoryApi["detail"]>>>(),
      onSelect = vi.fn();
    detail.mockReturnValueOnce(pending.promise);
    const props = { initialItemId: stock[0]!.id, selected: null, onSelect };
    const view = render(<CheckoutItemLookup {...props} locked={false} />);
    await waitFor(() => expect(detail).toHaveBeenCalledOnce());
    view.rerender(<CheckoutItemLookup {...props} locked />);
    await act(async () => pending.resolve(detailOf(stock[0]!)));
    expect(
      onSelect.mock.calls.filter(([selected]) => selected !== null),
    ).toHaveLength(0);
    expect(field("sale-item-search").matches(":disabled")).toBe(true);
  });
  it("keeps corrupt pending storage and disabled posting closed", async () => {
    localStorage.setItem("pos-jewelry-sale-pending-v1", "not an envelope");
    const view = mount();
    await screen.findByText(i18n.t("checkout.lookup.locked"));
    expect(button("sale-finalize").disabled).toBe(true);
    expect(list).not.toHaveBeenCalled();
    view.unmount();
    Object.defineProperty(window, "jewelrySales", {
      configurable: true,
      value: { enabled: async () => false },
    });
    mount();
    await screen.findByText(i18n.t("checkout.disabled"));
    expect(document.getElementById("sale-item-search")).toBeNull();
    expect(list).not.toHaveBeenCalled();
  });
});
