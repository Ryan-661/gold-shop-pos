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
import { GoldRatesPage } from "./GoldRatesPage";
import { JewelryPricePreviewPage } from "./JewelryPricePreviewPage";
import { DisplayPreferencesProvider } from "./DisplayPreferences";
import { fixtureRateBoard } from "./goldRates.test-support";
import { i18n } from "../locales/i18n";
import type { GoldRateApi } from "../services/goldRateManagement";
import { calculateJewelryPreview } from "./jewelryPreviewModel";
import { exactDecimal, exactRational } from "../core/common";

let board = fixtureRateBoard();
let listener: () => void;
let readFailure = false;
const write = vi.fn<GoldRateApi["write"]>();
beforeEach(async () => {
  await i18n.changeLanguage("en");
  board = fixtureRateBoard();
  readFailure = false;
  write.mockReset();
  Object.defineProperty(window, "goldRates", {
    configurable: true,
    value: {
      read: async () =>
        readFailure
          ? { ok: false, error: "rate_storage_unavailable" }
          : { ok: true, value: board },
      history: async () => ({ ok: true, value: [] }),
      write,
      onChanged: (fn: () => void) => {
        listener = fn;
        return () => {};
      },
    } satisfies GoldRateApi,
  });
});
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, "goldRates");
});
function renderPage(page: React.ReactNode) {
  return render(
    <MemoryRouter>
      <DisplayPreferencesProvider>{page}</DisplayPreferencesProvider>
    </MemoryRouter>,
  );
}
describe("official rate UI", () => {
  it("prices a captured official fraction directly and converts grams with that historical standard", () => {
    const entry = fixtureRateBoard().rates[0]!;
    const quote = {
      ...entry.current!.quote,
      rateType: "SHOP_SELL" as const,
      mmkPerKyattha: exactRational("24000001", "3"),
      weightStandard: {
        ...entry.current!.quote.weightStandard,
        id: "synthetic-captured-16g",
        gramsPerKyattha: exactDecimal("16"),
      },
    };
    const result = calculateJewelryPreview(
      {
        purityGradeId: "15-pae",
        shopSellRateMmkPerKyattha: "invalid temporary text",
        physicalSource: "gram",
        physicalGrams: "1.000",
        physicalKyattha: "0",
        physicalPae: "0",
        physicalYway: "0",
        workshopMakingYway: "0",
        shopProfitYway: "0",
      },
      "2026-10-15T00:30:00Z",
      quote,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("invalid_fixture");
    expect(result.calculation.itemWeights.physicalNetGoldWeight.yway).toEqual(
      exactDecimal("8"),
    );
    expect(result.calculation.goldBasedPriceMmk).toEqual(
      exactRational("24000001", "48"),
    );
    expect(result.inputEvidence.weightStandard).toEqual(quote.weightStandard);
    expect(result.inputEvidence.source.enteredText).toBe("1.000");
  });
  it("requires explicit review and passphrase, clears the secret, binds retries and never rebases an uncertain request", async () => {
    const { container } = renderPage(<GoldRatesPage />);
    await screen.findByText("8,000,000 MMK per Kyattha");
    const enter = (suffix: string, value: string) =>
      fireEvent.change(
        container.querySelector(`[id="15-pae-SHOP_SELL-${suffix}"]`)!,
        { target: { value } },
      );
    enter("amount", "8500000");
    enter("passphrase", "synthetic-transient-passphrase");
    expect(screen.getByText("Publish and confirm")).toHaveProperty(
      "disabled",
      true,
    );
    fireEvent.click(screen.getByRole("checkbox"));
    write.mockRejectedValueOnce(new Error("synthetic lost response"));
    fireEvent.click(screen.getByText("Publish and confirm"));
    await screen.findByText(/Completion is uncertain/);
    expect(container.querySelector("input[type=password]")).toHaveProperty(
      "value",
      "",
    );
    const request = write.mock.calls[0]![0];
    readFailure = true;
    await act(async () => listener());
    expect(screen.getByText("Retry original request")).toBeTruthy();
    expect(
      container.querySelector('[id="15-pae-SHOP_SELL-amount"]'),
    ).toHaveProperty("value", "8500000");
    readFailure = false;
    board = fixtureRateBoard("9000000", "2");
    board = { ...board, rateDate: "2026-10-16" };
    await act(async () => listener());
    enter("passphrase", "synthetic-transient-passphrase");
    write.mockResolvedValueOnce({
      ok: true,
      value: {
        scope: "committed_rate_write",
        replayed: true,
        retryId: request.retryId,
        publicationId: "publication-1",
        confirmedAtUtc: "2026-10-15T00:30:00Z",
        rateDate: "2026-10-15",
      },
    });
    fireEvent.click(screen.getByText("Retry original request"));
    await screen.findByText(/Original committed outcome/);
    expect(write.mock.calls[1]![0]).toEqual(request);
    expect(
      window.localStorage.getItem("synthetic-transient-passphrase"),
    ).toBeNull();
  });
  it("does not carry a checked confirmation into a new date, amount or current revision", async () => {
    renderPage(<GoldRatesPage />);
    await screen.findByRole("checkbox");
    fireEvent.click(screen.getByRole("checkbox"));
    board = { ...board, rateDate: "2026-10-16" };
    await act(async () => listener());
    expect(screen.getByRole("checkbox")).toHaveProperty("checked", false);
  });
  it("refreshes preview, clears replaced/expired results and keeps drafts/language without temporary fallback", async () => {
    const { container } = renderPage(<JewelryPricePreviewPage />);
    await waitFor(() =>
      expect(
        container.querySelector("#shopSellRateMmkPerKyattha"),
      ).toHaveProperty("value", "8,000,000"),
    );
    expect(
      container.querySelector("#shopSellRateMmkPerKyattha"),
    ).toHaveProperty("readOnly", true);
    for (const [id, value] of Object.entries({
      physicalPae: "1",
      physicalYway: "3",
      workshopMakingYway: "3",
      shopProfitYway: "1",
    }))
      fireEvent.change(container.querySelector(`#${id}`)!, {
        target: { value },
      });
    fireEvent.click(screen.getByText("Calculate preview"));
    await screen.findByText("937,500 MMK");
    board = fixtureRateBoard("8500000", "2");
    await act(async () => listener());
    expect(container.querySelector(".preview-results")).toBeNull();
    fireEvent.click(screen.getByText("Calculate preview"));
    await screen.findByText("996,093.75 MMK");
    await act(() => i18n.changeLanguage("my"));
    expect(screen.getByText("996,093.75 MMK")).toBeTruthy();
    expect(container.querySelector("#physicalYway")).toHaveProperty(
      "value",
      "3",
    );
    board = {
      ...board,
      rates: board.rates.map((r) => ({ ...r, valid: false })),
    };
    await act(async () => listener());
    expect(container.querySelector(".preview-results")).toBeNull();
    expect(container.querySelector(".jewelry-preview-submit")).toHaveProperty(
      "disabled",
      true,
    );
  });
});
