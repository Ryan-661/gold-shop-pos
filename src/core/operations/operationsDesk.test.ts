import { describe, expect, it } from "vitest";
import { addExact, exactRational } from "../common";
import { createInventoryRegistration } from "../gold/inventoryRegistration";
import { fixtureBuybackCommand } from "../gold/customerBuyback.test-support";
import {
  fixtureSaleCommand,
  saleFixtureId,
} from "../gold/jewelryCheckout.test-support";
import { ywayToGrams } from "../gold/weightConversion";
import {
  assessPawn,
  capturePawnCommand,
  createPawnContract,
  initialPawnState,
  planPawnAction,
} from "../pawn/desk";
import {
  pawnFixtureActor,
  pawnFixtureCommand,
  pawnFixtureDraft,
} from "../pawn/desk.test-support";
import {
  expectedBookCash,
  totalBookTransactions,
  type BookTransaction,
} from "./dailyBooks";
import {
  buildCustomerDirectory,
  buildOperationsInspection,
  captureOperationsCustomerId,
  captureOperationsInspectRequest,
  summarizePhysicalGoldOwnership,
  type OperationsBookDayInput,
  type OperationsPawnInput,
  type OperationsSaleInput,
} from "./operationsDesk";
import {
  captureCorrectionCommand,
  planOwnerCorrection,
  type CorrectionContext,
  type CorrectionRecord,
} from "./ownerCorrections";

const UUID_1 = "11111111-1111-4111-8111-111111111111";
const UUID_2 = "22222222-2222-4222-8222-222222222222";
const UUID_3 = "33333333-3333-4333-8333-333333333333";
const UUID_4 = "44444444-4444-4444-8444-444444444444";

function makeShopItem(
  id: string,
  title: string,
  netYway: string | null,
  grossGrams: string | null = "5.000",
) {
  return createInventoryRegistration(
    {
      source: "EXISTING_STOCK",
      title,
      purityId: "15-pae",
      location: "Showcase A",
      supplierNote: null,
      note: null,
      measurements: {
        gross:
          grossGrams === null
            ? null
            : { unit: "gram", enteredText: grossGrams },
        stone: null,
        netGold:
          netYway === null
            ? null
            : {
                unit: "traditional",
                components: { kyattha: "0", pae: "0", yway: netYway },
              },
      },
      workshopCostMmk: null,
      makingYway: "3.25",
      profitYway: "1.5",
    },
    {
      id,
      branchId: pawnFixtureActor,
      deviceId: pawnFixtureActor,
      actorId: pawnFixtureActor,
      atUtc: "2026-01-01T04:00:00Z",
    },
  );
}

function makeSaleInput(options: {
  id?: string;
  reference?: string;
  counter?: string;
  atUtc?: string;
  customer?: { name: string; address: string; phone: string | null };
  reversed?: boolean;
  corrections?: readonly CorrectionRecord[];
}): OperationsSaleInput {
  const baseCommand = fixtureSaleCommand();
  const command = {
    ...baseCommand,
    customer: options.customer ?? baseCommand.customer,
    payment: { ...baseCommand.payment, tender: "1000000" },
  };
  return {
    sale: {
      version: "JEWELRY-SALE-V1",
      id: options.id ?? saleFixtureId,
      reference: options.reference ?? "SALE-000001",
      counter: options.counter ?? "1",
      actorId: pawnFixtureActor,
      branchId: pawnFixtureActor,
      deviceId: pawnFixtureActor,
      atUtc: options.atUtc ?? "2026-01-01T05:00:00Z",
      command,
      checkout: command.review.checkout,
    },
    reversed: options.reversed ?? false,
    corrections: options.corrections ?? [],
  };
}

