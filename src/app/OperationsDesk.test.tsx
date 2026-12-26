// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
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
import { CustomersPage } from "./CustomersPage";
import { DashboardPage } from "./DashboardPage";
import { DisplayPreferencesProvider } from "./DisplayPreferences";
import { writeGramsPreference } from "./displayPreference";
import { ReportsPage } from "./ReportsPage";

function collectLeafKeys(node: Record<string, unknown>, prefix = ""): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(node)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v))
      keys.push(...collectLeafKeys(v as Record<string, unknown>, path));
    else keys.push(path);
  }
  return keys.sort();
}

const shopGrams = ywayToGrams("11.5");
const pawnGrams = ywayToGrams("16");
const combinedGrams = ywayToGrams("27.5");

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
      validToday: false,
      mmkPerKyattha: exactRational("7600000", "1"),
      confirmedRateDate: "2026-01-14",
    },
    {
      purityGradeId: "16-pae",
      purpose: "SHOP_SELL",
      validToday: true,
      mmkPerKyattha: exactRational("8500000", "1"),
      confirmedRateDate: "2026-01-15",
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
    itemCount: 2,
    knownNetGoldCount: 1,
    unknownNetGoldCount: 1,
    complete: false,
    knownNetGoldGrams: shopGrams,
    knownNetGoldTraditional: gramsToTraditional(shopGrams),
  },
};

const custId = "cust-0123456789abcdef-fedcba9876543210";

