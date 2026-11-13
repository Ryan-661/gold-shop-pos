// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { OwnerCorrectionsPage } from "./OwnerCorrectionsPage";
import { i18n } from "../locales/i18n";
import {
  pawnFixtureCommand,
  pawnFixtureState,
} from "../core/pawn/desk.test-support";
import { planPawnAction } from "../core/pawn/desk";
import {
  fixtureSaleCommand,
  saleFixtureId,
} from "../core/gold/jewelryCheckout.test-support";
import {
  planOwnerCorrection,
  type CorrectionContext,
  type CorrectionCommand,
  type CorrectionRecord,
} from "../core/operations/ownerCorrections";
import type {
  CorrectionPrepared,
  CorrectionWorkspace,
  OwnerCorrectionsApi,
} from "../services/ownerCorrections";
const original = fixtureSaleCommand(),
  context: Extract<CorrectionContext, { kind: "sale" }> = {
    kind: "sale",
    targetId: saleFixtureId,
    reference: "SALE-000001",
    revision: "0",
    lastCorrectionId: null,
    reversed: false,
    sale: {
      version: "JEWELRY-SALE-V1",
      id: saleFixtureId,
      reference: "SALE-000001",
      counter: "1",
      actorId: saleFixtureId,
      branchId: saleFixtureId,
      deviceId: saleFixtureId,
      atUtc: "2026-01-01T05:00:00Z",
      command: original,
      checkout: original.review.checkout,
    },
  };
const c: CorrectionCommand = {
    retryId: saleFixtureId,
    targetId: saleFixtureId,
    kind: "sale",
    date: "2026-01-01",
    expectedBasis: "a".repeat(64),
    operation: "reverse",
    reason: "TEST correction",
    field: null,
    replacement: null,
    sameCustomer: false,
    cashHandedOver: true,
    originalItemReceived: true,
  },
  prepared: CorrectionPrepared = {
    id: c.retryId,
    command: c,
    context,
    plan: planOwnerCorrection(context, c, "2026-01-01T05:00:00Z"),
  },
  record: CorrectionRecord = {
    id: saleFixtureId,
    command: c,
    context,
    plan: prepared.plan,
    actorId: saleFixtureId,
    branchId: saleFixtureId,
    deviceId: saleFixtureId,
    atUtc: "2026-01-01T05:00:00Z",
  };
const workspace: CorrectionWorkspace = {
  today: c.date,
  locked: false,
  context,
  basis: c.expectedBasis,
  history: [],
  pending: null,
};
const read = vi.fn<OwnerCorrectionsApi["read"]>(),
  prepare = vi.fn<OwnerCorrectionsApi["prepare"]>(),
  commit = vi.fn<OwnerCorrectionsApi["commit"]>(),
  recover = vi.fn<OwnerCorrectionsApi["recover"]>(),
  abandon = vi.fn<OwnerCorrectionsApi["abandon"]>();
const input = (id: string, value: string) =>
    fireEvent.change(document.getElementById(id)!, { target: { value } }),
  click = (id: string) => fireEvent.click(document.getElementById(id)!);
const mount = () =>
  render(
    <MemoryRouter>
      <OwnerCorrectionsPage />
    </MemoryRouter>,
  );
