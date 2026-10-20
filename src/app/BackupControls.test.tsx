// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { BackupControls } from "./BackupControls";
import { i18n } from "../locales/i18n";
import type {
  ProtectedRecoveryApi,
  RecoverySummary,
} from "../services/protectedRecovery";
const summary: RecoverySummary = {
  branchId: "synthetic-branch",
  ownerFingerprint:
    "11111111-22222222-33333333-44444444-55555555-66666666-77777777-88888888",
  sales: 1,
  items: 2,
  nextCounter: "2",
  lastReference: "SALE-000001",
  lastAtUtc: "2026-10-19T01:00:00Z",
  pendingCount: 1,
  locked: true,
};
afterEach(() => {
  cleanup();
  delete (window as { protectedRecovery?: ProtectedRecoveryApi })
    .protectedRecovery;
});
function setup() {
  const api: ProtectedRecoveryApi = {
    inspect: vi.fn(async () => ({ ok: true as const, value: summary })),
    backup: vi.fn(async () => ({ ok: true as const, value: summary })),
    restore: vi.fn(async () => ({ ok: true as const, value: summary })),
    confirm: vi.fn(async () => ({
      ok: true as const,
      value: { ...summary, locked: false },
    })),
    openRestored: vi.fn(async () => ({ ok: true as const, value: null })),
  };
  Object.defineProperty(window, "protectedRecovery", {
    configurable: true,
    value: api,
  });
  render(<BackupControls />);
  return api;
}
const change = (id: string, value: string) =>
  fireEvent.change(document.getElementById(id)!, { target: { value } });
const submit = () => fireEvent.submit(document.querySelector("form")!);
describe("protected recovery controls", () => {
  it.each(["en", "my"])(
    "supports %s controls, key confirmation, private clearing and duplicate protection",
    async (language) => {
      await i18n.changeLanguage(language);
      const api = setup();
      change("recovery-mode", "backup");
      change("recovery-owner", "synthetic-owner-passphrase");
      change("recovery-key", "synthetic-backup-passphrase");
      submit();
      expect(api.backup).not.toHaveBeenCalled();
      change("recovery-repeat", "synthetic-backup-passphrase");
      await act(async () => {
        submit();
        submit();
      });
      expect(api.backup).toHaveBeenCalledExactlyOnceWith(
        "synthetic-owner-passphrase",
        "synthetic-backup-passphrase",
      );
      for (const id of ["recovery-owner", "recovery-key", "recovery-repeat"])
        expect((document.getElementById(id) as HTMLInputElement).value).toBe(
          "",
        );
      expect(screen.getByRole("status").textContent).toBe(
        i18n.t("recovery.backupDone"),
      );
    },
  );
  it("requires independently entered continuity evidence and review after authenticated inspection", async () => {
    await i18n.changeLanguage("en");
    const api = setup();
    change("recovery-owner", "synthetic-owner-passphrase");
    await act(async () => submit());
    expect(screen.getByText("SALE-000001")).toBeTruthy();
    change("recovery-mode", "confirm");
    change("recovery-owner", "synthetic-owner-passphrase");
    submit();
    expect(api.confirm).not.toHaveBeenCalled();
    change("recovery-reference", summary.lastReference!);
    change("recovery-time", summary.lastAtUtc!);
    change("recovery-counter", "2");
    fireEvent.click(document.getElementById("recovery-complete")!);
    fireEvent.click(document.getElementById("recovery-pending-reviewed")!);
    await act(async () => submit());
    expect(api.confirm).toHaveBeenCalledExactlyOnceWith(
      {
        lastReference: summary.lastReference,
        lastAtUtc: summary.lastAtUtc,
        nextCounter: "2",
        complete: true,
        pendingReviewed: true,
      },
      "synthetic-owner-passphrase",
    );
  });
  it("requires the separate original fingerprint for restore and displays it after authenticated backup", async () => {
    await i18n.changeLanguage("en");
    const api = setup();
    change("recovery-mode", "restore");
    change("recovery-owner", "synthetic-owner-passphrase");
    change("recovery-key", "synthetic-backup-passphrase");
    submit();
    expect(api.restore).not.toHaveBeenCalled();
    change("recovery-fingerprint", summary.ownerFingerprint);
    await act(async () => submit());
    expect(api.restore).toHaveBeenCalledExactlyOnceWith(
      "synthetic-owner-passphrase",
      "synthetic-backup-passphrase",
      summary.ownerFingerprint,
    );
    expect(screen.getByText(summary.ownerFingerprint)).toBeTruthy();
    expect(
      screen.getByText(i18n.t("recovery.fingerprintCustody")),
    ).toBeTruthy();
    expect(document.getElementById("recovery-open")).toBeTruthy();
  });
});
