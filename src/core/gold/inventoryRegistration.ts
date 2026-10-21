import {
  addExact,
  compareExact,
  exactDecimal,
  exactRational,
  type ExactRational,
} from "../common";
import {
  manualWeightDecimal,
  normalizeWeightDigits as normalizePreviewDigits,
  manualWeightInputPolicy as previewWeightInputPolicy,
} from "./manualWeightInput";
import {
  captureWeightStandard,
  MY_GOLD_WEIGHT_STANDARD,
  type WeightStandardSnapshot,
} from "./weightStandard";
import {
  convertMeasuredWeight,
  traditionalToTotalYway,
  type WeightConversionSnapshot,
} from "./weightConversion";
import { parseMeasuredWeight } from "./weight";
import { verifyConvertedWeight } from "./weightVerification";
import { createConfirmedPurityCatalog } from "./purityCatalog";
import { capturePurityGradeSnapshot, type PurityGradeSnapshot } from "./purity";
import { instant, sameContent } from "./shopRateEvidence";

// Engineering bounds for this registration envelope, not shop weight/range rules.
export const inventoryLimits = Object.freeze({
  version: "1",
  numericText: 64,
  title: 160,
  location: 160,
  supplierNote: 300,
  note: 1000,
  evidenceBytes: 32768,
  pageSize: 50,
});
export type IntakeSource = "EXISTING_STOCK" | "NEW_INTAKE";
export type InventoryMeasurementName = "gross" | "stone" | "netGold";
export const inventoryMeasurementNames = ["gross", "stone", "netGold"] as const;
export const inventoryTraditionalComponents = [
  "kyattha",
  "pae",
  "yway",
] as const;
export type InventoryTraditionalComponent =
  (typeof inventoryTraditionalComponents)[number];
export type ManualInventoryMeasurement =
  | { readonly unit: "gram"; readonly enteredText: string }
  | {
      readonly unit: "traditional";
      readonly components: {
        readonly kyattha: string;
        readonly pae: string;
        readonly yway: string;
      };
    };
export interface InventoryDraft {
  readonly source: IntakeSource;
  readonly title: string;
  readonly purityId: string | null;
  readonly location: string | null;
  readonly supplierNote: string | null;
  readonly note: string | null;
  readonly measurements: Readonly<
    Record<InventoryMeasurementName, ManualInventoryMeasurement | null>
  >;
  readonly workshopCostMmk: string | null;
  readonly makingYway: string | null;
  readonly profitYway: string | null;
}
export interface InventoryMeasurement {
  readonly source: ManualInventoryMeasurement;
  readonly conversion: WeightConversionSnapshot;
}
export interface InventoryRegistration {
  readonly schemaVersion: "INVENTORY-REGISTRATION-V1";
  readonly id: string;
  readonly lookupCode: string;
  readonly ownership: "shop";
  readonly state: "registered";
  readonly branchId: string;
  readonly deviceId: string;
  readonly actorId: string;
  readonly registeredAtUtc: string;
  readonly draft: InventoryDraft;
  readonly purity: PurityGradeSnapshot | null;
  readonly weightStandard: WeightStandardSnapshot;
  readonly sourceInputPolicy: typeof previewWeightInputPolicy;
  readonly measurements: Readonly<
    Record<InventoryMeasurementName, InventoryMeasurement | null>
  >;
  readonly workshopCostMmk: ExactRational | null;
  readonly makingEquivalentYway: ExactRational | null;
  readonly profitEquivalentYway: ExactRational | null;
}
export class InventoryInputError extends Error {
  readonly field: string;
  readonly component: InventoryTraditionalComponent | undefined;
  constructor(field = "record", component?: InventoryTraditionalComponent) {
    super("invalid_inventory_input");
    this.field = field;
    this.component = component;
  }
}
function invalid(
  field: string,
  component?: InventoryTraditionalComponent,
): never {
  throw new InventoryInputError(field, component);
}

