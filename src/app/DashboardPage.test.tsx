// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { exactRational } from "../core/common";
import { gramsToTraditional, ywayToGrams } from "../core/gold/weightConversion";
import type { OperationsInspection } from "../core/operations/operationsDesk";
import en from "../locales/en.json";
import { i18n } from "../locales/i18n";
import my from "../locales/my.json";
import type {
  OperationsDeskApi,
  OperationsReadiness,
} from "../services/operationsDesk";
import { DashboardPage } from "./DashboardPage";
import { DisplayPreferencesProvider } from "./DisplayPreferences";
import { writeGramsPreference } from "./displayPreference";

const shopGrams = ywayToGrams("11.5");
const usedGrams = ywayToGrams("8");
const pawnGrams = ywayToGrams("16");
const combinedGrams = ywayToGrams("35.5");

const fixtureReadiness: OperationsReadiness = {
  today: "2026-01-15",
  enrolled: true,
  clockBlocked: false,
  postingPurpose: "synthetic",
  postingActive: true,
  postingBlockedReason: null,
  canInspectProtected: true,
  recoveryLocked: false,
  confirmedRateCount: 2,
  rates: [
    {
      purityGradeId: "15-pae",
      purpose: "SHOP_SELL",
      validToday: true,
      mmkPerKyattha: exactRational("8000000", "1"),
      confirmedRateDate: "2026-01-15",
    },
    {
      purityGradeId: "15-pae",
      purpose: "SHOP_BUY",
      validToday: true,
      mmkPerKyattha: exactRational("7600000", "1"),
      confirmedRateDate: "2026-01-15",
    },
    {
      purityGradeId: "16-pae",
      purpose: "SHOP_SELL",
      validToday: false,
      mmkPerKyattha: null,
      confirmedRateDate: null,
    },
    {
      purityGradeId: "16-pae",
      purpose: "SHOP_BUY",
      validToday: false,
      mmkPerKyattha: null,
      confirmedRateDate: null,
    },
  ],
  shopOwnedStock: {
    ownership: "shop",
    itemCount: 1,
    knownNetGoldCount: 1,
    unknownNetGoldCount: 0,
    complete: true,
    knownNetGoldGrams: shopGrams,
    knownNetGoldTraditional: gramsToTraditional(shopGrams),
  },
};