function makeFixtureInspection(
  openingCashMmk: string | null = null,
): OperationsInspection {
  return {
    today: "2026-01-15",
    selectedDate: "2026-01-15",
    postingEnabled: true,
    recoveryLocked: true,
    goldOwnership: {
      shopOwnedStock: fixtureReadiness.shopOwnedStock,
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
        itemCount: 3,
        knownNetGoldCount: 2,
        unknownNetGoldCount: 1,
        complete: false,
        knownNetGoldGrams: combinedGrams,
        knownNetGoldTraditional: gramsToTraditional(combinedGrams),
      },
    },
    todayActivity: {
      date: "2026-01-15",
      grossSalesCount: 2,
      saleRefundCount: 1,
      grossSalesMmk: "1800000",
      cashSaleRefundsMmk: "800000",
      netSalesMmk: "1000000",
      pawnLoansIssuedCount: 1,
      pawnRepaymentCount: 1,
      pawnPaymentRefundCount: 0,
      loanPayoutsMmk: "400000",
      principalRepaidMmk: "100000",
      principalRefundedMmk: "0",
      interestReceivedMmk: "12000",
      interestRefundedMmk: "0",
      netPawnInterestMmk: "12000",
    },
    todayPaymentChannels: {
      cash: {
        salesInMmk: "1200000",
        pawnRepaymentsInMmk: "112000",
        manualInMmk: "50000",
        totalInMmk: "1362000",
        loanPayoutsOutMmk: "400000",
        saleRefundsOutMmk: "800000",
        pawnRefundsOutMmk: "0",
        manualOutMmk: "10000",
        totalOutMmk: "1210000",
        netMovementMmk: "152000",
      },
      mmqr: {
        inMmk: "400000",
        outMmk: "0",
        netMovementMmk: "400000",
      },
      bank: {
        inMmk: "200000",
        outMmk: "0",
        netMovementMmk: "200000",
      },
    },
    todayDailyBook: {
      date: "2026-01-15",
      openingCashMmk,
      expectedCashMmk:
        openingCashMmk === null
          ? null
          : (BigInt(openingCashMmk) + 152000n).toString(),
      lastClosingActualMmk: openingCashMmk === null ? null : "650000",
      lastDiscrepancyMmk: openingCashMmk === null ? null : "-2000",
      lastClosedAtUtc: openingCashMmk === null ? null : "2026-01-15T08:00:00Z",
      closeStale: true,
      eventCount: 2,
      availableDates: ["2026-01-15", "2026-01-14"],
    },
    selectedActivity: {
      date: "2026-01-15",
      grossSalesCount: 2,
      saleRefundCount: 1,
      grossSalesMmk: "1800000",
      cashSaleRefundsMmk: "800000",
      netSalesMmk: "1000000",
      pawnLoansIssuedCount: 1,
      pawnRepaymentCount: 1,
      pawnPaymentRefundCount: 0,
      loanPayoutsMmk: "400000",
      principalRepaidMmk: "100000",
      principalRefundedMmk: "0",
      interestReceivedMmk: "12000",
      interestRefundedMmk: "0",
      netPawnInterestMmk: "12000",
    },
    selectedPaymentChannels: {
      cash: {
        salesInMmk: "1200000",
        pawnRepaymentsInMmk: "112000",
        manualInMmk: "50000",
        totalInMmk: "1362000",
        loanPayoutsOutMmk: "400000",
        saleRefundsOutMmk: "800000",
        pawnRefundsOutMmk: "0",
        manualOutMmk: "10000",
        totalOutMmk: "1210000",
        netMovementMmk: "152000",
      },
      mmqr: {
        inMmk: "400000",
        outMmk: "0",
        netMovementMmk: "400000",
      },
      bank: {
        inMmk: "200000",
        outMmk: "0",
        netMovementMmk: "200000",
      },
    },
    selectedDailyBook: {
      date: "2026-01-15",
      openingCashMmk,
      expectedCashMmk:
        openingCashMmk === null
          ? null
          : (BigInt(openingCashMmk) + 152000n).toString(),
      lastClosingActualMmk: openingCashMmk === null ? null : "650000",
      lastDiscrepancyMmk: openingCashMmk === null ? null : "-2000",
      lastClosedAtUtc: openingCashMmk === null ? null : "2026-01-15T08:00:00Z",
      closeStale: true,
      eventCount: 2,
      availableDates: ["2026-01-15", "2026-01-14"],
    },
    pawnPortfolio: {
      asOfDate: "2026-01-15",
      totalContracts: 2,
      openLoanCount: 1,
      activeCount: 0,
      overdueCount: 1,
      awaitingReturnCount: 1,
      redeemedCount: 0,
      heldCollateralCount: 2,
      outstandingPrincipalMmk: "300000",
      totalAttentionCount: 2,
      hasMoreAttentionItems: false,
      nextAttentionOffset: 2,
      attentionItems: [
        {
          contractId: "11111111-1111-4111-8111-111111111111",
          reference: "PAWN-000001",
          status: "overdue",
          customerName: "ဒေါ်မြမြ",
          customerPhone: "0912345678",
          description: "16P Gold Chain",
          location: "Pouch A1",
          issueDate: "2025-11-01",
          dueDate: "2025-12-01",
          principalMmk: "300000",
          roundedInterestDueMmk: "9000",
        },
        {
          contractId: "22222222-2222-4222-8222-222222222222",
          reference: "PAWN-000002",
          status: "paid_awaiting_return",
          customerName: "ဦးအောင်",
          customerPhone: null,
          description: "15P Bangle",
          location: "Pouch B2",
          issueDate: "2025-12-15",
          dueDate: "2026-01-15",
          principalMmk: "0",
          roundedInterestDueMmk: "0",
        },
      ],
    },
    totalCustomerCount: 2,
    matchingCustomerCount: 1,
    hasMoreCustomers: false,
    nextCustomerOffset: 1,
    customers: [
      {
        id: custId,
        customer: {
          name: "ဒေါ်မြမြ",
          address: "ရန်ကုန်မြို့",
          phone: "0912345678",
        },
        activeSaleCount: 1,
        reversedSaleCount: 0,
        netSalesAppliedMmk: "1000000",
        buybackCount: 0,
        buybackTotalMmk: "0",
        openPawnCount: 1,
        overduePawnCount: 1,
        awaitingReturnPawnCount: 0,
        redeemedPawnCount: 0,
        outstandingPawnPrincipalMmk: "300000",
        annotationCount: 1,
        latestActivityAtUtc: "2026-01-15T07:30:00Z",
      },
    ],
    selectedCustomer: {
      id: custId,
      customer: {
        name: "ဒေါ်မြမြ",
        address: "ရန်ကုန်မြို့",
        phone: "0912345678",
      },
      activeSaleCount: 1,
      reversedSaleCount: 0,
      netSalesAppliedMmk: "1000000",
      buybackCount: 0,
      buybackTotalMmk: "0",
      openPawnCount: 1,
      overduePawnCount: 1,
      awaitingReturnPawnCount: 0,
      redeemedPawnCount: 0,
      outstandingPawnPrincipalMmk: "300000",
      annotationCount: 1,
      latestActivityAtUtc: "2026-01-15T07:30:00Z",
      annotations: [
        {
          correctionId: "33333333-3333-4333-8333-333333333333",
          recordKind: "sale",
          targetId: "44444444-4444-4444-8444-444444444444",
          reference: "SALE-000001",
          field: "customer_name",
          previousText: "ဒေါ်မြ",
          replacement: "ဒေါ်မြမြ",
          reason: "Spelling fix on voucher",
          atUtc: "2026-01-15T07:45:00Z",
        },
      ],
      sales: [
        {
          saleId: "44444444-4444-4444-8444-444444444444",
          reference: "SALE-000001",
          atUtc: "2026-01-15T07:30:00Z",
          saleDate: "2026-01-15",
          itemId: "55555555-5555-4555-8555-555555555555",
          lookupCode: "ITEM-0001",
          itemTitle: "15P Ring",
          originalItemTitle: "15P Ring",
          purityId: "15-pae",
          physicalNetGoldGrams: shopGrams,
          payableMmk: "1000000",
          cashMmk: "600000",
          mmqrMmk: "400000",
          bankMmk: "0",
          reversed: false,
          reversedAtUtc: null,
          refundMmk: "0",
          exchangeId: null,
          exchangeOffsetMmk: "0",
          originalCustomer: {
            name: "ဒေါ်မြ",
            address: "ရန်ကုန်မြို့",
            phone: "0912345678",
          },
          effectiveCustomer: {
            name: "ဒေါ်မြမြ",
            address: "ရန်ကုန်မြို့",
            phone: "0912345678",
          },
          hasDescriptiveCorrection: true,
        },
      ],
      buybacks: [],
      pawns: [
        {
          contractId: "11111111-1111-4111-8111-111111111111",
          reference: "PAWN-000001",
          atUtc: "2025-11-01T05:00:00Z",
          issueDate: "2025-11-01",
          dueDate: "2025-12-01",
          status: "overdue",
          collateralHeld: true,
          returnedAtUtc: null,
          description: "16P Gold Chain",
          originalDescription: "16P Gold Chain",
          location: "Pouch A1",
          purityId: "16-pae",
          physicalNetGoldGrams: pawnGrams,
          originalPrincipalMmk: "300000",
          currentPrincipalMmk: "300000",
          roundedInterestDueMmk: "9000",
          eventCount: 1,
          paymentReversalCount: 0,
          originalCustomer: {
            name: "ဒေါ်မြမြ",
            address: "ရန်ကုန်မြို့",
            phone: "0912345678",
          },
          effectiveCustomer: {
            name: "ဒေါ်မြမြ",
            address: "ရန်ကုန်မြို့",
            phone: "0912345678",
          },
          hasDescriptiveCorrection: false,
        },
      ],
    },
  };
}

