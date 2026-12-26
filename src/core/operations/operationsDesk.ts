import type { SavedBuyback } from "../../services/customerBuyback";
import { captureBuybackCommand } from "../gold/customerBuyback";
import { addExact, exactRational, type ExactRational } from "../common";
import {
  captureInventoryRegistration,
  freezeInventory,
  requireInventoryNetGoldGrams,
  type InventoryRegistration,
} from "../gold/inventoryRegistration";
import { myanmarRateDate } from "../gold/shopRateDay";
import { instant } from "../gold/shopRateEvidence";
import {
  gramsToTraditional,
  type TraditionalWeightBreakdown,
} from "../gold/weightConversion";
import { MY_GOLD_WEIGHT_STANDARD } from "../gold/weightStandard";
import type { PawnAssessment, PawnState, PawnStatus } from "../pawn/desk";
import { pawnMoney } from "../pawn/desk";
import type { BookEvent, BookSnapshot } from "../../services/dailyBooks";
import type { SavedJewelrySale } from "../../services/jewelrySale";
import type { PawnEvent, PawnPaymentReversal } from "../../services/pawnDesk";
import {
  bookDate,
  bookFields,
  bookMoney,
  bookText,
  expectedBookCash,
  totalBookTransactions,
  type BookTransaction,
} from "./dailyBooks";
import type {
  CorrectionField,
  CorrectionKind,
  CorrectionRecord,
} from "./ownerCorrections";
import type { SavedExpense } from "./shopExpenses";

export type OperationsDeskErrorCode =
  | "invalid_operations_input"
  | "operations_disabled"
  | "operations_unavailable"
  | "operations_storage_unavailable"
  | "operations_clock_blocked"
  | "authorization_denied";

export class OperationsDeskError extends Error {
  constructor(
    readonly code: OperationsDeskErrorCode = "invalid_operations_input",
  ) {
    super(code);
  }
}

export function operationsFail(
  code: OperationsDeskErrorCode = "invalid_operations_input",
): never {
  throw new OperationsDeskError(code);
}

export const DEFAULT_OPERATIONS_PAGE_LIMIT = 50;
export const MAX_OPERATIONS_PAGE_LIMIT = 200;

export interface OperationsInspectRequest {
  readonly date: string | null;
  readonly customerSearch: string;
  readonly customerId: string | null;
  readonly customerOffset?: number;
  readonly customerLimit?: number;
  readonly attentionOffset?: number;
  readonly attentionLimit?: number;
}

const CUSTOMER_ID_PATTERN =
  /^cust-[a-f0-9]{16}-[a-f0-9]{16}(?:-[1-9][0-9]{0,5})?$/;

export function captureOperationsCustomerId(value: unknown): string {
  if (typeof value !== "string" || !CUSTOMER_ID_PATTERN.test(value))
    return operationsFail();
  return value;
}

function capturePageOffset(value: unknown): number {
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < 0 ||
    value > 100000
  )
    return operationsFail();
  return value;
}

function capturePageLimit(value: unknown): number {
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < 1 ||
    value > MAX_OPERATIONS_PAGE_LIMIT
  )
    return operationsFail();
  return value;
}

export function captureOperationsInspectRequest(
  value: unknown,
): OperationsInspectRequest {
  try {
    if (
      typeof value !== "object" ||
      value === null ||
      Array.isArray(value) ||
      (Object.getPrototypeOf(value) !== Object.prototype &&
        Object.getPrototypeOf(value) !== null)
    )
      return operationsFail();
    const descriptors = Object.getOwnPropertyDescriptors(value);
    const keys = Reflect.ownKeys(descriptors);
    const allowedKeys = new Set<string | symbol>([
      "date",
      "customerSearch",
      "customerId",
      "customerOffset",
      "customerLimit",
      "attentionOffset",
      "attentionLimit",
    ]);
    for (const key of keys) {
      if (!allowedKeys.has(key)) return operationsFail();
      const desc = descriptors[key as keyof typeof descriptors];
      if (!desc || !Object.hasOwn(desc, "value")) return operationsFail();
    }
    const record = Object.fromEntries(
      keys.map((key) => [
        key as string,
        descriptors[key as keyof typeof descriptors]!.value,
      ]),
    ) as Record<string, unknown>;
    const base = bookFields(
      {
        date: record.date,
        customerSearch: record.customerSearch,
        customerId: record.customerId,
      },
      ["date", "customerSearch", "customerId"],
    );
    const date = base.date === null ? null : bookDate(base.date);
    const customerSearch = bookText(base.customerSearch, 160, true);
    const customerId =
      base.customerId === null
        ? null
        : captureOperationsCustomerId(base.customerId);
    const customerOffset =
      record.customerOffset === undefined
        ? undefined
        : capturePageOffset(record.customerOffset);
    const customerLimit =
      record.customerLimit === undefined
        ? undefined
        : capturePageLimit(record.customerLimit);
    const attentionOffset =
      record.attentionOffset === undefined
        ? undefined
        : capturePageOffset(record.attentionOffset);
    const attentionLimit =
      record.attentionLimit === undefined
        ? undefined
        : capturePageLimit(record.attentionLimit);
    return freezeInventory({
      date,
      customerSearch,
      customerId,
      ...(customerOffset !== undefined ? { customerOffset } : {}),
      ...(customerLimit !== undefined ? { customerLimit } : {}),
      ...(attentionOffset !== undefined ? { attentionOffset } : {}),
      ...(attentionLimit !== undefined ? { attentionLimit } : {}),
    });
  } catch (error) {
    if (error instanceof OperationsDeskError) throw error;
    return operationsFail();
  }
}

export interface PhysicalGoldPoolSummary {
  readonly ownership: "shop" | "customer" | "combined_on_site";
  readonly itemCount: number;
  readonly knownNetGoldCount: number;
  readonly unknownNetGoldCount: number;
  readonly complete: boolean;
  readonly knownNetGoldGrams: ExactRational;
  readonly knownNetGoldTraditional: TraditionalWeightBreakdown;
}

export interface PhysicalGoldOwnershipReport {
  readonly usedGoldHolding?: PhysicalGoldPoolSummary;
  readonly shopOwnedStock: PhysicalGoldPoolSummary;
  readonly heldPawnCollateral: PhysicalGoldPoolSummary;
  readonly combinedOnSiteGold: PhysicalGoldPoolSummary;
}

export interface CustomerContactSnapshot {
  readonly name: string;
  readonly address: string;
  readonly phone: string | null;
}

export interface CustomerFieldAnnotation {
  readonly correctionId: string;
  readonly recordKind: CorrectionKind;
  readonly targetId: string;
  readonly reference: string;
  readonly field: CorrectionField;
  readonly previousText: string;
  readonly replacement: string;
  readonly reason: string;
  readonly atUtc: string;
}

