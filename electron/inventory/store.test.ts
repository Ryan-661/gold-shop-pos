import { beforeEach, afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { SqliteConnection } from "../storage/sqlite";
import { GoldRateStore } from "../rates/store";
import { InventoryStore, captureInventoryRequest } from "./store";
import { APP_MIGRATIONS } from "../appMigrations";
import { verifyMigrationHistory } from "../storage/migrations";
import { fixtureInventoryDraft } from "../../src/core/gold/inventoryRegistration.test-support";
import type { InventoryDraft } from "../../src/core/gold/inventoryRegistration";
import { exactDecimal } from "../../src/core/common";

const passphrase = "synthetic-inventory-owner-passphrase";
describe("owner-authorized immutable inventory persistence", () => {
  let folder: string,
    filename: string,
    db: SqliteConnection,
    rates: GoldRateStore,
    inventory: InventoryStore;
  let millis: number;
  const clock = () => new Date(millis).toISOString();
  const advance = () => {
    millis += 2000;
  };
  const request = (changes: Partial<InventoryDraft> = {}) => ({
    operation: "register_inventory" as const,
    retryId: randomUUID(),
    draft: fixtureInventoryDraft(changes),
  });
  const counts = () =>
    [
      "inventory_items",
      "inventory_registration_history",
      "inventory_registration_retries",
    ].map((table) => db.get(`SELECT count(*) AS n FROM ${table}`)!.n);
  function open() {
    db = new SqliteConnection(filename);
    rates = new GoldRateStore(db, clock, APP_MIGRATIONS);
    inventory = new InventoryStore(db, rates.owner);
  }
  beforeEach(async () => {
    millis = Date.parse("2026-10-18T01:00:00Z");
    folder = mkdtempSync(path.join(tmpdir(), "pos-inventory-test-"));
    filename = path.join(folder, "isolated.sqlite");
    open();
    await rates.enrollOwner(passphrase);
  });
  afterEach(() => {
    db.close();
    if (path.dirname(folder) !== tmpdir())
      throw new Error("unexpected_test_directory");
    rmSync(folder, { recursive: true });
  });

  it("saves both sources with optional measurements, unknown versus zero and restart persistence", async () => {
    for (const draft of [
      {
        source: "EXISTING_STOCK" as const,
        measurements: {
          gross: { unit: "gram" as const, enteredText: "5.000" },
          stone: null,
          netGold: null,
        },
      },
      {
        source: "NEW_INTAKE" as const,
        measurements: {
          gross: null,
          stone: null,
          netGold: {
            unit: "traditional" as const,
            components: { kyattha: "0", pae: "1", yway: "3" },
          },
        },
        workshopCostMmk: "0",
        makingYway: "3.25",
        profitYway: "1.2",
      },
      {
        measurements: {
          gross: { unit: "gram" as const, enteredText: "5" },
          stone: { unit: "gram" as const, enteredText: "0" },
          netGold: { unit: "gram" as const, enteredText: "4.999" },
        },
      },
      {},
    ]) {
      await inventory.register(request(draft), passphrase);
      advance();
    }
    const page = inventory.list({ search: "", after: null });
    expect(page.items).toHaveLength(4);
    expect(page.totals.missingNetGold).toBe(2);
    expect(
      page.items.filter((item) => item.workshopCostMmk === null),
    ).toHaveLength(3);
    expect(
      page.items.find((item) => item.draft.source === "NEW_INTAKE")!
        .measurements.netGold!.conversion.exactValue,
    ).toEqual(exactDecimal("1.4033013671875"));
    const detail = inventory.detail(page.items[0]!.id);
    expect(detail.history).toHaveLength(1);
    expect(Object.isFrozen(detail.item.draft.measurements)).toBe(true);
    expect(
      JSON.stringify([
        page,
        detail,
        db.all("SELECT * FROM inventory_registration_retries"),
      ]),
    ).not.toContain(passphrase);
    db.close();
    open();
    expect(inventory.list({ search: "", after: null })).toEqual(page);
    expect(inventory.detail(detail.item.id)).toEqual(detail);
    expect(counts()).toEqual([4n, 4n, 4n]);
  });
  it("upgrades the previous enrolled migration without changing identity, rates or applied history", async () => {
    db.close();
    rmSync(filename);
    db = new SqliteConnection(filename);
    rates = new GoldRateStore(db, clock);
    await rates.enrollOwner(passphrase);
    const board = rates.read();
    await rates.write(
      {
        operation: "publish_shop_rate",
        retryId: randomUUID(),
        purityGradeId: "15-pae",
        purpose: "SHOP_SELL",
        expectedCurrent: null,
        confirm: true,
        confirmDate: board.rateDate,
        amountText: "8000000",
      },
      passphrase,
    );
    advance();
    const before = [
      db.get("SELECT * FROM rate_identity"),
      ...[
        "rate_publications",
        "rate_current",
        "rate_confirmations",
        "rate_audit",
        "rate_retries",
        "_pos_migrations",
      ].map((table) => db.all(`SELECT * FROM ${table}`)),
    ];
    const oldRates = rates.read();
    db.close();
    open();
    expect(verifyMigrationHistory(db, APP_MIGRATIONS)).toBe(
      APP_MIGRATIONS.length,
    );
    const after = [
      db.get("SELECT * FROM rate_identity"),
      ...[
        "rate_publications",
        "rate_current",
        "rate_confirmations",
        "rate_audit",
        "rate_retries",
      ].map((table) => db.all(`SELECT * FROM ${table}`)),
      db.all("SELECT * FROM _pos_migrations WHERE version=1"),
    ];
    expect(after).toEqual(before);
    expect(rates.read()).toEqual(oldRates);
    await inventory.register(request(), passphrase);
    advance();
    expect(rates.read().rates).toEqual(oldRates.rates);
    db.close();
    open();
    expect(verifyMigrationHistory(db, APP_MIGRATIONS)).toBe(
      APP_MIGRATIONS.length,
    );
  });
  it("requires fresh owner authentication even for committed retries and binds the full payload", async () => {
    const input = request();
    await expect(
      inventory.register(input, "wrong-synthetic-passphrase"),
    ).rejects.toThrow("authorization_denied");
    expect(counts()).toEqual([0n, 0n, 0n]);
    advance();
    const saved = await inventory.register(input, passphrase);
    advance();
    await expect(
      inventory.register(
        { ...input, draft: { ...input.draft, note: "changed" } },
        passphrase,
      ),
    ).rejects.toThrow("inventory_conflict");
    advance();
    await expect(
      inventory.register(input, "wrong-synthetic-passphrase"),
    ).rejects.toThrow("authorization_denied");
    advance();
    await expect(inventory.register(input, passphrase)).resolves.toEqual({
      ...saved,
      replayed: true,
    });
    expect(counts()).toEqual([1n, 1n, 1n]);
  });
  it.each([
    "staff_active",
    "owner_active",
    "membership_active",
    "device_active",
  ])(
    "denies %s changes during asynchronous credential validation",
    async (flag) => {
      const pending = inventory.register(request(), passphrase);
      db.run(`UPDATE rate_identity SET ${flag}=0`);
      await expect(pending).rejects.toThrow("authorization_denied");
      expect(counts()).toEqual([0n, 0n, 0n]);
    },
  );
  it("final owner revalidation rolls back evidence if a trusted record changes inside the transaction", async () => {
    db.transaction((tx) =>
      tx.executeScript(
        "CREATE TRIGGER synthetic_revocation AFTER INSERT ON inventory_items BEGIN UPDATE rate_identity SET owner_active=0; END;",
      ),
    );
    await expect(inventory.register(request(), passphrase)).rejects.toThrow(
      "authorization_denied",
    );
    expect(counts()).toEqual([0n, 0n, 0n]);
    expect(db.get("SELECT owner_active FROM rate_identity")!.owner_active).toBe(
      1n,
    );
  });
  it.each([
    "inventory_items",
    "inventory_registration_history",
    "inventory_registration_retries",
  ])(
    "rolls back every record when %s insertion fails, then recovers",
    async (table) => {
      db.transaction((tx) =>
        tx.executeScript(
          `CREATE TRIGGER synthetic_failure BEFORE INSERT ON ${table} BEGIN SELECT RAISE(ABORT,'synthetic_failure'); END;`,
        ),
      );
      const input = request();
      await expect(inventory.register(input, passphrase)).rejects.toThrow(
        "inventory_storage_unavailable",
      );
      expect(counts()).toEqual([0n, 0n, 0n]);
      db.transaction((tx) =>
        tx.executeScript("DROP TRIGGER synthetic_failure"),
      );
      advance();
      await inventory.register(input, passphrase);
      expect(counts()).toEqual([1n, 1n, 1n]);
    },
  );
  it("rejects mutations, forged authority, impossible readings and coercion before writes", async () => {
    let calls = 0;
    const hook = () => {
      calls++;
      throw new Error(passphrase);
    };
    for (const invalid of [
      null,
      [],
      1n,
      { ...request(), actorId: "owner" },
      Object.defineProperty({}, "draft", { get: hook }),
      { [Symbol.toPrimitive]: hook },
    ])
      expect(() => captureInventoryRequest(invalid)).toThrow(
        "invalid_inventory_input",
      );
    const input = request({ title: "original" });
    const pending = inventory.register(input, passphrase);
    input.draft = { ...input.draft, title: "changed" };
    await expect(inventory.register(request(), passphrase)).rejects.toThrow(
      "authorization_denied",
    );
    const result = await pending;
    expect(inventory.detail(result.itemId).item.draft.title).toBe("original");
    expect(calls).toBe(0);
    advance();
    await expect(
      inventory.register(
        request({
          measurements: {
            gross: { unit: "gram", enteredText: "5" },
            stone: null,
            netGold: { unit: "gram", enteredText: "6" },
          },
        }),
        passphrase,
      ),
    ).rejects.toThrow("invalid_inventory_input");
    expect(counts()).toEqual([1n, 1n, 1n]);
  });
  it("enforces immutable history and literal bound search without using official sequences", async () => {
    const result = await inventory.register(
      request({ title: "100%_ exact ' stock" }),
      passphrase,
    );
    expect(inventory.list({ search: "100%_", after: null }).items).toHaveLength(
      1,
    );
    expect(
      inventory.list({ search: "' OR 1=1 --", after: null }).items,
    ).toHaveLength(0);
    expect(
      inventory.list({ search: result.lookupCode.toLowerCase(), after: null })
        .items,
    ).toHaveLength(1);
    for (const table of [
      "inventory_items",
      "inventory_registration_history",
      "inventory_registration_retries",
    ]) {
      expect(() => db.run(`DELETE FROM ${table}`)).toThrow(
        "inventory_history_immutable",
      );
      expect(() => db.run(`UPDATE ${table} SET id=id`)).toThrow(
        "inventory_history_immutable",
      );
    }
    expect(db.get("SELECT count(*) AS n FROM rate_publications")!.n).toBe(0n);
  });
  it("treats malformed stored retry evidence as uncertainty, never a correctable input failure", async () => {
    const input = request();
    await inventory.register(input, passphrase);
    advance();
    db.transaction((tx) => {
      tx.executeScript(
        "DROP TRIGGER inventory_registration_retries_immutable_update",
      );
      tx.run(
        "UPDATE inventory_registration_retries SET outcome='{}' WHERE id=?",
        [input.retryId],
      );
    });
    await expect(inventory.register(input, passphrase)).rejects.toThrow(
      "inventory_storage_unavailable",
    );
    expect(counts()).toEqual([1n, 1n, 1n]);
  });
});