describe("Operations Desk v1 bilingual UI", () => {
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

  it("maintains 100% locale key parity between English and Burmese with clean UTF-8 Unicode", () => {
    expect(collectLeafKeys(en.operations)).toEqual(
      collectLeafKeys(my.operations),
    );
    expect(JSON.stringify(my.operations)).not.toContain("\uFFFD");
    expect(my.operations.readiness.heading).toBe(
      "နံနက်ခင်း ဆိုင်ဖွင့်အသင့်ဖြစ်မှု",
    );
  });

  it("renders clean desktop-only notices when window.operationsDesk is absent", () => {
    delete (window as { operationsDesk?: OperationsDeskApi }).operationsDesk;

    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <DisplayPreferencesProvider>
          <DashboardPage />
        </DisplayPreferencesProvider>
      </MemoryRouter>,
    );
    expect(screen.getByText(en.operations.desktopOnly)).toBeTruthy();
    cleanup();

    render(
      <MemoryRouter initialEntries={["/customers"]}>
        <DisplayPreferencesProvider>
          <CustomersPage />
        </DisplayPreferencesProvider>
      </MemoryRouter>,
    );
    expect(screen.getByText(en.operations.desktopOnly)).toBeTruthy();
    cleanup();

    render(
      <MemoryRouter initialEntries={["/reports"]}>
        <DisplayPreferencesProvider>
          <ReportsPage mode="reports" />
        </DisplayPreferencesProvider>
      </MemoryRouter>,
    );
    expect(screen.getByText(en.operations.desktopOnly)).toBeTruthy();
  });

  it("renders morning readiness without leaking protected metrics, respects gram preference, clears passphrase, and unlocks today's figures in Burmese and English", async () => {
    readinessMock.mockResolvedValue({ ok: true, value: fixtureReadiness });
    inspectMock.mockResolvedValueOnce({
      ok: false,
      error: "authorization_denied",
    });
    inspectMock.mockResolvedValueOnce({
      ok: true,
      value: makeFixtureInspection(null),
    });

    await act(async () => {
      await i18n.changeLanguage("my");
    });

    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <DisplayPreferencesProvider>
          <DashboardPage />
        </DisplayPreferencesProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(
        screen.getByText(/2026-01-15 အတွက် 2 \/ 4 အတည်ပြုပြီး/),
      ).toBeTruthy();
    });

    // Exact fractional Yway (1 Pae 3.5 Yway) shown in traditional units; grams hidden by default!
    const shopCard = document.querySelector('[data-metric-key="shopGold"]')!;
    expect(shopCard.textContent).toContain("0 ကျပ်သား 1 ပဲ 3.5 ရွေး");
    expect(shopCard.textContent).not.toContain("ဂရမ်");
    expect(shopCard.textContent).toContain(
      "အသားတင်ရွှေချိန် မမှတ်သားရသေးသော ပစ္စည်း 1 ခု",
    );

    // Protected cards show unavailable before owner unlock.
    expect(
      document.querySelector('[data-metric-key="todaySales"]')!.textContent,
    ).toContain(my.dashboard.unavailable);
    expect(
      document.querySelector('[data-metric-key="pawnGold"]')!.textContent,
    ).toContain(my.dashboard.unavailable);

    // Denied attempt clears passphrase immediately and displays alert.
    const passInput = document.getElementById(
      "dashboard-passphrase",
    ) as HTMLInputElement;
    fireEvent.change(passInput, { target: { value: "bad-pass" } });
    fireEvent.click(document.getElementById("dashboard-unlock")!);

    await waitFor(() => {
      expect(
        screen.getByText(my.operations.errors.authorization_denied),
      ).toBeTruthy();
    });
    expect(passInput.value).toBe("");

    // Successful unlock populates metrics and never displays 0 for unrecorded opening cash.
    fireEvent.change(passInput, { target: { value: "owner-secret-pass" } });
    fireEvent.click(document.getElementById("dashboard-unlock")!);

    await waitFor(() => {
      expect(
        document.querySelector('[data-metric-key="todaySales"]')!.textContent,
      ).toContain("1,000,000 ကျပ်");
    });
    expect(passInput.value).toBe("");
    expect(
      document.querySelector('[data-metric-key="pawnGold"]')!.textContent,
    ).toContain("0 ကျပ်သား 2 ပဲ 0 ရွေး");
    expect(
      document.querySelector('[data-metric-key="cash"]')!.textContent,
    ).toContain(my.operations.unknownCash);
    expect(
      screen.getByText(my.operations.dashboardSummary.staleCloseAlert),
    ).toBeTruthy();

    // Locking clears protected figures immediately.
    fireEvent.click(document.getElementById("dashboard-lock")!);
    expect(
      document.querySelector('[data-metric-key="todaySales"]')!.textContent,
    ).toContain(my.dashboard.unavailable);
  });

  it("searches customer directory and unlocks customer detail with retained original name and correction annotations", async () => {
    const inspection = makeFixtureInspection("500000");
    inspectMock.mockResolvedValue({ ok: true, value: inspection });

    render(
      <MemoryRouter initialEntries={["/customers"]}>
        <DisplayPreferencesProvider>
          <Routes>
            <Route path="/customers" element={<CustomersPage />} />
            <Route path="/customers/:id" element={<CustomersPage />} />
          </Routes>
        </DisplayPreferencesProvider>
      </MemoryRouter>,
    );

    fireEvent.change(document.getElementById("customer-search")!, {
      target: { value: "ဒေါ်မြ" },
    });
    fireEvent.change(document.getElementById("customer-passphrase")!, {
      target: { value: "owner-secret-pass" },
    });
    fireEvent.click(document.getElementById("customer-load")!);

    await waitFor(() => {
      expect(screen.getByText("ဒေါ်မြမြ")).toBeTruthy();
    });
    expect(inspectMock).toHaveBeenCalledWith(
      { date: null, customerSearch: "ဒေါ်မြ", customerId: null },
      "owner-secret-pass",
    );
    expect(screen.getByText("1 correction note(s)")).toBeTruthy();

    // Navigate to customer detail (/customers/:id) — clears previous directory view until owner unlocks detail.
    fireEvent.click(document.getElementById("customer-open-0")!);
    expect(document.querySelector("[data-customer-directory]")).toBeNull();

    fireEvent.change(document.getElementById("customer-passphrase")!, {
      target: { value: "owner-secret-pass" },
    });
    fireEvent.click(document.getElementById("customer-load")!);

    await waitFor(() => {
      expect(document.querySelector("[data-customer-detail]")).toBeTruthy();
    });
    expect(inspectMock).toHaveBeenLastCalledWith(
      { date: null, customerSearch: "", customerId: custId },
      "owner-secret-pass",
    );
    expect(screen.getByText(/Original voucher name: ဒေါ်မြ/)).toBeTruthy();
    expect(
      document.querySelector('[data-customer-sale="SALE-000001"]'),
    ).toBeTruthy();
    expect(
      document.querySelector('[data-customer-pawn="PAWN-000001"]'),
    ).toBeTruthy();
  });

  it("renders reconciled reports and payment channel views with strict ownership and principal/interest separation", async () => {
    writeGramsPreference(true);
    inspectMock.mockResolvedValue({
      ok: true,
      value: makeFixtureInspection("500000"),
    });

    const { container, rerender } = render(
      <MemoryRouter initialEntries={["/payments"]}>
        <DisplayPreferencesProvider>
          <ReportsPage mode="payments" />
        </DisplayPreferencesProvider>
      </MemoryRouter>,
    );

    fireEvent.change(document.getElementById("report-date")!, {
      target: { value: "2026-01-15" },
    });
    fireEvent.change(document.getElementById("report-passphrase")!, {
      target: { value: "owner-secret-pass" },
    });
    fireEvent.click(document.getElementById("report-load")!);

    await waitFor(() => {
      expect(document.querySelector("[data-report-channels]")).toBeTruthy();
    });

    // In /payments mode, Payment Channels section renders before Physical Gold Ownership section.
    const sections = Array.from(
      container.querySelectorAll(".operations-section"),
    );
    const channelsIdx = sections.findIndex((el) =>
      el.hasAttribute("data-report-channels"),
    );
    const ownershipIdx = sections.findIndex((el) =>
      el.hasAttribute("data-report-ownership"),
    );
    expect(channelsIdx).toBeGreaterThan(0);
    expect(ownershipIdx).toBeGreaterThan(channelsIdx);

    // Gram preference ON shows exact gram equivalents alongside traditional units.
    expect(
      document.querySelector('[data-gold-pool="shop"]')!.textContent,
    ).toContain("g)");
    expect(
      document.querySelector('[data-gold-pool="pawn"]')!.textContent,
    ).toContain("0 K 2 P 0 Y");

    // Payment channels & Daily Books reconciliation figures match exact MMK.
    expect(
      document.querySelector('[data-payment-channel="cash"]')!.textContent,
    ).toContain("1,362,000 MMK");
    expect(
      document.querySelector('[data-payment-channel="mmqr"]')!.textContent,
    ).toContain("400,000 MMK");
    expect(
      document.querySelector('[data-payment-channel="bank"]')!.textContent,
    ).toContain("200,000 MMK");
    expect(
      document.querySelector("[data-daily-book-reconciliation]")!.textContent,
    ).toContain("652,000 MMK");
    expect(
      document.querySelector("[data-daily-book-reconciliation]")!.textContent,
    ).toContain("-2,000 MMK");

    // Attention register shows both overdue and awaiting-return contracts.
    expect(
      document.querySelector('[data-attention-pawn="PAWN-000001"]'),
    ).toBeTruthy();
    expect(
      document.querySelector('[data-attention-pawn="PAWN-000002"]'),
    ).toBeTruthy();

    // Switching route mode between /payments and /reports clears unlocked figures immediately.
    rerender(
      <MemoryRouter initialEntries={["/reports"]}>
        <DisplayPreferencesProvider>
          <ReportsPage mode="reports" />
        </DisplayPreferencesProvider>
      </MemoryRouter>,
    );
    expect(document.querySelector("[data-report-channels]")).toBeNull();
  });

  const views = [
    {
      path: "/dashboard",
      prefix: "dashboard",
      submit: "unlock",
      protected: '[data-metric-key="todaySales"]',
    },
    {
      path: "/customers",
      prefix: "customer",
      submit: "load",
      protected: "[data-customer-directory]",
    },
    {
      path: "/reports",
      prefix: "report",
      submit: "load",
      protected: "[data-report-channels]",
    },
  ] as const;
  type InspectionResult = Awaited<ReturnType<OperationsDeskApi["inspect"]>>;
  function deferredInspection() {
    let resolve!: (result: InspectionResult) => void;
    let reject!: (reason: Error) => void;
    const promise = new Promise<InspectionResult>((yes, no) => {
      resolve = yes;
      reject = no;
    });
    return { promise, resolve, reject };
  }
  async function finishOld(
    pending: ReturnType<typeof deferredInspection>,
    outcome: string,
  ) {
    await act(async () => {
      if (outcome === "success")
        pending.resolve({ ok: true, value: makeFixtureInspection() });
      else if (outcome === "denied")
        pending.resolve({ ok: false, error: "authorization_denied" });
      else pending.reject(new Error("synthetic source failure"));
    });
  }
  function submit(prefix: string, action = "load") {
    fireEvent.change(document.getElementById(`${prefix}-passphrase`)!, {
      target: { value: "synthetic-owner-passphrase" },
    });
    fireEvent.click(document.getElementById(`${prefix}-${action}`)!);
  }
  function expectLocked(view: (typeof views)[number]) {
    if (view.prefix === "dashboard") {
      expect(document.querySelector(view.protected)!.textContent).toContain(
        i18n.t("dashboard.unavailable"),
      );
    } else expect(document.querySelector(view.protected)).toBeNull();
  }
  function TestNavigation({ to }: { to: string }) {
    const navigate = useNavigate();
    return (
      <button data-testid="privacy-navigate" onClick={() => navigate(to)}>
        Navigate test route
      </button>
    );
  }
  function mountRoutes(path: string, to = "/away") {
    return render(
      <MemoryRouter initialEntries={[path]}>
        <DisplayPreferencesProvider>
          <TestNavigation to={to} />
          <Routes>
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/customers/:id?" element={<CustomersPage />} />
            <Route path="/reports" element={<ReportsPage mode="reports" />} />
            <Route path="/payments" element={<ReportsPage mode="payments" />} />
            <Route path="/away" element={<p>Unprotected test route</p>} />
          </Routes>
        </DisplayPreferencesProvider>
      </MemoryRouter>,
    );
  }

  for (const language of ["en", "my"] as const) {
    for (const view of views) {
      for (const outcome of ["success", "denied", "failure"]) {
        it(`${language}: ${view.prefix} Lock invalidates a pending refresh and its ${outcome}/completion cannot disturb fresh authorization`, async () => {
          await i18n.changeLanguage(language);
          readinessMock.mockResolvedValue({
            ok: true,
            value: fixtureReadiness,
          });
          inspectMock.mockResolvedValueOnce({
            ok: true,
            value: makeFixtureInspection(),
          });
          const old = deferredInspection(),
            fresh = deferredInspection();
          inspectMock
            .mockReturnValueOnce(old.promise)
            .mockReturnValueOnce(fresh.promise);
          mountRoutes(view.path);
          submit(view.prefix, view.submit);
          await waitFor(() =>
            expect(document.getElementById(`${view.prefix}-lock`)).toBeTruthy(),
          );
          submit(view.prefix, view.submit);
          expect(inspectMock).toHaveBeenCalledTimes(2);
          fireEvent.click(document.getElementById(`${view.prefix}-lock`)!);
          expectLocked(view);
          expect(
            (
              document.getElementById(
                `${view.prefix}-passphrase`,
              ) as HTMLInputElement
            ).value,
          ).toBe("");
          expect(document.querySelector("[role=alert]")).toBeNull();
          // Lock releases the old UI request but a fresh passphrase is required.
          expect(
            (
              document.getElementById(
                `${view.prefix}-${view.submit}`,
              ) as HTMLButtonElement
            ).disabled,
          ).toBe(true);
          submit(view.prefix, view.submit);
          expect(inspectMock).toHaveBeenCalledTimes(3);
          await finishOld(old, outcome);
          expectLocked(view);
          expect(document.querySelector("[role=alert]")).toBeNull();
          expect(
            (
              document.getElementById(
                `${view.prefix}-passphrase`,
              ) as HTMLInputElement
            ).disabled,
          ).toBe(true);
          // An old finally must not allow a second submission over the newer one.
          fireEvent.submit(
            document
              .getElementById(`${view.prefix}-${view.submit}`)!
              .closest("form")!,
          );
          expect(inspectMock).toHaveBeenCalledTimes(3);
          await act(async () =>
            fresh.resolve({ ok: true, value: makeFixtureInspection() }),
          );
          expect(document.getElementById(`${view.prefix}-lock`)).toBeTruthy();
          if (view.prefix === "dashboard")
            expect(
              document.querySelector(view.protected)!.textContent,
            ).toContain("1,000,000");
          else expect(document.querySelector(view.protected)).toBeTruthy();
        });
      }

      it(`${language}: ${view.prefix} can lock its first pending inspection and reopening after unmount requires authorization`, async () => {
        await i18n.changeLanguage(language);
        readinessMock.mockResolvedValue({ ok: true, value: fixtureReadiness });
        const old = deferredInspection();
        inspectMock.mockReturnValueOnce(old.promise);
        const mounted = mountRoutes(view.path);
        submit(view.prefix, view.submit);
        expect(document.getElementById(`${view.prefix}-lock`)).toBeTruthy();
        fireEvent.click(document.getElementById(`${view.prefix}-lock`)!);
        expectLocked(view);
        mounted.unmount();
        mountRoutes(view.path);
        await finishOld(old, "success");
        expectLocked(view);
        expect(
          (
            document.getElementById(
              `${view.prefix}-passphrase`,
            ) as HTMLInputElement
          ).value,
        ).toBe("");
        expect(inspectMock).toHaveBeenCalledTimes(1);
      });

      it(`${language}: ${view.prefix} a delayed refresh success cannot reopen the locked view`, async () => {
        await i18n.changeLanguage(language);
        readinessMock.mockResolvedValue({ ok: true, value: fixtureReadiness });
        inspectMock.mockResolvedValueOnce({
          ok: true,
          value: makeFixtureInspection(),
        });
        const old = deferredInspection();
        inspectMock.mockReturnValueOnce(old.promise);
        mountRoutes(view.path);
        submit(view.prefix, view.submit);
        await waitFor(() =>
          expect(document.getElementById(`${view.prefix}-lock`)).toBeTruthy(),
        );
        submit(view.prefix, view.submit);
        fireEvent.click(document.getElementById(`${view.prefix}-lock`)!);
        expectLocked(view);
        await finishOld(old, "success");
        expectLocked(view);
        expect(document.getElementById(`${view.prefix}-lock`)).toBeNull();
      });

      it(`${language}: ${view.prefix} an unmounted request cannot unlock or complete a newly opened view`, async () => {
        await i18n.changeLanguage(language);
        readinessMock.mockResolvedValue({ ok: true, value: fixtureReadiness });
        const old = deferredInspection(),
          fresh = deferredInspection();
        inspectMock
          .mockReturnValueOnce(old.promise)
          .mockReturnValueOnce(fresh.promise);
        const mounted = mountRoutes(view.path);
        submit(view.prefix, view.submit);
        mounted.unmount();
        mountRoutes(view.path);
        expectLocked(view);
        expect(
          (
            document.getElementById(
              `${view.prefix}-passphrase`,
            ) as HTMLInputElement
          ).value,
        ).toBe("");
        submit(view.prefix, view.submit);
        await finishOld(old, "success");
        expectLocked(view);
        expect(
          (
            document.getElementById(
              `${view.prefix}-passphrase`,
            ) as HTMLInputElement
          ).disabled,
        ).toBe(true);
        await finishOld(fresh, "denied");
        expect(screen.getByRole("alert").textContent).toBe(
          i18n.t("operations.errors.authorization_denied"),
        );
      });
    }

    for (const change of ["reports-payments", "customer-target"] as const) {
      for (const outcome of ["success", "denied", "failure"]) {
        it(`${language}: ${change} invalidates old ${outcome} and completion while the new target requires authorization`, async () => {
          await i18n.changeLanguage(language);
          const reports = change === "reports-payments";
          const prefix = reports ? "report" : "customer";
          const from = reports ? "/reports" : `/customers/${custId}`;
          const to = reports
            ? "/payments"
            : "/customers/cust-aaaaaaaaaaaaaaaa-bbbbbbbbbbbbbbbb";
          inspectMock.mockResolvedValueOnce({
            ok: true,
            value: makeFixtureInspection(),
          });
          const old = deferredInspection(),
            fresh = deferredInspection();
          inspectMock
            .mockReturnValueOnce(old.promise)
            .mockReturnValueOnce(fresh.promise);
          mountRoutes(from, to);
          submit(prefix);
          await waitFor(() =>
            expect(document.getElementById(`${prefix}-lock`)).toBeTruthy(),
          );
          submit(prefix);
          fireEvent.click(screen.getByTestId("privacy-navigate"));
          expect(
            document.querySelector(
              reports ? "[data-report-channels]" : "[data-customer-detail]",
            ),
          ).toBeNull();
          expect(
            (
              document.getElementById(
                `${prefix}-passphrase`,
              ) as HTMLInputElement
            ).value,
          ).toBe("");
          submit(prefix);
          expect(inspectMock).toHaveBeenCalledTimes(3);
          if (!reports)
            expect(inspectMock.mock.calls[2]![0].customerId).toBe(
              "cust-aaaaaaaaaaaaaaaa-bbbbbbbbbbbbbbbb",
            );
          await finishOld(old, outcome);
          expect(
            document.querySelector(
              reports ? "[data-report-channels]" : "[data-customer-detail]",
            ),
          ).toBeNull();
          expect(document.querySelector("[role=alert]")).toBeNull();
          expect(
            (
              document.getElementById(
                `${prefix}-passphrase`,
              ) as HTMLInputElement
            ).disabled,
          ).toBe(true);
          await act(async () =>
            fresh.resolve({ ok: false, error: "operations_unavailable" }),
          );
          expect(screen.getByRole("alert").textContent).toBe(
            i18n.t("operations.errors.operations_unavailable"),
          );
        });
      }
    }
  }

  for (const language of ["en", "my"] as const) {
    it(`renders linked buybacks and exchange offsets on customer detail in ${language}`, async () => {
      await i18n.changeLanguage(language);
      const base = makeFixtureInspection();
      const customer = base.selectedCustomer!;
      const exchangeInspection: OperationsInspection = {
        ...base,
        customers: [
          {
            ...customer,
            buybackCount: 1,
            buybackTotalMmk: "640000",
          },
        ],
        selectedCustomer: {
          ...customer,
          buybackCount: 1,
          buybackTotalMmk: "640000",
          sales: [
            {
              ...customer.sales[0]!,
              exchangeId: "ex-1",
              exchangeOffsetMmk: "640000",
            },
          ],
          buybacks: [
            {
              buybackId: "buy-1",
              holdingId: "hold-1",
              reference: "BUY-000001",
              atUtc: "2026-01-15T07:30:00Z",
              buybackDate: "2026-01-15",
              description: "15P Old Ring",
              source: "own_voucher",
              originalReference: "SALE-000000",
              purityId: "15-pae",
              physicalNetGoldGrams: shopGrams,
              finalMmk: "640000",
              cashMmk: "0",
              mmqrMmk: "0",
              bankMmk: "0",
              exchangeId: "ex-1",
              exchangeOffsetMmk: "640000",
              seller: customer.customer,
            },
          ],
        },
      };
      Object.defineProperty(window, "operationsDesk", {
        configurable: true,
        writable: true,
        value: {
          readiness: vi.fn(),
          inspect: vi.fn().mockResolvedValue({
            ok: true,
            value: exchangeInspection,
          }),
        },
      });
      render(
        <MemoryRouter initialEntries={[`/customers/${customer.id}`]}>
          <DisplayPreferencesProvider>
            <Routes>
              <Route path="/customers/:id" element={<CustomersPage />} />
            </Routes>
          </DisplayPreferencesProvider>
        </MemoryRouter>,
      );

      await act(async () => {
        fireEvent.change(
          document.getElementById("customer-passphrase") as HTMLInputElement,
          { target: { value: "test-owner-passphrase-12345" } },
        );
        fireEvent.submit(
          document
            .getElementById("customer-load")!
            .closest("form") as HTMLFormElement,
        );
      });

      const buybacksSection = document.querySelector(
        "[data-customer-buybacks]",
      );
      expect(buybacksSection).not.toBeNull();
      expect(buybacksSection!.textContent).toContain(
        "BUY-000001 — 15P Old Ring",
      );
      expect(buybacksSection!.textContent).toContain("SALE-000000");
      expect(buybacksSection!.textContent).toContain(
        i18n.t("operations.customers.exchangeKind"),
      );
      expect(
        document.querySelector('[data-customer-sale="SALE-000001"]')!
          .textContent,
      ).toContain(i18n.t("operations.customers.exchangeKind"));
    });
  }
});
