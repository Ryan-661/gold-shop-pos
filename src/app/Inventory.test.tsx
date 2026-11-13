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
import { InventoryMeasurementView } from "./InventoryShared";
import { DisplayPreferencesProvider } from "./DisplayPreferences";
import { writeGramsPreference } from "./displayPreference";
import { exactRational } from "../core/common";
import { parseMeasuredWeight } from "../core/gold/weight";
import { convertMeasuredWeight } from "../core/gold/weightConversion";
import { captureWeightStandard } from "../core/gold/weightStandard";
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
      <DisplayPreferencesProvider>
        <Routes>
          <Route path="/inventory/new" element={<InventoryRegisterPage />} />
          <Route path="/inventory" element={<InventoryListPage />} />
          <Route path="/inventory/:id" element={<InventoryDetailPage />} />
        </Routes>
      </DisplayPreferencesProvider>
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
  it("uses an ellipsis for the English inventory loading message", () => {
    expect(i18n.getFixedT("en")("inventory.loading")).toBe(
      "Loading inventory…",
    );
  });
  it("focuses and scrolls to the invalid source selector and associates the announced error", async () => {
    mount();
    const source = document.getElementById("inventory-source")!;
    const scroll = vi.fn();
    Object.defineProperty(source, "scrollIntoView", { value: scroll });
    click("inventory-reviewed");
    change("inventory-passphrase", "synthetic-password");
    click("inventory-finalize");
    await screen.findByRole("alert");
    expect(document.activeElement).toBe(source);
    expect(scroll).toHaveBeenCalledWith({ block: "center", inline: "nearest" });
    expect(source.getAttribute("aria-describedby")).toBe(
      "inventory-field-error",
    );
    expect(register).not.toHaveBeenCalled();
  });
  it.each([
    ["gross", "gram", "5.0001", "inventory-gross-grams"],
    ["netGold", "traditional", "11.05", "inventory-netGold-yway"],
    ["netGold", "traditional", "1.5", "inventory-netGold-kyattha"],
    ["stone", "traditional", "0.1", "inventory-stone-pae"],
  ] as const)(
    "focuses the first editable invalid %s %s control",
    async (name, unit, value, targetId) => {
      mount();
      change("inventory-source", "EXISTING_STOCK");
      change("inventory-title", "Stock");
      click(`inventory-${name}-known`);
      change(`inventory-${name}-unit`, unit);
      if (unit === "traditional") change(`inventory-${name}-yway`, "1");
      change(targetId, value);
      const target = document.getElementById(targetId)!;
      const scroll = vi.fn();
      Object.defineProperty(target, "scrollIntoView", { value: scroll });
      click("inventory-reviewed");
      change("inventory-passphrase", "synthetic-password");
      click("inventory-finalize");
      await screen.findByRole("alert");
      expect(document.activeElement).toBe(target);
      expect(target.getAttribute("aria-invalid")).toBe("true");
      if (unit === "traditional") {
        for (const component of ["kyattha", "pae", "yway"]) {
          const input = document.getElementById(
            `inventory-${name}-${component}`,
          )!;
          expect(input.getAttribute("aria-invalid")).toBe(
            input === target ? "true" : "false",
          );
        }
      }
      expect(target.getAttribute("aria-describedby")).toContain(
        "inventory-field-error",
      );
      expect(scroll).toHaveBeenCalledWith({
        block: "center",
        inline: "nearest",
      });
      expect(register).not.toHaveBeenCalled();
    },
  );
  it("focuses a known measurement for a combined weight relationship error", async () => {
    mount();
    change("inventory-source", "NEW_INTAKE");
    change("inventory-title", "Stock");
    for (const [name, value] of [
      ["gross", "5"],
      ["stone", "2"],
      ["netGold", "4"],
    ] as const) {
      click(`inventory-${name}-known`);
      change(`inventory-${name}-grams`, value);
    }
    const gross = document.getElementById("inventory-gross-grams")!;
    const scroll = vi.fn();
    Object.defineProperty(gross, "scrollIntoView", { value: scroll });
    click("inventory-reviewed");
    change("inventory-passphrase", "synthetic-password");
    click("inventory-finalize");
    await screen.findByRole("alert");
    expect(document.activeElement).toBe(gross);
    expect(screen.getByRole("alert").textContent).toContain(
      i18n.t("inventory.fields.measurements"),
    );
    expect(scroll).toHaveBeenCalledOnce();
    expect(register).not.toHaveBeenCalled();
  });
  it.each(["en", "my"])(
    "uses a backend component hint after unlocking, with %s error labels",
    async (language) => {
      register.mockResolvedValue({
        ok: false,
        error: "invalid_inventory_input",
        field: "netGold",
        component: "yway",
      });
      await i18n.changeLanguage(language);
      mount();
      change("inventory-source", "EXISTING_STOCK");
      change("inventory-title", "Stock");
      click("inventory-netGold-known");
      change("inventory-netGold-unit", "traditional");
      change("inventory-netGold-yway", "11.1");
      click("inventory-reviewed");
      await submit();
      await waitFor(() =>
        expect(document.activeElement?.id).toBe("inventory-netGold-yway"),
      );
      expect(
        document
          .getElementById("inventory-netGold-kyattha")!
          .getAttribute("aria-invalid"),
      ).toBe("false");
      expect(screen.getByRole("alert").textContent).toContain(
        i18n.t("jewelryPreview.units.yway"),
      );
    },
  );
  it("retains group-level focus and invalid markers for a zero traditional gross weight", async () => {
    mount();
    change("inventory-source", "EXISTING_STOCK");
    change("inventory-title", "Stock");
    click("inventory-gross-known");
    change("inventory-gross-unit", "traditional");
    change("inventory-gross-yway", "0");
    click("inventory-reviewed");
    change("inventory-passphrase", "synthetic-password");
    click("inventory-finalize");
    await screen.findByRole("alert");
    expect(document.activeElement?.id).toBe("inventory-gross-kyattha");
    for (const component of ["kyattha", "pae", "yway"])
      expect(
        document
          .getElementById(`inventory-gross-${component}`)!
          .getAttribute("aria-invalid"),
      ).toBe("true");
    expect(register).not.toHaveBeenCalled();
  });
  it("refocuses a repeated error but requires review again after editing", async () => {
    register.mockResolvedValue({ ok: false, error: "authorization_denied" });
    mount();
    change("inventory-source", "EXISTING_STOCK");
    const title = document.getElementById("inventory-title")!;
    const scroll = vi.fn();
    Object.defineProperty(title, "scrollIntoView", { value: scroll });
    click("inventory-reviewed");
    change("inventory-passphrase", "synthetic-password");
    click("inventory-finalize");
    await screen.findByRole("alert");
    expect(document.activeElement).toBe(title);
    document.getElementById("inventory-finalize")!.focus();
    click("inventory-finalize");
    expect(document.activeElement).toBe(title);
    expect(scroll).toHaveBeenCalledTimes(2);
    change("inventory-title", "Corrected stock");
    expect(
      (document.getElementById("inventory-reviewed") as HTMLInputElement)
        .checked,
    ).toBe(false);
    expect(
      (document.getElementById("inventory-finalize") as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    click("inventory-finalize");
    expect(register).not.toHaveBeenCalled();
    click("inventory-reviewed");
    await submit();
    expect(register.mock.calls[0]![0].draft.title).toBe("Corrected stock");
  });
  it("focuses a backend validation error only after an initial definite denial unlocks editing", async () => {
    register.mockResolvedValue({
      ok: false,
      error: "invalid_inventory_input",
      field: "title",
    });
    mount();
    change("inventory-source", "EXISTING_STOCK");
    change("inventory-title", "Stock");
    const title = document.getElementById("inventory-title")!;
    const scroll = vi.fn();
    Object.defineProperty(title, "scrollIntoView", { value: scroll });
    click("inventory-reviewed");
    await submit();
    await waitFor(() => expect(document.activeElement).toBe(title));
    expect(title.matches(":disabled")).toBe(false);
    expect(scroll).toHaveBeenCalledOnce();
    expect(readPendingInventory().request).toBeNull();
  });
  it("does not focus or scroll locked invalid fields on an uncertain retry", async () => {
    savePendingInventory(request);
    register.mockResolvedValue({
      ok: false,
      error: "invalid_inventory_input",
      field: "title",
    });
    mount();
    const title = document.getElementById("inventory-title")!;
    const scroll = vi.fn();
    Object.defineProperty(title, "scrollIntoView", { value: scroll });
    document.getElementById("inventory-passphrase")!.focus();
    await submit();
    await screen.findByRole("alert");
    expect(title.matches(":disabled")).toBe(true);
    expect(document.activeElement).not.toBe(title);
    expect(scroll).not.toHaveBeenCalled();
    expect(readPendingInventory().request).toEqual(request);
    expect(screen.getByText(i18n.t("inventory.uncertain"))).toBeTruthy();
  });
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
  it("formats net weight with its captured standard and respects the gram display preference", async () => {
    await i18n.changeLanguage("en");
    const standard = captureWeightStandard({
      id: "SYNTHETIC-WEIGHT-20G-V1",
      version: "1",
      paePerKyattha: "16",
      ywayPerPae: "8",
      gramsPerKyattha: exactRational("20", "1"),
      paePerHalfPae: exactRational("1", "2"),
    });
    const measurement = {
      source: { unit: "gram" as const, enteredText: "20" },
      conversion: convertMeasuredWeight(
        parseMeasuredWeight("20", "gram"),
        "gram",
        standard,
      ),
    };

    writeGramsPreference(false);
    const traditionalOnly = render(
      <DisplayPreferencesProvider>
        <InventoryMeasurementView measurement={measurement} />
      </DisplayPreferencesProvider>,
    );
    expect(
      traditionalOnly.container.querySelector(".inventory-exact")?.textContent,
    ).toBe("1 K 0 P 0 Y");
    expect(
      traditionalOnly.container.querySelector(".inventory-exact")?.textContent,
    ).not.toContain("20 g");
    traditionalOnly.unmount();

    writeGramsPreference(true);
    const withGrams = render(
      <DisplayPreferencesProvider>
        <InventoryMeasurementView measurement={measurement} />
      </DisplayPreferencesProvider>,
    );
    expect(
      withGrams.container.querySelector(".inventory-exact")?.textContent,
    ).toBe("1 K 0 P 0 Y (20 g)");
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
  it.each(["en", "my"])(
    "displays %s traditional Kyattha/Pae/Yway weights alongside exact grams and links stocktaking, checkout, exchange, and sold sale history",
    async (language) => {
      await i18n.changeLanguage(language);
      const netItem = createInventoryRegistration(
        fixtureInventoryDraft({
          title: "15P Bangle",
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
          id,
          actorId: "owner",
          deviceId: "device",
          branchId: "branch",
          atUtc: "2026-10-18T01:00:00Z",
        },
      );
      const netGrams = netItem.measurements.netGold!.conversion.exactValue;
      const detailMock = vi
        .fn<InventoryApi["detail"]>()
        .mockResolvedValueOnce({
          ok: true,
          value: {
            item: netItem,
            history: [
              {
                operation: "register_inventory",
                itemId: id,
                retryId: id,
                actorId: "owner",
                deviceId: "device",
                branchId: "branch",
                atUtc: netItem.registeredAtUtc,
                source: netItem.draft.source,
              },
            ],
            sale: null,
          },
        })
        .mockResolvedValueOnce({
          ok: true,
          value: {
            item: netItem,
            history: [
              {
                operation: "register_inventory",
                itemId: id,
                retryId: id,
                actorId: "owner",
                deviceId: "device",
                branchId: "branch",
                atUtc: netItem.registeredAtUtc,
                source: netItem.draft.source,
              },
            ],
            sale: {
              saleId: "22222222-2222-4222-8222-222222222222",
              reference: "SALE-000001",
              atUtc: "2026-10-18T02:00:00Z",
            },
          },
        });
      Object.defineProperty(window, "inventory", {
        configurable: true,
        value: {
          register,
          list: async () => ({
            ok: true,
            value: {
              items: [netItem],
              nextAfter: null,
              totals: {
                knownNetGoldGrams: netGrams,
                missingNetGold: 0,
                itemCount: 1,
              },
            },
          }),
          detail: detailMock,
        } satisfies InventoryApi,
      });

      const listView = mount("/inventory");
      await screen.findByText("15P Bangle");
      const expectedTraditional =
        language === "my" ? "0 ကျပ်သား 1 ပဲ 3 ရွေး" : "0 K 1 P 3 Y";
      const expectedWithGrams =
        language === "my"
          ? `${expectedTraditional} (1.4033013671875 ဂရမ်)`
          : `${expectedTraditional} (1.4033013671875 g)`;
      expect(
        document.querySelector("[data-inventory-totals]")?.textContent,
      ).toContain(expectedTraditional);
      expect(document.querySelector(".inventory-list")?.textContent).toContain(
        expectedWithGrams,
      );
      expect(
        document
          .querySelector('a[href="/stocktaking"]')
          ?.textContent?.includes(i18n.t("nav.stocktaking")),
      ).toBe(true);
      expect(
        document
          .querySelector('a[href="/checkout"]')
          ?.textContent?.includes(i18n.t("checkout.open")),
      ).toBe(true);
      listView.unmount();

      writeGramsPreference(false);
      const listWithoutGrams = mount("/inventory");
      await screen.findByText("15P Bangle");
      const listText =
        document.querySelector(".inventory-list")?.textContent ?? "";
      expect(listText).toContain(expectedTraditional);
      expect(listText).not.toContain(expectedWithGrams);
      listWithoutGrams.unmount();
      writeGramsPreference(true);

      const availableDetail = mount(`/inventory/${id}`);
      await screen.findByText("15P Bangle");
      expect(
        document.querySelector(`a[href="/checkout?item=${id}"]`),
      ).toBeTruthy();
      expect(
        document.querySelector(`a[href="/exchange?item=${id}"]`),
      ).toBeTruthy();
      availableDetail.unmount();

      const soldDetail = mount(`/inventory/${id}`);
      await screen.findByText("SALE-000001");
      expect(
        document.querySelector(
          'a[href="/sale-history/22222222-2222-4222-8222-222222222222"]',
        )?.textContent,
      ).toBe("SALE-000001");
      soldDetail.unmount();
    },
  );
});
