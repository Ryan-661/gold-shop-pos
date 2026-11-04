import { type ExactRational } from "../common";
import { freezeInventory } from "./inventoryRegistration";
import { sameContent, instant, later } from "./shopRateEvidence";
import { myanmarRateDate } from "./shopRateDay";
import { captureBuybackReview, type BuybackReview } from "./customerBuyback";
import {
  captureExchangeBinding,
  type ExchangeBinding,
} from "./exchangeBinding";
import {
  captureSaleReview,
  saleFields,
  saleId,
  saleText,
  wholeSaleMmk,
  serializeSale,
  type SaleReview,
  type SaleCustomer,
  type SaleCommand,
} from "./jewelryCheckout";
import type { BuybackCommand } from "./customerBuyback";

export type ExchangeCode =
  | "invalid_exchange"
  | "exchange_disabled"
  | "exchange_conflict"
  | "exchange_stale"
  | "exchange_storage_unavailable"
  | "authorization_denied";
export class ExchangeError extends Error {
  constructor(readonly code: ExchangeCode = "invalid_exchange") {
    super(code);
  }
}
export function exchangeFail(code: ExchangeCode = "invalid_exchange"): never {
  throw new ExchangeError(code);
}
function guard<T>(work: () => T): T {
  try {
    return work();
  } catch (e) {
    if (e instanceof ExchangeError) throw e;
    return exchangeFail();
  }
}
export interface ExchangeAmounts {
  readonly sale: string;
  readonly buyback: string;
  readonly offset: string;
  readonly net: string;
  readonly customerPays: string;
  readonly shopPays: string;
  readonly direction: "customer_pays" | "shop_pays" | "no_payment";
}
export function exchangeAmounts(
  sale: ExactRational,
  buyback: ExactRational,
): ExchangeAmounts {
  return guard(() => {
    const sr = saleFields(sale, ["numerator", "denominator"]),
      br = saleFields(buyback, ["numerator", "denominator"]);
    const s = wholeSaleMmk(sr.numerator),
      b = wholeSaleMmk(br.numerator);
    if (
      sr.denominator !== "1" ||
      br.denominator !== "1" ||
      BigInt(s.numerator) <= 0n ||
      BigInt(b.numerator) <= 0n
    )
      return exchangeFail();
    const a = BigInt(s.numerator),
      z = BigInt(b.numerator),
      net = a - z;
    return freezeInventory({
      sale: a.toString(),
      buyback: z.toString(),
      offset: (a < z ? a : z).toString(),
      net: net.toString(),
      customerPays: (net > 0n ? net : 0n).toString(),
      shopPays: (net < 0n ? -net : 0n).toString(),
      direction:
        net > 0n ? "customer_pays" : net < 0n ? "shop_pays" : "no_payment",
    });
  });
}
export interface ExchangeReview {
  readonly sale: SaleReview;
  readonly buyback: BuybackReview;
  readonly amounts: ExchangeAmounts;
  readonly atUtc: string;
}
export function exchangeReview(
  sale: unknown,
  buyback: unknown,
  atUtc: string,
): ExchangeReview {
  return guard(() => {
    instant(atUtc);
    const s = captureSaleReview(sale),
      b = captureBuybackReview(buyback);
    if (
      (s.item.purity?.id !== "15-pae" && s.item.purity?.id !== "16-pae") ||
      s.pricing.mode !== "combined" ||
      s.item.branchId !== b.rate.current!.quote.branchId ||
      myanmarRateDate(s.atUtc) !== myanmarRateDate(atUtc) ||
      b.date !== myanmarRateDate(atUtc) ||
      later(instant(s.atUtc), instant(atUtc)) ||
      later(instant(b.atUtc), instant(atUtc))
    )
      return exchangeFail("exchange_stale");
    return freezeInventory({
      sale: s,
      buyback: b,
      amounts: exchangeAmounts(s.checkout.payable, b.calculation.payableMmk),
      atUtc,
    });
  });
}
export interface ExchangePayment {
  readonly cash: string;
  readonly tender: string;
  readonly mmqr: string;
  readonly bank: string;
  readonly provider: string | null;
  readonly electronicVerified: boolean;
  readonly completed: boolean;
}
export interface ExchangeCommand {
  readonly retryId: string;
  readonly review: ExchangeReview;
  readonly customer: SaleCustomer;
  readonly sellerEntitled: true;
  readonly newItemVerified: true;
  readonly payment: ExchangePayment;
}
export function captureExchangeCommand(input: unknown): ExchangeCommand {
  return guard(() => {
    const d = saleFields(input, [
      "retryId",
      "review",
      "customer",
      "sellerEntitled",
      "newItemVerified",
      "payment",
    ]);
    const raw = saleFields(d.review, ["sale", "buyback", "amounts", "atUtc"]);
    const r = exchangeReview(raw.sale, raw.buyback, raw.atUtc as string);
    if (
      !sameContent(raw, r) ||
      d.sellerEntitled !== true ||
      d.newItemVerified !== true
    )
      return exchangeFail();
    const customer = saleFields(d.customer, ["name", "address", "phone"]);
    saleText(customer.name);
    saleText(customer.address, 300);
    if (customer.phone !== null) saleText(customer.phone, 80);
    const p = saleFields(d.payment, [
      "cash",
      "tender",
      "mmqr",
      "bank",
      "provider",
      "electronicVerified",
      "completed",
    ]);
    const amounts = ["cash", "tender", "mmqr", "bank"].map((k) =>
      BigInt(wholeSaleMmk(p[k]).numerator),
    );
    const [cash, tender, mmqr, bank] = amounts as [
      bigint,
      bigint,
      bigint,
      bigint,
    ];
    const due = BigInt(r.amounts.customerPays) + BigInt(r.amounts.shopPays);
    if (p.provider !== null) saleText(p.provider, 100);
    if (
      typeof p.electronicVerified !== "boolean" ||
      p.completed !== due > 0n ||
      cash + mmqr + bank !== due ||
      tender < cash ||
      (r.amounts.direction !== "customer_pays" && tender !== cash) ||
      (mmqr + bank > 0n && p.electronicVerified !== true) ||
      (mmqr + bank === 0n && p.electronicVerified !== false)
    )
      return exchangeFail();
    const c = freezeInventory({
      retryId: saleId(d.retryId),
      review: r,
      customer: customer as unknown as SaleCustomer,
      sellerEntitled: true as const,
      newItemVerified: true as const,
      payment: p as unknown as ExchangePayment,
    });
    serializeSale(c);
    return c;
  });
}
export function exchangeLegs(c: ExchangeCommand): {
  binding: ExchangeBinding;
  sale: SaleCommand;
  buyback: BuybackCommand;
} {
  const command = captureExchangeCommand(c),
    a = command.review.amounts,
    p = command.payment;
  const binding = captureExchangeBinding({
    version: "GOLD-EXCHANGE-V1",
    id: command.retryId,
    offset: a.offset,
  });
  const incoming = a.direction === "customer_pays",
    outgoing = a.direction === "shop_pays";
  return freezeInventory({
    binding,
    sale: {
      operation: "finalize_jewelry_sale",
      retryId: command.retryId,
      review: command.review.sale,
      customer: command.customer,
      exchange: binding,
      payment: {
        cash: incoming ? p.cash : "0",
        tender: incoming ? p.tender : "0",
        mmqr: incoming ? p.mmqr : "0",
        bank: incoming ? p.bank : "0",
        provider: incoming ? p.provider : null,
        electronicReceived: incoming ? p.electronicVerified : false,
      },
    },
    buyback: {
      retryId: command.retryId,
      review: command.review.buyback,
      customer: command.customer,
      exchange: binding,
      sellerEntitled: true,
      payment: {
        cash: outgoing ? p.cash : "0",
        mmqr: outgoing ? p.mmqr : "0",
        bank: outgoing ? p.bank : "0",
        provider: outgoing ? p.provider : null,
        electronicVerified: outgoing ? p.electronicVerified : false,
        payoutCompleted: outgoing ? p.completed : false,
      },
    },
  });
}
export function exchangeChange(c: ExchangeCommand): string {
  const p = captureExchangeCommand(c).payment;
  return (
    BigInt(wholeSaleMmk(p.tender).numerator) -
    BigInt(wholeSaleMmk(p.cash).numerator)
  ).toString();
}
