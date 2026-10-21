import { describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile, readdir, rm, unlink } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { runInNewContext } from "node:vm";
import { randomUUID } from "node:crypto";
import { fixtureInventoryDraft } from "../../src/core/gold/inventoryRegistration.test-support";
import type { BrowserWindow, IpcMainInvokeEvent } from "electron";
vi.mock("electron", () => ({
  app: { on: vi.fn(), removeListener: vi.fn() },
  dialog: {},
  ipcMain: { handle: vi.fn(), removeHandler: vi.fn() },
}));
import { ipcMain } from "electron";
import { attachRecoveryIpc, recoveryResult, seedRestoredPending } from "./ipc";
import {
  ProtectedRecoveryService,
  restoreProtectedArchive,
  pendingKeys,
} from "./service";
import {
  independentTestProtection,
  recoveryFixture,
  fixtureKey,
  fixtureOwner,
} from "../testing/recovery-fixtures";
import { SqliteConnection } from "../storage/sqlite";
import { GoldRateStore } from "../rates/store";
import { APP_MIGRATIONS } from "../appMigrations";
describe("recovery IPC boundary", () => {
  it("rejects wrong main frames before getters, dialogs, paths or credentials are accessed", async () => {
    const frame = { url: "pos://app/settings" },
      contents = { mainFrame: frame, on: vi.fn(), removeListener: vi.fn() };
    const window = {
      isDestroyed: () => false,
      webContents: contents,
    } as unknown as BrowserWindow;
    const service = Object.create(
      ProtectedRecoveryService.prototype,
    ) as ProtectedRecoveryService;
    const detach = attachRecoveryIpc(window, service, false, false);
    const handlers = vi.mocked(ipcMain.handle).mock.calls.slice(-5);
    expect(handlers).toHaveLength(5);
    const getter = vi.fn(() => {
      throw new Error("synthetic-private-credential");
    });
    for (const [, handler] of handlers)
      expect(
        await handler(
          {
            sender: contents,
            senderFrame: { url: frame.url },
          } as unknown as IpcMainInvokeEvent,
          Object.defineProperty({}, "passphrase", { get: getter }),
        ),
      ).toEqual({ ok: false, error: "authorization_denied" });
    expect(getter).not.toHaveBeenCalled();
    detach();
    expect(ipcMain.removeHandler).toHaveBeenCalledTimes(5);
  });
  it("redacts unexpected exceptions", async () => {
    expect(
      await recoveryResult(async () => {
        throw new Error("synthetic-secret-path-customer");
      }),
    ).toEqual({ ok: false, error: "recovery_failed" });
  });
  for (const restart of [false, true])
    it(`keeps continuity locked when restored pending storage disappears${restart ? " across restart" : " before confirmation"}`, async () => {
      const root = await mkdtemp(path.join(tmpdir(), "pos-recovery-ipc-unit-"));
      const protection = independentTestProtection();
      const f = await recoveryFixture(root, protection);
      let targetDb: SqliteConnection | undefined;
      let detach = () => {};
      try {
        const pending = await f.command();
        const service = new ProtectedRecoveryService(
          f.db,
          f.rates,
          protection,
          root,
        );
        const archive = path.join(root, "snapshot.posbackup");
        await service.backup(archive, fixtureOwner, fixtureKey, {
          sale: f.sales.protect(pending),
          inventory: null,
        });
        const target = path.join(root, "target");
        await restoreProtectedArchive(
          archive,
          target,
          fixtureKey,
          fixtureOwner,
          protection,
          service.status().ownerFingerprint,
        );
        targetDb = new SqliteConnection(path.join(target, "rates-v1.sqlite"));
        const restored = new ProtectedRecoveryService(
          targetDb,
          new GoldRateStore(targetDb, f.clock, APP_MIGRATIONS),
          protection,
          target,
        );
        const frame = { url: "pos://app/settings" };
        const storage = new Map<string, string>();
        const localStorage = {
          getItem: (key: string) => storage.get(key) ?? null,
          setItem: (key: string, value: string) => storage.set(key, value),
        };
        const contents = {
          mainFrame: frame,
          on: vi.fn(),
          removeListener: vi.fn(),
          executeJavaScript: vi.fn(async (script: string): Promise<unknown> =>
            structuredClone(runInNewContext(script, { localStorage })),
          ),
        };
        const window = {
          isDestroyed: () => false,
          webContents: contents,
        } as unknown as BrowserWindow;
        await seedRestoredPending(window, restored);
        expect(storage.has(pendingKeys[0])).toBe(true);
        expect(await readdir(target)).toContain(
          "restored-pending-installed-v1",
        );
        const manifest = await readFile(
          path.join(target, "restored-pending-installed-v1"),
        );
        const before = restored.status();
        detach = attachRecoveryIpc(window, restored, false, true);
        const load = contents.on.mock.calls.at(-1)![1] as () => void;
        load();
        await vi.waitFor(() =>
          expect(contents.executeJavaScript.mock.calls.length).toBeGreaterThan(
            0,
          ),
        );
        // Let the load handler settle, then simulate loss without a resolution in trusted history.
        await new Promise((resolve) => setTimeout(resolve, 30));
        storage.delete(pendingKeys[0]);
        if (restart) {
          detach();
          targetDb.close();
          targetDb = new SqliteConnection(path.join(target, "rates-v1.sqlite"));
          const reopened = new ProtectedRecoveryService(
            targetDb,
            new GoldRateStore(targetDb, f.clock, APP_MIGRATIONS),
            protection,
            target,
          );
          detach = attachRecoveryIpc(window, reopened, false, true);
          (contents.on.mock.calls.at(-1)![1] as () => void)();
          await new Promise((resolve) => setTimeout(resolve, 30));
          // Simulate unavailable storage: it must not count as successful preservation.
          storage.clear();
        }
        const handler = vi
          .mocked(ipcMain.handle)
          .mock.calls.slice(-5)
          .find(([name]) => name === "pos-recovery:confirm")![1];
        expect(
          await handler(
            {
              sender: contents,
              senderFrame: frame,
            } as unknown as IpcMainInvokeEvent,
            {
              passphrase: fixtureOwner,
              confirmation: {
                lastReference: before.lastReference,
                lastAtUtc: before.lastAtUtc,
                nextCounter: before.nextCounter,
                complete: true,
                pendingReviewed: true,
              },
            },
          ),
        ).toEqual({ ok: false, error: "recovery_continuity_required" });
        expect(
          targetDb.get("SELECT locked FROM recovery_control")!.locked,
        ).toBe(1n);
        expect(
          await readFile(path.join(target, "restored-pending-installed-v1")),
        ).toEqual(manifest);
      } finally {
        detach();
        targetDb?.close();
        f.db.close();
        await rm(root, { recursive: true, force: true });
      }
    }, 30000);
  it("retains both pending payloads, accepts only exact committed resolution, and fails closed on missing manifest", async () => {
    const root = await mkdtemp(
      path.join(tmpdir(), "pos-recovery-pending-unit-"),
    );
    const protection = independentTestProtection();
    const f = await recoveryFixture(root, protection);
    let db: SqliteConnection | undefined;
    try {
      const command = await f.command();
      const inventory = {
        operation: "register_inventory" as const,
        retryId: randomUUID(),
        draft: fixtureInventoryDraft(),
      };
      await f.inventory.register(inventory, fixtureOwner);
      await f.sales.finalize(f.sales.protect(command), fixtureOwner);
      const archive = path.join(root, "snapshot.posbackup"),
        target = path.join(root, "target");
      const source = new ProtectedRecoveryService(
        f.db,
        f.rates,
        protection,
        root,
      );
      await source.backup(archive, fixtureOwner, fixtureKey, {
        sale: f.sales.protect(command),
        inventory: JSON.stringify(inventory),
      });
      await restoreProtectedArchive(
        archive,
        target,
        fixtureKey,
        fixtureOwner,
        protection,
        source.status().ownerFingerprint,
      );
      db = new SqliteConnection(path.join(target, "rates-v1.sqlite"));
      const service = new ProtectedRecoveryService(
        db,
        new GoldRateStore(db, f.clock, APP_MIGRATIONS),
        protection,
        target,
      );
      const storage = new Map<string, string>();
      const executeJavaScript = vi.fn(async (script: string) =>
        structuredClone(
          runInNewContext(script, {
            localStorage: {
              getItem: (key: string) => storage.get(key) ?? null,
              setItem: (key: string, value: string) => storage.set(key, value),
            },
          }),
        ),
      );
      const window = {
        webContents: { executeJavaScript },
      } as unknown as BrowserWindow;
      await seedRestoredPending(window, service);
      const installed = await service.restoredPending();
      expect(installed?.installed).toBe(true);
      expect(installed?.state.inventory).toBe(JSON.stringify(inventory));
      storage.clear();
      // Complete trusted retry history proves resolution; restarting must not resurrect commands.
      await seedRestoredPending(window, service);
      expect(storage.size).toBe(0);
      service.assertPendingPreserved(installed!.state, {
        sale: null,
        inventory: null,
      });
      expect(() =>
        service.assertPendingPreserved(
          {
            ...installed!.state,
            sale: f.sales.protect({
              ...command,
              customer: {
                ...command.customer,
                name: "Different synthetic customer",
              },
            }),
          },
          { sale: null, inventory: null },
        ),
      ).toThrow("recovery_continuity_required");
      expect(() =>
        service.assertPendingPreserved(
          {
            ...installed!.state,
            inventory: JSON.stringify({
              ...inventory,
              draft: { ...inventory.draft, title: "Changed synthetic item" },
            }),
          },
          { sale: null, inventory: null },
        ),
      ).toThrow("recovery_continuity_required");
      await unlink(path.join(target, "restored-pending-installed-v1"));
      await expect(seedRestoredPending(window, service)).rejects.toThrow(
        "recovery_continuity_required",
      );
      expect(db.get("SELECT locked FROM recovery_control")!.locked).toBe(1n);
    } finally {
      db?.close();
      f.db.close();
      await rm(root, { recursive: true, force: true });
    }
  }, 30000);
});
