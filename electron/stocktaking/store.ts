import { randomUUID } from "node:crypto";
import {
  StocktakingError,
  captureCountCommand,
  countId,
  type StockCount,
  type CountObservation,
  type ScanKind,
} from "../../src/core/stocktaking.js";
import {
  captureInventoryRegistration,
  freezeInventory,
  inventoryData,
  inventoryFields,
} from "../../src/core/gold/inventoryRegistration.js";
import { normalizeScannedCode } from "../../src/core/gold/inventoryTag.js";
import { instant, sameContent } from "../../src/core/gold/shopRateEvidence.js";
import type { CountOutcome } from "../../src/services/stocktaking.js";
import type { SqliteConnection, SqliteExecutor } from "../storage/sqlite.js";
import type { LocalOwnerAuthority } from "../localOwner.js";
import { InventoryStore } from "../inventory/store.js";

const serial = (v: unknown) => JSON.stringify(v);
function parse(v: unknown): unknown {
  if (typeof v !== "string" || Buffer.byteLength(v) > 32768)
    throw new StocktakingError("stocktaking_unavailable");
  return inventoryData(JSON.parse(v));
}
/** Append-only source counts: a sale followed by a reversal cannot erase intervening movement. */
function stockRevision(tx: SqliteExecutor) {
  return Object.fromEntries(
    ["inventory_items", "jewelry_sale_movements", "correction_stock"].map(
      (t) => [t, String(tx.get(`SELECT count(*) AS n FROM ${t}`)?.n)],
    ),
  );
}
export class StocktakingStore {
  constructor(
    readonly db: SqliteConnection,
    readonly owner: LocalOwnerAuthority,
    readonly inventory: InventoryStore,
  ) {}
  #detail(tx: SqliteExecutor, id: string): StockCount {
    const row = tx.get(
      "SELECT * FROM stocktaking_counts WHERE id=? AND branch_id=(SELECT branch_id FROM rate_identity WHERE singleton=1)",
      [countId(id)],
    );
    if (
      !row ||
      typeof row.branch_id !== "string" ||
      typeof row.actor_id !== "string" ||
      typeof row.device_id !== "string" ||
      typeof row.at_utc !== "string"
    )
      throw new StocktakingError("stocktaking_unavailable");
    instant(row.at_utc);
    const expected = tx
      .all(
        "SELECT * FROM stocktaking_expected WHERE count_id=? ORDER BY item_id",
        [id],
      )
      .map((r) => {
        const item = captureInventoryRegistration(parse(r.evidence));
        const original = tx.get(
          "SELECT evidence FROM inventory_items WHERE id=?",
          [item.id],
        );
        if (
          item.id !== r.item_id ||
          item.branchId !== row.branch_id ||
          !original ||
          !sameContent(
            item,
            captureInventoryRegistration(parse(original.evidence)),
          )
        )
          throw new StocktakingError("stocktaking_unavailable");
        return item;
      });
    const expectedByCode = new Map(expected.map((i) => [i.lookupCode, i]));
    const hasTags = Boolean(
      tx.get(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='inventory_tags'",
      ),
    );
    const expectedByTag = new Map<
      string,
      {
        readonly item: (typeof expected)[number];
        readonly source: string;
        readonly assignedAt: string;
      }
    >();
    const tags: Record<string, string> = {};
    if (hasTags) {
      const expectedById = new Map(expected.map((i) => [i.id, i]));
      const tagRows = tx.all(
        "SELECT item_id, tag_code, source, assigned_at FROM inventory_tags WHERE branch_id=?",
        [row.branch_id],
      );
      for (const tr of tagRows) {
        if (
          typeof tr.item_id === "string" &&
          typeof tr.tag_code === "string" &&
          typeof tr.source === "string" &&
          typeof tr.assigned_at === "string"
        ) {
          const matchedItem = expectedById.get(tr.item_id);
          if (matchedItem) {
            tags[tr.item_id] = tr.tag_code;
            expectedByTag.set(tr.tag_code, {
              item: matchedItem,
              source: tr.source,
              assignedAt: tr.assigned_at,
            });
          }
        }
      }
    }
    const foundIds = new Set<string>();
    const seenCodes = new Set<string>();
    const baseline = inventoryFields(parse(row.baseline), [
      "inventory_items",
      "jewelry_sale_movements",
      "correction_stock",
    ]);
    const currentRevision = stockRevision(tx);
    for (const key of Object.keys(baseline))
      if (
        typeof baseline[key] !== "string" ||
        !/^(0|[1-9][0-9]*)$/.test(baseline[key] as string) ||
        BigInt(baseline[key] as string) > BigInt(currentRevision[key]!)
      )
        throw new StocktakingError("stocktaking_unavailable");
    const observations: CountObservation[] = [];
    let finalizedAtUtc: string | null = null;
    const events = tx.all(
      "SELECT * FROM stocktaking_events WHERE count_id=? ORDER BY revision",
      [id],
    );
    if (
      events.length === 0 ||
      events.length > 100000 ||
      events[0]!.operation !== "start" ||
      events[0]!.at_utc !== row.at_utc
    )
      throw new StocktakingError("stocktaking_unavailable");
    for (const [index, e] of events.entries()) {
      const retry = tx.get(
        "SELECT * FROM stocktaking_retries WHERE event_id=?",
        [countId(e.id)],
      );
      const command = captureCountCommand(parse(retry?.payload));
      if (
        !retry ||
        retry.id !== command.retryId ||
        e.revision !== BigInt(index + 1) ||
        retry.actor_id !== e.actor_id ||
        e.actor_id !== row.actor_id ||
        e.device_id !== row.device_id ||
        typeof e.at_utc !== "string" ||
        command.operation !== e.operation ||
        (command.operation === "start"
          ? index !== 0 ||
            e.id !== id ||
            !sameContent(parse(e.evidence), {
              expected: String(expected.length),
            })
          : command.countId !== id || finalizedAtUtc !== null)
      )
        throw new StocktakingError("stocktaking_unavailable");
      instant(e.at_utc);
      if (
        e.at_utc < row.at_utc ||
        (index > 0 && e.at_utc < (events[index - 1]!.at_utc as string))
      )
        throw new StocktakingError("stocktaking_unavailable");
      if (e.operation === "scan" && command.operation === "scan") {
        const o = inventoryFields(parse(e.evidence), [
          "code",
          "kind",
          "itemId",
        ]);
        const normalizedScan = normalizeScannedCode(command.code);
        const tagMatch = expectedByTag.get(normalizedScan);
        const tagValidAtEvent =
          tagMatch &&
          (tagMatch.source === "BACKFILL"
            ? tagMatch.assignedAt < e.at_utc
            : tagMatch.assignedAt <= e.at_utc);
        const target =
          expectedByCode.get(normalizedScan) ??
          (tagValidAtEvent ? tagMatch.item : undefined);
        const repeated = seenCodes.has(normalizedScan);
        const kind = repeated
          ? "duplicate"
          : target
            ? foundIds.has(target.id)
              ? "duplicate"
              : "found"
            : o.kind;
        if (
          o.code !== command.code ||
          o.kind !== kind ||
          ![
            "found",
            "duplicate",
            "unexpected",
            "pawn",
            "used_holding",
            "retail_unavailable",
          ].includes(o.kind as string) ||
          (target
            ? o.itemId !== target.id
            : o.itemId !== null ||
              o.kind === "found" ||
              (o.kind === "duplicate" && !repeated))
        )
          throw new StocktakingError("stocktaking_unavailable");
        if (!target && !repeated) {
          const code = normalizedScan;
          if (
            o.kind === "pawn" &&
            !tx.get("SELECT id FROM pawn_contracts WHERE reference=? OR id=?", [
              code,
              command.code.trim(),
            ])
          )
            throw new StocktakingError("stocktaking_unavailable");
          if (
            o.kind === "used_holding" &&
            !tx.get(
              "SELECT h.id FROM buyback_holding h JOIN buyback_records b ON b.id=h.record_id WHERE h.id=? OR b.reference=?",
              [command.code.trim(), code],
            )
          )
            throw new StocktakingError("stocktaking_unavailable");
          if (o.kind === "retail_unavailable") {
            const directItem = tx.get(
              "SELECT id FROM inventory_items WHERE lookup_code=?",
              [code],
            );
            const taggedItem =
              !directItem && hasTags
                ? tx.get(
                    "SELECT item_id, source, assigned_at FROM inventory_tags WHERE tag_code=?",
                    [code],
                  )
                : undefined;
            const taggedValid =
              taggedItem &&
              typeof taggedItem.assigned_at === "string" &&
              (taggedItem.source === "BACKFILL"
                ? taggedItem.assigned_at < e.at_utc
                : taggedItem.assigned_at <= e.at_utc);
            if (!directItem && !taggedValid)
              throw new StocktakingError("stocktaking_unavailable");
          }
        }
        if (target) foundIds.add(target.id);
        seenCodes.add(normalizedScan);
        observations.push({
          id: countId(e.id),
          code: command.code,
          kind: o.kind as ScanKind,
          itemId: o.itemId as string | null,
          atUtc: e.at_utc,
        });
      } else if (e.operation === "finalize") {
        if (!sameContent(parse(e.evidence), { reviewed: true }))
          throw new StocktakingError("stocktaking_unavailable");
        finalizedAtUtc = e.at_utc;
      }
    }
    return freezeInventory({
      id,
      branchId: row.branch_id,
      actorId: row.actor_id,
      deviceId: row.device_id,
      startedAtUtc: row.at_utc,
      finalizedAtUtc,
      expected,
      observations,
      ...(Object.keys(tags).length > 0 ? { tags } : {}),
      stale:
        finalizedAtUtc === null &&
        !sameContent(parse(row.baseline), stockRevision(tx)),
    });
  }
  detail(id: string) {
    return this.owner.run("read_stocktaking", "", (tx) => this.#detail(tx, id));
  }
  recover(input: unknown) {
    const command = captureCountCommand(input),
      payload = serial(command);
    return this.owner.run("read_stocktaking", "", (tx, actor) => {
      const row = tx.get(
        "SELECT r.*,e.count_id FROM stocktaking_retries r JOIN stocktaking_events e ON e.id=r.event_id WHERE r.id=?",
        [command.retryId],
      );
      if (row) {
        if (row.actor_id !== actor.staffId || row.payload !== payload)
          throw new StocktakingError("stocktaking_conflict");
        const count = this.#detail(tx, countId(row.count_id));
        return freezeInventory({
          status: "committed" as const,
          outcome: {
            countId: count.id,
            eventId: countId(row.event_id),
            replayed: true,
          },
        });
      }
      // An incomplete/continuity-locked restore cannot establish nonexecution.
      this.owner.assertWritable(tx);
      return freezeInventory({
        status: "uncommitted" as const,
        count:
          command.operation === "start"
            ? null
            : this.#detail(tx, command.countId),
      });
    });
  }
  list() {
    return this.owner.run("read_stocktaking", "", (tx) =>
      freezeInventory(
        tx
          .all(
            "SELECT c.id,c.at_utc,EXISTS(SELECT 1 FROM stocktaking_events e WHERE e.count_id=c.id AND e.operation='finalize') AS finalized FROM stocktaking_counts c ORDER BY c.at_utc DESC,c.id DESC LIMIT 100001",
          )
          .map((r) => ({
            id: countId(r.id),
            startedAtUtc: r.at_utc as string,
            finalized: r.finalized === 1n,
          })),
      ),
    );
  }
  async write(input: unknown): Promise<CountOutcome> {
    const command = captureCountCommand(input),
      payload = serial(command);
    return this.owner.run("write_stocktaking", "", (tx, actor, at) => {
      const retry = tx.get("SELECT * FROM stocktaking_retries WHERE id=?", [
        command.retryId,
      ]);
      if (retry) {
        if (retry.actor_id !== actor.staffId || retry.payload !== payload)
          throw new StocktakingError("stocktaking_conflict");
        const event = tx.get(
          "SELECT count_id FROM stocktaking_events WHERE id=?",
          [retry.event_id!],
        );
        if (!event) throw new StocktakingError("stocktaking_unavailable");
        const saved = this.#detail(tx, countId(event.count_id));
        return freezeInventory({
          countId: saved.id,
          eventId: countId(retry.event_id),
          replayed: true,
        });
      }
      const id = command.operation === "start" ? randomUUID() : command.countId,
        eventId = command.operation === "start" ? id : randomUUID();
      let revision = 1,
        evidence: unknown;
      if (command.operation === "start") {
        if (
          (tx.get("SELECT count(*) n FROM stocktaking_counts")?.n as bigint) >=
          100000n
        )
          throw new StocktakingError("stocktaking_limit");
        const items = this.inventory.availableItems(tx);
        if (
          items.length > 100000 ||
          Buffer.byteLength(serial(items)) > 16 * 1024 * 1024
        )
          throw new StocktakingError("stocktaking_limit");
        tx.run("INSERT INTO stocktaking_counts VALUES(?,?,?,?,?,?)", [
          id,
          actor.branchId,
          actor.staffId,
          actor.deviceId,
          at,
          serial(stockRevision(tx)),
        ]);
        for (const item of items)
          tx.run("INSERT INTO stocktaking_expected VALUES(?,?,?)", [
            id,
            item.id,
            serial(item),
          ]);
        evidence = { expected: String(items.length) };
      } else {
        const count = this.#detail(tx, id);
        if (count.finalizedAtUtc)
          throw new StocktakingError("stocktaking_conflict");
        revision = count.observations.length + 2;
        if (command.operation === "finalize") {
          if (count.stale) throw new StocktakingError("stocktaking_stale");
          evidence = { reviewed: true };
        } else {
          if (count.observations.length >= 99998)
            throw new StocktakingError("stocktaking_limit");
          const code = normalizeScannedCode(command.code);
          const hasTags = Boolean(
            tx.get(
              "SELECT name FROM sqlite_master WHERE type='table' AND name='inventory_tags'",
            ),
          );
          const tagRow = hasTags
            ? tx.get(
                "SELECT item_id, source, assigned_at FROM inventory_tags WHERE tag_code=?",
                [code],
              )
            : undefined;
          const taggedItemId =
            tagRow &&
            typeof tagRow.item_id === "string" &&
            typeof tagRow.assigned_at === "string" &&
            (tagRow.source === "BACKFILL"
              ? tagRow.assigned_at < at
              : tagRow.assigned_at <= at)
              ? tagRow.item_id
              : null;
          const target =
            count.expected.find((i) => i.lookupCode === code) ??
            (taggedItemId
              ? count.expected.find((i) => i.id === taggedItemId)
              : undefined);
          let kind: ScanKind = "unexpected",
            itemId: string | null = null;
          if (target) {
            itemId = target.id;
            kind = count.observations.some(
              (o) => o.kind === "found" && o.itemId === itemId,
            )
              ? "duplicate"
              : "found";
          } else if (
            count.observations.some(
              (o) => normalizeScannedCode(o.code) === code,
            )
          )
            kind = "duplicate";
          else if (
            tx.get("SELECT id FROM pawn_contracts WHERE reference=? OR id=?", [
              code,
              command.code.trim(),
            ])
          )
            kind = "pawn";
          else if (
            tx.get(
              "SELECT h.id FROM buyback_holding h JOIN buyback_records b ON b.id=h.record_id WHERE h.id=? OR b.reference=?",
              [command.code.trim(), code],
            )
          )
            kind = "used_holding";
          else if (
            tx.get("SELECT id FROM inventory_items WHERE lookup_code=?", [code])
          )
            kind = this.inventory
              .availableItems(tx)
              .some((i) => i.lookupCode === code)
              ? "unexpected"
              : "retail_unavailable";
          else if (taggedItemId)
            kind = this.inventory
              .availableItems(tx)
              .some((i) => i.id === taggedItemId)
              ? "unexpected"
              : "retail_unavailable";
          evidence = { code: command.code, kind, itemId };
        }
      }
      tx.run("INSERT INTO stocktaking_events VALUES(?,?,?,?,?,?,?,?)", [
        eventId,
        id,
        BigInt(revision),
        actor.staffId,
        actor.deviceId,
        at,
        command.operation,
        serial(evidence),
      ]);
      tx.run("INSERT INTO stocktaking_retries VALUES(?,?,?,?)", [
        command.retryId,
        eventId,
        actor.staffId,
        payload,
      ]);
      this.#detail(tx, id);
      return freezeInventory({ countId: id, eventId, replayed: false });
    });
  }
  verifyRecovery(tx: SqliteExecutor = this.db) {
    const rows = tx.all("SELECT id FROM stocktaking_counts ORDER BY id");
    for (const row of rows) this.#detail(tx, countId(row.id));
    if (
      tx.get("SELECT count(*) AS n FROM stocktaking_events")?.n !==
      tx.get("SELECT count(*) AS n FROM stocktaking_retries")?.n
    )
      throw new StocktakingError("stocktaking_unavailable");
    return {
      counts: rows.length,
      events: String(tx.get("SELECT count(*) AS n FROM stocktaking_events")?.n),
    };
  }
}
