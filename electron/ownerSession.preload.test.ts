import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { EventEmitter } from "node:events";
import ts from "typescript";
import { expect, it, vi } from "vitest";
import type { OwnerSessionApi } from "../src/services/ownerSession";
import type { JewelrySaleApi } from "../src/services/jewelrySale";
function fixture(enabled = true) {
  const exposed = new Map<string, unknown>(),
    invoke = vi.fn<(name: string, ...args: unknown[]) => Promise<unknown>>(),
    ipc = Object.assign(new EventEmitter(), { invoke });
  const code = ts.transpileModule(
    readFileSync(new URL("./preload.cts", import.meta.url), "utf8"),
    {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
      },
    },
  ).outputText;
  runInNewContext(code, {
    exports: {},
    process: { argv: enabled ? ["--pos-owner-sessions"] : [] },
    require: (name: string) => {
      if (name !== "electron") throw Error("unexpected_preload_dependency");
      return {
        contextBridge: {
          exposeInMainWorld: (key: string, value: unknown) =>
            exposed.set(key, value),
        },
        ipcRenderer: ipc,
      };
    },
  });
  return {
    exposed,
    ipc,
    invoke,
    owner: exposed.get("ownerSession") as OwnerSessionApi,
    sales: exposed.get("jewelrySales") as JewelrySaleApi,
  };
}
it("a delayed status response cannot roll back the preload privacy generation", async () => {
  const f = fixture();
  let status!: (v: unknown) => void, complete!: (v: unknown) => void;
  f.invoke.mockImplementation(
    (name) =>
      new Promise((r) => {
        if (name.endsWith(":status")) status = r;
        else complete = r;
      }),
  );
  f.ipc.emit("pos-owner-session:changed", {}, { generation: 1 });
  const old = f.sales.history({ search: "", after: null }, ""),
    pending = f.owner.status();
  f.ipc.emit("pos-owner-session:changed", {}, { generation: 2 });
  status({ generation: 1 });
  await pending;
  complete({ ok: true, value: { items: ["private-old"], nextAfter: null } });
  await expect(old).rejects.toThrow("authorization_denied");
});
it("retains fixed APIs without exposing session tokens or a renderer activity heartbeat", () => {
  const f = fixture();
  expect(Object.keys(f.owner).sort()).toEqual([
    "lock",
    "onChanged",
    "signIn",
    "status",
  ]);
  expect(Object.isFrozen(f.owner)).toBe(true);
  expect(fixture(false).exposed.has("ownerSession")).toBe(false);
});
