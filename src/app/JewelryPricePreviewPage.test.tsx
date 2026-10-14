// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { i18n } from "../locales/i18n";
import { JewelryPricePreviewPage } from "./JewelryPricePreviewPage";
import { DisplayPreferencesProvider } from "./DisplayPreferences";

beforeEach(async () => {
  window.localStorage.clear();
  await i18n.changeLanguage("en");
});

function renderPreview() {
  return render(
    <DisplayPreferencesProvider>
      <JewelryPricePreviewPage />
    </DisplayPreferencesProvider>,
  );
}

afterEach(() => {
  cleanup();
});

function enterRing() {
  fireEvent.change(screen.getByLabelText("Pae"), { target: { value: "1" } });
  fireEvent.change(screen.getByLabelText("Yway"), { target: { value: "3" } });
  fireEvent.change(screen.getByLabelText("Workshop making (Yway equivalent)"), {
    target: { value: "3" },
  });
  fireEvent.change(screen.getByLabelText("Shop profit (Yway equivalent)"), {
    target: { value: "1" },
  });
}

describe("Jewelry Price Preview screen", () => {
  it("retains Myanmar input text, exact results and independent rates through both languages", async () => {
    const { container } = renderPreview();
    const inputValues = {
      shopSellRateMmkPerKyattha: "၈၅၀၀၀၀၀",
      physicalKyattha: "၀",
      physicalPae: "၁",
      physicalYway: "၃",
      workshopMakingYway: "၃",
      shopProfitYway: "၁",
    };
    for (const [id, value] of Object.entries(inputValues)) {
      fireEvent.change(container.querySelector(`#${id}`)!, {
        target: { value },
      });
    }
    const purity = screen.getByLabelText("Jewelry purity");
    const rate = screen.getByLabelText(
      "Temporary selling rate (MMK per Kyattha)",
    );
    fireEvent.click(screen.getByRole("button", { name: "Calculate preview" }));
    expect(screen.getByText("996,093.75 MMK")).toBeTruthy();
    expect(screen.getByText("11 Yway")).toBeTruthy();
    expect(screen.getByText("15 Yway")).toBeTruthy();
    await act(() => i18n.changeLanguage("my"));
    expect(screen.getByText("996,093.75 MMK")).toBeTruthy();
    expect(screen.getByText("11 ရွေး")).toBeTruthy();
    for (const [id, value] of Object.entries(inputValues)) {
      expect(container.querySelector(`#${id}`)).toHaveProperty("value", value);
    }
    expect(container.textContent).not.toContain("SHOP_SELL");
    fireEvent.change(purity, { target: { value: "16-pae" } });
    expect(rate).toHaveProperty("value", "");
    expect(screen.queryByText("996,093.75 MMK")).toBeNull();
    fireEvent.change(rate, { target: { value: "၉000000" } });
    fireEvent.click(screen.getByRole("button", { name: "အစမ်းတွက်ချက်ရန်" }));
    expect(screen.getByText("1,054,687.5 MMK")).toBeTruthy();
    await act(() => i18n.changeLanguage("en"));
    expect(rate).toHaveProperty("value", "၉000000");
    expect(screen.getByText("1,054,687.5 MMK")).toBeTruthy();
    expect(container.textContent).not.toContain("SHOP_SELL");
    fireEvent.change(purity, { target: { value: "15-pae" } });
    expect(rate).toHaveProperty("value", "၈၅၀၀၀၀၀");
    fireEvent.click(screen.getByRole("button", { name: "Calculate preview" }));
    expect(screen.getByText("996,093.75 MMK")).toBeTruthy();
    fireEvent.change(container.querySelector("#workshopMakingYway")!, {
      target: { value: "၀" },
    });
    expect(screen.queryByText("996,093.75 MMK")).toBeNull();
  });

  it("retains rejected Myanmar text and displays the existing validation error", () => {
    renderPreview();
    const rate = screen.getByLabelText(
      "Temporary selling rate (MMK per Kyattha)",
    );
    fireEvent.change(rate, { target: { value: "၈,၀၀၀" } });
    fireEvent.click(screen.getByRole("button", { name: "Calculate preview" }));
    expect(rate).toHaveProperty("value", "၈,၀၀၀");
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(screen.getByText(/Enter a positive rate/)).toBeTruthy();
  });
  it("starts at 15 Pae and shows the exact component apart from physical weight", () => {
    renderPreview();
    expect(
      screen.getByRole("heading", { name: "Jewelry Price Preview" }),
    ).toBeTruthy();
    expect(screen.getByLabelText("Jewelry purity")).toHaveProperty(
      "value",
      "15-pae",
    );
    expect(screen.getByText("Preview only")).toBeTruthy();
    enterRing();
    fireEvent.change(
      screen.getByLabelText("Temporary selling rate (MMK per Kyattha)"),
      { target: { value: "7900123" } },
    );
    fireEvent.click(screen.getByRole("button", { name: "Calculate preview" }));
    expect(screen.getByText("11 Yway")).toBeTruthy();
    expect(screen.getByText("15 Yway")).toBeTruthy();
    expect(screen.getByText("925,795.6640625 MMK")).toBeTruthy();
    expect(
      screen.getByText(/No official rate, item, sale or payment is saved/),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: /save|checkout|pay/i }),
    ).toBeNull();
  });

  it("keeps temporary 15-Pae and 16-Pae rates separate when switching purity", () => {
    renderPreview();
    const purity = screen.getByLabelText("Jewelry purity");
    const rate = screen.getByLabelText(
      "Temporary selling rate (MMK per Kyattha)",
    );
    enterRing();
    fireEvent.change(rate, { target: { value: "7900123" } });
    fireEvent.change(purity, { target: { value: "16-pae" } });
    expect(rate).toHaveProperty("value", "");
    fireEvent.click(screen.getByRole("button", { name: "Calculate preview" }));
    expect(
      screen.getByText("Enter a temporary selling rate for this purity."),
    ).toBeTruthy();
    fireEvent.change(rate, { target: { value: "8000000" } });
    fireEvent.click(screen.getByRole("button", { name: "Calculate preview" }));
    expect(screen.getByText("937,500 MMK")).toBeTruthy();
    fireEvent.change(purity, { target: { value: "15-pae" } });
    expect(rate).toHaveProperty("value", "7900123");
    expect(screen.queryByText("937,500 MMK")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Calculate preview" }));
    expect(screen.getByText("925,795.6640625 MMK")).toBeTruthy();
  });

  it("shows understandable input errors and keeps a fractional MMK result exact", () => {
    renderPreview();
    fireEvent.change(
      screen.getByLabelText("Temporary selling rate (MMK per Kyattha)"),
      { target: { value: "-1" } },
    );
    fireEvent.change(screen.getByLabelText("Pae"), {
      target: { value: "1.5" },
    });
    fireEvent.change(screen.getByLabelText("Shop profit (Yway equivalent)"), {
      target: { value: "-2" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Calculate preview" }));
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(screen.getByText(/Enter a positive rate/)).toBeTruthy();
    expect(screen.getByText(/whole, nonnegative weight count/)).toBeTruthy();
    expect(
      screen.getByText(
        "Enter a nonnegative Yway equivalent using digits and an optional decimal point.",
      ),
    ).toBeTruthy();
    fireEvent.change(
      screen.getByLabelText("Temporary selling rate (MMK per Kyattha)"),
      { target: { value: "100" } },
    );
    fireEvent.change(screen.getByLabelText("Pae"), { target: { value: "0" } });
    fireEvent.change(screen.getByLabelText("Yway"), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText("Shop profit (Yway equivalent)"), {
      target: { value: "0" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Calculate preview" }));
    expect(screen.getByText("0.78125 MMK")).toBeTruthy();
    expect(screen.getByText(/No MMK rounding has been applied/)).toBeTruthy();
  });

  it("shows Burmese labels and preserves the draft through a language change", async () => {
    renderPreview();
    fireEvent.change(
      screen.getByLabelText("Temporary selling rate (MMK per Kyattha)"),
      { target: { value: "8000000" } },
    );
    await i18n.changeLanguage("my");
    expect(screen.getByLabelText("အထည်ရွှေရည်")).toHaveProperty(
      "value",
      "15-pae",
    );
    expect(
      screen.getByLabelText("ယာယီ ရောင်းဈေးနှုန်း (တစ်ကျပ်သားလျှင် MMK)"),
    ).toHaveProperty("value", "8000000");
    expect(
      screen.getByRole("button", { name: "အစမ်းတွက်ချက်ရန်" }),
    ).toBeTruthy();
    expect(screen.getByText(/ငွေရှင်းစုစုပေါင်း မဟုတ်ပါ/)).toBeTruthy();
  });
});
