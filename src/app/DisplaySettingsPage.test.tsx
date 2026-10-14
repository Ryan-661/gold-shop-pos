// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { i18n } from "../locales/i18n";
import { DisplayPreferencesProvider } from "./DisplayPreferences";
import { DisplaySettingsPage } from "./DisplaySettingsPage";
import { JewelryPricePreviewPage } from "./JewelryPricePreviewPage";
import { gramsPreferenceKey } from "./displayPreference";

beforeEach(async () => {
  window.localStorage.clear();
  await i18n.changeLanguage("en");
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function renderPages() {
  return render(
    <DisplayPreferencesProvider>
      <DisplaySettingsPage />
      <JewelryPricePreviewPage />
    </DisplayPreferencesProvider>,
  );
}

describe("shared device display settings", () => {
  it("defaults ON, shares both switches and survives provider remount/reload", () => {
    const view = renderPages();
    const switches = screen.getAllByRole("switch", {
      name: "Show physical weight in grams",
    });
    expect(switches).toHaveLength(2);
    expect(
      switches.every(
        (control) => control.getAttribute("aria-checked") === "true",
      ),
    ).toBe(true);
    fireEvent.click(switches[0]!);
    expect(
      switches.every(
        (control) => control.getAttribute("aria-checked") === "false",
      ),
    ).toBe(true);
    expect(window.localStorage.getItem(gramsPreferenceKey)).toBe("off");
    view.unmount();
    renderPages();
    const reloaded = screen.getAllByRole("switch");
    expect(
      reloaded.every(
        (control) => control.getAttribute("aria-checked") === "false",
      ),
    ).toBe(true);
    fireEvent.click(reloaded[1]!);
    expect(
      reloaded.every(
        (control) => control.getAttribute("aria-checked") === "true",
      ),
    ).toBe(true);
    expect(window.localStorage.getItem(gramsPreferenceKey)).toBe("on");
  });

  it("keeps the draft, errors, exact result, independent rates and language when toggled", async () => {
    const { container } = renderPages();
    const quick = screen.getAllByRole("switch")[1]!;
    const set = (id: string, value: string) =>
      fireEvent.change(container.querySelector(`#${id}`)!, {
        target: { value },
      });
    set("shopSellRateMmkPerKyattha", "-1");
    fireEvent.click(screen.getByRole("button", { name: "Calculate preview" }));
    const error = screen.getByRole("alert").textContent;
    fireEvent.click(quick);
    expect(screen.getByRole("alert").textContent).toBe(error);
    expect(
      container.querySelector("#shopSellRateMmkPerKyattha"),
    ).toHaveProperty("value", "-1");
    set("shopSellRateMmkPerKyattha", "8000000");
    set("physicalPae", "1");
    set("physicalYway", "3");
    set("workshopMakingYway", "3");
    set("shopProfitYway", "1");
    fireEvent.click(screen.getByRole("button", { name: "Calculate preview" }));
    const originalInputs = Array.from(
      container.querySelectorAll("form input"),
      (input) => (input as HTMLInputElement).value,
    );
    for (const language of ["en", "my"] as const) {
      await act(() => i18n.changeLanguage(language));
      for (const enabled of [true, false]) {
        fireEvent.click(quick);
        expect(quick.getAttribute("aria-checked")).toBe(String(enabled));
        expect(screen.getByText("937,500 MMK")).toBeTruthy();
        expect(
          container.querySelector(".preview-physical-row dd")?.textContent,
        ).toMatch(/^11 /);
        expect(
          container.querySelector(".preview-selling-row dd")?.textContent,
        ).toMatch(/^15 /);
        expect(
          Array.from(
            container.querySelectorAll("form input"),
            (input) => (input as HTMLInputElement).value,
          ),
        ).toEqual(originalInputs);
        if (enabled) {
          expect(screen.getByText("≈ 1.403 g")).toBeTruthy();
          const details = container.querySelector("details")!;
          fireEvent.click(details.querySelector("summary")!);
          expect(details.textContent).toContain("1.4033013671875 g");
        } else expect(container.querySelector(".preview-grams-row")).toBeNull();
      }
    }
    expect(i18n.resolvedLanguage).toBe("my");
    set("purityGradeId", "16-pae");
    set("shopSellRateMmkPerKyattha", "9000000");
    fireEvent.click(quick);
    set("purityGradeId", "15-pae");
    expect(
      container.querySelector("#shopSellRateMmkPerKyattha"),
    ).toHaveProperty("value", "8000000");
    set("purityGradeId", "16-pae");
    expect(
      container.querySelector("#shopSellRateMmkPerKyattha"),
    ).toHaveProperty("value", "9000000");
  });

  it("keeps both switches usable if browser storage is unavailable", () => {
    vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
      throw new Error("unavailable");
    });
    renderPages();
    const switches = screen.getAllByRole("switch");
    fireEvent.click(switches[0]!);
    expect(switches[1]!.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(switches[1]!);
    expect(switches[0]!.getAttribute("aria-checked")).toBe("true");
  });
});