/** Bounded own-data copy before asynchronous work or conversion. No accessors. */
export function inventoryData(
  value: unknown,
  depth = 0,
  budget = { nodes: 0 },
): unknown {
  if (++budget.nodes > 256 || depth > 12) invalid("record");
  if (value === null || typeof value === "boolean") return value;
  if (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    value <= 10000
  )
    return value;
  if (typeof value === "string") {
    if (value.length > 4096) invalid("record");
    return value;
  }
  if (typeof value !== "object" || Array.isArray(value)) invalid("record");
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== null && prototype !== Object.prototype) invalid("record");
  const descriptors = Object.getOwnPropertyDescriptors(value);
  const keys = Reflect.ownKeys(descriptors);
  if (keys.length > 32) invalid("record");
  const copied: Record<string, unknown> = Object.create(null);
  for (const key of keys) {
    if (typeof key !== "string" || !Object.hasOwn(descriptors, key))
      invalid("record");
    const entry = descriptors[key]!;
    if (!Object.hasOwn(entry, "value")) invalid(key);
    copied[key] = inventoryData(entry.value, depth + 1, budget);
  }
  return copied;
}
export function inventoryFields(
  value: unknown,
  names: readonly string[],
): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    invalid("record");
  const data = value as Record<string, unknown>;
  if (
    Object.keys(data).length !== names.length ||
    names.some((key) => !Object.hasOwn(data, key))
  )
    invalid("record");
  return data;
}
export function inventoryText(
  value: unknown,
  field: string,
  maximum = 160,
): string {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > maximum ||
    value.includes("\0")
  )
    invalid(field);
  return value;
}
export function freezeInventory<T>(value: T): T {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) freezeInventory(child);
    Object.freeze(value);
  }
  return value;
}
function optionalText(
  value: unknown,
  field: string,
  maximum: number,
): string | null {
  return value === null ? null : inventoryText(value, field, maximum);
}
function numeric(
  value: unknown,
  field: string,
  component?: InventoryTraditionalComponent,
): string {
  try {
    return inventoryText(value, field, inventoryLimits.numericText);
  } catch {
    return invalid(field, component);
  }
}
function manual(
  value: unknown,
  field: string,
): ManualInventoryMeasurement | null {
  if (value === null) return null;
  const raw = value as Record<string, unknown>;
  if (raw.unit === "gram") {
    const data = inventoryFields(raw, ["unit", "enteredText"]);
    return { unit: "gram", enteredText: numeric(data.enteredText, field) };
  }
  const data = inventoryFields(raw, ["unit", "components"]);
  if (data.unit !== "traditional") invalid(field);
  const components = inventoryFields(data.components, [
    "kyattha",
    "pae",
    "yway",
  ]);
  return {
    unit: "traditional",
    components: {
      kyattha: numeric(components.kyattha, field, "kyattha"),
      pae: numeric(components.pae, field, "pae"),
      yway: numeric(components.yway, field, "yway"),
    },
  };
}
export function captureInventoryDraft(value: unknown): InventoryDraft {
  const data = inventoryFields(inventoryData(value), [
    "source",
    "title",
    "purityId",
    "location",
    "supplierNote",
    "note",
    "measurements",
    "workshopCostMmk",
    "makingYway",
    "profitYway",
  ]);
  if (data.source !== "EXISTING_STOCK" && data.source !== "NEW_INTAKE")
    invalid("source");
  const weights = inventoryFields(data.measurements, inventoryMeasurementNames);
  return freezeInventory({
    source: data.source,
    title: inventoryText(data.title, "title", inventoryLimits.title),
    purityId: optionalText(data.purityId, "purityId", 64),
    location: optionalText(data.location, "location", inventoryLimits.location),
    supplierNote: optionalText(
      data.supplierNote,
      "supplierNote",
      inventoryLimits.supplierNote,
    ),
    note: optionalText(data.note, "note", inventoryLimits.note),
    measurements: {
      gross: manual(weights.gross, "gross"),
      stone: manual(weights.stone, "stone"),
      netGold: manual(weights.netGold, "netGold"),
    },
    workshopCostMmk: optionalText(
      data.workshopCostMmk,
      "workshopCostMmk",
      inventoryLimits.numericText,
    ),
    makingYway: optionalText(
      data.makingYway,
      "makingYway",
      inventoryLimits.numericText,
    ),
    profitYway: optionalText(
      data.profitYway,
      "profitYway",
      inventoryLimits.numericText,
    ),
  });
}
function measured(
  source: ManualInventoryMeasurement,
  standard: WeightStandardSnapshot,
  field: InventoryMeasurementName,
): InventoryMeasurement {
  let original;
  if (source.unit === "gram") {
    manualWeightDecimal(
      source.enteredText,
      previewWeightInputPolicy.physicalGramStep,
      previewWeightInputPolicy.physicalGramDecimalPlaces,
    );
    original = parseMeasuredWeight(
      normalizePreviewDigits(source.enteredText).trim(),
      "gram",
      "0.001",
    );
  } else {
    const c = source.components;
    function component<T>(
      key: InventoryTraditionalComponent,
      read: () => T,
    ): T {
      try {
        return read();
      } catch {
        return invalid(field, key);
      }
    }
    // Reuse the whole-component engine in input order without changing its API
    // or losing which source reading failed. All composition remains exact.
    const kyattha = component("kyattha", () =>
      traditionalToTotalYway(
        {
          kyattha: normalizePreviewDigits(c.kyattha).trim(),
          pae: "0",
          yway: "0",
        },
        standard,
      ),
    );
    const pae = component("pae", () =>
      traditionalToTotalYway(
        { kyattha: "0", pae: normalizePreviewDigits(c.pae).trim(), yway: "0" },
        standard,
      ),
    );
    const yway = component("yway", () =>
      manualWeightDecimal(c.yway, previewWeightInputPolicy.physicalYwayStep),
    );
    const total = addExact(addExact(kyattha, pae), yway);
    const tenths = (BigInt(total.numerator) * 10n) / BigInt(total.denominator);
    // A normalized scalar for the existing engine; original components stay separate.
    original = parseMeasuredWeight(
      `${tenths / 10n}.${tenths % 10n}`,
      "yway",
      "0.1",
    );
  }
  const conversion = convertMeasuredWeight(original, "gram", standard);
  verifyConvertedWeight(conversion);
  return { source, conversion };
}
export function normalizeInventoryDraft(
  draftInput: unknown,
  standardInput: WeightStandardSnapshot = MY_GOLD_WEIGHT_STANDARD,
) {
  const draft = captureInventoryDraft(draftInput);
  const weightStandard = captureWeightStandard(standardInput);
  const weights = normalizePhysicalMeasurements(
    draft.measurements,
    weightStandard,
  );
  function equivalent(raw: string | null, field: string, step: string) {
    try {
      return raw === null ? null : manualWeightDecimal(raw, step);
    } catch {
      return invalid(field);
    }
  }
  let workshopCostMmk = null;
  try {
    if (draft.workshopCostMmk !== null) {
      workshopCostMmk = exactDecimal(
        normalizePreviewDigits(draft.workshopCostMmk).trim(),
      );
      if (BigInt(workshopCostMmk.numerator) < 0n) invalid("workshopCostMmk");
    }
  } catch {
    invalid("workshopCostMmk");
  }
  return freezeInventory({
    draft,
    weightStandard,
    measurements: weights,
    workshopCostMmk,
    makingEquivalentYway: equivalent(
      draft.makingYway,
      "makingYway",
      previewWeightInputPolicy.workshopMakingYwayStep,
    ),
    profitEquivalentYway: equivalent(
      draft.profitYway,
      "profitYway",
      previewWeightInputPolicy.shopProfitYwayStep,
    ),
  });
}

