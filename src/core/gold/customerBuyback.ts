import { captureExchangeBinding } from "./exchangeBinding";
import {
  addExact,
  compareExact,
  exactRational,
  multiplyExact,
  type ExactRational,
} from "../common";
import {
  freezeInventory,
  capturePhysicalMeasurements,
  normalizePhysicalMeasurements,
  type InventoryDraft,
} from "./inventoryRegistration";
import {
  saleFields,
  saleData,
  saleText,
  saleId,
  wholeSaleMmk,
  subtractSale,
  serializeSale,
  type SaleCustomer,
} from "./jewelryCheckout";
import { myanmarRateDate } from "./shopRateDay";
import { instant, sameContent } from "./shopRateEvidence";
import { resolveCurrentShopRate } from "./shopRateCurrent";
import { convertWeightValue } from "./weightConversion";
import type { RateEntry } from "../../services/goldRateManagement";
import { manualWeightInputPolicy } from "./manualWeightInput";

export const BUYBACK_POLICY = Object.freeze({
  version: "CUSTOMER-BUYBACK-V1",
  roundMmk: "100",
  rounding: "nearest_half_up",
});
export type BuybackCode =
  | "invalid_buyback"
  | "buyback_disabled"
  | "buyback_rate_changed"
  | "buyback_conflict"
  | "buyback_storage_unavailable"
  | "authorization_denied";
