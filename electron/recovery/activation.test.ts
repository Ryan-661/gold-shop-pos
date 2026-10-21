import { describe, expect, it } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { activateRestoredProfile, selectedRecoveryProfile } from "./activation";
describe("explicit restored-profile selection", () => {
  it("persists the selected fresh profile across launch and never falls back after corrupt selection", () => {
    const root = mkdtempSync(path.join(tmpdir(), "pos-activation-unit-"));
    try {
      const base = path.join(root, "original"),
        target = path.join(root, "restored");
      expect(selectedRecoveryProfile(base)).toBe(base);
      mkdirSync(target);
      writeFileSync(
        path.join(target, "restored-pending-v1"),
        "synthetic-encrypted-marker",
      );
      activateRestoredProfile(base, target);
      expect(selectedRecoveryProfile(base)).toBe(target);
      writeFileSync(path.join(base, "active-recovery-profile-v1"), "{}");
      expect(() => selectedRecoveryProfile(base)).toThrow("recovery_failed");
      expect(() =>
        selectedRecoveryProfile(base, path.join(root, "missing")),
      ).toThrow();
    } finally {
      rmSync(root, { recursive: true });
    }
  });
});