/** Physical source validation/conversion shared with customer collateral; no ownership record. */
export function capturePhysicalMeasurements(input: unknown) {
  const data = inventoryFields(inventoryData(input), inventoryMeasurementNames);
  return freezeInventory(
    Object.fromEntries(
      inventoryMeasurementNames.map((name) => [name, manual(data[name], name)]),
    ) as Record<InventoryMeasurementName, ManualInventoryMeasurement | null>,
  );
}
export function normalizePhysicalMeasurements(
  input: unknown,
  standardInput: WeightStandardSnapshot = MY_GOLD_WEIGHT_STANDARD,
) {
  const sources = capturePhysicalMeasurements(input);
  const weightStandard = captureWeightStandard(standardInput);
  const weights = { gross: null, stone: null, netGold: null } as Record<
    InventoryMeasurementName,
    InventoryMeasurement | null
  >;
  for (const field of inventoryMeasurementNames) {
    try {
      const source = sources[field];
      weights[field] =
        source === null ? null : measured(source, weightStandard, field);
    } catch (error) {
      if (
        error instanceof InventoryInputError &&
        error.field === field &&
        error.component !== undefined
      )
        throw error;
      invalid(field);
    }
  }
  const gross = weights.gross?.conversion.exactValue;
  if (gross && BigInt(gross.numerator) <= 0n) invalid("gross");
  if (gross) {
    for (const field of ["stone", "netGold"] as const) {
      const amount = weights[field]?.conversion.exactValue;
      if (amount && compareExact(amount, gross) > 0) invalid(field);
    }
    if (
      weights.stone &&
      weights.netGold &&
      compareExact(
        addExact(
          weights.stone.conversion.exactValue,
          weights.netGold.conversion.exactValue,
        ),
        gross,
      ) > 0
    )
      invalid("measurements");
  }
  return freezeInventory(weights);
}
export function createInventoryRegistration(
  draft: unknown,
  metadata: {
    id: string;
    branchId: string;
    deviceId: string;
    actorId: string;
    atUtc: string;
  },
): InventoryRegistration {
  const captured = normalizeInventoryDraft(draft);
  instant(metadata.atUtc);
  const grade =
    captured.draft.purityId === null
      ? null
      : createConfirmedPurityCatalog(metadata.atUtc).find(
          (g) => g.id === captured.draft.purityId,
        );
  if (grade === undefined) invalid("purityId");
  return freezeInventory({
    schemaVersion: "INVENTORY-REGISTRATION-V1",
    sourceInputPolicy: { ...previewWeightInputPolicy },
    id: metadata.id,
    lookupCode: `ITEM-${metadata.id.toUpperCase()}`,
    ownership: "shop",
    state: "registered",
    branchId: metadata.branchId,
    deviceId: metadata.deviceId,
    actorId: metadata.actorId,
    registeredAtUtc: metadata.atUtc,
    ...captured,
    purity:
      grade === null ? null : capturePurityGradeSnapshot(grade, metadata.atUtc),
  });
}