function makeFixtureInspection(
  includeUsedGoldHolding = true,
): OperationsInspection {
  return {
    today: "2026-01-15",
    selectedDate: "2026-01-15",
    postingEnabled: true,
    recoveryLocked: false,
    goldOwnership: {
      shopOwnedStock: fixtureReadiness.shopOwnedStock,
      ...(includeUsedGoldHolding
        ? {
            usedGoldHolding: {
              ownership: "shop" as const,
              itemCount: 2,
              knownNetGoldCount: 2,
              unknownNetGoldCount: 0,
              complete: true,
              knownNetGoldGrams: usedGrams,
              knownNetGoldTraditional: gramsToTraditional(usedGrams),
            },
          }
        : {}),
      heldPawnCollateral: {
        ownership: "customer",
        itemCount: 1,
        knownNetGoldCount: 1,
        unknownNetGoldCount: 0,
        complete: true,
        knownNetGoldGrams: pawnGrams,
        knownNetGoldTraditional: gramsToTraditional(pawnGrams),
      },
      combinedOnSiteGold: {
        ownership: "combined_on_site",
        itemCount: 4,
        knownNetGoldCount: 4,
        unknownNetGoldCount: 0,
        complete: true,
        knownNetGoldGrams: combinedGrams,
        knownNetGoldTraditional: gramsToTraditional(combinedGrams),
      },
    },
    todayActivity: {
      date: "2026-01-15",
      buybackPurchasesMmk: "1140000",
      exchangeOffsetMmk: "640000",
      grossSalesCount: 1,
      saleRefundCount: 0,
      grossSalesMmk: "1000000",
      cashSaleRefundsMmk: "0",
      netSalesMmk: "1000000",
      pawnLoansIssuedCount: 1,
      pawnRepaymentCount: 0,
      pawnPaymentRefundCount: 0,
      loanPayoutsMmk: "400000",
      principalRepaidMmk: "0",
      principalRefundedMmk: "0",
      interestReceivedMmk: "0",
      interestRefundedMmk: "0",
      netPawnInterestMmk: "0",
    },
    todayPaymentChannels: {
      cash: {
        salesInMmk: "360000",
        pawnRepaymentsInMmk: "0",
        manualInMmk: "0",
        totalInMmk: "360000",
        buybackPayoutsOutMmk: "500000",
        loanPayoutsOutMmk: "400000",
        saleRefundsOutMmk: "0",
        pawnRefundsOutMmk: "0",
        manualOutMmk: "0",
        totalOutMmk: "900000",
        netMovementMmk: "-540000",
      },
      mmqr: { inMmk: "0", outMmk: "0", netMovementMmk: "0" },
      bank: { inMmk: "0", outMmk: "0", netMovementMmk: "0" },
    },
    todayDailyBook: {
      date: "2026-01-15",
      openingCashMmk: "1000000",
      expectedCashMmk: "460000",
      lastClosingActualMmk: null,
      lastDiscrepancyMmk: null,
      lastClosedAtUtc: null,
      closeStale: false,
      eventCount: 1,
      availableDates: ["2026-01-15"],
    },
    selectedActivity: {
      date: "2026-01-15",
      buybackPurchasesMmk: "1140000",
      exchangeOffsetMmk: "640000",
      grossSalesCount: 1,
      saleRefundCount: 0,
      grossSalesMmk: "1000000",
      cashSaleRefundsMmk: "0",
      netSalesMmk: "1000000",
      pawnLoansIssuedCount: 1,
      pawnRepaymentCount: 0,
      pawnPaymentRefundCount: 0,
      loanPayoutsMmk: "400000",
      principalRepaidMmk: "0",
      principalRefundedMmk: "0",
      interestReceivedMmk: "0",
      interestRefundedMmk: "0",
      netPawnInterestMmk: "0",
    },
    selectedPaymentChannels: {
      cash: {
        salesInMmk: "360000",
        pawnRepaymentsInMmk: "0",
        manualInMmk: "0",
        totalInMmk: "360000",
        buybackPayoutsOutMmk: "500000",
        loanPayoutsOutMmk: "400000",
        saleRefundsOutMmk: "0",
        pawnRefundsOutMmk: "0",
        manualOutMmk: "0",
        totalOutMmk: "900000",
        netMovementMmk: "-540000",
      },
      mmqr: { inMmk: "0", outMmk: "0", netMovementMmk: "0" },
      bank: { inMmk: "0", outMmk: "0", netMovementMmk: "0" },
    },
    selectedDailyBook: {
      date: "2026-01-15",
      openingCashMmk: "1000000",
      expectedCashMmk: "460000",
      lastClosingActualMmk: null,
      lastDiscrepancyMmk: null,
      lastClosedAtUtc: null,
      closeStale: false,
      eventCount: 1,
      availableDates: ["2026-01-15"],
    },
    pawnPortfolio: {
      asOfDate: "2026-01-15",
      totalContracts: 1,
      openLoanCount: 1,
      activeCount: 1,
      overdueCount: 0,
      awaitingReturnCount: 0,
      redeemedCount: 0,
      heldCollateralCount: 1,
      outstandingPrincipalMmk: "400000",
      totalAttentionCount: 0,
      hasMoreAttentionItems: false,
      nextAttentionOffset: 0,
      attentionItems: [],
    },
    totalCustomerCount: 0,
    matchingCustomerCount: 0,
    hasMoreCustomers: false,
    nextCustomerOffset: 0,
    customers: [],
    selectedCustomer: null,
  };
}

