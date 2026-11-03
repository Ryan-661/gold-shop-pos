import { captureExchangeBinding } from "./exchangeBinding";
import {
  addExact,
  compareExact,
  exactDecimal,
  exactRational,
  multiplyExact,
  type ExactRational,
} from "../common";
import {
  captureInventoryRegistration,
  freezeInventory,
  requireInventoryNetGoldGrams,
  type InventoryRegistration,
} from "./inventoryRegistration";
import {
  manualWeightDecimal,
  manualWeightInputPolicy,
  normalizeWeightDigits,
} from "./manualWeightInput";
import { definition, instant, sameContent } from "./shopRateEvidence";
import { resolveCurrentShopRate } from "./shopRateCurrent";
import type { RateEntry } from "../../services/goldRateManagement";
import { convertWeightValue } from "./weightConversion";
import { assertSameWeightStandard } from "./weightStandard";
import { calculateJewelryGoldBasedPrice } from "./jewelrySalePricing";
import {
  createPhysicalNetGoldWeight,
  createShopProfitEquivalentWeight,
  createWorkshopMakingEquivalentWeight,
} from "./jewelryWeight";
import {
  capturePurposeRateSnapshot,
  type PurposeGoldRate,
} from "./purposeRate";
import { createPurityPurposeRateMatrix } from "./rateMatrix";

export const CHECKOUT_POLICY = Object.freeze({
  version: "JEWELRY-CHECKOUT-V1",
  roundMmk: "100",
  numericLength: 64,
  commandBytes: 65536,
});
export type SaleErrorCode =
  | "invalid_sale_input"
  | "sale_unavailable"
  | "sale_conflict"
  | "sale_rate_changed"
  | "sale_storage_unavailable"
  | "sale_disabled"
  | "authorization_denied"
  | "sale_clock_blocked"
  | "sale_not_enrolled"
  | "sale_print_failed";
export class SaleError extends Error {
  constructor(readonly code: SaleErrorCode = "invalid_sale_input") {
    super(code);
  }
}
export function saleFail(code: SaleErrorCode = "invalid_sale_input"): never {
  throw new SaleError(code);
}

