import { createHash, randomUUID } from "node:crypto";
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
import {
  captureCustomTagCode,
  formatAutoTagCode,
  normalizeScannedCode,
  type InventoryTag,
  type InventoryTagSource,
} from "../../src/core/gold/inventoryTag.js";
import { parseInventoryImportCsv } from "../../src/core/gold/inventoryCsvImport.js";
import type {
  InventoryBulkRegisterOutcome,
  InventoryDetail,
  InventoryErrorCode,
  InventoryListRequest,
  InventoryOutcome,
  InventoryPage,
  InventoryRegisterRequest,
  InventoryRegistrationEvent,
  InventoryResolveResult,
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
function deterministicUuid(seed: string): string {
  const h = createHash("sha256").update(seed).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
export function captureInventoryRequest(
  input: unknown,
): InventoryRegisterRequest {
  const copied = inventoryData(input);
  if (typeof copied !== "object" || copied === null || Array.isArray(copied))
    throw new InventoryInputError("record");
  const raw = copied as Record<string, unknown>;
  const allowed = new Set(["operation", "retryId", "draft", "customTagCode"]);
  for (const key of Object.keys(raw)) {
    if (!allowed.has(key)) throw new InventoryInputError("record");
  }
  const data = inventoryFields(
    { operation: raw.operation, retryId: raw.retryId, draft: raw.draft },
    ["operation", "retryId", "draft"],
  );
  if (data.operation !== "register_inventory")
    throw new InventoryInputError("record");
  const customTagCode = captureCustomTagCode(raw.customTagCode);
  return freezeInventory({
    operation: "register_inventory",
    retryId: id(data.retryId),
    draft: captureInventoryDraft(data.draft),
    ...(customTagCode !== null ? { customTagCode } : {}),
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
  readonly #tags: boolean;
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
    this.#tags = !!connection.get(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='inventory_tags'",
    );
  }
  #hasTags(tx: SqliteExecutor): boolean {
    if (this.#tags) return true;
    return !!tx.get(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='inventory_tags'",
    );
  }
  #readTag(tx: SqliteExecutor, itemId: string): InventoryTag | null {
    if (!this.#hasTags(tx)) return null;
    const row = tx.get(
      "SELECT tag_code, source, assigned_at FROM inventory_tags WHERE item_id=?",
      [itemId],
    );
    if (!row) return null;
    if (
      typeof row.tag_code !== "string" ||
      (row.source !== "AUTO" &&
        row.source !== "CUSTOM" &&
        row.source !== "BACKFILL") ||
      typeof row.assigned_at !== "string"
    )
      throw new InventoryError("inventory_storage_unavailable");
    instant(row.assigned_at);
    return freezeInventory({
      tagCode: row.tag_code,
      source: row.source as InventoryTagSource,
      assignedAtUtc: row.assigned_at,
    });
  }
  #assignTag(
    tx: SqliteExecutor,
    item: InventoryRegistration,
    customTagCode: string | null,
    at: string,
  ): string | undefined {
    if (!this.#hasTags(tx)) return undefined;
    if (customTagCode !== null) {
      const existing = tx.get(
        "SELECT item_id FROM inventory_tags WHERE tag_code=?",
        [customTagCode],
      );
      if (existing) throw new InventoryError("inventory_conflict");
      tx.run(
        "INSERT INTO inventory_tags(item_id,tag_code,source,counter,actor_id,branch_id,device_id,assigned_at) VALUES(?,?,?,?,?,?,?,?)",
        [
          item.id,
          customTagCode,
          "CUSTOM",
          null,
          item.actorId,
          item.branchId,
          item.deviceId,
          at,
        ],
      );
      return customTagCode;
    }
    const seq = tx.get(
      "SELECT next_counter FROM inventory_tag_sequence WHERE singleton=1",
    );
    if (!seq || typeof seq.next_counter !== "string")
      throw new InventoryError("inventory_storage_unavailable");
    const counter = seq.next_counter;
    const nextCounter = (BigInt(counter) + 1n).toString();
    const tagCode = formatAutoTagCode(counter);
    tx.run(
      "UPDATE inventory_tag_sequence SET next_counter=? WHERE singleton=1",
      [nextCounter],
    );
    tx.run(
      "INSERT INTO inventory_tags(item_id,tag_code,source,counter,actor_id,branch_id,device_id,assigned_at) VALUES(?,?,?,?,?,?,?,?)",
      [
        item.id,
        tagCode,
        "AUTO",
        counter,
        item.actorId,
        item.branchId,
        item.deviceId,
        at,
      ],
    );
    return tagCode;
  }
  tagMap(
    tx: SqliteExecutor = this.#connection,
  ): Readonly<Record<string, string>> {
    if (!this.#hasTags(tx)) return freezeInventory({});
    const rows = tx.all(
      "SELECT item_id, tag_code FROM inventory_tags WHERE branch_id=(SELECT branch_id FROM rate_identity WHERE singleton=1)",
    );
    const result: Record<string, string> = {};
    for (const row of rows) {
      if (typeof row.item_id === "string" && typeof row.tag_code === "string") {
        result[row.item_id] = row.tag_code;
      }
    }
    return freezeInventory(result);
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
    const tag = this.#readTag(tx, itemId);
    return freezeInventory({
      item,
      ...(this.#hasTags(tx) ? { tag } : {}),
      history: [data as unknown as InventoryRegistrationEvent],
      ...(this.#sales ? { sale } : {}),
    });
  }
  resolveByCode(rawCode: unknown): InventoryResolveResult {
    if (
      typeof rawCode !== "string" ||
      rawCode.length > 200 ||
      rawCode.includes("\0")
    )
      throw new InventoryInputError("search");
    const code = normalizeScannedCode(rawCode);
    if (!code) {
      return freezeInventory({
        status: "not_found" as const,
        item: null,
        tag: null,
        sale: null,
      });
    }
    return this.#connection.transaction((tx) => {
      let itemId: string | null = null;
      if (this.#hasTags(tx)) {
        const tagRow = tx.get(
          "SELECT item_id FROM inventory_tags WHERE branch_id=(SELECT branch_id FROM rate_identity WHERE singleton=1) AND tag_code=?",
          [code],
        );
        if (tagRow && typeof tagRow.item_id === "string") {
          itemId = tagRow.item_id;
        }
      }
      if (!itemId) {
        const itemRow = tx.get(
          "SELECT id FROM inventory_items WHERE branch_id=(SELECT branch_id FROM rate_identity WHERE singleton=1) AND upper(lookup_code)=?",
          [code],
        );
        if (itemRow && typeof itemRow.id === "string") {
          itemId = itemRow.id;
        }
      }
      if (!itemId) {
        return freezeInventory({
          status: "not_found" as const,
          item: null,
          tag: null,
          sale: null,
        });
      }
      const detail = this.#detail(tx, itemId);
      const isSold = Boolean(detail.sale);
      return freezeInventory({
        status: isSold ? ("sold" as const) : ("available" as const),
        item: detail.item,
        tag: detail.tag ?? null,
        sale: detail.sale ?? null,
      });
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
      if (this.#hasTags(tx)) {
        const tagRows = tx.all("SELECT * FROM inventory_tags");
        let maxAutoCounter = 0n;
        for (const tagRow of tagRows) {
          if (
            typeof tagRow.item_id !== "string" ||
            typeof tagRow.tag_code !== "string" ||
            typeof tagRow.assigned_at !== "string"
          )
            throw new InventoryError("inventory_storage_unavailable");
          instant(tagRow.assigned_at);
          if (tagRow.source === "AUTO" || tagRow.source === "BACKFILL") {
            if (typeof tagRow.counter !== "string")
              throw new InventoryError("inventory_storage_unavailable");
            const c = BigInt(tagRow.counter);
            if (formatAutoTagCode(c) !== tagRow.tag_code)
              throw new InventoryError("inventory_storage_unavailable");
            if (c > maxAutoCounter) maxAutoCounter = c;
          } else if (tagRow.source !== "CUSTOM" || tagRow.counter !== null) {
            throw new InventoryError("inventory_storage_unavailable");
          }
        }
        const seq = tx.get(
          "SELECT next_counter FROM inventory_tag_sequence WHERE singleton=1",
        );
        if (
          !seq ||
          typeof seq.next_counter !== "string" ||
          BigInt(seq.next_counter) <= maxAutoCounter
        )
          throw new InventoryError("inventory_storage_unavailable");
      }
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
    const searchQuery =
      normalizeScannedCode(request.search as string) ||
      (request.search as string);
    return this.#connection.transaction((tx) => {
      const hasTags = this.#hasTags(tx);
      const rows = hasTags
        ? tx.all(
            `SELECT i.*, t.tag_code AS _tag_code FROM inventory_items i LEFT JOIN inventory_tags t ON t.item_id=i.id WHERE i.branch_id=(SELECT branch_id FROM rate_identity WHERE singleton=1) AND i.id>? AND (instr(lower(coalesce(t.tag_code,'') || ' ' || i.lookup_code || ' ' || i.title),lower(?))>0 OR instr(lower(coalesce(t.tag_code,'') || ' ' || i.lookup_code || ' ' || i.title),lower(?))>0) ${this.#sales ? (this.currentSale ? "AND NOT EXISTS(SELECT 1 FROM jewelry_sales s WHERE s.item_id=i.id AND NOT EXISTS(SELECT 1 FROM correction_stock c WHERE c.sale_id=s.id))" : "AND NOT EXISTS(SELECT 1 FROM jewelry_sales s WHERE s.item_id=i.id) AND NOT EXISTS(SELECT 1 FROM jewelry_sale_movements m WHERE m.item_id=i.id)") : ""} ORDER BY i.id LIMIT ?`,
            [
              after,
              request.search as string,
              searchQuery,
              inventoryLimits.pageSize + 1,
            ],
          )
        : tx.all(
            `SELECT * FROM inventory_items WHERE branch_id=(SELECT branch_id FROM rate_identity WHERE singleton=1) AND id>? AND instr(lower(lookup_code || ' ' || title),lower(?))>0 ${this.#sales ? (this.currentSale ? "AND NOT EXISTS(SELECT 1 FROM jewelry_sales s WHERE s.item_id=inventory_items.id AND NOT EXISTS(SELECT 1 FROM correction_stock c WHERE c.sale_id=s.id))" : "AND NOT EXISTS(SELECT 1 FROM jewelry_sales s WHERE s.item_id=inventory_items.id) AND NOT EXISTS(SELECT 1 FROM jewelry_sale_movements m WHERE m.item_id=inventory_items.id)") : ""} ORDER BY id LIMIT ?`,
            [after, request.search as string, inventoryLimits.pageSize + 1],
          );
      const pageRows = rows.slice(0, inventoryLimits.pageSize);
      const tags: Record<string, string> = {};
      const items = pageRows.map((row) => {
        const item = this.#item(row);
        if (this.currentSale && this.currentSale(tx, item.id))
          throw new InventoryError("inventory_storage_unavailable");
        if (typeof row._tag_code === "string") {
          tags[item.id] = row._tag_code;
        }
        return item;
      });
      return freezeInventory({
        items,
        ...(hasTags ? { tags } : {}),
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
              ...(detail.tag ? { tagCode: detail.tag.tagCode } : {}),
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
          const tagCode = this.#assignTag(
            tx,
            item,
            request.customTagCode ?? null,
            at,
          );
          return freezeInventory({
            ...outcome,
            ...(tagCode ? { tagCode } : {}),
          });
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
  async registerBulk(
    input: unknown,
    credential: string,
  ): Promise<InventoryBulkRegisterOutcome> {
    const data = inventoryFields(inventoryData(input), [
      "batchRetryId",
      "csvText",
    ]);
    const batchRetryId = id(data.batchRetryId);
    if (typeof data.csvText !== "string")
      throw new InventoryInputError("record");
    const parsed = parseInventoryImportCsv(data.csvText);
    if (
      parsed.fatalError !== null ||
      parsed.errorCount > 0 ||
      parsed.rows.length === 0
    )
      throw new InventoryInputError("record");

    const preparedRows = parsed.rows.map((row) => {
      if (!row.draft) throw new InventoryInputError("record");
      const rowRetryId = deterministicUuid(
        `v15-bulk-retry:${batchRetryId}:${row.rowNumber}`,
      );
      const rowItemId = deterministicUuid(
        `v15-bulk-item:${batchRetryId}:${row.rowNumber}`,
      );
      const request = captureInventoryRequest({
        operation: "register_inventory",
        retryId: rowRetryId,
        draft: row.draft,
        ...(row.customTagCode !== null
          ? { customTagCode: row.customTagCode }
          : {}),
      });
      return {
        rowNumber: row.rowNumber,
        rowItemId,
        request,
        payload: serialized(request),
      };
    });

    try {
      return await this.#owner.run<InventoryBulkRegisterOutcome>(
        "register_inventory_bulk",
        credential,
        (tx, actor, at) => {
          instant(at);
          // Check idempotent replay against first row retry ID
          const first = preparedRows[0]!;
          const existingFirst = tx.get(
            "SELECT * FROM inventory_registration_retries WHERE id=?",
            [first.request.retryId],
          );
          if (existingFirst) {
            const replayedItems: {
              readonly itemId: string;
              readonly lookupCode: string;
              readonly tagCode: string;
            }[] = [];
            for (const entry of preparedRows) {
              const saved = tx.get(
                "SELECT * FROM inventory_registration_retries WHERE id=?",
                [entry.request.retryId],
              );
              if (
                !saved ||
                saved.actor_id !== actor.staffId ||
                saved.payload !== entry.payload
              ) {
                throw new InventoryError("inventory_conflict");
              }
              const detail = this.#detail(tx, id(saved.item_id));
              replayedItems.push({
                itemId: detail.item.id,
                lookupCode: detail.item.lookupCode,
                tagCode: detail.tag?.tagCode ?? detail.item.lookupCode,
              });
            }
            return freezeInventory({
              batchRetryId,
              count: replayedItems.length,
              items: replayedItems,
              replayed: true,
            });
          }

          const inserted: {
            readonly itemId: string;
            readonly lookupCode: string;
            readonly tagCode: string;
          }[] = [];
          for (const entry of preparedRows) {
            const item = captureInventoryRegistration(
              createInventoryRegistration(entry.request.draft, {
                id: entry.rowItemId,
                branchId: actor.branchId,
                deviceId: actor.deviceId,
                actorId: actor.staffId,
                atUtc: at,
              }),
            );
            const evidence = serialized(item);
            const history: InventoryRegistrationEvent = {
              operation: "register_inventory",
              itemId: item.id,
              retryId: entry.request.retryId,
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
              retryId: entry.request.retryId,
              registeredAtUtc: at,
              replayed: false,
            };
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
                entry.request.retryId,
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
                entry.request.retryId,
                item.id,
                actor.staffId,
                entry.payload,
                serialized(outcome),
              ],
            );
            const tagCode =
              this.#assignTag(
                tx,
                item,
                entry.request.customTagCode ?? null,
                at,
              ) ?? item.lookupCode;
            inserted.push({
              itemId: item.id,
              lookupCode: item.lookupCode,
              tagCode,
            });
          }
          return freezeInventory({
            batchRetryId,
            count: inserted.length,
            items: inserted,
            replayed: false,
          });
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
