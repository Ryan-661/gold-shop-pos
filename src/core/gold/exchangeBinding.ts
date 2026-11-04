import { saleFields, saleId, saleFail } from "./jewelryCheckout";

/** Non-cash settlement, accepted only with a trusted linked-record context. */
export interface ExchangeBinding {
  readonly version: "GOLD-EXCHANGE-V1";
  readonly id: string;
  readonly offset: string;
}
export function captureExchangeBinding(input: unknown): ExchangeBinding {
  const d = saleFields(input, ["version", "id", "offset"]);
  if (
    d.version !== "GOLD-EXCHANGE-V1" ||
    typeof d.offset !== "string" ||
    !/^[1-9][0-9]{0,63}$/.test(d.offset)
  )
    return saleFail();
  return Object.freeze({
    version: "GOLD-EXCHANGE-V1",
    id: saleId(d.id),
    offset: d.offset,
  });
}