export interface CustomerSaleHistoryItem {
  readonly saleId: string;
  readonly reference: string;
  readonly atUtc: string;
  readonly saleDate: string;
  readonly itemId: string;
  readonly lookupCode: string;
  readonly itemTitle: string;
  readonly originalItemTitle: string;
  readonly purityId: string | null;
  readonly physicalNetGoldGrams: ExactRational;
  readonly payableMmk: string;
  readonly cashMmk: string;
  readonly mmqrMmk: string;
  readonly bankMmk: string;
  readonly reversed: boolean;
  readonly reversedAtUtc: string | null;
  readonly refundMmk: string;
  readonly exchangeId: string | null;
  readonly exchangeOffsetMmk: string;
  readonly originalCustomer: CustomerContactSnapshot;
  readonly effectiveCustomer: CustomerContactSnapshot;
  readonly hasDescriptiveCorrection: boolean;
}

export interface CustomerBuybackHistoryItem {
  readonly buybackId: string;
  readonly holdingId: string;
  readonly reference: string;
  readonly atUtc: string;
  readonly buybackDate: string;
  readonly description: string;
  readonly source: "own_voucher" | "own_unverified" | "outside";
  readonly originalReference: string | null;
  readonly purityId: "15-pae" | "16-pae";
  readonly physicalNetGoldGrams: ExactRational;
  readonly finalMmk: string;
  readonly cashMmk: string;
  readonly mmqrMmk: string;
  readonly bankMmk: string;
  readonly exchangeId: string | null;
  readonly exchangeOffsetMmk: string;
  readonly seller: CustomerContactSnapshot;
}

export interface CustomerPawnHistoryItem {
  readonly contractId: string;
  readonly reference: string;
  readonly atUtc: string;
  readonly issueDate: string;
  readonly dueDate: string;
  readonly status: PawnStatus;
  readonly collateralHeld: boolean;
  readonly returnedAtUtc: string | null;
  readonly description: string;
  readonly originalDescription: string;
  readonly location: string;
  readonly purityId: string | null;
  readonly physicalNetGoldGrams: ExactRational | null;
  readonly originalPrincipalMmk: string;
  readonly currentPrincipalMmk: string;
  readonly roundedInterestDueMmk: string;
  readonly eventCount: number;
  readonly paymentReversalCount: number;
  readonly originalCustomer: CustomerContactSnapshot;
  readonly effectiveCustomer: CustomerContactSnapshot;
  readonly hasDescriptiveCorrection: boolean;
}

export interface CustomerSummary {
  readonly id: string;
  readonly customer: CustomerContactSnapshot;
  readonly activeSaleCount: number;
  readonly reversedSaleCount: number;
  readonly netSalesAppliedMmk: string;
  readonly buybackCount: number;
  readonly buybackTotalMmk: string;
  readonly openPawnCount: number;
  readonly overduePawnCount: number;
  readonly awaitingReturnPawnCount: number;
  readonly redeemedPawnCount: number;
  readonly outstandingPawnPrincipalMmk: string;
  readonly annotationCount: number;
  readonly latestActivityAtUtc: string;
}

export interface CustomerDetail extends CustomerSummary {
  readonly sales: readonly CustomerSaleHistoryItem[];
  readonly buybacks: readonly CustomerBuybackHistoryItem[];
  readonly pawns: readonly CustomerPawnHistoryItem[];
  readonly annotations: readonly CustomerFieldAnnotation[];
}

export interface OperationsSaleInput {
  readonly sale: SavedJewelrySale;
  readonly reversed: boolean;
  readonly corrections: readonly CorrectionRecord[];
}

export interface OperationsPawnInput {
  readonly state: PawnState;
  readonly assessment: PawnAssessment;
  readonly events: readonly PawnEvent[];
  readonly paymentReversals: readonly PawnPaymentReversal[];
  readonly corrections: readonly CorrectionRecord[];
}

export interface OperationsExpenseCategorySummary {
  readonly categoryCode: string;
  readonly categoryLabelEn: string;
  readonly categoryLabelMy: string;
  readonly count: number;
  readonly totalMmk: string;
}

export interface OperationsDateActivitySummary {
  readonly exchangeOffsetMmk?: string;
  readonly buybackPurchasesMmk?: string;
  readonly expensesMmk?: string;
  readonly expensesByCategory?: readonly OperationsExpenseCategorySummary[];
  readonly date: string;
  readonly grossSalesCount: number;
  readonly saleRefundCount: number;
  readonly grossSalesMmk: string;
  readonly cashSaleRefundsMmk: string;
  readonly netSalesMmk: string;
  readonly pawnLoansIssuedCount: number;
  readonly pawnRepaymentCount: number;
  readonly pawnPaymentRefundCount: number;
  readonly loanPayoutsMmk: string;
  readonly principalRepaidMmk: string;
  readonly principalRefundedMmk: string;
  readonly interestReceivedMmk: string;
  readonly interestRefundedMmk: string;
  readonly netPawnInterestMmk: string;
}

export interface OperationsCashChannelSummary {
  readonly buybackPayoutsOutMmk?: string;
  readonly expensesOutMmk?: string;
  readonly salesInMmk: string;
  readonly pawnRepaymentsInMmk: string;
  readonly manualInMmk: string;
  readonly totalInMmk: string;
  readonly loanPayoutsOutMmk: string;
  readonly saleRefundsOutMmk: string;
  readonly pawnRefundsOutMmk: string;
  readonly manualOutMmk: string;
  readonly totalOutMmk: string;
  readonly netMovementMmk: string;
}

export interface OperationsElectronicChannelSummary {
  readonly inMmk: string;
  readonly outMmk: string;
  readonly netMovementMmk: string;
}

export interface OperationsPaymentChannelReport {
  readonly cash: OperationsCashChannelSummary;
  readonly mmqr: OperationsElectronicChannelSummary;
  readonly bank: OperationsElectronicChannelSummary;
}

export interface OperationsDailyBookSummary {
  readonly date: string;
  readonly openingCashMmk: string | null;
  readonly expectedCashMmk: string | null;
  readonly lastClosingActualMmk: string | null;
  readonly lastDiscrepancyMmk: string | null;
  readonly lastClosedAtUtc: string | null;
  readonly closeStale: boolean;
  readonly eventCount: number;
  readonly availableDates: readonly string[];
}

export interface OperationsPawnAttentionItem {
  readonly contractId: string;
  readonly reference: string;
  readonly status: "overdue" | "paid_awaiting_return";
  readonly customerName: string;
  readonly customerPhone: string | null;
  readonly description: string;
  readonly location: string;
  readonly issueDate: string;
  readonly dueDate: string;
  readonly principalMmk: string;
  readonly roundedInterestDueMmk: string;
}

