import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("electron", () => ({ app: { getPath: () => "unused-test-profile" } }));
import { enrollRateOwner, openRateRuntime } from "./runtime";
let directory: string;
beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), "pos-rate-enrollment-"));
});
afterEach(() => {
  if (path.dirname(directory) !== tmpdir())
    throw new Error("Unexpected owned test directory");
  rmSync(directory, { recursive: true });
});
describe("supervised local rate enrollment", () => {
  describe.each(["empty database", "missing owner"] as const)(
    "existing marker with %s",
    (fixture) => {
      it.each(["open", "enroll"] as const)(
        "rejects %s without changing any existing profile files",
        async (operation) => {
          const database = path.join(directory, "rates-v1.sqlite");
          if (fixture === "empty database")
            writeFileSync(database, Buffer.alloc(0));
          else {
            const runtime = openRateRuntime(directory);
            runtime.connection.close();
          }
          writeFileSync(
            path.join(directory, "owner-enrolled-v1"),
            "synthetic existing marker\n",
          );
          writeFileSync(
            path.join(directory, "existing-notes.bin"),
            Buffer.from([0, 1, 255, 10]),
          );
          const snapshot = () =>
            readdirSync(directory)
              .sort()
              .map((name) => ({
                name,
                bytes: readFileSync(path.join(directory, name)),
              }));
          const before = snapshot();
          if (operation === "open")
            expect
              .soft(() => {
                const runtime = openRateRuntime(directory);
                runtime.connection.close();
              })
              .toThrow("rate_storage_unavailable");
          else
            await expect
              .soft(
                enrollRateOwner(
                  directory,
                  "synthetic-rejected-enrollment-passphrase",
                ),
              )
              .rejects.toThrow("rate_storage_unavailable");
          expect(snapshot()).toEqual(before);
        },
      );
    },
  );
  it("persists one real verifier/binding and marker, rejects reenrollment and missing marker without reset", async () => {
    await enrollRateOwner(directory, "synthetic-enrollment-test-passphrase");
    const runtime = openRateRuntime(directory);
    expect(runtime.store.read().enrolled).toBe(true);
    const identity = runtime.connection.get("SELECT * FROM rate_identity");
    runtime.connection.close();
    await expect(
      enrollRateOwner(directory, "another-synthetic-test-passphrase"),
    ).rejects.toThrow("owner_already_enrolled");
    const reopened = openRateRuntime(directory);
    expect(reopened.connection.get("SELECT * FROM rate_identity")).toEqual(
      identity,
    );
    reopened.connection.close();
    unlinkSync(path.join(directory, "owner-enrolled-v1"));
    expect(() => openRateRuntime(directory)).toThrow(
      "rate_storage_unavailable",
    );
  });
  it("rejects a missing enrolled database without silently creating another identity", () => {
    writeFileSync(
      path.join(directory, "owner-enrolled-v1"),
      "synthetic marker",
    );
    expect(() => openRateRuntime(directory)).toThrow(
      "rate_storage_unavailable",
    );
  });
});