async function load() {
  input("correction-reference", "SALE-000001");
  input("correction-passphrase", "synthetic-owner-passphrase");
  click("correction-load");
  await screen.findByText("Prepare a linked correction");
}
beforeEach(async () => {
  vi.resetAllMocks();
  localStorage.clear();
  await i18n.changeLanguage("en");
  Object.defineProperty(window, "ownerCorrections", {
    configurable: true,
    value: { read, prepare, commit, recover, abandon },
  });
  read.mockResolvedValue({ ok: true, value: workspace });
  prepare.mockResolvedValue({ ok: true, value: prepared });
  commit.mockResolvedValue({ ok: true, value: record });
  recover.mockResolvedValue({ ok: false, error: "authorization_denied" });
});
afterEach(cleanup);
it("requires supported physical confirmations, fresh owner proof and explicit original-request review", async () => {
  mount();
  await load();
  input("correction-operation", "reverse");
  input("correction-reason", "TEST correction");
  input("correction-passphrase", "synthetic-owner-passphrase");
  click("correction-prepare");
  await screen.findByRole("alert");
  expect(prepare).not.toHaveBeenCalled();
  click("correction-cash");
  click("correction-item");
  click("correction-prepare");
  await screen.findByText("Review original record, refund and resulting debt");
  expect(prepare.mock.calls[0]![0]).toMatchObject({
    kind: "sale",
    targetId: saleFixtureId,
    expectedBasis: c.expectedBasis,
    reason: "TEST correction",
    cashHandedOver: true,
    originalItemReceived: true,
  });
  expect(document.getElementById("correction-reason")).toBeNull();
  expect(
    (document.getElementById("correction-commit") as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  await act(() => i18n.changeLanguage("my"));
  expect(
    document.querySelector("[data-correction-review]")?.textContent,
  ).toContain("937,500");
  click("correction-reviewed");
  input("correction-passphrase", "synthetic-owner-passphrase");
  click("correction-commit");
  click("correction-commit");
  await waitFor(() => expect(commit).toHaveBeenCalledTimes(1));
  await waitFor(() =>
    expect(localStorage.getItem("pos-owner-correction-pending-v1")).toBeNull(),
  );
});
it("keeps uncertainty identity and editing locks through denial/restart, then recovers the original outcome without another write", async () => {
  mount();
  await load();
  input("correction-operation", "reverse");
  input("correction-reason", "TEST correction");
  click("correction-cash");
  click("correction-item");
  input("correction-passphrase", "synthetic-owner-passphrase");
  prepare.mockRejectedValueOnce(new Error("synthetic_lost_response"));
  click("correction-prepare");
  await screen.findByText(/Outcome unknown/);
  const id = localStorage.getItem("pos-owner-correction-pending-v1");
  expect(id).toBeTruthy();
  cleanup();
  mount();
  input("correction-passphrase", "incorrect-synthetic-password");
  click("correction-recover");
  await screen.findByText(i18n.t("corrections.errors.authorization_denied"));
  expect(localStorage.getItem("pos-owner-correction-pending-v1")).toBe(id);
  expect(document.getElementById("correction-prepare")).toBeNull();
  recover.mockResolvedValueOnce({
    ok: true,
    value: { status: "committed", record },
  });
  input("correction-passphrase", "synthetic-owner-passphrase");
  click("correction-recover");
  await screen.findByText(i18n.t("corrections.recovered"));
  expect(localStorage.getItem("pos-owner-correction-pending-v1")).toBeNull();
  expect(commit).not.toHaveBeenCalled();
});
it("recovers authoritative pending journal with explicit review and no plaintext customer/command storage", async () => {
  localStorage.setItem("pos-owner-correction-pending-v1", "invalid pointer");
  read.mockResolvedValue({
    ok: true,
    value: {
      ...workspace,
      pending: { status: "prepared", prepared, available: true },
    },
  });
  mount();
  input("correction-passphrase", "synthetic-owner-passphrase");
  click("correction-load");
  await screen.findByText("Review original record, refund and resulting debt");
  expect(read.mock.calls[0]![0].pendingId).toBeNull();
  expect(localStorage.getItem("pos-owner-correction-pending-v1")).toBe(
    prepared.id,
  );
  expect(
    (document.getElementById("correction-reviewed") as HTMLInputElement)
      .checked,
  ).toBe(false);
  expect(JSON.stringify(localStorage)).not.toContain("TEST correction");
});
it("protects empty/busy submissions and restores cancelled outcomes without posting", async () => {
  let finish!: (v: Awaited<ReturnType<OwnerCorrectionsApi["read"]>>) => void;
  read.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  mount();
  expect(
    (document.getElementById("correction-load") as HTMLButtonElement).disabled,
  ).toBe(true);
  input("correction-passphrase", "synthetic-owner-passphrase");
  click("correction-load");
  click("correction-load");
  expect(read).toHaveBeenCalledTimes(1);
  await act(() =>
    finish({
      ok: true,
      value: { ...workspace, pending: { status: "abandoned" } },
    }),
  );
  await screen.findByText(i18n.t("corrections.cancelled"));
  expect(localStorage.getItem("pos-owner-correction-pending-v1")).toBeNull();
  expect(commit).not.toHaveBeenCalled();
});
it.each(["en", "my"] as const)(
  "links loaded sale and pawn correction contexts to their targeted original record routes (%s)",
  async (language) => {
    mount();
    await load();
    await act(() => i18n.changeLanguage(language));
    const saleLink = screen.getByRole("link", {
      name: i18n.t("corrections.originalRecord"),
    });
    expect(saleLink.getAttribute("href")).toBe(
      `/sale-history/${saleFixtureId}`,
    );
    cleanup();
    await act(() => i18n.changeLanguage("en"));
    const pawnState = pawnFixtureState();
    const pawnCommand = pawnFixtureCommand("payment", 0, "1", "20000");
    const pawnPlan = planPawnAction(
      pawnState,
      pawnCommand,
      "2026-01-01T05:00:00Z",
    );
    read.mockResolvedValueOnce({
      ok: true,
      value: {
        ...workspace,
        context: {
          kind: "pawn",
          targetId: saleFixtureId,
          reference: "PAWN-000001",
          revision: "0",
          beforePayment: pawnState,
          state: pawnPlan.state,
          lastEvent: {
            id: saleFixtureId,
            contractId: saleFixtureId,
            revision: "1",
            actorId: saleFixtureId,
            branchId: saleFixtureId,
            deviceId: saleFixtureId,
            atUtc: "2026-01-01T05:00:00Z",
            command: pawnCommand,
            financial: pawnPlan.financial!,
            principalAfter: pawnPlan.state.principal,
            dueDateAfter: pawnPlan.state.dueDate,
          },
        },
      },
    });
    mount();
    await load();
    await act(() => i18n.changeLanguage(language));
    const pawnLink = screen.getByRole("link", {
      name: i18n.t("corrections.originalRecord"),
    });
    expect(pawnLink.getAttribute("href")).toBe("/pawn?reference=PAWN-000001");
  },
);
