import { afterEach, expect, it } from "vitest";
import { mkdtempSync, rmSync, readFileSync, renameSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { SqliteConnection } from "../storage/sqlite";
import { GoldRateStore } from "../rates/store";
import { APP_MIGRATIONS } from "../appMigrations";
import { PawnStore } from "./store";
import { independentTestProtection } from "../testing/recovery-fixtures";
import {
  ProtectedRecoveryService,
  restoreProtectedArchive,
  verifyRecoveryDatabase,
} from "../recovery/service";
import { pawnFixtureCommand } from "../../src/core/pawn/desk.test-support";
import { decryptArchive, encryptArchive } from "../recovery/archive";
import { writeFile } from "node:fs/promises";
const dirs: string[] = [],
  dbs: SqliteConnection[] = [];
afterEach(() => {
  dbs.splice(0).forEach((d) => d.close());
  dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true }));
});
it("restores every pawn evidence group under a different protection key, locks writes and completes the original pending request once", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "pos-pawn-recovery-"));
  dirs.push(root);
  let millis = Date.parse("2026-01-01T05:00:00Z");
  const clock = () => new Date((millis += 2000)).toISOString();
  const password = "synthetic-pawn-recovery-owner",
    key = "synthetic-pawn-archive-passphrase";
  const db = new SqliteConnection(path.join(root, "rates-v1.sqlite"));
  dbs.push(db);
  const rates = new GoldRateStore(db, clock, APP_MIGRATIONS),
    protection = independentTestProtection(),
    pawns = new PawnStore(db, rates.owner, protection, true);
  await rates.enrollOwner(password);
  const c = {
    ...pawnFixtureCommand(),
    retryId: randomUUID(),
    contractId: randomUUID(),
  };
  await pawns.prepare(c, password);
  const first = await pawns.commit(c.retryId, true, password);
  const pending = {
    ...pawnFixtureCommand("redeem", 0, "1", "1020000"),
    contractId: c.contractId,
    retryId: randomUUID(),
  };
  await pawns.prepare(pending, password);
  const service = new ProtectedRecoveryService(db, rates, protection, root),
    archive = path.join(root, "synthetic.posbackup"),
    target = path.join(root, "target");
  const before = pawns.verifyRecovery();
  await service.backup(archive, password, key, { sale: null, inventory: null });
  const bytes = readFileSync(archive),
    targetProtection = independentTestProtection();
  const summary = await restoreProtectedArchive(
    archive,
    target,
    key,
    password,
    targetProtection,
    service.status().ownerFingerprint,
  );
  expect(summary.pawn).toEqual(before);
  expect(summary.locked).toBe(true);
  expect(readFileSync(archive)).toEqual(bytes);
  const restored = new SqliteConnection(path.join(target, "rates-v1.sqlite"));
  dbs.push(restored);
  const r = new GoldRateStore(restored, clock, APP_MIGRATIONS),
    p = new PawnStore(restored, r.owner, targetProtection, true),
    s = new ProtectedRecoveryService(restored, r, targetProtection, target);
  expect((await p.detail(c.contractId, password)).state.contract).toEqual(
    first.contract,
  );
  expect((await p.recover(pending.retryId, password)).status).toBe("prepared");
  expect(restored.get("SELECT count(*) AS n FROM pawn_events")!.n).toBe(1n);
  await expect(p.commit(pending.retryId, true, password)).rejects.toThrow(
    "authorization_denied",
  );
  const confirmation = {
    lastReference: summary.lastReference,
    lastAtUtc: summary.lastAtUtc,
    nextCounter: summary.nextCounter,
    complete: true,
    pendingReviewed: true,
    pawnLastReference: before.lastReference,
    pawnLastAtUtc: before.lastAtUtc,
    pawnNextCounter: before.nextCounter,
    pawnEvents: before.events,
    pawnLastEventAtUtc: before.lastEventAtUtc,
  };
  await expect(
    s.confirm({ ...confirmation, pawnNextCounter: "3" }, password),
  ).rejects.toThrow("recovery_continuity_required");
  expect(s.status().locked).toBe(true);
  renameSync(
    path.join(target, "restored-pending-v1"),
    path.join(target, "restored-pending-installed-v1"),
  );
  await s.confirm(confirmation, password);
  const saved = await p.commit(pending.retryId, true, password);
  expect(saved.detail.assessment.status).toBe("paid_awaiting_return");
  expect((await p.commit(pending.retryId, true, password)).replayed).toBe(true);
  expect(verifyRecoveryDatabase(restored, targetProtection).pawn).toMatchObject(
    { contracts: 1, events: "2", nextCounter: "2", pendingCount: 0 },
  );
  expect(restored.get("SELECT count(*) AS n FROM inventory_items")!.n).toBe(0n);
  const payload = JSON.parse(await decryptArchive(bytes, key)) as {
    data: Record<string, unknown>;
  };
  for (const table of [
    "pawn_contracts",
    "pawn_events",
    "pawn_payments",
    "pawn_custody",
    "pawn_retries",
    "pawn_pending",
    "pawn_pending_resolutions",
  ]) {
    const altered = structuredClone(payload);
    altered.data[table] = [];
    const corrupt = path.join(root, `${table}.posbackup`);
    await writeFile(
      corrupt,
      await encryptArchive(JSON.stringify(altered), key),
    );
    await expect(
      restoreProtectedArchive(
        corrupt,
        path.join(root, `invalid-${table}`),
        key,
        password,
        independentTestProtection(),
        service.status().ownerFingerprint,
      ),
    ).rejects.toThrow("recovery_failed");
  }
}, 30000);
it("verifies a legacy V1 archive at its original migration head before upgrading only the fresh restored target", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "pos-pawn-legacy-"));
  dirs.push(root);
  let millis = Date.parse("2026-01-01T05:00:00Z");
  const clock = () => new Date((millis += 2000)).toISOString(),
    password = "synthetic-pawn-legacy-owner",
    key = "synthetic-pawn-legacy-backup";
  const db = new SqliteConnection(path.join(root, "rates-v1.sqlite"));
  dbs.push(db);
  const rates = new GoldRateStore(db, clock, APP_MIGRATIONS),
    protection = independentTestProtection(),
    service = new ProtectedRecoveryService(db, rates, protection, root);
  await rates.enrollOwner(password);
  const archive = path.join(root, "new.posbackup");
  await service.backup(archive, password, key, { sale: null, inventory: null });
  const payload = JSON.parse(
    await decryptArchive(readFileSync(archive), key),
  ) as {
    version: string;
    migrations: unknown[];
    data: Record<string, unknown>;
    summary: Record<string, unknown>;
  };
  payload.version = "GOLD-PROTECTED-BACKUP-V1";
  payload.migrations = payload.migrations.slice(0, 4);
  delete payload.summary.pawn;
  delete payload.summary.books;
  delete payload.summary.corrections;
  delete payload.summary.posting;
  delete payload.summary.buybacks;
  delete payload.summary.exchanges;
  delete payload.summary.stocktaking;
  for (const name of Object.keys(payload.data))
    if (
      name.startsWith("pawn_") ||
      name.startsWith("book_") ||
      name.startsWith("correction_") ||
      name.startsWith("posting_") ||
      name.startsWith("buyback_") ||
      name.startsWith("exchange_") ||
      name.startsWith("stocktaking_") ||
      name.startsWith("shop_profile") ||
      name.startsWith("inventory_tag") ||
      name.startsWith("expense_") ||
      name === "shop_expenses" ||
      name === "media_attachments"
    )
      delete payload.data[name];
  const legacy = path.join(root, "legacy.posbackup");
  await writeFile(legacy, await encryptArchive(JSON.stringify(payload), key));
  const original = readFileSync(legacy),
    target = path.join(root, "legacy-restored"),
    targetProtection = independentTestProtection();
  const summary = await restoreProtectedArchive(
    legacy,
    target,
    key,
    password,
    targetProtection,
    service.status().ownerFingerprint,
  );
  expect(summary.pawn).toMatchObject({
    contracts: 0,
    events: "0",
    nextCounter: "1",
  });
  expect(readFileSync(legacy)).toEqual(original);
  const restored = new SqliteConnection(path.join(target, "rates-v1.sqlite"));
  dbs.push(restored);
  expect(restored.get("SELECT max(version) AS v FROM _pos_migrations")!.v).toBe(
    BigInt(APP_MIGRATIONS.length),
  );
  expect(
    restored.all("SELECT checksum FROM _pos_migrations WHERE version<=4"),
  ).toEqual(db.all("SELECT checksum FROM _pos_migrations WHERE version<=4"));
}, 30000);
