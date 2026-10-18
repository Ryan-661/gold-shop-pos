import type {
  IntakeSource,
  InventoryDraft,
  InventoryMeasurementName,
  ManualInventoryMeasurement,
} from "../core/gold/inventoryRegistration";

export interface InventoryMeasurementForm {
  readonly known: boolean;
  readonly unit: "gram" | "traditional";
  readonly grams: string;
  readonly kyattha: string;
  readonly pae: string;
  readonly yway: string;
}
export interface InventoryForm {
  readonly source: IntakeSource | "";
  readonly title: string;
  readonly purityId: string;
  readonly location: string;
  readonly supplierNote: string;
  readonly note: string;
  readonly workshopCostMmk: string;
  readonly makingYway: string;
  readonly profitYway: string;
  readonly measurements: Readonly<
    Record<InventoryMeasurementName, InventoryMeasurementForm>
  >;
}
function measurement(
  source: ManualInventoryMeasurement | null,
): InventoryMeasurementForm {
  return {
    known: source !== null,
    unit: source?.unit ?? "gram",
    grams: source?.unit === "gram" ? source.enteredText : "",
    kyattha: source?.unit === "traditional" ? source.components.kyattha : "0",
    pae: source?.unit === "traditional" ? source.components.pae : "0",
    yway: source?.unit === "traditional" ? source.components.yway : "",
  };
}
export function inventoryForm(draft?: InventoryDraft): InventoryForm {
  return {
    source: draft?.source ?? "",
    title: draft?.title ?? "",
    purityId: draft?.purityId ?? "",
    location: draft?.location ?? "",
    supplierNote: draft?.supplierNote ?? "",
    note: draft?.note ?? "",
    workshopCostMmk: draft?.workshopCostMmk ?? "",
    makingYway: draft?.makingYway ?? "",
    profitYway: draft?.profitYway ?? "",
    measurements: {
      gross: measurement(draft?.measurements.gross ?? null),
      stone: measurement(draft?.measurements.stone ?? null),
      netGold: measurement(draft?.measurements.netGold ?? null),
    },
  };
}
export function inventoryDraftFromForm(form: InventoryForm): unknown {
  const optional = (value: string) => (value.trim() === "" ? null : value);
  const weight = (
    value: InventoryMeasurementForm,
  ): ManualInventoryMeasurement | null =>
    !value.known
      ? null
      : value.unit === "gram"
        ? { unit: "gram", enteredText: value.grams }
        : {
            unit: "traditional",
            components: {
              kyattha: value.kyattha,
              pae: value.pae,
              yway: value.yway,
            },
          };
  return {
    source: form.source,
    title: form.title,
    purityId: optional(form.purityId),
    location: optional(form.location),
    supplierNote: optional(form.supplierNote),
    note: optional(form.note),
    workshopCostMmk: optional(form.workshopCostMmk),
    makingYway: optional(form.makingYway),
    profitYway: optional(form.profitYway),
    measurements: {
      gross: weight(form.measurements.gross),
      stone: weight(form.measurements.stone),
      netGold: weight(form.measurements.netGold),
    },
  };
}
