import {
  capturePawnCommand,
  pawnMoney,
  pawnMeasurements,
  type PawnOperation,
  type PawnCommand,
} from "../core/pawn/desk";
import type { PawnDetail } from "../services/pawnDesk";
import {
  physicalMeasurementForm,
  physicalMeasurementFromForm,
  type InventoryMeasurementForm,
} from "./inventoryForm";
import type { InventoryMeasurementName } from "../core/gold/inventoryRegistration";
export interface PawnForm {
  readonly name: string;
  readonly address: string;
  readonly phone: string;
  readonly description: string;
  readonly location: string;
  readonly purityId: string;
  readonly principal: string;
  readonly measurements: Readonly<
    Record<InventoryMeasurementName, InventoryMeasurementForm>
  >;
  readonly operation: PawnOperation;
  readonly principalIntent: string;
  readonly settleInterest: boolean;
  readonly cash: string;
  readonly tender: string;
  readonly mmqr: string;
  readonly bank: string;
  readonly electronicVerified: boolean;
  readonly originalTicketVerified: boolean;
  readonly customerVerified: boolean;
}
export function pawnForm(detail: PawnDetail | null = null): PawnForm {
  const d = detail?.state.contract.draft;
  return {
    name: d?.customer.name ?? "",
    address: d?.customer.address ?? "",
    phone: d?.customer.phone ?? "",
    description: d?.description ?? "",
    location: d?.location ?? "",
    purityId: d?.purityId ?? "15-pae",
    principal: d?.principal ?? "",
    measurements: {
      gross: physicalMeasurementForm(d?.measurements.gross ?? null),
      stone: physicalMeasurementForm(d?.measurements.stone ?? null),
      netGold: physicalMeasurementForm(d?.measurements.netGold ?? null),
    },
    operation: !detail
      ? "create"
      : detail.assessment.status === "paid_awaiting_return"
        ? "return"
        : "payment",
    principalIntent: "0",
    settleInterest: true,
    cash: "0",
    tender: "0",
    mmqr: "0",
    bank: "0",
    electronicVerified: false,
    originalTicketVerified: false,
    customerVerified: false,
  };
}
export function pawnCommandFromForm(
  form: PawnForm,
  detail: PawnDetail | null,
  date: string,
  ids: { retryId: string; contractId: string },
): PawnCommand {
  const measurements = {
    gross: physicalMeasurementFromForm(form.measurements.gross),
    stone: physicalMeasurementFromForm(form.measurements.stone),
    netGold: physicalMeasurementFromForm(form.measurements.netGold),
  };
  if (form.operation === "create") pawnMeasurements(measurements);
  return capturePawnCommand({
    retryId: ids.retryId,
    contractId: detail?.state.contract.id ?? ids.contractId,
    operation: form.operation,
    expectedRevision: detail?.state.revision ?? "0",
    date,
    draft:
      form.operation === "create"
        ? {
            customer: {
              name: form.name,
              address: form.address,
              phone: form.phone.trim() ? form.phone : null,
            },
            description: form.description,
            location: form.location,
            purityId: form.purityId || null,
            principal: form.principal,
            measurements,
          }
        : null,
    payment:
      form.operation === "return"
        ? null
        : {
            cash: form.cash,
            tender: form.tender,
            mmqr: form.mmqr,
            bank: form.bank,
            electronicVerified: form.electronicVerified,
          },
    principalIntent: form.operation === "payment" ? form.principalIntent : "0",
    settleInterest: form.operation === "payment" ? form.settleInterest : true,
    originalTicketVerified:
      form.operation === "return" && form.originalTicketVerified,
    customerVerified: form.operation === "return" && form.customerVerified,
  });
}
/** Convenience estimate only; trusted storage recomputes and validates every allocation. */
export function pawnSuggestedCash(
  form: PawnForm,
  detail: PawnDetail | null,
): string {
  if (form.operation === "create") return pawnMoney(form.principal, true);
  if (form.operation === "return") return "0";
  if (!detail) throw new Error("invalid_pawn_input");
  if (form.operation === "payment" && !form.settleInterest)
    return pawnMoney(form.cash);
  const principal =
    form.operation === "redeem"
      ? detail.state.principal
      : form.operation === "payment"
        ? pawnMoney(form.principalIntent)
        : "0";
  return (
    BigInt(detail.assessment.roundedInterest) + BigInt(principal)
  ).toString();
}
export function pawnFieldId(field: string, form: PawnForm): string {
  const [name, component] = field.split(".");
  if (name === "gross" || name === "stone" || name === "netGold")
    return `pawn-${name}-${!form.measurements[name].known ? "known" : form.measurements[name].unit === "gram" ? "grams" : (component ?? "yway")}`;
  if (name === "measurements") {
    const name =
      (["netGold", "stone", "gross"] as const).find(
        (k) => form.measurements[k].known,
      ) ?? "gross";
    return pawnFieldId(name, form);
  }
  if (name === "amount")
    return form.operation === "create" ? "pawn-principal" : "pawn-cash";
  return `pawn-${["name", "address", "phone", "description", "location", "purityId"].includes(name ?? "") ? name : form.operation === "create" ? "name" : "cash"}`;
}