function makePawnInput(options: {
  id: string;
  reference: string;
  counter: string;
  issueDate?: string;
  atDate: string;
  customer?: { name: string; address: string; phone: string | null };
  description?: string;
  netYway?: string | null;
  principal?: string;
  paid?: boolean;
  returned?: boolean;
  corrections?: readonly CorrectionRecord[];
}): OperationsPawnInput {
  const issueDate = options.issueDate ?? "2026-01-01";
  const issueAtUtc = `${issueDate}T05:00:00Z`;
  const draft = {
    ...pawnFixtureDraft,
    customer: options.customer ?? pawnFixtureDraft.customer,
    description: options.description ?? pawnFixtureDraft.description,
    principal: options.principal ?? "1000000",
    measurements: {
      gross: { unit: "gram" as const, enteredText: "20.000" },
      stone: null,
      netGold:
        options.netYway === null
          ? null
          : {
              unit: "traditional" as const,
              components: {
                kyattha: "0",
                pae: "0",
                yway: options.netYway ?? "16",
              },
            },
    },
  };
  const contract = createPawnContract(draft, {
    id: options.id,
    reference: options.reference,
    counter: options.counter,
    branchId: pawnFixtureActor,
    actorId: pawnFixtureActor,
    deviceId: pawnFixtureActor,
    atUtc: issueAtUtc,
  });
  const createCmd = capturePawnCommand({
    ...pawnFixtureCommand("create", 0, "0", draft.principal, {
      contractId: options.id,
      date: issueDate,
      draft,
    }),
  });
  const createdPlan = planPawnAction(
    initialPawnState(contract),
    createCmd,
    issueAtUtc,
  );
  let state = createdPlan.state;
  const events = [
    {
      id: UUID_1,
      contractId: contract.id,
      revision: state.revision,
      actorId: pawnFixtureActor,
      branchId: pawnFixtureActor,
      deviceId: pawnFixtureActor,
      atUtc: issueAtUtc,
      command: createCmd,
      financial: createdPlan.financial,
      dueDateAfter: state.dueDate,
      principalAfter: state.principal,
    },
  ];

  if (options.paid || options.returned) {
    const dueAssessment = assessPawn(state, issueDate);
    const totalPayoff = (
      BigInt(state.principal) + BigInt(dueAssessment.roundedInterest)
    ).toString();
    const redeemCmd = capturePawnCommand({
      ...pawnFixtureCommand("redeem", 0, state.revision, totalPayoff, {
        contractId: options.id,
        date: issueDate,
      }),
    });
    const redeemAt = `${issueDate}T06:00:00Z`;
    const redeemPlan = planPawnAction(state, redeemCmd, redeemAt);
    state = redeemPlan.state;
    events.push({
      id: UUID_2,
      contractId: contract.id,
      revision: state.revision,
      actorId: pawnFixtureActor,
      branchId: pawnFixtureActor,
      deviceId: pawnFixtureActor,
      atUtc: redeemAt,
      command: redeemCmd,
      financial: redeemPlan.financial,
      dueDateAfter: state.dueDate,
      principalAfter: state.principal,
    });
  }

  if (options.returned) {
    const returnCmd = capturePawnCommand({
      ...pawnFixtureCommand("return", 0, state.revision, "0", {
        contractId: options.id,
        date: issueDate,
      }),
    });
    const returnAt = `${issueDate}T07:00:00Z`;
    const returnPlan = planPawnAction(state, returnCmd, returnAt);
    state = returnPlan.state;
    events.push({
      id: UUID_3,
      contractId: contract.id,
      revision: state.revision,
      actorId: pawnFixtureActor,
      branchId: pawnFixtureActor,
      deviceId: pawnFixtureActor,
      atUtc: returnAt,
      command: returnCmd,
      financial: returnPlan.financial,
      dueDateAfter: state.dueDate,
      principalAfter: state.principal,
    });
  }

  return {
    state,
    assessment: assessPawn(state, options.atDate),
    events,
    paymentReversals: [],
    corrections: options.corrections ?? [],
  };
}

function makeBookDay(
  date: string,
  entries: readonly BookTransaction[],
  opening: string | null = "500000",
  cashIn = "0",
  cashOut = "0",
): OperationsBookDayInput {
  const totals = totalBookTransactions(entries);
  const expected =
    opening === null
      ? null
      : expectedBookCash(opening, totals, cashIn, cashOut);
  return {
    date,
    entries,
    events: [],
    lastClose: null,
    closeStale: false,
    availableDates: [date],
    snapshot: {
      date,
      revision: opening === null ? "0" : "1",
      sourceIds: entries.map((entry) => entry.id),
      sourceDigest: "a".repeat(64),
      basis: "b".repeat(64),
      opening,
      cashIn,
      cashOut,
      expected,
      totals,
    },
  };
}