export interface OperationsPawnPortfolioSummary {
  readonly asOfDate: string;
  readonly totalContracts: number;
  readonly openLoanCount: number;
  readonly activeCount: number;
  readonly overdueCount: number;
  readonly awaitingReturnCount: number;
  readonly redeemedCount: number;
  readonly heldCollateralCount: number;
  readonly outstandingPrincipalMmk: string;
  readonly totalAttentionCount: number;
  readonly hasMoreAttentionItems: boolean;
  readonly nextAttentionOffset: number;
  readonly attentionItems: readonly OperationsPawnAttentionItem[];
}

export interface OperationsInspection {
  readonly today: string;
  readonly selectedDate: string;
  readonly postingEnabled: boolean;
  readonly recoveryLocked: boolean;
  readonly goldOwnership: PhysicalGoldOwnershipReport;
  readonly todayActivity: OperationsDateActivitySummary;
  readonly todayPaymentChannels: OperationsPaymentChannelReport;
  readonly todayDailyBook: OperationsDailyBookSummary;
  readonly selectedActivity: OperationsDateActivitySummary;
  readonly selectedPaymentChannels: OperationsPaymentChannelReport;
  readonly selectedDailyBook: OperationsDailyBookSummary;
  readonly pawnPortfolio: OperationsPawnPortfolioSummary;
  readonly totalCustomerCount: number;
  readonly matchingCustomerCount: number;
  readonly hasMoreCustomers: boolean;
  readonly nextCustomerOffset: number;
  readonly customers: readonly CustomerSummary[];
  readonly selectedCustomer: CustomerDetail | null;
}

function buildGoldPool(
  ownership: PhysicalGoldPoolSummary["ownership"],
  gramsList: readonly (ExactRational | null)[],
): PhysicalGoldPoolSummary {
  let knownNetGoldGrams = exactRational("0", "1");
  let knownNetGoldCount = 0;
  let unknownNetGoldCount = 0;
  for (const grams of gramsList) {
    if (grams === null) {
      unknownNetGoldCount++;
    } else {
      if (BigInt(grams.numerator) < 0n)
        return operationsFail("operations_storage_unavailable");
      knownNetGoldCount++;
      knownNetGoldGrams = addExact(knownNetGoldGrams, grams);
    }
  }
  return freezeInventory({
    ownership,
    itemCount: gramsList.length,
    knownNetGoldCount,
    unknownNetGoldCount,
    complete: unknownNetGoldCount === 0,
    knownNetGoldGrams,
    knownNetGoldTraditional: gramsToTraditional(
      knownNetGoldGrams,
      MY_GOLD_WEIGHT_STANDARD,
    ),
  });
}

/**
 * Aggregates physical net-gold weight while strictly separating shop-owned stock
 * from customer-owned pawn collateral. Never substitutes gross weight for unknown net gold,
 * and never includes workshop making or shop profit pricing equivalents.
 */
export function summarizePhysicalGoldPool(
  shopItems: readonly InventoryRegistration[],
): PhysicalGoldPoolSummary {
  const shopGrams = shopItems.map((item) => {
    const validated = captureInventoryRegistration(item);
    if (validated.ownership !== "shop")
      return operationsFail("operations_storage_unavailable");
    return validated.measurements.netGold === null
      ? null
      : requireInventoryNetGoldGrams(validated);
  });
  return buildGoldPool("shop", shopGrams);
}

export function summarizePhysicalGoldOwnership(
  shopItems: readonly InventoryRegistration[],
  pawns: readonly OperationsPawnInput[],
  buybacks: readonly SavedBuyback[] = [],
): PhysicalGoldOwnershipReport {
  const shopOwnedStock = summarizePhysicalGoldPool(shopItems);
  const heldPawns = pawns.filter((entry) => entry.state.returnedAtUtc === null);
  const heldGrams = heldPawns.map((entry) => {
    const contract = entry.state.contract;
    if (contract.ownership !== "customer")
      return operationsFail("operations_storage_unavailable");
    return contract.measurements.netGold === null
      ? null
      : contract.measurements.netGold.conversion.exactValue;
  });
  const heldPawnCollateral = buildGoldPool("customer", heldGrams);
  const usedGoldHolding = buildGoldPool(
    "shop",
    buybacks.map(
      (record) =>
        captureBuybackCommand(
          record.prepared.command,
          record.prepared.command.exchange,
        ).review.calculation.physicalGrams,
    ),
  );
  const combinedGrams = addExact(
    addExact(
      shopOwnedStock.knownNetGoldGrams,
      usedGoldHolding.knownNetGoldGrams,
    ),
    heldPawnCollateral.knownNetGoldGrams,
  );
  const totalUnknown =
    shopOwnedStock.unknownNetGoldCount + heldPawnCollateral.unknownNetGoldCount;
  const combinedOnSiteGold: PhysicalGoldPoolSummary = freezeInventory({
    ownership: "combined_on_site",
    itemCount:
      shopOwnedStock.itemCount +
      heldPawnCollateral.itemCount +
      usedGoldHolding.itemCount,
    knownNetGoldCount:
      shopOwnedStock.knownNetGoldCount +
      heldPawnCollateral.knownNetGoldCount +
      usedGoldHolding.knownNetGoldCount,
    unknownNetGoldCount: totalUnknown,
    complete: totalUnknown === 0,
    knownNetGoldGrams: combinedGrams,
    knownNetGoldTraditional: gramsToTraditional(
      combinedGrams,
      MY_GOLD_WEIGHT_STANDARD,
    ),
  });
  return freezeInventory({
    shopOwnedStock,
    heldPawnCollateral,
    combinedOnSiteGold,
    ...(buybacks.length ? { usedGoldHolding } : {}),
  });
}

