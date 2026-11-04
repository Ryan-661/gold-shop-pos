import { randomUUID } from "node:crypto";
import { LocalOwnerAuthority, LocalOwnerFailure } from "../localOwner.js";
import { AuthorizationDeniedError } from "../../src/services/trustedAuthorization.js";
import {
  captureInventoryDraft,
  captureInventoryRegistration,
  createInventoryRegistration,
  freezeInventory,
  inventoryData,
  inventoryFields,
  inventoryLimits,
  inventoryPageTotals,
  InventoryInputError,
  type InventoryRegistration,
} from "../../src/core/gold/inventoryRegistration.js";
import type {
  InventoryDetail,
  InventoryErrorCode,
  InventoryListRequest,
  InventoryOutcome,
  InventoryPage,
  InventoryRegisterRequest,
  InventoryRegistrationEvent,
} from "../../src/services/inventory.js";
import type {
  SqliteConnection,
  SqliteExecutor,
  SqliteRow,
} from "../storage/sqlite.js";
import { instant, sameContent } from "../../src/core/gold/shopRateEvidence.js";

export class InventoryError extends Error {
  readonly code: InventoryErrorCode;
  constructor(code: InventoryErrorCode) {
    super(code);
    this.code = code;
  }
}
function id(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(
      value,
    )
  )
    throw new InventoryInputError("record");
  return value;
}
function json(value: unknown): unknown {
  if (
    typeof value !== "string" ||
    new TextEncoder().encode(value).length > inventoryLimits.evidenceBytes
  )
    throw new InventoryError("inventory_storage_unavailable");
  return JSON.parse(value);
}
function serialized(value: unknown): string {
  const text = JSON.stringify(value);
  if (new TextEncoder().encode(text).length > inventoryLimits.evidenceBytes)
    throw new InventoryInputError("record");
  return text;
}
export function captureInventoryRequest(
  input: unknown,
): InventoryRegisterRequest {
  const data = inventoryFields(inventoryData(input), [
    "operation",
    "retryId",
    "draft",
  ]);
  if (data.operation !== "register_inventory")
    throw new InventoryInputError("record");
  return freezeInventory({
    operation: "register_inventory",
    retryId: id(data.retryId),
    draft: captureInventoryDraft(data.draft),
  });
}
function storedRecord(value: unknown, fields: readonly string[]) {
  try {
    return inventoryFields(inventoryData(json(value)), fields);
  } catch {
    throw new InventoryError("inventory_storage_unavailable");
  }
}
export class InventoryStore {
  readonly #connection: SqliteConnection;
  readonly #owner: LocalOwnerAuthority;
  readonly #sales: boolean;
  constructor(
    connection: SqliteConnection,
    readonly owner: LocalOwnerAuthority,
    readonly currentSale?: (
      tx: SqliteExecutor,
      itemId: string,
    ) => { id: string; reference: string; at_utc: string } | undefined,
  ) {
    this.#connection = connection;
    this.#owner = owner;
    this.#sales = !!connection.get(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='jewelry_sales'",
    );
  }
  #item(row: SqliteRow): InventoryRegistration {
    try {
      const item = captureInventoryRegistration(json(row.evidence));
      if (
        item.id !== row.id ||
        item.lookupCode !== row.lookup_code ||
        item.branchId !== row.branch_id ||
        item.draft.title !== row.title ||
        item.draft.source !== row.source ||
        item.registeredAtUtc !== row.registered_at
      )
        throw new Error("mismatch");
      return item;
    } catch {
      throw new InventoryError("inventory_storage_unavailable");
    }
  }
  #detail(tx: SqliteExecutor, itemId: string): InventoryDetail {
    const row = tx.get(
      "SELECT * FROM inventory_items WHERE id=? AND branch_id=(SELECT branch_id FROM rate_identity WHERE singleton=1)",
      [itemId],
    );
    if (!row) throw new InventoryError("inventory_not_found");
    const item = this.#item(row);
    const history = tx.get(
      "SELECT * FROM inventory_registration_history WHERE item_id=?",
      [itemId],
    );
    if (!history) throw new InventoryError("inventory_storage_unavailable");
    const data = storedRecord(history.evidence, [
      "operation",
      "itemId",
      "retryId",
      "actorId",
      "branchId",
      "deviceId",
      "atUtc",
      "source",
    ]);
    if (
      data.operation !== "register_inventory" ||
      data.itemId !== item.id ||
      data.retryId !== history.id ||
      data.actorId !== item.actorId ||
      data.actorId !== history.actor_id ||
      data.branchId !== item.branchId ||
      data.branchId !== history.branch_id ||
      data.deviceId !== item.deviceId ||
      data.deviceId !== history.device_id ||
      data.atUtc !== item.registeredAtUtc ||
      data.source !== item.draft.source
    )
      throw new InventoryError("inventory_storage_unavailable");
    const sold = this.currentSale
      ? this.currentSale(tx, itemId)
      : this.#sales
        ? tx.get(
            "SELECT id,reference,at_utc FROM jewelry_sales WHERE item_id=?",
            [itemId],
          )
        : undefined;
    if (
      sold &&
      (typeof sold.id !== "string" ||
        typeof sold.reference !== "string" ||
        typeof sold.at_utc !== "string")
    )
      throw new InventoryError("inventory_storage_unavailable");
    const sale = sold
      ? {
          saleId: sold.id as string,
          reference: sold.reference as string,
          atUtc: sold.at_utc as string,
        }
      : null;
    return freezeInventory({
      item,
      history: [data as unknown as InventoryRegistrationEvent],
      ...(this.#sales ? { sale } : {}),
    });
  }
  detail(itemId: string): InventoryDetail {
    id(itemId);
    return this.#connection.transaction((tx) => this.#detail(tx, itemId));
  }
  /** Complete immutable registration evidence, for trusted backup/restore verification. */
  verifyRecovery() {
    return this.#connection.transaction((tx) => {
      const rows = tx.all("SELECT id FROM inventory_items");
      for (const row of rows) {
        const detail = this.#detail(tx, id(row.id)),
          item = detail.item;
        const retry = tx.get(
          "SELECT * FROM inventory_registration_retries WHERE item_id=?",
          [item.id],
        );
        if (!retry) throw new InventoryError("inventory_storage_unavailable");
        const request = captureInventoryRequest(json(retry.payload));
        const outcome = json(retry.outcome);
        if (
          request.retryId !== retry.id ||
          request.retryId !== detail.history[0]!.retryId ||
          retry.actor_id !== item.actorId ||
          !sameContent(request.draft, item.draft) ||
          !sameContent(outcome, {
            scope: "committed_inventory_registration",
            itemId: item.id,
            lookupCode: item.lookupCode,
            retryId: request.retryId,
            registeredAtUtc: item.registeredAtUtc,
            replayed: false,
          })
        )
          throw new InventoryError("inventory_storage_unavailable");
      }
      for (const table of [
        "inventory_registration_history",
        "inventory_registration_retries",
      ])
        if (
          tx.get(`SELECT count(*) AS n FROM ${table}`)?.n !==
          BigInt(rows.length)
        )
          throw new InventoryError("inventory_storage_unavailable");
      return rows.length;
    });
  }
  /** Trusted transaction-scoped available shop-owned stock items for Operations Desk v1. */
  availableItems(
    tx: SqliteExecutor = this.#connection,
  ): readonly InventoryRegistration[] {
    const rows = tx.all(
      `SELECT * FROM inventory_items WHERE branch_id=(SELECT branch_id FROM rate_identity WHERE singleton=1) ${this.#sales ? (this.currentSale ? "AND NOT EXISTS(SELECT 1 FROM jewelry_sales s WHERE s.item_id=inventory_items.id AND NOT EXISTS(SELECT 1 FROM correction_stock c WHERE c.sale_id=s.id))" : "AND NOT EXISTS(SELECT 1 FROM jewelry_sales s WHERE s.item_id=inventory_items.id) AND NOT EXISTS(SELECT 1 FROM jewelry_sale_movements m WHERE m.item_id=inventory_items.id)") : ""} ORDER BY id`,
    );
    if (rows.length > 100000)
      throw new InventoryError("inventory_storage_unavailable");
    return freezeInventory(
      rows.map((row) => {
        const item = this.#item(row);
        if (this.currentSale && this.currentSale(tx, item.id))
          throw new InventoryError("inventory_storage_unavailable");
        return item;
      }),
    );
  }
  list(input: InventoryListRequest): InventoryPage {
    const request = inventoryFields(inventoryData(input), ["search", "after"]);
    if (
      typeof request.search !== "string" ||
      request.search.length > 200 ||
      request.search.includes("\0")
    )
      throw new InventoryInputError("search");
    const after = request.after === null ? "" : id(request.after);
    return this.#connection.transaction((tx) => {
      const rows = tx.all(
        `SELECT * FROM inventory_items WHERE branch_id=(SELECT branch_id FROM rate_identity WHERE singleton=1) AND id>? AND instr(lower(lookup_code || ' ' || title),lower(?))>0 ${this.#sales ? (this.currentSale ? "AND NOT EXISTS(SELECT 1 FROM jewelry_sales s WHERE s.item_id=inventory_items.id AND NOT EXISTS(SELECT 1 FROM correction_stock c WHERE c.sale_id=s.id))" : "AND NOT EXISTS(SELECT 1 FROM jewelry_sales s WHERE s.item_id=inventory_items.id) AND NOT EXISTS(SELECT 1 FROM jewelry_sale_movements m WHERE m.item_id=inventory_items.id)") : ""} ORDER BY id LIMIT ?`,
        [after, request.search as string, inventoryLimits.pageSize + 1],
      );
      const items = rows.slice(0, inventoryLimits.pageSize).map((row) => {
        const item = this.#item(row);
        if (this.currentSale && this.currentSale(tx, item.id))
          throw new InventoryError("inventory_storage_unavailable");
        return item;
      });
      return freezeInventory({
        items,
        nextAfter:
          rows.length > inventoryLimits.pageSize ? items.at(-1)!.id : null,
        totals: inventoryPageTotals(items),
      });
    });
  }
  async register(
    input: InventoryRegisterRequest,
    credential: string,
  ): Promise<InventoryOutcome> {
    const request = captureInventoryRequest(input);
    const payload = serialized(request);
    try {
      return await this.#owner.run<InventoryOutcome>(
        "register_inventory",
        credential,
        (tx, actor, at) => {
          const saved = tx.get(
            "SELECT * FROM inventory_registration_retries WHERE id=?",
            [request.retryId],
          );
          if (saved) {
            if (saved.actor_id !== actor.staffId || saved.payload !== payload)
              throw new InventoryError("inventory_conflict");
            let detail: InventoryDetail;
            try {
              detail = this.#detail(tx, id(saved.item_id));
            } catch {
              throw new InventoryError("inventory_storage_unavailable");
            }
            const item = detail.item;
            const outcome = storedRecord(saved.outcome, [
              "scope",
              "itemId",
              "lookupCode",
              "retryId",
              "registeredAtUtc",
              "replayed",
            ]);
            if (
              outcome.scope !== "committed_inventory_registration" ||
              outcome.itemId !== item.id ||
              outcome.lookupCode !== item.lookupCode ||
              outcome.retryId !== request.retryId ||
              outcome.registeredAtUtc !== item.registeredAtUtc ||
              outcome.replayed !== false ||
              detail.history[0]!.retryId !== request.retryId ||
              item.actorId !== actor.staffId ||
              item.branchId !== actor.branchId ||
              item.deviceId !== actor.deviceId ||
              !sameContent(item.draft, request.draft)
            )
              throw new InventoryError("inventory_storage_unavailable");
            return freezeInventory({
              ...outcome,
              replayed: true,
            } as unknown as InventoryOutcome);
          }
          const item = captureInventoryRegistration(
            createInventoryRegistration(request.draft, {
              id: randomUUID(),
              branchId: actor.branchId,
              deviceId: actor.deviceId,
              actorId: actor.staffId,
              atUtc: at,
            }),
          );
          // Revalidate exact source/conversion evidence at the final trusted write boundary.
          const evidence = serialized(item);
          const history: InventoryRegistrationEvent = {
            operation: "register_inventory",
            itemId: item.id,
            retryId: request.retryId,
            actorId: actor.staffId,
            branchId: actor.branchId,
            deviceId: actor.deviceId,
            atUtc: at,
            source: item.draft.source,
          };
          const outcome: InventoryOutcome = {
            scope: "committed_inventory_registration",
            itemId: item.id,
            lookupCode: item.lookupCode,
            retryId: request.retryId,
            registeredAtUtc: at,
            replayed: false,
          };
          instant(at);
          tx.run("INSERT INTO inventory_items VALUES(?,?,?,?,?,?,?)", [
            item.id,
            item.lookupCode,
            item.branchId,
            item.draft.source,
            item.draft.title,
            at,
            evidence,
          ]);
          tx.run(
            "INSERT INTO inventory_registration_history VALUES(?,?,?,?,?,?)",
            [
              request.retryId,
              item.id,
              actor.staffId,
              actor.branchId,
              actor.deviceId,
              serialized(history),
            ],
          );
          tx.run(
            "INSERT INTO inventory_registration_retries VALUES(?,?,?,?,?)",
            [
              request.retryId,
              item.id,
              actor.staffId,
              payload,
              serialized(outcome),
            ],
          );
          return freezeInventory(outcome);
        },
        (outcome) => !outcome.replayed,
      );
    } catch (error) {
      if (error instanceof LocalOwnerFailure)
        throw new InventoryError(
          error.code === "not_enrolled"
            ? "inventory_not_enrolled"
            : "inventory_clock_blocked",
        );
      if (
        error instanceof AuthorizationDeniedError ||
        error instanceof InventoryError ||
        error instanceof InventoryInputError
      )
        throw error;
      throw new InventoryError("inventory_storage_unavailable");
    }
  }
}