describe("operationsDesk pure projections and invariants", () => {
  it("validates inspect requests strictly and rejects prototype, accessor, control-char or invalid IDs", () => {
    expect(
      captureOperationsInspectRequest({
        date: null,
        customerSearch: "ဒေါ်မြ",
        customerId: null,
      }),
    ).toEqual({
      date: null,
      customerSearch: "ဒေါ်မြ",
      customerId: null,
    });

    const validId = "cust-0123456789abcdef-fedcba9876543210";
    expect(captureOperationsCustomerId(validId)).toBe(validId);

    for (const bad of [
      null,
      {},
      { date: "2026-13-01", customerSearch: "", customerId: null },
      { date: null, customerSearch: "bad\u0007text", customerId: null },
      { date: null, customerSearch: "x".repeat(161), customerId: null },
      { date: null, customerSearch: "", customerId: "SALE-000001" },
      { date: null, customerSearch: "", customerId: null, extra: true },
    ]) {
      expect(() => captureOperationsInspectRequest(bad)).toThrow(
        "invalid_operations_input",
      );
    }

    const withAccessor = Object.defineProperty(
      { date: null, customerId: null },
      "customerSearch",
      { get: () => "" },
    );
    expect(() => captureOperationsInspectRequest(withAccessor)).toThrow(
      "invalid_operations_input",
    );
  });

  it("separates shop-owned physical stock from held customer pawn collateral, excluding redeemed returns and never substituting gross or making/profit", () => {
    const shopKnown = makeShopItem(UUID_1, "15P Gold Ring", "11.5", "4.000");
    const shopUnknownNet = makeShopItem(
      UUID_2,
      "Ruby Pendant (gross only)",
      null,
      "6.500",
    );

    const activePawn = makePawnInput({
      id: UUID_1,
      reference: "PAWN-000001",
      counter: "1",
      atDate: "2026-01-15",
      netYway: "16",
    });
    const awaitingReturnPawn = makePawnInput({
      id: UUID_2,
      reference: "PAWN-000002",
      counter: "2",
      atDate: "2026-01-15",
      netYway: "8.5",
      paid: true,
      returned: false,
    });
    const unknownNetPawn = makePawnInput({
      id: UUID_3,
      reference: "PAWN-000003",
      counter: "3",
      atDate: "2026-01-15",
      netYway: null,
    });
    const redeemedReturnedPawn = makePawnInput({
      id: UUID_4,
      reference: "PAWN-000004",
      counter: "4",
      atDate: "2026-01-15",
      netYway: "64",
      paid: true,
      returned: true,
    });

    const report = summarizePhysicalGoldOwnership(
      [shopKnown, shopUnknownNet],
      [activePawn, awaitingReturnPawn, unknownNetPawn, redeemedReturnedPawn],
    );

    // Shop stock: only 11.5 Yway (making 3.25 + profit 1.5 Yway excluded; 6.500g gross never substituted).
    expect(report.shopOwnedStock).toMatchObject({
      ownership: "shop",
      itemCount: 2,
      knownNetGoldCount: 1,
      unknownNetGoldCount: 1,
      complete: false,
      knownNetGoldGrams: ywayToGrams("11.5"),
    });
    expect(report.shopOwnedStock.knownNetGoldTraditional.whole).toEqual({
      kyattha: "0",
      pae: "1",
      yway: "3",
    });
    expect(report.shopOwnedStock.knownNetGoldTraditional.remainderYway).toEqual(
      exactRational("1", "2"),
    );

    // Held customer collateral: active (16 Yway) + paid_awaiting_return (8.5 Yway) + unknownNet (null) = 3 items, 24.5 Yway.
    // Redeemed returned pawn (64 Yway) is physically returned and MUST NOT be counted as held on site.
    expect(report.heldPawnCollateral).toMatchObject({
      ownership: "customer",
      itemCount: 3,
      knownNetGoldCount: 2,
      unknownNetGoldCount: 1,
      complete: false,
      knownNetGoldGrams: ywayToGrams("24.5"),
    });
    expect(report.heldPawnCollateral.knownNetGoldTraditional.whole).toEqual({
      kyattha: "0",
      pae: "3",
      yway: "0",
    });
    expect(
      report.heldPawnCollateral.knownNetGoldTraditional.remainderYway,
    ).toEqual(exactRational("1", "2"));

    // Combined physical gold on site: 11.5 + 24.5 = 36 Yway = 4 Pae 4 Yway exact.
    expect(report.combinedOnSiteGold).toMatchObject({
      ownership: "combined_on_site",
      itemCount: 5,
      knownNetGoldCount: 3,
      unknownNetGoldCount: 2,
      complete: false,
      knownNetGoldGrams: addExact(ywayToGrams("11.5"), ywayToGrams("24.5")),
    });
    expect(report.combinedOnSiteGold.knownNetGoldTraditional.whole).toEqual({
      kyattha: "0",
      pae: "4",
      yway: "4",
    });
    expect(
      report.combinedOnSiteGold.knownNetGoldTraditional.remainderYway,
    ).toEqual(exactRational("0", "1"));
  });

  it("links same-customer sales, pawns and descriptive corrections without merging distinct people who share a name or leaking PII into customer IDs", () => {
    const typoSale = makeSaleInput({
      id: UUID_1,
      reference: "SALE-000001",
      counter: "1",
      atUtc: "2026-01-01T05:00:00Z",
      customer: {
        name: "ဒေါ်မြမြ (typo)",
        address: "လမ်းမတော်",
        phone: "09111222333",
      },
    });
    const saleContext: CorrectionContext = {
      kind: "sale",
      targetId: UUID_1,
      reference: "SALE-000001",
      revision: "0",
      lastCorrectionId: null,
      sale: typoSale.sale,
      reversed: false,
    };
    const describeCmd = captureCorrectionCommand({
      retryId: UUID_2,
      kind: "sale",
      targetId: UUID_1,
      date: "2026-01-01",
      expectedBasis: "a".repeat(64),
      operation: "describe",
      reason: "Corrected spelling on customer request",
      field: "customer_name",
      replacement: "ဒေါ်မြမြ",
      sameCustomer: true,
      cashHandedOver: false,
      originalItemReceived: false,
    });
    const describePlan = planOwnerCorrection(
      saleContext,
      describeCmd,
      "2026-01-01T06:00:00Z",
    );
    const describeRecord: CorrectionRecord = {
      id: UUID_3,
      command: describeCmd,
      context: saleContext,
      plan: describePlan,
      actorId: pawnFixtureActor,
      branchId: pawnFixtureActor,
      deviceId: pawnFixtureActor,
      atUtc: "2026-01-01T06:00:00Z",
    };

    const annotatedSale: OperationsSaleInput = {
      ...typoSale,
      corrections: [describeRecord],
    };

    // Same customer also has an open pawn contract
    const sameCustomerPawn = makePawnInput({
      id: UUID_2,
      reference: "PAWN-000001",
      counter: "1",
      atDate: "2026-01-10",
      customer: {
        name: "ဒေါ်မြမြ",
        address: "လမ်းမတော်",
        phone: "09111222333",
      },
      principal: "1500000",
    });

    // Different person with the exact same name in a different township & phone
    const distinctSameNameSale = makeSaleInput({
      id: UUID_4,
      reference: "SALE-000002",
      counter: "2",
      atUtc: "2026-01-02T05:00:00Z",
      customer: {
        name: "ဒေါ်မြမြ",
        address: "ဗဟန်း",
        phone: "09999888777",
      },
    });

    const directory = buildCustomerDirectory(
      [annotatedSale, distinctSameNameSale],
      [sameCustomerPawn],
      "",
      null,
    );

    expect(directory.totalCustomerCount).toBe(2);
    expect(directory.matchingCustomerCount).toBe(2);

    const lanmadawSummary = directory.customers.find(
      (entry) => entry.customer.address === "လမ်းမတော်",
    )!;
    const bahanSummary = directory.customers.find(
      (entry) => entry.customer.address === "ဗဟန်း",
    )!;

    expect(lanmadawSummary).toBeDefined();
    expect(bahanSummary).toBeDefined();
    expect(lanmadawSummary.id).not.toBe(bahanSummary.id);
    expect(lanmadawSummary.id).not.toContain("09111222333");
    expect(lanmadawSummary.id).not.toContain("ဒေါ်မြမြ");

    expect(lanmadawSummary).toMatchObject({
      activeSaleCount: 1,
      reversedSaleCount: 0,
      netSalesAppliedMmk: "937500",
      openPawnCount: 1,
      outstandingPawnPrincipalMmk: "1500000",
      annotationCount: 1,
    });

    // Inspecting detail by opaque ID preserves both original and annotated customer text
    const withDetail = buildCustomerDirectory(
      [annotatedSale, distinctSameNameSale],
      [sameCustomerPawn],
      "typo",
      lanmadawSummary.id,
    );
    expect(withDetail.matchingCustomerCount).toBe(1);
    expect(withDetail.selectedCustomer?.sales[0]?.originalCustomer.name).toBe(
      "ဒေါ်မြမြ (typo)",
    );
    expect(withDetail.selectedCustomer?.sales[0]?.effectiveCustomer.name).toBe(
      "ဒေါ်မြမြ",
    );
    expect(withDetail.selectedCustomer?.annotations).toHaveLength(1);
    expect(withDetail.selectedCustomer?.pawns[0]?.reference).toBe(
      "PAWN-000001",
    );
  });

  it("reconciles daily sales, refunds, payment channels, unknown opening cash and overdue/awaiting-return pawn attention items", () => {
    const shopItem = makeShopItem(UUID_1, "16P Chain", "32");
    const overduePawn = makePawnInput({
      id: UUID_1,
      reference: "PAWN-000001",
      counter: "1",
      issueDate: "2026-01-01",
      atDate: "2026-08-01", // > 180 days -> overdue
      principal: "2000000",
    });
    const awaitingReturnPawn = makePawnInput({
      id: UUID_2,
      reference: "PAWN-000002",
      counter: "2",
      issueDate: "2026-07-15",
      atDate: "2026-08-01",
      principal: "800000",
      paid: true,
      returned: false,
    });

    const entries: BookTransaction[] = [
      {
        id: UUID_1,
        recordId: UUID_1,
        reference: "SALE-000001",
        atUtc: "2026-08-01T03:00:00Z",
        customer: "U Ba",
        item: "Ring",
        kind: "sale",
        cash: "500000",
        mmqr: "300000",
        bank: "200000",
        total: "1000000",
        principal: "0",
        interest: "0",
      },
      {
        id: UUID_2,
        recordId: UUID_2,
        reference: "SALE-000002",
        atUtc: "2026-08-01T03:30:00Z",
        customer: "Daw Nu",
        item: "Earring",
        kind: "sale_refund",
        cash: "400000",
        mmqr: "0",
        bank: "0",
        total: "400000",
        principal: "0",
        interest: "0",
      },
      {
        id: UUID_3,
        recordId: UUID_1,
        reference: "PAWN-000001",
        atUtc: "2026-08-01T04:00:00Z",
        customer: "U Hla",
        item: "Bangle",
        kind: "pawn_in",
        cash: "240000",
        mmqr: "0",
        bank: "0",
        total: "240000",
        principal: "200000",
        interest: "40000",
      },
    ];

    const openedBook = makeBookDay(
      "2026-08-01",
      entries,
      "1000000",
      "50000",
      "20000",
    );
    const unopenedPriorBook = makeBookDay("2026-07-31", [], null);

    const inspection = buildOperationsInspection({
      today: "2026-08-01",
      postingEnabled: false,
      recoveryLocked: false,
      request: {
        date: "2026-07-31",
        customerSearch: "",
        customerId: null,
      },
      shopItems: [shopItem],
      sales: [],
      pawns: [overduePawn, awaitingReturnPawn],
      todayBook: openedBook,
      selectedBook: unopenedPriorBook,
    });

    expect(inspection.todayActivity).toMatchObject({
      date: "2026-08-01",
      grossSalesCount: 1,
      saleRefundCount: 1,
      grossSalesMmk: "1000000",
      cashSaleRefundsMmk: "400000",
      netSalesMmk: "600000",
      pawnRepaymentCount: 1,
      principalRepaidMmk: "200000",
      interestReceivedMmk: "40000",
      netPawnInterestMmk: "40000",
    });

    // Cash in: 500000 + 240000 + 50000 = 790000; Cash out: 400000 + 20000 = 420000; Net = +370000; Expected = 1000000 + 370000 = 1370000
    expect(inspection.todayPaymentChannels.cash).toEqual({
      salesInMmk: "500000",
      pawnRepaymentsInMmk: "240000",
      manualInMmk: "50000",
      totalInMmk: "790000",
      loanPayoutsOutMmk: "0",
      saleRefundsOutMmk: "400000",
      pawnRefundsOutMmk: "0",
      manualOutMmk: "20000",
      totalOutMmk: "420000",
      netMovementMmk: "370000",
    });
    expect(inspection.todayDailyBook.expectedCashMmk).toBe("1370000");
    expect(inspection.todayPaymentChannels.mmqr.netMovementMmk).toBe("300000");
    expect(inspection.todayPaymentChannels.bank.netMovementMmk).toBe("200000");

    // Unopened selected date preserves null opening and null expected cash (never 0)
    expect(inspection.selectedDailyBook.openingCashMmk).toBeNull();
    expect(inspection.selectedDailyBook.expectedCashMmk).toBeNull();

    // Pawn portfolio orders overdue ahead of paid_awaiting_return
    expect(inspection.pawnPortfolio).toMatchObject({
      totalContracts: 2,
      openLoanCount: 1,
      activeCount: 0,
      overdueCount: 1,
      awaitingReturnCount: 1,
      redeemedCount: 0,
      heldCollateralCount: 2,
      outstandingPrincipalMmk: "2000000",
    });
    expect(
      inspection.pawnPortfolio.attentionItems.map((item) => item.reference),
    ).toEqual(["PAWN-000001", "PAWN-000002"]);
  });

  it("includes standalone buybacks and exchange-linked buybacks in customer directory and detail", () => {
    const standaloneCmd = {
      ...fixtureBuybackCommand(),
      customer: {
        name: "TEST Seller Only",
        address: "Mandalay",
        phone: "09777000111",
      },
    };
    const standaloneBuyback = {
      id: UUID_1,
      holdingId: UUID_2,
      reference: "BUY-000001",
      counter: "1",
      atUtc: "2026-08-01T04:00:00Z",
      prepared: {
        id: UUID_3,
        command: standaloneCmd,
        linkedSale: null,
        actorId: pawnFixtureActor,
        branchId: pawnFixtureActor,
        deviceId: pawnFixtureActor,
        preparedAtUtc: "2026-08-01T03:59:00Z",
      },
    };

    const exchangeId = UUID_4;
    const baseExchangeBuyback = fixtureBuybackCommand();
    const exchangeBuybackCmd = {
      ...baseExchangeBuyback,
      retryId: exchangeId,
      customer: {
        name: "TEST Exchange Customer",
        address: "Yangon",
        phone: "09888000222",
      },
      payment: {
        cash: "0",
        mmqr: "0",
        bank: "0",
        provider: null,
        electronicVerified: false,
        payoutCompleted: false,
      },
      exchange: {
        version: "GOLD-EXCHANGE-V1" as const,
        id: exchangeId,
        offset: "640000",
      },
    };
    const exchangeBuyback = {
      id: "55555555-5555-4555-8555-555555555555",
      holdingId: "66666666-6666-4666-8666-666666666666",
      reference: "BUY-000002",
      counter: "2",
      atUtc: "2026-08-01T06:00:00Z",
      prepared: {
        id: "77777777-7777-4777-8777-777777777777",
        command: exchangeBuybackCmd,
        linkedSale: null,
        actorId: pawnFixtureActor,
        branchId: pawnFixtureActor,
        deviceId: pawnFixtureActor,
        preparedAtUtc: "2026-08-01T05:59:00Z",
      },
    };

    const baseSale = fixtureSaleCommand();
    const exchangeSale: OperationsSaleInput = {
      sale: {
        version: "JEWELRY-SALE-V1",
        id: saleFixtureId,
        reference: "SALE-000001",
        counter: "1",
        actorId: pawnFixtureActor,
        branchId: pawnFixtureActor,
        deviceId: pawnFixtureActor,
        atUtc: "2026-08-01T06:00:00Z",
        command: {
          ...baseSale,
          customer: {
            name: "TEST Exchange Customer",
            address: "Yangon",
            phone: "09888000222",
          },
          payment: {
            ...baseSale.payment,
            cash: "297500",
            tender: "297500",
            mmqr: "0",
            bank: "0",
          },
          exchange: {
            version: "GOLD-EXCHANGE-V1" as const,
            id: exchangeId,
            offset: "640000",
          },
        },
        checkout: baseSale.review.checkout,
      },
      reversed: false,
      corrections: [],
    };

    const directory = buildCustomerDirectory([exchangeSale], [], "", null, [
      standaloneBuyback,
      exchangeBuyback,
    ]);
    expect(directory.totalCustomerCount).toBe(2);
    expect(directory.customers.map((c) => c.customer.name)).toEqual([
      "TEST Exchange Customer",
      "TEST Seller Only",
    ]);
    expect(directory.customers[0]).toMatchObject({
      activeSaleCount: 1,
      netSalesAppliedMmk: "937500",
      buybackCount: 1,
      buybackTotalMmk: "640000",
    });
    expect(directory.customers[1]).toMatchObject({
      activeSaleCount: 0,
      netSalesAppliedMmk: "0",
      buybackCount: 1,
      buybackTotalMmk: "640000",
    });

    const byBuyRef = buildCustomerDirectory(
      [exchangeSale],
      [],
      "BUY-000001",
      null,
      [standaloneBuyback, exchangeBuyback],
    );
    expect(byBuyRef.matchingCustomerCount).toBe(1);
    expect(byBuyRef.customers[0]!.customer.name).toBe("TEST Seller Only");

    const detailView = buildCustomerDirectory(
      [exchangeSale],
      [],
      "",
      directory.customers[0]!.id,
      [standaloneBuyback, exchangeBuyback],
    );
    expect(detailView.selectedCustomer?.sales[0]).toMatchObject({
      reference: "SALE-000001",
      exchangeId,
      exchangeOffsetMmk: "640000",
    });
    expect(detailView.selectedCustomer?.buybacks[0]).toMatchObject({
      reference: "BUY-000002",
      exchangeId,
      exchangeOffsetMmk: "640000",
      finalMmk: "640000",
    });

    const tamperedBuyback = {
      ...standaloneBuyback,
      prepared: {
        ...standaloneBuyback.prepared,
        command: {
          ...standaloneCmd,
          payment: { ...standaloneCmd.payment, cash: "100" },
        },
      },
    };
    expect(() =>
      buildCustomerDirectory([], [], "", null, [tamperedBuyback]),
    ).toThrow("invalid_buyback");
  });

  it("includes standalone buyback gross in activity totals even on days with zero gold exchanges", () => {
    const buybackEntry: BookTransaction = {
      id: UUID_1,
      recordId: UUID_2,
      reference: "BUY-000001",
      atUtc: "2026-05-01T04:00:00.000Z",
      customer: "Standalone Seller",
      item: "Old Ring",
      kind: "buyback_out",
      cash: "600000",
      mmqr: "200000",
      bank: "0",
      total: "800000",
      principal: "0",
      interest: "0",
    };
    const dayInput = makeBookDay("2026-05-01", [buybackEntry], "1000000");
    const inspection = buildOperationsInspection({
      today: "2026-05-01",
      postingEnabled: false,
      recoveryLocked: false,
      request: {
        date: "2026-05-01",
        customerSearch: "",
        customerId: null,
      },
      shopItems: [],
      sales: [],
      pawns: [],
      todayBook: dayInput,
      selectedBook: dayInput,
    });
    expect(inspection.todayActivity.buybackPurchasesMmk).toBe("800000");
    expect(inspection.todayActivity.exchangeOffsetMmk).toBeUndefined();
    expect(inspection.selectedActivity.buybackPurchasesMmk).toBe("800000");
  });
});