function normalizeCustomerPart(value: string | null): string {
  return (value ?? "").trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

function customerGroupingKey(customer: CustomerContactSnapshot): string {
  return `${normalizeCustomerPart(customer.name)}\0${normalizeCustomerPart(customer.phone)}\0${normalizeCustomerPart(customer.address)}`;
}

const MASK_64 = (1n << 64n) - 1n;

function hash64(text: string, seed: bigint, prime: bigint): string {
  let hash = seed & MASK_64;
  for (let index = 0; index < text.length; index++) {
    const code = BigInt(text.charCodeAt(index));
    hash = ((hash ^ (code & 0xffn)) * prime) & MASK_64;
    hash = ((hash ^ ((code >> 8n) & 0xffn)) * prime) & MASK_64;
  }
  return hash.toString(16).padStart(16, "0");
}

function baseCustomerId(groupingKey: string): string {
  const first = hash64(groupingKey, 0xcbf29ce484222325n, 0x100000001b3n);
  const second = hash64(groupingKey, 0x84222325cbf29ce4n, 0x100000001b5n);
  return `cust-${first}-${second}`;
}

function applyDescriptiveCorrections(
  recordKind: CorrectionKind,
  targetId: string,
  reference: string,
  originalCustomer: CustomerContactSnapshot,
  originalItemText: string,
  corrections: readonly CorrectionRecord[],
): {
  readonly effectiveCustomer: CustomerContactSnapshot;
  readonly effectiveItemText: string;
  readonly annotations: readonly CustomerFieldAnnotation[];
} {
  let name = originalCustomer.name;
  let address = originalCustomer.address;
  let phone = originalCustomer.phone;
  let itemText = originalItemText;
  const sorted = [...corrections].sort((left, right) => {
    const leftRevision = BigInt(left.plan.revision);
    const rightRevision = BigInt(right.plan.revision);
    return leftRevision < rightRevision
      ? -1
      : leftRevision > rightRevision
        ? 1
        : 0;
  });
  const annotations: CustomerFieldAnnotation[] = [];
  for (const record of sorted) {
    instant(record.atUtc);
    if (record.command.operation !== "describe" || !record.command.field)
      continue;
    const field = record.command.field;
    const replacement = record.command.replacement;
    if (typeof replacement !== "string" || !replacement.trim())
      return operationsFail("operations_storage_unavailable");
    const currentBefore =
      field === "customer_name"
        ? name
        : field === "customer_address"
          ? address
          : field === "customer_phone"
            ? (phone ?? "")
            : itemText;
    if (field === "customer_name") name = replacement;
    else if (field === "customer_address") address = replacement;
    else if (field === "customer_phone") phone = replacement;
    else itemText = replacement;
    annotations.push(
      freezeInventory({
        correctionId: record.id,
        recordKind,
        targetId,
        reference,
        field,
        previousText: currentBefore,
        replacement,
        reason: record.command.reason,
        atUtc: record.atUtc,
      }),
    );
  }
  return freezeInventory({
    effectiveCustomer: { name, address, phone },
    effectiveItemText: itemText,
    annotations,
  });
}

function exactWholeMoney(amount: ExactRational): string {
  if (amount.denominator !== "1")
    return operationsFail("operations_storage_unavailable");
  return bookMoney(amount.numerator);
}

export function buildCustomerDirectory(
  salesInput: readonly OperationsSaleInput[],
  pawnsInput: readonly OperationsPawnInput[],
  customerSearch: string,
  selectedCustomerId: string | null,
  buybacksInput: readonly SavedBuyback[] = [],
  customerOffset = 0,
  customerLimit = DEFAULT_OPERATIONS_PAGE_LIMIT,
): {
  readonly totalCustomerCount: number;
  readonly matchingCustomerCount: number;
  readonly hasMoreCustomers: boolean;
  readonly nextCustomerOffset: number;
  readonly customers: readonly CustomerSummary[];
  readonly selectedCustomer: CustomerDetail | null;
} {
  interface MutableBucket {
    readonly groupingKey: string;
    latestCustomer: CustomerContactSnapshot;
    latestCustomerAtUtc: string;
    latestActivityAtUtc: string;
    readonly sales: CustomerSaleHistoryItem[];
    readonly buybacks: CustomerBuybackHistoryItem[];
    readonly pawns: CustomerPawnHistoryItem[];
    readonly annotations: CustomerFieldAnnotation[];
    readonly searchTokens: string[];
  }

  const buckets = new Map<string, MutableBucket>();
  const ensureBucket = (
    customer: CustomerContactSnapshot,
    atUtc: string,
  ): MutableBucket => {
    const key = customerGroupingKey(customer);
    const existing = buckets.get(key);
    if (existing) {
      if (atUtc >= existing.latestCustomerAtUtc) {
        existing.latestCustomer = customer;
        existing.latestCustomerAtUtc = atUtc;
      }
      if (atUtc > existing.latestActivityAtUtc) {
        existing.latestActivityAtUtc = atUtc;
      }
      return existing;
    }
    const created: MutableBucket = {
      groupingKey: key,
      latestCustomer: customer,
      latestCustomerAtUtc: atUtc,
      latestActivityAtUtc: atUtc,
      sales: [],
      buybacks: [],
      pawns: [],
      annotations: [],
      searchTokens: [customer.name, customer.address, customer.phone ?? ""],
    };
    buckets.set(key, created);
    return created;
  };

  for (const entry of salesInput) {
    const { sale } = entry;
    instant(sale.atUtc);
    const originalCustomer: CustomerContactSnapshot = freezeInventory({
      name: sale.command.customer.name,
      address: sale.command.customer.address,
      phone: sale.command.customer.phone,
    });
    const originalTitle = sale.command.review.item.draft.title;
    const resolved = applyDescriptiveCorrections(
      "sale",
      sale.id,
      sale.reference,
      originalCustomer,
      originalTitle,
      entry.corrections,
    );
    const reversal =
      entry.corrections.find(
        (record) =>
          record.command.operation === "reverse" && record.plan.stockRestored,
      ) ?? null;
    if (entry.reversed !== Boolean(reversal))
      return operationsFail("operations_storage_unavailable");
    const latestSaleInstant = [
      sale.atUtc,
      ...entry.corrections.map((record) => record.atUtc),
    ]
      .sort()
      .at(-1)!;
    const cashMmk = bookMoney(sale.command.payment.cash);
    const mmqrMmk = bookMoney(sale.command.payment.mmqr);
    const bankMmk = bookMoney(sale.command.payment.bank);
    const payableMmk = exactWholeMoney(sale.checkout.payable);
    if (
      BigInt(cashMmk) +
        BigInt(mmqrMmk) +
        BigInt(bankMmk) +
        BigInt(sale.command.exchange?.offset ?? "0") !==
      BigInt(payableMmk)
    )
      return operationsFail("operations_storage_unavailable");
    const saleItem: CustomerSaleHistoryItem = freezeInventory({
      saleId: sale.id,
      reference: sale.reference,
      atUtc: sale.atUtc,
      saleDate: myanmarRateDate(sale.atUtc),
      itemId: sale.command.review.item.id,
      lookupCode: sale.command.review.item.lookupCode,
      itemTitle: resolved.effectiveItemText,
      originalItemTitle: originalTitle,
      purityId: sale.command.review.item.purity?.id ?? null,
      physicalNetGoldGrams: requireInventoryNetGoldGrams(
        sale.command.review.item,
      ),
      payableMmk,
      cashMmk,
      mmqrMmk,
      bankMmk,
      reversed: entry.reversed,
      reversedAtUtc: reversal ? reversal.atUtc : null,
      refundMmk: reversal ? bookMoney(reversal.plan.refund) : "0",
      exchangeId: sale.command.exchange?.id ?? null,
      exchangeOffsetMmk: sale.command.exchange
        ? bookMoney(sale.command.exchange.offset)
        : "0",
      originalCustomer,
      effectiveCustomer: resolved.effectiveCustomer,
      hasDescriptiveCorrection: resolved.annotations.length > 0,
    });
    const bucket = ensureBucket(resolved.effectiveCustomer, latestSaleInstant);
    bucket.sales.push(saleItem);
    bucket.annotations.push(...resolved.annotations);
    bucket.searchTokens.push(
      sale.reference,
      saleItem.lookupCode,
      saleItem.itemTitle,
      saleItem.originalItemTitle,
      saleItem.exchangeId ?? "",
      originalCustomer.name,
      originalCustomer.address,
      originalCustomer.phone ?? "",
      resolved.effectiveCustomer.name,
      resolved.effectiveCustomer.address,
      resolved.effectiveCustomer.phone ?? "",
    );
  }

  for (const buyback of buybacksInput) {
    instant(buyback.atUtc);
    const command = captureBuybackCommand(
      buyback.prepared.command,
      buyback.prepared.command.exchange,
    );
    const seller: CustomerContactSnapshot = freezeInventory({
      name: command.customer.name,
      address: command.customer.address,
      phone: command.customer.phone,
    });
    const finalMmk = exactWholeMoney(command.review.calculation.payableMmk);
    const cashMmk = bookMoney(command.payment.cash);
    const mmqrMmk = bookMoney(command.payment.mmqr);
    const bankMmk = bookMoney(command.payment.bank);
    const exchangeOffsetMmk = command.exchange
      ? bookMoney(command.exchange.offset)
      : "0";
    if (
      BigInt(cashMmk) +
        BigInt(mmqrMmk) +
        BigInt(bankMmk) +
        BigInt(exchangeOffsetMmk) !==
      BigInt(finalMmk)
    )
      return operationsFail("operations_storage_unavailable");
    const buybackItem: CustomerBuybackHistoryItem = freezeInventory({
      buybackId: buyback.id,
      holdingId: buyback.holdingId,
      reference: buyback.reference,
      atUtc: buyback.atUtc,
      buybackDate: myanmarRateDate(buyback.atUtc),
      description: command.review.entry.description,
      source: command.review.entry.source,
      originalReference: command.review.entry.originalReference,
      purityId: command.review.entry.purityId,
      physicalNetGoldGrams: command.review.calculation.physicalGrams,
      finalMmk,
      cashMmk,
      mmqrMmk,
      bankMmk,
      exchangeId: command.exchange?.id ?? null,
      exchangeOffsetMmk,
      seller,
    });
    const bucket = ensureBucket(seller, buyback.atUtc);
    bucket.buybacks.push(buybackItem);
    bucket.searchTokens.push(
      buyback.reference,
      buyback.holdingId,
      buybackItem.description,
      buybackItem.originalReference ?? "",
      buybackItem.exchangeId ?? "",
      seller.name,
      seller.address,
      seller.phone ?? "",
    );
  }

  for (const entry of pawnsInput) {
    const { contract } = entry.state;
    instant(contract.atUtc);
    const originalCustomer: CustomerContactSnapshot = freezeInventory({
      name: contract.draft.customer.name,
      address: contract.draft.customer.address,
      phone: contract.draft.customer.phone,
    });
    const originalDescription = contract.draft.description;
    const resolved = applyDescriptiveCorrections(
      "pawn",
      contract.id,
      contract.reference,
      originalCustomer,
      originalDescription,
      entry.corrections,
    );
    const latestPawnInstant = [
      contract.atUtc,
      ...entry.events.map((event) => event.atUtc),
      ...entry.corrections.map((record) => record.atUtc),
    ]
      .sort()
      .at(-1)!;
    const pawnItem: CustomerPawnHistoryItem = freezeInventory({
      contractId: contract.id,
      reference: contract.reference,
      atUtc: contract.atUtc,
      issueDate: contract.issueDate,
      dueDate: entry.state.dueDate,
      status: entry.assessment.status,
      collateralHeld: entry.state.returnedAtUtc === null,
      returnedAtUtc: entry.state.returnedAtUtc,
      description: resolved.effectiveItemText,
      originalDescription,
      location: contract.draft.location,
      purityId: contract.purity?.id ?? null,
      physicalNetGoldGrams:
        contract.measurements.netGold === null
          ? null
          : contract.measurements.netGold.conversion.exactValue,
      originalPrincipalMmk: pawnMoney(contract.draft.principal, true),
      currentPrincipalMmk: pawnMoney(entry.state.principal),
      roundedInterestDueMmk: pawnMoney(entry.assessment.roundedInterest),
      eventCount: entry.events.length,
      paymentReversalCount: entry.paymentReversals.length,
      originalCustomer,
      effectiveCustomer: resolved.effectiveCustomer,
      hasDescriptiveCorrection: resolved.annotations.length > 0,
    });
    const bucket = ensureBucket(resolved.effectiveCustomer, latestPawnInstant);
    bucket.pawns.push(pawnItem);
    bucket.annotations.push(...resolved.annotations);
    bucket.searchTokens.push(
      contract.reference,
      pawnItem.description,
      pawnItem.originalDescription,
      pawnItem.location,
      originalCustomer.name,
      originalCustomer.address,
      originalCustomer.phone ?? "",
      resolved.effectiveCustomer.name,
      resolved.effectiveCustomer.address,
      resolved.effectiveCustomer.phone ?? "",
    );
  }

  // Assign deterministic opaque IDs in lexicographical key order with collision protection.
  const orderedKeys = [...buckets.keys()].sort();
  const usedIds = new Set<string>();
  const allDetails: {
    readonly detail: CustomerDetail;
    readonly searchHaystack: string;
  }[] = [];

  for (const key of orderedKeys) {
    const bucket = buckets.get(key)!;
    const candidateBase = baseCustomerId(key);
    let assignedId = candidateBase;
    let ordinal = 2;
    while (usedIds.has(assignedId)) {
      assignedId = `${candidateBase}-${ordinal}`;
      ordinal++;
    }
    usedIds.add(assignedId);

    const sales = [...bucket.sales].sort(
      (left, right) =>
        right.atUtc.localeCompare(left.atUtc) ||
        right.reference.localeCompare(left.reference),
    );
    const buybacks = [...bucket.buybacks].sort(
      (left, right) =>
        right.atUtc.localeCompare(left.atUtc) ||
        right.reference.localeCompare(left.reference),
    );
    const pawns = [...bucket.pawns].sort(
      (left, right) =>
        right.atUtc.localeCompare(left.atUtc) ||
        right.reference.localeCompare(left.reference),
    );
    const annotations = [...bucket.annotations].sort(
      (left, right) =>
        right.atUtc.localeCompare(left.atUtc) ||
        right.correctionId.localeCompare(left.correctionId),
    );

    let activeSaleCount = 0;
    let reversedSaleCount = 0;
    let netSalesApplied = 0n;
    for (const sale of sales) {
      if (sale.reversed) {
        reversedSaleCount++;
      } else {
        activeSaleCount++;
        netSalesApplied += BigInt(sale.payableMmk);
      }
    }

    let openPawnCount = 0;
    let overduePawnCount = 0;
    let awaitingReturnPawnCount = 0;
    let redeemedPawnCount = 0;
    let outstandingPawnPrincipal = 0n;
    for (const pawn of pawns) {
      outstandingPawnPrincipal += BigInt(pawn.currentPrincipalMmk);
      if (pawn.status === "active") {
        openPawnCount++;
      } else if (pawn.status === "overdue") {
        openPawnCount++;
        overduePawnCount++;
      } else if (pawn.status === "paid_awaiting_return") {
        awaitingReturnPawnCount++;
      } else {
        redeemedPawnCount++;
      }
    }

    let buybackTotal = 0n;
    for (const buyback of buybacks) {
      buybackTotal += BigInt(buyback.finalMmk);
    }

    const detail: CustomerDetail = freezeInventory({
      id: assignedId,
      customer: bucket.latestCustomer,
      activeSaleCount,
      reversedSaleCount,
      netSalesAppliedMmk: netSalesApplied.toString(),
      buybackCount: buybacks.length,
      buybackTotalMmk: buybackTotal.toString(),
      openPawnCount,
      overduePawnCount,
      awaitingReturnPawnCount,
      redeemedPawnCount,
      outstandingPawnPrincipalMmk: outstandingPawnPrincipal.toString(),
      annotationCount: annotations.length,
      latestActivityAtUtc: bucket.latestActivityAtUtc,
      sales,
      buybacks,
      pawns,
      annotations,
    });
    allDetails.push({
      detail,
      searchHaystack: bucket.searchTokens.join(" ").toLocaleLowerCase(),
    });
  }

  allDetails.sort(
    (left, right) =>
      right.detail.latestActivityAtUtc.localeCompare(
        left.detail.latestActivityAtUtc,
      ) || left.detail.id.localeCompare(right.detail.id),
  );

  let selectedCustomer: CustomerDetail | null = null;
  if (selectedCustomerId !== null) {
    const found = allDetails.find(
      (entry) => entry.detail.id === selectedCustomerId,
    );
    if (!found) return operationsFail("operations_unavailable");
    selectedCustomer = found.detail;
  }

  const normalizedQuery = customerSearch.trim().toLocaleLowerCase();
  const matching =
    normalizedQuery === ""
      ? allDetails
      : allDetails.filter((entry) =>
          entry.searchHaystack.includes(normalizedQuery),
        );

  const pageSlice = matching.slice(
    customerOffset,
    customerOffset + customerLimit,
  );
  const customers: CustomerSummary[] = pageSlice.map(({ detail }) =>
    freezeInventory({
      id: detail.id,
      customer: detail.customer,
      activeSaleCount: detail.activeSaleCount,
      reversedSaleCount: detail.reversedSaleCount,
      netSalesAppliedMmk: detail.netSalesAppliedMmk,
      buybackCount: detail.buybackCount,
      buybackTotalMmk: detail.buybackTotalMmk,
      openPawnCount: detail.openPawnCount,
      overduePawnCount: detail.overduePawnCount,
      awaitingReturnPawnCount: detail.awaitingReturnPawnCount,
      redeemedPawnCount: detail.redeemedPawnCount,
      outstandingPawnPrincipalMmk: detail.outstandingPawnPrincipalMmk,
      annotationCount: detail.annotationCount,
      latestActivityAtUtc: detail.latestActivityAtUtc,
    }),
  );
  const nextCustomerOffset = customerOffset + customers.length;

  return freezeInventory({
    totalCustomerCount: allDetails.length,
    matchingCustomerCount: matching.length,
    hasMoreCustomers: nextCustomerOffset < matching.length,
    nextCustomerOffset,
    customers,
    selectedCustomer,
  });
}

export interface OperationsBookDayInput {
  readonly date: string;
  readonly snapshot: BookSnapshot;
  readonly entries: readonly BookTransaction[];
  readonly events: readonly BookEvent[];
  readonly lastClose: BookEvent | null;
  readonly closeStale: boolean;
  readonly availableDates: readonly string[];
  readonly expenses?: readonly SavedExpense[];
}

function summarizeBookDay(input: OperationsBookDayInput): {
  readonly activity: OperationsDateActivitySummary;
  readonly paymentChannels: OperationsPaymentChannelReport;
  readonly dailyBook: OperationsDailyBookSummary;
} {
  const date = bookDate(input.date);
  if (input.snapshot.date !== date)
    return operationsFail("operations_storage_unavailable");
  for (const entry of input.entries) {
    if (myanmarRateDate(entry.atUtc) !== date)
      return operationsFail("operations_storage_unavailable");
  }
  const verifiedTotals = totalBookTransactions(input.entries);
  const snapshotTotals = input.snapshot.totals;
  for (const key of [
    "cashSales",
    "cashPawnRepayments",
    "cashLoanPayouts",
    "sales",
    "loanPayouts",
    "principalRepaid",
    "interestReceived",
    "mmqrIn",
    "mmqrOut",
    "bankIn",
    "bankOut",
  ] as const) {
    if (verifiedTotals[key] !== snapshotTotals[key])
      return operationsFail("operations_storage_unavailable");
  }
  for (const optionalKey of [
    "cashSaleRefunds",
    "cashPawnRefunds",
    "principalRefunded",
    "interestRefunded",
    "cashBuybackPayouts",
    "buybackPayouts",
    "exchangeOffset",
    "buybackPurchases",
    "cashExpenses",
    "expenses",
  ] as const) {
    if (
      (verifiedTotals[optionalKey] ?? "0") !==
      (snapshotTotals[optionalKey] ?? "0")
    )
      return operationsFail("operations_storage_unavailable");
  }

  const grossSalesMmk = bookMoney(verifiedTotals.sales);
  const cashSaleRefundsMmk = bookMoney(verifiedTotals.cashSaleRefunds ?? "0");
  const netSalesMmk = (
    BigInt(grossSalesMmk) - BigInt(cashSaleRefundsMmk)
  ).toString();
  const loanPayoutsMmk = bookMoney(verifiedTotals.loanPayouts);
  const principalRepaidMmk = bookMoney(verifiedTotals.principalRepaid);
  const principalRefundedMmk = bookMoney(
    verifiedTotals.principalRefunded ?? "0",
  );
  const interestReceivedMmk = bookMoney(verifiedTotals.interestReceived);
  const interestRefundedMmk = bookMoney(verifiedTotals.interestRefunded ?? "0");
  const netPawnInterestMmk = (
    BigInt(interestReceivedMmk) - BigInt(interestRefundedMmk)
  ).toString();

  const salesInMmk = bookMoney(verifiedTotals.cashSales);
  const pawnRepaymentsInMmk = bookMoney(verifiedTotals.cashPawnRepayments);
  const manualInMmk = bookMoney(input.snapshot.cashIn);
  const totalInMmk = (
    BigInt(salesInMmk) +
    BigInt(pawnRepaymentsInMmk) +
    BigInt(manualInMmk)
  ).toString();

  const loanPayoutsOutMmk = bookMoney(verifiedTotals.cashLoanPayouts);
  const saleRefundsOutMmk = cashSaleRefundsMmk;
  const pawnRefundsOutMmk = bookMoney(verifiedTotals.cashPawnRefunds ?? "0");
  const manualOutMmk = bookMoney(input.snapshot.cashOut);
  const buybackPayoutsOutMmk = bookMoney(
    verifiedTotals.cashBuybackPayouts ?? "0",
  );
  const expensesOutMmk = bookMoney(verifiedTotals.cashExpenses ?? "0");
  const totalOutMmk = (
    BigInt(loanPayoutsOutMmk) +
    BigInt(saleRefundsOutMmk) +
    BigInt(pawnRefundsOutMmk) +
    BigInt(manualOutMmk) +
    BigInt(buybackPayoutsOutMmk) +
    BigInt(expensesOutMmk)
  ).toString();
  const netCashMovementMmk = (
    BigInt(totalInMmk) - BigInt(totalOutMmk)
  ).toString();

  const openingCashMmk =
    input.snapshot.opening === null ? null : bookMoney(input.snapshot.opening);
  if (openingCashMmk === null) {
    if (input.snapshot.expected !== null)
      return operationsFail("operations_storage_unavailable");
  } else {
    const expectedFromFormula = expectedBookCash(
      openingCashMmk,
      verifiedTotals,
      manualInMmk,
      manualOutMmk,
    );
    const expectedFromChannels = (
      BigInt(openingCashMmk) + BigInt(netCashMovementMmk)
    ).toString();
    if (
      input.snapshot.expected !== expectedFromFormula ||
      expectedFromChannels !== expectedFromFormula
    )
      return operationsFail("operations_storage_unavailable");
  }

  const mmqrInMmk = bookMoney(verifiedTotals.mmqrIn);
  const mmqrOutMmk = bookMoney(verifiedTotals.mmqrOut);
  const bankInMmk = bookMoney(verifiedTotals.bankIn);
  const bankOutMmk = bookMoney(verifiedTotals.bankOut);

  const buybackEntries = input.entries.filter(
    (entry) => entry.kind === "buyback_out",
  );
  const buybackPurchasesMmk =
    verifiedTotals.buybackPurchases ??
    (buybackEntries.length > 0
      ? buybackEntries
          .reduce((sum, entry) => sum + BigInt(bookMoney(entry.total)), 0n)
          .toString()
      : undefined);

  const dayExpenses = (input.expenses ?? []).filter((e) => e.date === date);
  const categoryBuckets = new Map<
    string,
    {
      categoryCode: string;
      categoryLabelEn: string;
      categoryLabelMy: string;
      count: number;
      total: bigint;
    }
  >();
  for (const exp of dayExpenses) {
    const code = exp.command.categoryCode;
    const existing = categoryBuckets.get(code);
    const amount = BigInt(bookMoney(exp.command.totalMmk));
    if (existing) {
      existing.count += 1;
      existing.total += amount;
    } else {
      categoryBuckets.set(code, {
        categoryCode: code,
        categoryLabelEn: exp.command.categoryLabelEn,
        categoryLabelMy: exp.command.categoryLabelMy,
        count: 1,
        total: amount,
      });
    }
  }
  const expensesByCategory: readonly OperationsExpenseCategorySummary[] =
    categoryBuckets.size > 0
      ? [...categoryBuckets.values()]
          .sort(
            (a, b) =>
              (b.total > a.total ? 1 : b.total < a.total ? -1 : 0) ||
              a.categoryCode.localeCompare(b.categoryCode),
          )
          .map((bucket) =>
            freezeInventory({
              categoryCode: bucket.categoryCode,
              categoryLabelEn: bucket.categoryLabelEn,
              categoryLabelMy: bucket.categoryLabelMy,
              count: bucket.count,
              totalMmk: bucket.total.toString(),
            }),
          )
      : [];

  const activity: OperationsDateActivitySummary = freezeInventory({
    ...(verifiedTotals.exchangeOffset !== undefined
      ? {
          exchangeOffsetMmk: verifiedTotals.exchangeOffset,
        }
      : {}),
    ...(buybackPurchasesMmk !== undefined ? { buybackPurchasesMmk } : {}),
    ...(verifiedTotals.expenses !== undefined
      ? { expensesMmk: verifiedTotals.expenses }
      : {}),
    ...(expensesByCategory.length > 0 ? { expensesByCategory } : {}),
    date,
    grossSalesCount: input.entries.filter((entry) => entry.kind === "sale")
      .length,
    saleRefundCount: input.entries.filter(
      (entry) => entry.kind === "sale_refund",
    ).length,
    grossSalesMmk,
    cashSaleRefundsMmk,
    netSalesMmk,
    pawnLoansIssuedCount: input.entries.filter(
      (entry) => entry.kind === "pawn_out",
    ).length,
    pawnRepaymentCount: input.entries.filter(
      (entry) => entry.kind === "pawn_in",
    ).length,
    pawnPaymentRefundCount: input.entries.filter(
      (entry) => entry.kind === "pawn_refund",
    ).length,
    loanPayoutsMmk,
    principalRepaidMmk,
    principalRefundedMmk,
    interestReceivedMmk,
    interestRefundedMmk,
    netPawnInterestMmk,
  });

  const paymentChannels: OperationsPaymentChannelReport = freezeInventory({
    cash: {
      salesInMmk,
      pawnRepaymentsInMmk,
      manualInMmk,
      totalInMmk,
      loanPayoutsOutMmk,
      ...(verifiedTotals.buybackPayouts ? { buybackPayoutsOutMmk } : {}),
      ...(verifiedTotals.expenses !== undefined ? { expensesOutMmk } : {}),
      saleRefundsOutMmk,
      pawnRefundsOutMmk,
      manualOutMmk,
      totalOutMmk,
      netMovementMmk: netCashMovementMmk,
    },
    mmqr: {
      inMmk: mmqrInMmk,
      outMmk: mmqrOutMmk,
      netMovementMmk: (BigInt(mmqrInMmk) - BigInt(mmqrOutMmk)).toString(),
    },
    bank: {
      inMmk: bankInMmk,
      outMmk: bankOutMmk,
      netMovementMmk: (BigInt(bankInMmk) - BigInt(bankOutMmk)).toString(),
    },
  });

  const dailyBook: OperationsDailyBookSummary = freezeInventory({
    date,
    openingCashMmk,
    expectedCashMmk: input.snapshot.expected,
    lastClosingActualMmk: input.lastClose
      ? bookMoney(input.lastClose.command.amount)
      : null,
    lastDiscrepancyMmk: input.lastClose ? input.lastClose.discrepancy : null,
    lastClosedAtUtc: input.lastClose ? input.lastClose.atUtc : null,
    closeStale: input.closeStale,
    eventCount: input.events.length,
    availableDates: [...input.availableDates],
  });

  return freezeInventory({ activity, paymentChannels, dailyBook });
}

function summarizePawnPortfolio(
  asOfDate: string,
  pawns: readonly OperationsPawnInput[],
  attentionOffset = 0,
  attentionLimit = DEFAULT_OPERATIONS_PAGE_LIMIT,
): OperationsPawnPortfolioSummary {
  const date = bookDate(asOfDate);
  let activeCount = 0;
  let overdueCount = 0;
  let awaitingReturnCount = 0;
  let redeemedCount = 0;
  let heldCollateralCount = 0;
  let outstandingPrincipal = 0n;
  const attentionCandidates: OperationsPawnAttentionItem[] = [];

  for (const entry of pawns) {
    const { contract } = entry.state;
    const principal = BigInt(pawnMoney(entry.state.principal));
    outstandingPrincipal += principal;
    if (entry.state.returnedAtUtc === null) heldCollateralCount++;

    const resolved = applyDescriptiveCorrections(
      "pawn",
      contract.id,
      contract.reference,
      {
        name: contract.draft.customer.name,
        address: contract.draft.customer.address,
        phone: contract.draft.customer.phone,
      },
      contract.draft.description,
      entry.corrections,
    );

    const status = entry.assessment.status;
    if (status === "active") {
      activeCount++;
    } else if (status === "overdue") {
      overdueCount++;
      attentionCandidates.push(
        freezeInventory({
          contractId: contract.id,
          reference: contract.reference,
          status: "overdue",
          customerName: resolved.effectiveCustomer.name,
          customerPhone: resolved.effectiveCustomer.phone,
          description: resolved.effectiveItemText,
          location: contract.draft.location,
          issueDate: contract.issueDate,
          dueDate: entry.state.dueDate,
          principalMmk: entry.state.principal,
          roundedInterestDueMmk: pawnMoney(entry.assessment.roundedInterest),
        }),
      );
    } else if (status === "paid_awaiting_return") {
      awaitingReturnCount++;
      attentionCandidates.push(
        freezeInventory({
          contractId: contract.id,
          reference: contract.reference,
          status: "paid_awaiting_return",
          customerName: resolved.effectiveCustomer.name,
          customerPhone: resolved.effectiveCustomer.phone,
          description: resolved.effectiveItemText,
          location: contract.draft.location,
          issueDate: contract.issueDate,
          dueDate: entry.state.dueDate,
          principalMmk: entry.state.principal,
          roundedInterestDueMmk: pawnMoney(entry.assessment.roundedInterest),
        }),
      );
    } else {
      redeemedCount++;
    }
  }

  attentionCandidates.sort((left, right) => {
    if (left.status !== right.status) {
      return left.status === "overdue" ? -1 : 1;
    }
    return (
      left.dueDate.localeCompare(right.dueDate) ||
      left.reference.localeCompare(right.reference)
    );
  });

  const attentionPage = attentionCandidates.slice(
    attentionOffset,
    attentionOffset + attentionLimit,
  );
  const nextAttentionOffset = attentionOffset + attentionPage.length;

  return freezeInventory({
    asOfDate: date,
    totalContracts: pawns.length,
    openLoanCount: activeCount + overdueCount,
    activeCount,
    overdueCount,
    awaitingReturnCount,
    redeemedCount,
    heldCollateralCount,
    outstandingPrincipalMmk: outstandingPrincipal.toString(),
    totalAttentionCount: attentionCandidates.length,
    hasMoreAttentionItems: nextAttentionOffset < attentionCandidates.length,
    nextAttentionOffset,
    attentionItems: attentionPage,
  });
}

export function buildOperationsInspection(input: {
  readonly today: string;
  readonly postingEnabled: boolean;
  readonly recoveryLocked: boolean;
  readonly request: OperationsInspectRequest;
  readonly shopItems: readonly InventoryRegistration[];
  readonly buybacks?: readonly SavedBuyback[];
  readonly expenses?: readonly SavedExpense[];
  readonly sales: readonly OperationsSaleInput[];
  readonly pawns: readonly OperationsPawnInput[];
  readonly todayBook: OperationsBookDayInput;
  readonly selectedBook: OperationsBookDayInput;
}): OperationsInspection {
  const today = bookDate(input.today);
  const request = captureOperationsInspectRequest(input.request);
  const selectedDate = request.date ?? today;
  if (
    input.todayBook.date !== today ||
    input.selectedBook.date !== selectedDate
  )
    return operationsFail("operations_storage_unavailable");

  if ((input.buybacks?.length ?? 0) > 10000)
    return operationsFail("operations_storage_unavailable");
  const goldOwnership = summarizePhysicalGoldOwnership(
    input.shopItems,
    input.pawns,
    input.buybacks,
  );
  const todayBookWithExpenses: OperationsBookDayInput =
    input.expenses !== undefined && input.todayBook.expenses === undefined
      ? { ...input.todayBook, expenses: input.expenses }
      : input.todayBook;
  const selectedBookWithExpenses: OperationsBookDayInput =
    input.expenses !== undefined && input.selectedBook.expenses === undefined
      ? { ...input.selectedBook, expenses: input.expenses }
      : input.selectedBook;
  const todaySummary = summarizeBookDay(todayBookWithExpenses);
  const selectedSummary =
    selectedDate === today
      ? todaySummary
      : summarizeBookDay(selectedBookWithExpenses);
  const pawnPortfolio = summarizePawnPortfolio(
    today,
    input.pawns,
    request.attentionOffset ?? 0,
    request.attentionLimit ?? DEFAULT_OPERATIONS_PAGE_LIMIT,
  );
  const directory = buildCustomerDirectory(
    input.sales,
    input.pawns,
    request.customerSearch,
    request.customerId,
    input.buybacks ?? [],
    request.customerOffset ?? 0,
    request.customerLimit ?? DEFAULT_OPERATIONS_PAGE_LIMIT,
  );

  return freezeInventory({
    today,
    selectedDate,
    postingEnabled: input.postingEnabled,
    recoveryLocked: input.recoveryLocked,
    goldOwnership,
    todayActivity: todaySummary.activity,
    todayPaymentChannels: todaySummary.paymentChannels,
    todayDailyBook: todaySummary.dailyBook,
    selectedActivity: selectedSummary.activity,
    selectedPaymentChannels: selectedSummary.paymentChannels,
    selectedDailyBook: selectedSummary.dailyBook,
    pawnPortfolio,
    totalCustomerCount: directory.totalCustomerCount,
    matchingCustomerCount: directory.matchingCustomerCount,
    hasMoreCustomers: directory.hasMoreCustomers,
    nextCustomerOffset: directory.nextCustomerOffset,
    customers: directory.customers,
    selectedCustomer: directory.selectedCustomer,
  });
}