export class BuybackError extends Error {
  constructor(
    readonly code: BuybackCode = "invalid_buyback",
    readonly field = "record",
  ) {
    super(code);
  }
}
export function buybackFail(
  code: BuybackCode = "invalid_buyback",
  field = "record",
): never {
  throw new BuybackError(code, field);
}
function guard<T>(work: () => T): T {
  try {
    return work();
  } catch (error) {
    if (error instanceof BuybackError) throw error;
    return buybackFail();
  }
}
export interface BuybackEntry {
  readonly source: "own_voucher" | "own_unverified" | "outside";
  readonly description: string;
  readonly purityId: "15-pae" | "16-pae";
  readonly measurements: InventoryDraft["measurements"];
  readonly gradeAndNetVerified: boolean;
  readonly originalReference: string | null;
  readonly voucherVerified: boolean;
  readonly stoneTreatment: "none" | "returned" | "transferred";
  readonly stoneTransferAgreed: boolean;
  readonly deductionMmk: string;
  readonly deductionReason: string | null;
  readonly zeroDeductionConfirmed: boolean;
  readonly negotiatedMmk: string | null;
}
export function captureBuybackEntry(input: unknown): BuybackEntry {
  return guard(() => {
    const d = saleFields(input, [
      "source",
      "description",
      "purityId",
      "measurements",
      "gradeAndNetVerified",
      "originalReference",
      "voucherVerified",
      "stoneTreatment",
      "stoneTransferAgreed",
      "deductionMmk",
      "deductionReason",
      "zeroDeductionConfirmed",
      "negotiatedMmk",
    ]);
    if (
      !["own_voucher", "own_unverified", "outside"].includes(
        d.source as string,
      ) ||
      (d.purityId !== "15-pae" && d.purityId !== "16-pae")
    )
      return buybackFail();
    saleText(d.description, 300);
    for (const key of [
      "gradeAndNetVerified",
      "voucherVerified",
      "stoneTransferAgreed",
      "zeroDeductionConfirmed",
    ])
      if (typeof d[key] !== "boolean") return buybackFail();
    if (d.gradeAndNetVerified !== true)
      return buybackFail("invalid_buyback", "gradeAndNetVerified");
    if (d.originalReference !== null) saleText(d.originalReference, 160);
    if (
      d.source === "own_voucher" &&
      (d.originalReference === null || d.voucherVerified !== true)
    )
      return buybackFail("invalid_buyback", "originalReference");
    if (d.source !== "own_voucher" && d.voucherVerified !== false)
      return buybackFail();
    if (
      !["none", "returned", "transferred"].includes(
        d.stoneTreatment as string,
      ) ||
      (d.stoneTreatment === "transferred" && d.stoneTransferAgreed !== true)
    )
      return buybackFail("invalid_buyback", "stoneTreatment");
    const deduction = wholeSaleMmk(d.deductionMmk);
    if (d.deductionReason !== null) saleText(d.deductionReason, 300);
    if (
      deduction.numerator === "0"
        ? d.zeroDeductionConfirmed !== true
        : d.deductionReason === null
    )
      return buybackFail("invalid_buyback", "deductionMmk");
    if (
      d.negotiatedMmk !== null &&
      BigInt(wholeSaleMmk(d.negotiatedMmk).numerator) <= 0n
    )
      return buybackFail("invalid_buyback", "negotiatedMmk");
    const measurements = capturePhysicalMeasurements(d.measurements);
    if (!measurements.netGold) return buybackFail("invalid_buyback", "netGold");
    return freezeInventory({ ...d, measurements } as unknown as BuybackEntry);
  });
}
export interface BuybackCalculation {
  readonly policy: typeof BUYBACK_POLICY;
  readonly physicalGrams: ExactRational;
  readonly physicalYway: ExactRational;
  readonly goldMmk: ExactRational;
  readonly deductionMmk: ExactRational;
  readonly afterDeductionMmk: ExactRational;
  readonly defaultRoundedMmk: ExactRational;
  readonly roundingAdjustmentMmk: ExactRational;
  readonly negotiatedAdjustmentMmk: ExactRational;
  readonly payableMmk: ExactRational;
}
export interface BuybackReview {
  readonly sourceInputPolicy: typeof manualWeightInputPolicy;
  readonly entry: BuybackEntry;
  readonly rate: RateEntry;
  readonly measurements: ReturnType<typeof normalizePhysicalMeasurements>;
  readonly calculation: BuybackCalculation;
  readonly atUtc: string;
  readonly date: string;
}
/** Confirmed buyback rounding only; no weight/input or other workflow rounding. */
export function roundBuyback(value: ExactRational): ExactRational {
  const data = saleFields(value, ["numerator", "denominator"]);
  const exact = exactRational(
    data.numerator as string,
    data.denominator as string,
  );
  if (BigInt(exact.numerator) < 0n) return buybackFail();
  const n = BigInt(exact.numerator),
    d = BigInt(exact.denominator) * BigInt(BUYBACK_POLICY.roundMmk);
  return exactRational(
    (
      (n / d + ((n % d) * 2n >= d ? 1n : 0n)) *
      BigInt(BUYBACK_POLICY.roundMmk)
    ).toString(),
    "1",
  );
}
export function calculateBuyback(
  input: BuybackEntry,
  rateInput: RateEntry,
  atUtc: string,
): BuybackReview {
  return guard(() => {
    instant(atUtc);
    const entry = captureBuybackEntry(input),
      rate = saleData(rateInput) as RateEntry;
    const quote = rate.current?.quote;
    if (
      !quote ||
      !rate.publication ||
      !rate.confirmation ||
      rate.valid !== true ||
      quote.rateType !== "SHOP_BUY" ||
      rate.purpose !== "SHOP_BUY" ||
      rate.purityGradeId !== entry.purityId ||
      quote.purity.id !== entry.purityId
    )
      return buybackFail("buyback_rate_changed");
    resolveCurrentShopRate(
      { branchId: quote.branchId, purity: quote.purity, purpose: "SHOP_BUY" },
      rate.current,
      rate.publication,
      rate.confirmation,
      atUtc,
    );
    const measurements = normalizePhysicalMeasurements(
      entry.measurements,
      quote.weightStandard,
    );
    const physicalGrams = measurements.netGold!.conversion.exactValue;
    if (BigInt(physicalGrams.numerator) <= 0n)
      return buybackFail("invalid_buyback", "netGold");
    const physicalYway = convertWeightValue(
      physicalGrams,
      "gram",
      "yway",
      quote.weightStandard,
    );
    const goldMmk = multiplyExact(
      quote.mmkPerKyattha,
      convertWeightValue(
        physicalGrams,
        "gram",
        "kyattha",
        quote.weightStandard,
      ),
    );
    const deductionMmk = wholeSaleMmk(entry.deductionMmk),
      afterDeductionMmk = subtractSale(goldMmk, deductionMmk);
    if (BigInt(afterDeductionMmk.numerator) < 0n)
      return buybackFail("invalid_buyback", "deductionMmk");
    const defaultRoundedMmk = roundBuyback(afterDeductionMmk),
      payableMmk =
        entry.negotiatedMmk === null
          ? defaultRoundedMmk
          : wholeSaleMmk(entry.negotiatedMmk);
    if (BigInt(payableMmk.numerator) <= 0n)
      return buybackFail("invalid_buyback", "negotiatedMmk");
    return freezeInventory({
      sourceInputPolicy: manualWeightInputPolicy,
      entry,
      rate,
      measurements,
      calculation: {
        policy: BUYBACK_POLICY,
        physicalGrams,
        physicalYway,
        goldMmk,
        deductionMmk,
        afterDeductionMmk,
        defaultRoundedMmk,
        roundingAdjustmentMmk: subtractSale(
          defaultRoundedMmk,
          afterDeductionMmk,
        ),
        negotiatedAdjustmentMmk: subtractSale(payableMmk, defaultRoundedMmk),
        payableMmk,
      },
      atUtc,
      date: myanmarRateDate(atUtc),
    });
  });
}
export function captureBuybackReview(input: unknown): BuybackReview {
  return guard(() => {
    const d = saleFields(input, [
      "sourceInputPolicy",
      "entry",
      "rate",
      "measurements",
      "calculation",
      "atUtc",
      "date",
    ]);
    const checked = calculateBuyback(
      d.entry as BuybackEntry,
      d.rate as RateEntry,
      d.atUtc as string,
    );
    if (!sameContent(checked, d)) return buybackFail();
    return checked;
  });
}
export interface BuybackPayment {
  readonly cash: string;
  readonly mmqr: string;
  readonly bank: string;
  readonly provider: string | null;
  readonly electronicVerified: boolean;
  readonly payoutCompleted: boolean;
}
export interface BuybackCommand {
  readonly exchange?: import("./exchangeBinding").ExchangeBinding;
  readonly retryId: string;
  readonly review: BuybackReview;
  readonly customer: SaleCustomer;
  readonly sellerEntitled: boolean;
  readonly payment: BuybackPayment;
}
export function captureBuybackCommand(
  input: unknown,
  binding?: import("./exchangeBinding").ExchangeBinding,
): BuybackCommand {
  return guard(() => {
    if (binding) binding = captureExchangeBinding(binding);
    const d = saleFields(input, [
        "retryId",
        "review",
        "customer",
        "sellerEntitled",
        "payment",
        ...(binding ? ["exchange"] : []),
      ]),
      review = captureBuybackReview(d.review);
    const customer = saleFields(d.customer, ["name", "address", "phone"]);
    saleText(customer.name);
    saleText(customer.address, 300);
    if (customer.phone !== null) saleText(customer.phone, 80);
    if (d.sellerEntitled !== true)
      return buybackFail("invalid_buyback", "sellerEntitled");
    const payment = saleFields(d.payment, [
      "cash",
      "mmqr",
      "bank",
      "provider",
      "electronicVerified",
      "payoutCompleted",
    ]);
    const cash = wholeSaleMmk(payment.cash),
      mmqr = wholeSaleMmk(payment.mmqr),
      bank = wholeSaleMmk(payment.bank);
    if (payment.provider !== null) saleText(payment.provider, 100);
    if (
      typeof payment.electronicVerified !== "boolean" ||
      payment.payoutCompleted !==
        !(
          binding &&
          compareExact(
            wholeSaleMmk(binding.offset),
            review.calculation.payableMmk,
          ) === 0
        ) ||
      (BigInt(mmqr.numerator) + BigInt(bank.numerator) > 0n &&
        payment.electronicVerified !== true) ||
      compareExact(
        addExact(
          addExact(addExact(cash, mmqr), bank),
          binding ? wholeSaleMmk(binding.offset) : wholeSaleMmk("0"),
        ),
        review.calculation.payableMmk,
      ) !== 0
    )
      return buybackFail("invalid_buyback", "payment");
    if (
      binding &&
      (binding.id !== d.retryId || !sameContent(d.exchange, binding))
    )
      return buybackFail();
    const result = freezeInventory({
      ...(binding ? { exchange: binding } : {}),
      retryId: saleId(d.retryId),
      review,
      customer: customer as unknown as SaleCustomer,
      sellerEntitled: true,
      payment: payment as unknown as BuybackPayment,
    });
    serializeSale(result);
    return result;
  });
}
