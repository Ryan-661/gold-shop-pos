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
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { InventoryRegisterPage } from "./InventoryRegisterPage";
import { InventoryListPage } from "./InventoryListPage";
import { InventoryDetailPage } from "./InventoryDetailPage";
import { createInventoryRegistration } from "../core/gold/inventoryRegistration";
import { fixtureInventoryDraft } from "../core/gold/inventoryRegistration.test-support";
import { inventoryForm, inventoryDraftFromForm } from "./inventoryForm";
import {
  capturePendingInventory,
  readPendingInventory,
  savePendingInventory,
} from "./inventoryPending";
import type {
  InventoryApi,
  InventoryRegisterRequest,
} from "../services/inventory";
import { i18n } from "../locales/i18n";

const id = "11111111-1111-4111-8111-111111111111";
const request: InventoryRegisterRequest = {
  operation: "register_inventory",
  retryId: id,
  draft: fixtureInventoryDraft({ title: "Synthetic stock", purityId: null }),
};
const register = vi.fn<InventoryApi["register"]>();
function mount(path = "/inventory/new") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/inventory/new" element={<InventoryRegisterPage />} />
        <Route path="/inventory" element={<InventoryListPage />} />
        <Route path="/inventory/:id" element={<InventoryDetailPage />} />
      </Routes>
    </MemoryRouter>,
  );
}
function change(id: string, value: string) {
  fireEvent.change(document.getElementById(id)!, { target: { value } });
}
function click(id: string) {
  fireEvent.click(document.getElementById(id)!);
}
async function submit(secret = "synthetic-inventory-test-password") {
  change("inventory-passphrase", secret);
  click("inventory-finalize");
  await waitFor(() => expect(register).toHaveBeenCalled());
}
beforeEach(async () => {
  window.localStorage.clear();
  await i18n.changeLanguage("en");
  register.mockReset();
  const item = createInventoryRegistration(request.draft, {
    id,
    actorId: "owner",
    deviceId: "device",
    branchId: "branch",
    atUtc: "2026-10-18T01:00:00Z",
  });
  Object.defineProperty(window, "inventory", {
    configurable: true,
    value: {
      register,
      list: async () => ({
        ok: true,
        value: {
          items: [item],
          nextAfter: null,
          totals: {
            knownNetGoldGrams: { numerator: "0", denominator: "1" },
            missingNetGold: 1,
            itemCount: 1,
          },
        },
      }),
      detail: async () => ({
        ok: true,
        value: {
          item,
          history: [
            {
              operation: "register_inventory",
              itemId: id,
              retryId: id,
              actorId: "owner",
              deviceId: "device",
              branchId: "branch",
              atUtc: item.registeredAtUtc,
              source: item.draft.source,
            },
          ],
        },
      }),
    } satisfies InventoryApi,
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  Reflect.deleteProperty(window, "inventory");
});

describe("inventory source drafts and recovery", () => {
  it("preserves separate original unit drafts and unknown versus zero", () => {
    const form = inventoryForm();
    expect(inventoryDraftFromForm(form)).toMatchObject({
      measurements: { gross: null, stone: null, netGold: null },
      workshopCostMmk: null,
    });
    const edited = {
      ...form,
      workshopCostMmk: "0",
      measurements: {
        ...form.measurements,
        netGold: {
          ...form.measurements.netGold,
          known: true,
          unit: "gram" as const,
          grams: "၁.၄၀၃",
          yway: "11.1",
        },
      },
    };
    expect(inventoryDraftFromForm(edited)).toMatchObject({
      workshopCostMmk: "0",
      measurements: { netGold: { unit: "gram", enteredText: "၁.၄၀၃" } },
    });
    expect(
      inventoryDraftFromForm({
        ...edited,
        measurements: {
          ...edited.measurements,
          netGold: { ...edited.measurements.netGold, unit: "traditional" },
        },
      }),
    ).toMatchObject({
      measurements: { netGold: { components: { yway: "11.1" } } },
    });
  });
  it("captures pending identities and fails closed on corrupt/unavailable storage without secrets", () => {
    expect(readPendingInventory()).toEqual({ blocked: false, request: null });
    savePendingInventory(request);
    expect(readPendingInventory().request).toEqual(request);
    expect(Object.isFrozen(readPendingInventory().request!.draft)).toBe(true);
    expect(() =>
      capturePendingInventory({ ...request, retryId: "-".repeat(36) }),
    ).toThrow();
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("synthetic-storage-failure");
    });
    expect(readPendingInventory()).toEqual({ blocked: true, request: null });
  });
  it.each([
    "authorization_denied",
    "inventory_clock_blocked",
    "invalid_inventory_input",
  ] as const)(
    "unlocks a definitively denied initial request (%s)",
    async (error) => {
      register.mockResolvedValue({ ok: false, error });
      mount();
      change("inventory-source", "EXISTING_STOCK");
      change("inventory-title", "Synthetic stock");
      click("inventory-reviewed");
      await submit();
      await waitFor(() =>
        expect(
          (document.getElementById("inventory-title") as HTMLInputElement)
            .disabled,
        ).toBe(false),
      );
      expect(readPendingInventory().request).toBeNull();
    },
  );
  it("retains uncertain request and editing lock across denial, unmount and reload; never persists the passphrase", async () => {
    register.mockRejectedValueOnce(new Error("synthetic-lost-response"));
    const view = mount();
    change("inventory-source", "NEW_INTAKE");
    change("inventory-title", "Original");
    click("inventory-reviewed");
    await submit();
    await screen.findByText(i18n.t("inventory.uncertain"));
    const original = register.mock.calls[0]![0];
    expect(readPendingInventory().request).toEqual(original);
    expect(JSON.stringify(window.localStorage)).not.toContain(
      "synthetic-inventory-test-password",
    );
    register.mockResolvedValue({ ok: false, error: "authorization_denied" });
    await submit();
    await waitFor(() => expect(register).toHaveBeenCalledTimes(2));
    expect(register.mock.calls[1]![0]).toEqual(original);
    expect(
      (
        document.getElementById("inventory-source") as HTMLSelectElement
      ).closest("fieldset")!.disabled,
    ).toBe(true);
    view.unmount();
    mount();
    expect(
      (document.getElementById("inventory-title") as HTMLInputElement).value,
    ).toBe("Original");
    expect(screen.getByText(i18n.t("inventory.uncertain"))).toBeTruthy();
    expect(readPendingInventory().request).toEqual(original);
  });
  it("reports invalid precision before IPC; switching units and languages preserves input", async () => {
    mount();
    change("inventory-source", "EXISTING_STOCK");
    change("inventory-title", "Stock");
    click("inventory-netGold-known");
    change("inventory-netGold-grams", "1.4031");
    click("inventory-reviewed");
    change("inventory-passphrase", "synthetic-password");
    click("inventory-finalize");
    await screen.findByRole("alert");
    expect(register).not.toHaveBeenCalled();
    expect(
      document
        .getElementById("inventory-netGold-grams")!
        .getAttribute("aria-invalid"),
    ).toBe("true");
    change("inventory-netGold-unit", "traditional");
    change("inventory-netGold-yway", "၁၁.၁");
    await act(() => i18n.changeLanguage("my"));
    expect(
      (document.getElementById("inventory-netGold-yway") as HTMLInputElement)
        .value,
    ).toBe("၁၁.၁");
    change("inventory-netGold-unit", "gram");
    expect(
      (document.getElementById("inventory-netGold-grams") as HTMLInputElement)
        .value,
    ).toBe("1.4031");
  });
  it("blocks writes when pending storage is unavailable", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    mount();
    expect(screen.getByRole("alert").textContent).toBe(
      i18n.t("inventory.errors.pendingStorage"),
    );
    expect(
      (document.getElementById("inventory-finalize") as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });
  it.each(["en", "my"])(
    "shows %s list/detail with missing net and immutable registration history",
    async (language) => {
      await i18n.changeLanguage(language);
      const list = mount("/inventory");
      await screen.findByText("Synthetic stock");
      expect(
        screen.getByText(i18n.t("inventory.incompleteTotal", { count: 1 })),
      ).toBeTruthy();
      list.unmount();
      mount(`/inventory/${id}`);
      await screen.findByText(i18n.t("inventory.registered"));
      expect(screen.getByText(i18n.t("inventory.noNetPricing"))).toBeTruthy();
      expect(screen.getByText(i18n.t("inventory.history"))).toBeTruthy();
      expect(
        screen.getAllByText(i18n.t("inventory.unknown")).length,
      ).toBeGreaterThan(3);
    },
  );
});