/** Validate persisted evidence against its own captured basis, never today's default. */
export function captureInventoryRegistration(
  input: unknown,
): InventoryRegistration {
  const data = inventoryFields(inventoryData(input), [
    "schemaVersion",
    "sourceInputPolicy",
    "id",
    "lookupCode",
    "ownership",
    "state",
    "branchId",
    "deviceId",
    "actorId",
    "registeredAtUtc",
    "draft",
    "purity",
    "weightStandard",
    "measurements",
    "workshopCostMmk",
    "makingEquivalentYway",
    "profitEquivalentYway",
  ]);
  if (
    data.schemaVersion !== "INVENTORY-REGISTRATION-V1" ||
    data.ownership !== "shop" ||
    data.state !== "registered"
  )
    invalid("record");
  if (!sameContent(data.sourceInputPolicy, previewWeightInputPolicy))
    invalid("sourceInputPolicy");
  for (const key of [
    "id",
    "lookupCode",
    "branchId",
    "deviceId",
    "actorId",
    "registeredAtUtc",
  ] as const)
    inventoryText(data[key], key, 100);
  const at = data.registeredAtUtc as string;
  instant(at);
  if (data.lookupCode !== `ITEM-${(data.id as string).toUpperCase()}`)
    invalid("record");
  const normalized = normalizeInventoryDraft(
    data.draft,
    data.weightStandard as WeightStandardSnapshot,
  );
  for (const key of [
    "measurements",
    "workshopCostMmk",
    "makingEquivalentYway",
    "profitEquivalentYway",
  ] as const)
    if (!sameContent(normalized[key], data[key])) invalid(key);
  let purity = null;
  if (data.purity !== null) {
    const stored = data.purity as PurityGradeSnapshot;
    purity = capturePurityGradeSnapshot(stored, stored.capturedAtUtc);
    if (!sameContent(purity, stored) || purity.id !== normalized.draft.purityId)
      invalid("purityId");
  } else if (normalized.draft.purityId !== null) invalid("purityId");
  return freezeInventory({
    ...data,
    ...normalized,
    purity,
  } as unknown as InventoryRegistration);
}
export function requireInventoryNetGoldGrams(
  item: InventoryRegistration,
): ExactRational {
  const record = captureInventoryRegistration(item);
  if (record.measurements.netGold === null)
    throw new Error("inventory_net_gold_unknown");
  return record.measurements.netGold.conversion.exactValue;
}
export function inventoryPageTotals(items: readonly InventoryRegistration[]) {
  let knownNetGoldGrams = exactRational("0", "1"),
    missingNetGold = 0;
  for (const item of items) {
    if (item.measurements.netGold === null) missingNetGold++;
    else
      knownNetGoldGrams = addExact(
        knownNetGoldGrams,
        requireInventoryNetGoldGrams(item),
      );
  }
  return freezeInventory({
    knownNetGoldGrams,
    missingNetGold,
    itemCount: items.length,
  });
}
