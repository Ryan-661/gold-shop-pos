import { addExact, exactRational, type ExactRational } from "./common";
import {
  inventoryData,
  inventoryFields,
  freezeInventory,
  requireInventoryNetGoldGrams,
  type InventoryRegistration,
} from "./gold/inventoryRegistration";

export class StocktakingError extends Error {
  constructor(
    readonly code:
      | "invalid_stocktaking"
      | "stocktaking_conflict"
      | "stocktaking_stale"
      | "stocktaking_limit"
      | "stocktaking_unavailable" = "invalid_stocktaking",
  ) {
    super(code);
  }
}
export function countId(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(
      value,
    )
  )
    throw new StocktakingError();
  return value;
}
export type CountCommand =
  | { readonly operation: "start"; readonly retryId: string }
  | {
      readonly operation: "scan";
      readonly retryId: string;
      readonly countId: string;
      readonly code: string;
    }
  | {
      readonly operation: "finalize";
      readonly retryId: string;
      readonly countId: string;
      readonly reviewed: true;
    };
export function captureCountCommand(input: unknown): CountCommand {
  const copied = inventoryData(input),
    data = inventoryFields(copied, Object.keys((copied ?? {}) as object));
  const op = data.operation;
  const d = inventoryFields(
    copied,
    op === "start"
      ? ["operation", "retryId"]
      : op === "scan"
        ? ["operation", "retryId", "countId", "code"]
        : ["operation", "retryId", "countId", "reviewed"],
  );
  const retryId = countId(d.retryId);
  if (op === "start") return freezeInventory({ operation: op, retryId });
  const id = countId(d.countId);
  if (
    op === "scan" &&
    typeof d.code === "string" &&
    d.code.trim().length > 0 &&
    d.code.length <= 160 &&
    !Array.from(d.code).some(
      (c) => c.codePointAt(0)! < 32 || c.codePointAt(0) === 127,
    )
  )
    return freezeInventory({
      operation: op,
      retryId,
      countId: id,
      code: d.code,
    });
  if (op === "finalize" && d.reviewed === true)
    return freezeInventory({
      operation: op,
      retryId,
      countId: id,
      reviewed: true,
    });
  throw new StocktakingError();
}
export type ScanKind =
  | "found"
  | "duplicate"
  | "unexpected"
  | "pawn"
  | "used_holding"
  | "retail_unavailable";
export interface CountObservation {
  readonly id: string;
  readonly code: string;
  readonly kind: ScanKind;
  readonly itemId: string | null;
  readonly atUtc: string;
}
export interface StockCount {
  readonly id: string;
  readonly branchId: string;
  readonly actorId: string;
  readonly deviceId: string;
  readonly startedAtUtc: string;
  readonly finalizedAtUtc: string | null;
  readonly stale: boolean;
  readonly expected: readonly InventoryRegistration[];
  readonly observations: readonly CountObservation[];
  readonly tags?: Readonly<Record<string, string>>;
}
export function countReport(count: StockCount) {
  const foundIds = new Set(
    count.observations.filter((o) => o.kind === "found").map((o) => o.itemId),
  );
  const found = count.expected.filter((i) => foundIds.has(i.id)),
    missing = count.expected.filter((i) => !foundIds.has(i.id));
  const totals = (items: readonly InventoryRegistration[]) => {
    let knownGrams: ExactRational = exactRational("0", "1"),
      unknown = 0;
    for (const item of items) {
      if (item.measurements.netGold === null) unknown++;
      else
        knownGrams = addExact(knownGrams, requireInventoryNetGoldGrams(item));
    }
    return { pieces: items.length, knownGrams, unknown };
  };
  return freezeInventory({
    found,
    missing,
    expectedTotals: totals(count.expected),
    foundTotals: totals(found),
    missingTotals: totals(missing),
  });
}
