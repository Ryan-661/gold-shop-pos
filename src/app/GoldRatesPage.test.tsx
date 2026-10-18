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
import { fixtureGrade } from "../core/gold/purityRate.test-support";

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
  it.each([
    ["en", "", " MMK per Kyattha"],
    ["my", "တစ်ကျပ်သားလျှင် ", " ကျပ်"],
  ] as const)(
    "uses complete %s rate sentences for both purities and purposes without changing exact digits",
    async (language, prefix, suffix) => {
      const examples = [
        ["15-pae", "SHOP_BUY", "8000000", "8,000,000"],
        ["15-pae", "SHOP_SELL", "8500000.125", "8,500,000.125"],
        ["16-pae", "SHOP_BUY", "9007199254740993", "9,007,199,254,740,993"],
        ["16-pae", "SHOP_SELL", "1054687.5", "1,054,687.5"],
      ] as const;
      board = {
        ...board,
        rates: examples.map(([purityGradeId, purpose, amount]) => {
          const entry = fixtureRateBoard(amount, `${purityGradeId}-${purpose}`)
            .rates[0]!;
          const quote = {
            ...entry.current!.quote,
            purity: fixtureGrade(purityGradeId),
            rateType: purpose,
          };
          return {
            ...entry,
            purityGradeId,
            purpose,
            current: { ...entry.current!, quote },
            publication: { ...entry.publication!, quote },
            confirmation: { ...entry.confirmation!, quote },
          };
        }),
      };
      await i18n.changeLanguage(language);
      const { container } = renderPage(<GoldRatesPage />);
      await waitFor(() =>
        expect(container.querySelectorAll(".rate-card")).toHaveLength(4),
      );
      for (const [purity, purpose, , formatted] of examples) {
        expect(
          container.querySelector(
            `[data-rate-slot="${purity}-${purpose}"] .rate-current`,
          )?.textContent,
        ).toBe(`${prefix}${formatted}${suffix}`);
      }
    },
  );
  describe.each(["publish_shop_rate", "reconfirm_shop_rate"] as const)(
    "%s retry uncertainty",
    (operation) => {
      it.each(["transport", "storage"] as const)(
        "keeps the original %s-uncertain request locked through wrong-password, throttle and authorization denials",
        async (uncertainty) => {
          const { container } = renderPage(<GoldRatesPage />);
          await screen.findByRole("checkbox");
          const amount = container.querySelector(
            '[id="15-pae-SHOP_SELL-amount"]',
          )!;
          const password = container.querySelector("input[type=password]")!;
          fireEvent.change(amount, { target: { value: "8500000" } });
          fireEvent.change(password, {
            target: { value: "synthetic-first-attempt-passphrase" },
          });
          fireEvent.click(screen.getByRole("checkbox"));
          if (uncertainty === "transport")
            write.mockRejectedValueOnce(new Error("synthetic lost response"));
          else
            write.mockResolvedValueOnce({
              ok: false,
              error: "rate_storage_unavailable",
            });
          fireEvent.click(
            screen.getByText(
              operation === "publish_shop_rate"
                ? "Publish and confirm"
                : "Reconfirm unchanged rate",
            ),
          );
          await waitFor(() =>
            expect(password).toHaveProperty("disabled", false),
          );
          const original = structuredClone(write.mock.calls[0]![0]);
          expect(screen.getByText(/Completion is uncertain/)).toBeTruthy();
          board = {
            ...fixtureRateBoard("9000000", "newer"),
            rateDate: "2026-10-16",
          };
          await act(async () => listener());
          for (const secret of [
            "synthetic-incorrect-passphrase",
            "synthetic-throttled-passphrase",
            "synthetic-authorization-denied-passphrase",
          ]) {
            write.mockResolvedValueOnce({
              ok: false,
              error: "authorization_denied",
            });
            fireEvent.change(password, { target: { value: secret } });
            fireEvent.click(screen.getByText("Retry original request"));
            await waitFor(() =>
              expect(password).toHaveProperty("disabled", false),
            );
            expect(write.mock.lastCall![0]).toEqual(original);
            expect(screen.getByText(/Completion is uncertain/)).toBeTruthy();
            expect(amount).toHaveProperty("disabled", true);
            expect(screen.getByRole("checkbox")).toHaveProperty(
              "disabled",
              true,
            );
            expect(password).toHaveProperty("value", "");
            expect(screen.queryByText("Publish and confirm")).toBeNull();
          }
          write.mockResolvedValueOnce({
            ok: true,
            value: {
              scope: "committed_rate_write",
              replayed: true,
              retryId: original.retryId,
              publicationId:
                operation === "publish_shop_rate"
                  ? `publication:${original.retryId}`
                  : original.expectedCurrent!.publicationId,
              confirmedAtUtc: "2026-10-15T00:30:00Z",
              rateDate: original.confirmDate,
            },
          });
          fireEvent.change(password, {
            target: { value: "synthetic-correct-passphrase" },
          });
          fireEvent.click(screen.getByText("Retry original request"));
          await screen.findByText(/Original committed outcome/);
          expect(write.mock.calls).toHaveLength(5);
          for (const [request] of write.mock.calls)
            expect(request).toEqual(original);
          expect(amount).toHaveProperty("disabled", false);
          expect(screen.queryByText(/Completion is uncertain/)).toBeNull();
        },
      );
      it("unlocks an initial definitively denied attempt and permits a new reviewed request", async () => {
        const { container } = renderPage(<GoldRatesPage />);
        await screen.findByRole("checkbox");
        const amount = container.querySelector(
          '[id="15-pae-SHOP_SELL-amount"]',
        )!;
        const password = container.querySelector("input[type=password]")!;
        fireEvent.change(amount, { target: { value: "8500000" } });
        fireEvent.change(password, {
          target: { value: "synthetic-incorrect-passphrase" },
        });
        fireEvent.click(screen.getByRole("checkbox"));
        write.mockResolvedValueOnce({
          ok: false,
          error: "authorization_denied",
        });
        const label =
          operation === "publish_shop_rate"
            ? "Publish and confirm"
            : "Reconfirm unchanged rate";
        fireEvent.click(screen.getByText(label));
        await screen.findByText(/Owner verification failed/);
        expect(amount).toHaveProperty("disabled", false);
        expect(screen.getByRole("checkbox")).toHaveProperty("disabled", false);
        expect(screen.queryByText("Retry original request")).toBeNull();
        expect(screen.queryByText(/Completion is uncertain/)).toBeNull();
        const first = write.mock.calls[0]![0];
        write.mockResolvedValueOnce({
          ok: true,
          value: {
            scope: "committed_rate_write",
            replayed: false,
            retryId: "synthetic-new-operation",
            publicationId: "synthetic-publication",
            confirmedAtUtc: board.atUtc,
            rateDate: board.rateDate,
          },
        });
        fireEvent.change(password, {
          target: { value: "synthetic-correct-passphrase" },
        });
        fireEvent.click(screen.getByText(label));
        await screen.findByText(/Saved and confirmed/);
        expect(write.mock.calls[1]![0].retryId).not.toBe(first.retryId);
      });
    },
  );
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
