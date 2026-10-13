// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { i18n } from "../locales/i18n";
import { JewelryPricePreviewPage } from "./JewelryPricePreviewPage";

beforeEach(async () => {
  await i18n.changeLanguage("en");
});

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
  it("starts at 15 Pae and shows the exact component apart from physical weight", () => {
    render(<JewelryPricePreviewPage />);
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
      screen.getByLabelText("Temporary SHOP_SELL rate (MMK per Kyattha)"),
      { target: { value: "7900123" } },
    );
    fireEvent.click(screen.getByRole("button", { name: "Calculate preview" }));
    expect(screen.getByText("11 Yway")).toBeTruthy();
    expect(screen.getByText("15 Yway")).toBeTruthy();
    expect(screen.getByText("118501845/128 MMK")).toBeTruthy();
    expect(
      screen.getByText(/No official rate, item, sale or payment is saved/),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: /save|checkout|pay/i }),
    ).toBeNull();
  });

  it("keeps temporary 15-Pae and 16-Pae rates separate when switching purity", () => {
    render(<JewelryPricePreviewPage />);
    const purity = screen.getByLabelText("Jewelry purity");
    const rate = screen.getByLabelText(
      "Temporary SHOP_SELL rate (MMK per Kyattha)",
    );
    enterRing();
    fireEvent.change(rate, { target: { value: "7900123" } });
    fireEvent.change(purity, { target: { value: "16-pae" } });
    expect(rate).toHaveProperty("value", "");
    fireEvent.click(screen.getByRole("button", { name: "Calculate preview" }));
    expect(
      screen.getByText("Enter a temporary SHOP_SELL rate for this purity."),
    ).toBeTruthy();
    fireEvent.change(rate, { target: { value: "8000000" } });
    fireEvent.click(screen.getByRole("button", { name: "Calculate preview" }));
    expect(screen.getByText("937500 MMK")).toBeTruthy();
    fireEvent.change(purity, { target: { value: "15-pae" } });
    expect(rate).toHaveProperty("value", "7900123");
    expect(screen.queryByText("937500 MMK")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Calculate preview" }));
    expect(screen.getByText("118501845/128 MMK")).toBeTruthy();
  });

  it("shows understandable input errors and keeps a fractional MMK result exact", () => {
    render(<JewelryPricePreviewPage />);
    fireEvent.change(
      screen.getByLabelText("Temporary SHOP_SELL rate (MMK per Kyattha)"),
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
      screen.getByLabelText("Temporary SHOP_SELL rate (MMK per Kyattha)"),
      { target: { value: "100" } },
    );
    fireEvent.change(screen.getByLabelText("Pae"), { target: { value: "0" } });
    fireEvent.change(screen.getByLabelText("Yway"), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText("Shop profit (Yway equivalent)"), {
      target: { value: "0" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Calculate preview" }));
    expect(screen.getByText("25/32 MMK")).toBeTruthy();
    expect(screen.getByText(/No MMK rounding has been applied/)).toBeTruthy();
  });

  it("shows Burmese labels and preserves the draft through a language change", async () => {
    render(<JewelryPricePreviewPage />);
    fireEvent.change(
      screen.getByLabelText("Temporary SHOP_SELL rate (MMK per Kyattha)"),
      { target: { value: "8000000" } },
    );
    await i18n.changeLanguage("my");
    expect(screen.getByLabelText("အထည်ရွှေရည်")).toHaveProperty(
      "value",
      "15-pae",
    );
    expect(
      screen.getByLabelText("ယာယီ SHOP_SELL ဈေးနှုန်း (တစ်ကျပ်သားလျှင် MMK)"),
    ).toHaveProperty("value", "8000000");
    expect(
      screen.getByRole("button", { name: "အစမ်းတွက်ချက်ရန်" }),
    ).toBeTruthy();
    expect(screen.getByText(/ငွေရှင်းစုစုပေါင်း မဟုတ်ပါ/)).toBeTruthy();
  });
});