describe("DashboardPage counter workflows and buyback/exchange summary cards", () => {
  const readinessMock = vi.fn<OperationsDeskApi["readiness"]>();
  const inspectMock = vi.fn<OperationsDeskApi["inspect"]>();

  beforeEach(async () => {
    writeGramsPreference(false);
    await act(async () => {
      await i18n.changeLanguage("en");
    });
    readinessMock.mockReset();
    inspectMock.mockReset();
    Object.defineProperty(window, "operationsDesk", {
      configurable: true,
      writable: true,
      value: {
        readiness: readinessMock,
        inspect: inspectMock,
      },
    });
  });

  afterEach(() => {
    cleanup();
    delete (window as { operationsDesk?: OperationsDeskApi }).operationsDesk;
  });

  it.each(["en", "my"] as const)(
    "renders all confirmed counter workflow links and unlocks/locks used-gold holding and buyback/exchange figures in %s",
    async (lang) => {
      readinessMock.mockResolvedValue({ ok: true, value: fixtureReadiness });
      inspectMock.mockResolvedValue({
        ok: true,
        value: makeFixtureInspection(),
      });
      await act(async () => {
        await i18n.changeLanguage(lang);
      });
      const labels = lang === "my" ? my : en;

      render(
        <MemoryRouter initialEntries={["/dashboard"]}>
          <DisplayPreferencesProvider>
            <DashboardPage />
          </DisplayPreferencesProvider>
        </MemoryRouter>,
      );

      await waitFor(() => {
        expect(
          document.getElementById("dashboard-refresh-readiness"),
        ).toBeTruthy();
      });

      for (const href of [
        "/checkout",
        "/buy-gold",
        "/exchange",
        "/pawn",
        "/inventory/new",
        "/stocktaking",
        "/daily-books",
        "/sale-history",
        "/corrections",
        "/customers",
        "/reports",
      ]) {
        expect(document.querySelector(`a[href="${href}"]`)).toBeTruthy();
      }

      const usedCard = document.querySelector('[data-metric-key="usedGold"]')!;
      const buybacksCard = document.querySelector(
        '[data-metric-key="todayBuybacks"]',
      )!;
      expect(usedCard.textContent).toContain(labels.dashboard.unavailable);
      expect(buybacksCard.textContent).toContain(labels.dashboard.unavailable);

      fireEvent.change(document.getElementById("dashboard-passphrase")!, {
        target: { value: "test-owner-passphrase-12345" },
      });
      fireEvent.click(document.getElementById("dashboard-unlock")!);

      await waitFor(() => {
        expect(usedCard.textContent).toContain(
          lang === "my" ? "0 ကျပ်သား 1 ပဲ 0 ရွေး" : "0 K 1 P 0 Y",
        );
      });
      expect(buybacksCard.textContent).toContain("1,140,000");
      expect(buybacksCard.textContent).toContain("640,000");

      fireEvent.click(document.getElementById("dashboard-lock")!);
      expect(usedCard.textContent).toContain(labels.dashboard.unavailable);
      expect(buybacksCard.textContent).toContain(labels.dashboard.unavailable);
    },
  );

  it.each(["en", "my"] as const)(
    "shows an empty used-gold holding as zero items after authorization in %s",
    async (lang) => {
      readinessMock.mockResolvedValue({ ok: true, value: fixtureReadiness });
      inspectMock.mockResolvedValue({
        ok: true,
        value: makeFixtureInspection(false),
      });
      await act(async () => {
        await i18n.changeLanguage(lang);
      });
      const labels = lang === "my" ? my : en;

      render(
        <MemoryRouter initialEntries={["/dashboard"]}>
          <DisplayPreferencesProvider>
            <DashboardPage />
          </DisplayPreferencesProvider>
        </MemoryRouter>,
      );

      await waitFor(() => {
        expect(
          document.getElementById("dashboard-refresh-readiness"),
        ).toBeTruthy();
      });
      const usedCard = document.querySelector('[data-metric-key="usedGold"]')!;
      expect(usedCard.textContent).toContain(labels.dashboard.unavailable);

      fireEvent.change(document.getElementById("dashboard-passphrase")!, {
        target: { value: "test-owner-passphrase-12345" },
      });
      fireEvent.click(document.getElementById("dashboard-unlock")!);

      await waitFor(() => {
        expect(usedCard.textContent).toContain(labels.operations.noItemsInPool);
      });
      expect(
        usedCard.querySelector(".operations-value")?.textContent,
      ).not.toContain(labels.dashboard.unavailable);
    },
  );
});