/** Local bounded own-data boundary, including persisted/retry evidence. Never reads accessors. */
export function saleData(
  value: unknown,
  depth = 0,
  budget = { nodes: 0 },
): unknown {
  if (++budget.nodes > 4096 || depth > 24) return saleFail();
  if (value === null || typeof value === "boolean") return value;
  if (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    value <= 65536
  )
    return value;
  if (typeof value === "string" && value.length <= 180000) return value;
  if (!value || typeof value !== "object" || Array.isArray(value))
    return saleFail();
  const proto: unknown = Object.getPrototypeOf(value);
  if (proto !== null && proto !== Object.prototype) return saleFail();
  const descriptors = Object.getOwnPropertyDescriptors(value);
  const keys = Reflect.ownKeys(descriptors);
  if (keys.length > 40) return saleFail();
  const copy: Record<string, unknown> = Object.create(null);
  for (const key of keys) {
    if (typeof key !== "string" || !Object.hasOwn(descriptors, key))
      return saleFail();
    const entry = descriptors[key]!;
    if (!Object.hasOwn(entry, "value")) return saleFail();
    copy[key] = saleData(entry.value, depth + 1, budget);
  }
  return copy;
}
export function saleFields(
  value: unknown,
  keys: readonly string[],
): Record<string, unknown> {
  const data = saleData(value) as Record<string, unknown>;
  if (
    !data ||
    typeof data !== "object" ||
    Object.keys(data).length !== keys.length ||
    keys.some((k) => !Object.hasOwn(data, k))
  )
    return saleFail();
  return data;
}
export function saleText(value: unknown, max = 160): string {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > max ||
    Array.from(value).some(
      (character) => character < " " || character === "\u007f",
    )
  )
    return saleFail();
  return value;
}
export function saleId(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(
      value,
    )
  )
    return saleFail();
  return value;
}
export function serializeSale(value: unknown): string {
  function canonical(data: unknown): unknown {
    if (data === null || typeof data !== "object") return data;
    const record = data as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(record)
        .sort()
        .map((key) => [key, canonical(record[key])]),
    );
  }
  const text = JSON.stringify(canonical(saleData(value)));
  if (new TextEncoder().encode(text).length > CHECKOUT_POLICY.commandBytes)
    return saleFail();
  return text;
}
function decimal(value: unknown): ExactRational {
  if (typeof value !== "string" || value.length > CHECKOUT_POLICY.numericLength)
    return saleFail();
  try {
    const result = exactDecimal(normalizeWeightDigits(value).trim());
    if (BigInt(result.numerator) < 0n) return saleFail();
    return result;
  } catch {
    return saleFail();
  }
}
export function wholeSaleMmk(value: unknown): ExactRational {
  const result = decimal(value);
  if (result.denominator !== "1") return saleFail();
  return result;
}
export interface SalePricingInput {
  readonly mode: "separate" | "combined";
  readonly making: string | null;
  readonly profit: string | null;
  readonly combined: string | null;
  readonly stoneCharge: string;
  readonly extraCharge: string;
  readonly discount: string;
  readonly negotiated: string | null;
}
export function captureSalePricing(value: unknown): SalePricingInput {
  const d = saleFields(value, [
    "mode",
    "making",
    "profit",
    "combined",
    "stoneCharge",
    "extraCharge",
    "discount",
    "negotiated",
  ]);
  if (d.mode !== "separate" && d.mode !== "combined") return saleFail();
  if (d.mode === "combined") {
    if (d.making !== null || d.profit !== null) return saleFail();
    decimal(d.combined);
  } else {
    if (
      d.combined !== null ||
      typeof d.making !== "string" ||
      typeof d.profit !== "string"
    )
      return saleFail();
    try {
      manualWeightDecimal(
        d.making,
        manualWeightInputPolicy.workshopMakingYwayStep,
      );
      manualWeightDecimal(d.profit, manualWeightInputPolicy.shopProfitYwayStep);
    } catch {
      return saleFail();
    }
  }
  for (const key of ["stoneCharge", "extraCharge", "discount"]) decimal(d[key]);
  if (d.negotiated !== null) wholeSaleMmk(d.negotiated);
  return freezeInventory(d as unknown as SalePricingInput);
}
export function subtractSale(
  left: ExactRational,
  right: ExactRational,
): ExactRational {
  return addExact(
    left,
    exactRational((-BigInt(right.numerator)).toString(), right.denominator),
  );
}
export function roundJewelrySubtotal(value: ExactRational): ExactRational {
  const exact = exactRational(value.numerator, value.denominator);
  const increment = BigInt(CHECKOUT_POLICY.roundMmk);
  const n = BigInt(exact.numerator),
    d = BigInt(exact.denominator) * increment;
  let whole = n / d,
    remainder = n % d;
  if (remainder < 0n) {
    whole -= 1n;
    remainder += d;
  }
  return exactRational(
    ((whole + (remainder * 2n >= d ? 1n : 0n)) * increment).toString(),
    "1",
  );
}
export interface SaleCheckout {
  readonly policy: typeof CHECKOUT_POLICY;
  readonly physicalGrams: ExactRational;
  readonly physicalYway: ExactRational;
  readonly allowanceYway: ExactRational;
  readonly sellingYway: ExactRational;
  readonly goldMmk: ExactRational;
  readonly stoneCharge: ExactRational;
  readonly extraCharge: ExactRational;
  readonly discount: ExactRational;
  readonly subtotal: ExactRational;
  readonly defaultRounded: ExactRational;
  readonly roundingDifference: ExactRational;
  readonly negotiatedAdjustment: ExactRational;
  readonly payable: ExactRational;
}
export function calculateSaleCheckout(
  itemInput: InventoryRegistration,
  rateInput: RateEntry,
  pricingInput: SalePricingInput,
  capturedAtUtc: string,
): SaleCheckout {
  try {
    instant(capturedAtUtc);
    const item = captureInventoryRegistration(
      saleData(itemInput) as InventoryRegistration,
    );
    const rate = saleData(rateInput) as RateEntry;
    const pricing = captureSalePricing(pricingInput);
    const quote = rate.current?.quote;
    if (
      !item.purity ||
      !quote ||
      quote.rateType !== "SHOP_SELL" ||
      item.branchId !== quote.branchId ||
      !sameContent(definition(item.purity), definition(quote.purity))
    )
      return saleFail("sale_unavailable");
    assertSameWeightStandard(item.weightStandard, quote.weightStandard);
    const physicalGrams = requireInventoryNetGoldGrams(item);
    const physicalYway = convertWeightValue(
      physicalGrams,
      "gram",
      "yway",
      item.weightStandard,
    );
    const allowanceYway =
      pricing.mode === "combined"
        ? decimal(pricing.combined)
        : addExact(decimal(pricing.making), decimal(pricing.profit));
    const sellingYway = addExact(physicalYway, allowanceYway);
    const goldMmk =
      pricing.mode === "combined"
        ? multiplyExact(
            quote.mmkPerKyattha,
            convertWeightValue(
              sellingYway,
              "yway",
              "kyattha",
              quote.weightStandard,
            ),
          )
        : calculateJewelryGoldBasedPrice({
            branchId: item.branchId,
            itemPurity: item.purity,
            itemWeights: {
              itemId: item.id,
              physicalNetGoldWeight: createPhysicalNetGoldWeight(
                physicalYway,
                "yway",
                item.weightStandard,
              ),
              workshopMakingEquivalentWeight:
                createWorkshopMakingEquivalentWeight(
                  decimal(pricing.making),
                  item.weightStandard,
                ),
              shopProfitEquivalentWeight: createShopProfitEquivalentWeight(
                decimal(pricing.profit),
                item.weightStandard,
              ),
            },
            rateMatrix: createPurityPurposeRateMatrix([
              capturePurposeRateSnapshot(
                quote as PurposeGoldRate<"SHOP_SELL">,
                capturedAtUtc,
              ),
            ]),
          }).goldBasedPriceMmk;
    const stoneCharge = decimal(pricing.stoneCharge),
      extraCharge = decimal(pricing.extraCharge),
      discount = decimal(pricing.discount);
    const subtotal = subtractSale(
      addExact(addExact(goldMmk, stoneCharge), extraCharge),
      discount,
    );
    const defaultRounded = roundJewelrySubtotal(subtotal);
    const payable =
      pricing.negotiated === null
        ? defaultRounded
        : wholeSaleMmk(pricing.negotiated);
    if (BigInt(payable.numerator) < 0n) return saleFail();
    return freezeInventory({
      policy: CHECKOUT_POLICY,
      physicalGrams,
      physicalYway,
      allowanceYway,
      sellingYway,
      goldMmk,
      stoneCharge,
      extraCharge,
      discount,
      subtotal,
      defaultRounded,
      roundingDifference: subtractSale(defaultRounded, subtotal),
      negotiatedAdjustment: subtractSale(payable, defaultRounded),
      payable,
    });
  } catch (error) {
    if (error instanceof SaleError) throw error;
    return saleFail();
  }
}
export interface SaleReview {
  readonly item: InventoryRegistration;
  readonly rate: RateEntry;
  readonly pricing: SalePricingInput;
  readonly checkout: SaleCheckout;
  readonly atUtc: string;
}
export function captureSaleReview(value: unknown): SaleReview {
  const d = saleFields(value, ["item", "rate", "pricing", "checkout", "atUtc"]);
  const item = captureInventoryRegistration(d.item as InventoryRegistration),
    rate = d.rate as RateEntry;
  if (
    !item.purity ||
    !rate.current ||
    !rate.publication ||
    !rate.confirmation ||
    rate.valid !== true ||
    rate.purpose !== "SHOP_SELL" ||
    rate.purityGradeId !== item.purity.id
  )
    return saleFail();
  resolveCurrentShopRate(
    { branchId: item.branchId, purity: item.purity, purpose: "SHOP_SELL" },
    rate.current,
    rate.publication,
    rate.confirmation,
    d.atUtc as string,
  );
  const pricing = captureSalePricing(d.pricing),
    checkout = calculateSaleCheckout(item, rate, pricing, d.atUtc as string);
  if (!sameContent(checkout, d.checkout)) return saleFail();
  return freezeInventory({
    item,
    rate,
    pricing,
    checkout,
    atUtc: d.atUtc as string,
  });
}
export interface SaleCustomer {
  readonly name: string;
  readonly address: string;
  readonly phone: string | null;
}
export interface SalePayment {
  readonly cash: string;
  readonly tender: string;
  readonly mmqr: string;
  readonly bank: string;
  readonly provider: string | null;
  readonly electronicReceived: boolean;
}
export interface SaleCommand {
  readonly exchange?: import("./exchangeBinding").ExchangeBinding;
  readonly operation: "finalize_jewelry_sale";
  readonly retryId: string;
  readonly review: SaleReview;
  readonly customer: SaleCustomer;
  readonly payment: SalePayment;
}
export function captureSaleCommand(
  value: unknown,
  binding?: import("./exchangeBinding").ExchangeBinding,
): SaleCommand {
  try {
    if (binding) binding = captureExchangeBinding(binding);
    const d = saleFields(value, [
      "operation",
      "retryId",
      "review",
      "customer",
      "payment",
      ...(binding ? ["exchange"] : []),
    ]);
    if (d.operation !== "finalize_jewelry_sale") return saleFail();
    const customer = saleFields(d.customer, ["name", "address", "phone"]);
    saleText(customer.name);
    saleText(customer.address, 300);
    if (customer.phone !== null) saleText(customer.phone, 80);
    const payment = saleFields(d.payment, [
      "cash",
      "tender",
      "mmqr",
      "bank",
      "provider",
      "electronicReceived",
    ]);
    for (const key of ["cash", "tender", "mmqr", "bank"])
      wholeSaleMmk(payment[key]);
    if (payment.provider !== null) saleText(payment.provider, 100);
    if (typeof payment.electronicReceived !== "boolean") return saleFail();
    if (
      binding &&
      (binding.id !== d.retryId || !sameContent(d.exchange, binding))
    )
      return saleFail();
    const command: SaleCommand = freezeInventory({
      ...(binding ? { exchange: binding } : {}),
      operation: "finalize_jewelry_sale",
      retryId: saleId(d.retryId),
      review: captureSaleReview(d.review),
      customer: customer as unknown as SaleCustomer,
      payment: payment as unknown as SalePayment,
    });
    validateSalePayment(
      command.payment,
      command.review.checkout.payable,
      binding ? exactDecimal(binding.offset) : undefined,
    );
    serializeSale(command);
    return command;
  } catch (error) {
    if (error instanceof SaleError) throw error;
    return saleFail();
  }
}
export function validateSalePayment(
  payment: SalePayment,
  payable: ExactRational,
  offset: ExactRational = exactDecimal("0"),
) {
  const cash = wholeSaleMmk(payment.cash),
    tender = wholeSaleMmk(payment.tender),
    mmqr = wholeSaleMmk(payment.mmqr),
    bank = wholeSaleMmk(payment.bank);
  if (
    compareExact(
      addExact(addExact(addExact(cash, mmqr), bank), offset),
      payable,
    ) !== 0 ||
    compareExact(tender, cash) < 0 ||
    (compareExact(addExact(mmqr, bank), exactDecimal("0")) > 0 &&
      payment.electronicReceived !== true)
  )
    return saleFail();
  return freezeInventory({
    cash,
    tender,
    change: subtractSale(tender, cash),
    mmqr,
    bank,
    electronicReceived: payment.electronicReceived,
    provider: payment.provider,
  });
}
