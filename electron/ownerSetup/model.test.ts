import { expect, it, beforeEach, afterEach, vi } from "vitest";
import {
  mkdtempSync,
  rmSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
vi.mock("electron", () => ({ app: { getPath: () => "unused" } }));
import { inspectSetupProfile, PackagedOwnerSetup } from "./model";
import { enrollRateOwner, openRateRuntime } from "../rates/runtime";
let root: string;
beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "pos-packaged-setup-model-"));
});
afterEach(() => {
  if (path.dirname(root) !== tmpdir()) throw Error("unsafe_cleanup");
  rmSync(root, { recursive: true });
});
const credential = "synthetic-owner-setup-credential";
const snapshot = (p: string) =>
  readdirSync(p)
    .sort()
    .map((name) => ({ name, bytes: readFileSync(path.join(p, name)) }));
it("inspects fresh and normal-app-initialized empty profiles without provisioning", () => {
  const missing = path.join(root, "new");
  expect(inspectSetupProfile(missing)).toBe("ready");
  expect(readdirSync(root)).toEqual([]);
  const runtime = openRateRuntime(root);
  runtime.connection.close();
  const before = snapshot(root);
  expect(inspectSetupProfile(root)).toBe("ready");
  expect(snapshot(root)).toEqual(before);
});
it("enrolls once, keeps posting disabled and rejects another owner without modifying files", async () => {
  const service = new PackagedOwnerSetup(
    { profile: root, baseProfile: root, account: "TEST" },
    enrollRateOwner,
    () => root,
  );
  expect(
    await service.enroll({
      profile: root,
      passphrase: credential,
      repeat: credential,
      reviewed: true,
    }),
  ).toEqual({ code: "setup_success" });
  const runtime = openRateRuntime(root);
  expect(runtime.posting.canPost()).toBe(false);
  runtime.connection.close();
  const before = snapshot(root);
  expect(service.info().code).toBe("setup_already_enrolled");
  expect(
    await service.enroll({
      profile: root,
      passphrase: credential + "other",
      repeat: credential + "other",
      reviewed: true,
    }),
  ).toEqual({ code: "setup_already_enrolled" });
  expect(snapshot(root)).toEqual(before);
});
it.each([
  "missing database",
  "empty database",
  "missing owner",
  "missing marker",
])("rejects inconsistent %s without changes", async (kind) => {
  if (kind === "missing owner") {
    const rt = openRateRuntime(root);
    rt.connection.close();
  }
  if (kind === "missing marker") {
    await enrollRateOwner(root, credential);
    const { unlinkSync } = await import("node:fs");
    unlinkSync(path.join(root, "owner-enrolled-v1"));
  } else {
    if (kind === "empty database")
      writeFileSync(path.join(root, "rates-v1.sqlite"), "");
    writeFileSync(path.join(root, "owner-enrolled-v1"), "existing marker");
  }
  const before = snapshot(root);
  expect(inspectSetupProfile(root)).toBe("setup_storage_unavailable");
  expect(snapshot(root)).toEqual(before);
});
it("rejects changed selection, unsupported/accessor/coercible inputs before enrollment", async () => {
  const enroll = vi.fn(async () => {}),
    service = new PackagedOwnerSetup(
      { profile: root, baseProfile: root, account: "TEST" },
      enroll,
      () => root,
    );
  const valid = {
    profile: root,
    passphrase: credential,
    repeat: credential,
    reviewed: true,
  };
  const getter = vi.fn(() => {
    throw Error("must_not_run");
  });
  const bad = Object.defineProperty({}, "passphrase", { get: getter });
  for (const input of [
    bad,
    Object.create(valid),
    { ...valid, extra: true },
    { ...valid, profile: root + "other" },
    { ...valid, reviewed: false },
    { ...valid, passphrase: { toString: getter } },
  ])
    expect((await service.enroll(input)).code).not.toBe("setup_success");
  expect(getter).not.toHaveBeenCalled();
  expect(enroll).not.toHaveBeenCalled();
  const changed = new PackagedOwnerSetup(
    service.target,
    enroll,
    () => root + "other",
  );
  expect((await changed.enroll(valid)).code).toBe("setup_storage_unavailable");
  expect(enroll).not.toHaveBeenCalled();
});
it("validates Unicode code points, UTF-8 bounds and complete repeats without coercion", async () => {
  const enroll = vi.fn(async () => {}),
    service = new PackagedOwnerSetup(
      { profile: root, baseProfile: root, account: "TEST" },
      enroll,
      () => root,
    );
  const send = (passphrase: string, repeat = passphrase) =>
    service.enroll({ profile: root, passphrase, repeat, reviewed: true });
  expect((await send("😀".repeat(14))).code).toBe("setup_passphrase_short");
  expect((await send("က".repeat(342))).code).toBe("setup_passphrase_large");
  expect((await send(credential, "different")).code).toBe("setup_mismatch");
  expect(enroll).not.toHaveBeenCalled();
  expect((await send("😀".repeat(15))).code).toBe("setup_success");
});
it.each(["advanced sequence", "unknown table", "designated posting"])(
  "refuses unenrolled %s without changing evidence",
  (kind) => {
    const runtime = openRateRuntime(root);
    if (kind === "advanced sequence")
      runtime.connection.run(
        "UPDATE jewelry_sale_sequence SET next_counter='2' WHERE singleton=1",
      );
    if (kind === "unknown table")
      runtime.connection.run("CREATE TABLE unrelated_evidence (value TEXT)");
    if (kind === "designated posting")
      runtime.connection.run(
        "UPDATE posting_control SET evidence='{}' WHERE singleton=1",
      );
    runtime.connection.close();
    const before = snapshot(root);
    expect(inspectSetupProfile(root)).toBe("setup_storage_unavailable");
    expect(snapshot(root)).toEqual(before);
  },
);
it("serializes enrollment attempts and redacts backend failures", async () => {
  let finish!: () => void;
  const enroll = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  const service = new PackagedOwnerSetup(
    { profile: root, baseProfile: root, account: "TEST" },
    enroll,
    () => root,
  );
  const input = {
    profile: root,
    passphrase: credential,
    repeat: credential,
    reviewed: true,
  };
  const first = service.enroll(input);
  expect(service.busy).toBe(true);
  expect(await service.enroll(input)).toEqual({ code: "setup_busy" });
  expect(service.busy).toBe(true);
  finish();
  expect(await first).toEqual({ code: "setup_success" });
  expect(enroll).toHaveBeenCalledTimes(1);
  const failed = new PackagedOwnerSetup(
    service.target,
    async () => {
      throw Error(credential);
    },
    () => root,
  );
  expect(await failed.enroll(input)).toEqual({
    code: "setup_enrollment_failed",
  });
});
