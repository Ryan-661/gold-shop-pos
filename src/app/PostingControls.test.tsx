// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { i18n } from "../locales/i18n";
import { PostingControls, postingPendingKey } from "./PostingControls";
import type {
  OperationalPostingApi,
  PostingCommand,
  PostingRecovery,
  PostingStatus,
} from "../services/operationalPosting";

const base: PostingStatus = {
  branchId: "synthetic-branch",
  instanceId: "11111111-1111-4111-8111-111111111111",
  sourceInstanceId: null,
  workstationId: null,
  purpose: "unclassified",
  state: "disabled",
  revision: "0",
  lastEventId: null,
  expectedDigest: null,
  sourceCommit: null,
  effective: false,
  blocked: "purpose",
  pendingIds: [],
};
afterEach(() => {
  cleanup();
  localStorage.clear();
  Object.defineProperty(window, "operationalPosting", {
    value: undefined,
    configurable: true,
  });
  vi.restoreAllMocks();
});
function fixture(state: PostingStatus = base) {
  const command: PostingCommand = {
    requestId: "22222222-2222-4222-8222-222222222222",
    action: "designate",
    instanceId: state.instanceId,
    expectedRevision: state.revision,
    reason: "TEST profile designation",
    review: null,
  };
  const recovered: PostingRecovery = {
    command,
    outcome: "prepared",
    historicalState: null,
    current: { ...state, pendingIds: [command.requestId] },
  };
  const api: OperationalPostingApi = {
    status: vi.fn<OperationalPostingApi["status"]>(async () => ({
      ok: true,
      value: state,
    })),
    review: vi.fn<OperationalPostingApi["review"]>(
      async (expectedDigest, readiness) => ({
        ok: true,
        value: {
          instanceId: state.instanceId,
          revision: state.revision,
          expectedDigest,
          sourceCommit: "1".repeat(40),
          readiness,
          contextDigest: "3".repeat(64),
          digest: "2".repeat(64),
        },
      }),
    ),
    prepare: vi.fn<OperationalPostingApi["prepare"]>(async (c) => ({
      ok: true,
      value: {
        ...recovered,
        command: c,
        current: { ...state, pendingIds: [c.requestId] },
      },
    })),
    commit: vi.fn<OperationalPostingApi["commit"]>(async () => ({
      ok: true,
      value: {
        ...recovered,
        outcome: "committed",
        historicalState: { ...state, purpose: "operational" },
        current: { ...state, purpose: "operational" },
      },
    })),
    recover: vi.fn<OperationalPostingApi["recover"]>(async () => ({
      ok: true,
      value: recovered,
    })),
    abandon: vi.fn<OperationalPostingApi["abandon"]>(async () => ({
      ok: true,
      value: { ...recovered, outcome: "abandoned", current: state },
    })),
  };
  Object.defineProperty(window, "operationalPosting", {
    value: api,
    configurable: true,
  });
  return { api, command, recovered };
}
const label = (key: string) => i18n.t(`posting.${key}`);
function input(id: string, value: string) {
  fireEvent.change(document.getElementById(id)!, { target: { value } });
}
const password = () =>
  input("posting-passphrase", "synthetic-ui-owner-passphrase");
const click = (key: string) =>
  fireEvent.click(screen.getByRole("button", { name: label(key) }));

describe.each(["en", "my"])("operational posting controls %s", (language) => {
  it("shows the actual target and requires explicit fresh authorization for each step", async () => {
    await i18n.changeLanguage(language);
    const { api } = fixture();
    render(<PostingControls />);
    await screen.findByText(base.instanceId);
    expect(
      screen.getByRole("heading", {
        name:
          language === "en"
            ? "Operational posting"
            : "လုပ်ငန်းငွေစာရင်းတင်သွင်းခွင့်",
      }),
    ).toBeTruthy();
    input("posting-reason", "TEST profile designation");
    password();
    expect(
      (
        screen.getByRole("button", {
          name: label("prepare"),
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    fireEvent.click(document.getElementById("posting-confirm")!);
    click("prepare");
    await screen.findByRole("button", { name: label("commit") });
    expect(api.prepare).toHaveBeenCalledTimes(1);
    expect(
      (document.getElementById("posting-passphrase") as HTMLInputElement).value,
    ).toBe("");
    expect(
      (
        screen.getByRole("button", {
          name: label("commit"),
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(localStorage.getItem(postingPendingKey)).not.toBeNull();
    password();
    fireEvent.click(document.getElementById("posting-final-confirm")!);
    click("commit");
    await waitFor(() =>
      expect(localStorage.getItem(postingPendingKey)).toBeNull(),
    );
    expect(api.commit).toHaveBeenCalledTimes(1);
    expect(
      (document.getElementById("posting-passphrase") as HTMLInputElement).value,
    ).toBe("");
  });
  it("requires independent digest and every readiness reference, never prefilling installed approval", async () => {
    await i18n.changeLanguage(language);
    const { api } = fixture({
      ...base,
      purpose: "operational",
      expectedDigest: "a".repeat(64),
      sourceCommit: "1".repeat(40),
      blocked: "disabled",
    });
    render(<PostingControls />);
    await screen.findByLabelText(label("expectedDigest"));
    expect(
      (document.getElementById("posting-digest") as HTMLInputElement).value,
    ).toBe("");
    password();
    input("posting-digest", "b".repeat(64));
    expect(
      (
        screen.getByRole("button", {
          name: label("review"),
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    for (const key of [
      "technical",
      "recovery",
      "human",
      "opening",
      "singleWriter",
    ])
      input(`posting-${key}`, `SYNTHETIC ${key}`);
    click("review");
    await screen.findByText(label("message.reviewed"));
    expect(api.review).toHaveBeenCalledWith(
      "b".repeat(64),
      expect.objectContaining({ technical: "SYNTHETIC technical" }),
      "synthetic-ui-owner-passphrase",
    );
    expect(
      (document.getElementById("posting-passphrase") as HTMLInputElement).value,
    ).toBe("");
    input("posting-digest", "c".repeat(64));
    password();
    input("posting-reason", "TEST activation");
    fireEvent.click(document.getElementById("posting-confirm")!);
    expect(
      (
        screen.getByRole("button", {
          name: label("prepare"),
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });
  it("retains lost preparation outcomes across remount and denied recovery", async () => {
    await i18n.changeLanguage(language);
    const { api } = fixture();
    vi.spyOn(api, "prepare").mockRejectedValue(new Error("lost response"));
    const view = render(<PostingControls />);
    await screen.findByText(base.instanceId);
    input("posting-reason", "TEST lost response");
    password();
    fireEvent.click(document.getElementById("posting-confirm")!);
    click("prepare");
    await screen.findByRole("button", { name: label("recover") });
    const id = localStorage.getItem(postingPendingKey);
    expect(id).not.toBeNull();
    view.unmount();
    vi.spyOn(api, "recover").mockResolvedValue({
      ok: false,
      error: "authorization_denied",
    });
    render(<PostingControls />);
    await screen.findByRole("button", { name: label("recover") });
    password();
    click("recover");
    await screen.findByText(label("message.authorization_denied"));
    expect(localStorage.getItem(postingPendingKey)).toBe(id);
    expect(screen.queryByRole("button", { name: label("prepare") })).toBeNull();
    expect(screen.queryByRole("button", { name: label("commit") })).toBeNull();
  });
  it("renders current disabled state after a historical active replay and clears only authenticated resolution", async () => {
    await i18n.changeLanguage(language);
    const { api, command, recovered } = fixture({
      ...base,
      purpose: "operational",
      blocked: "disabled",
    });
    localStorage.setItem(postingPendingKey, command.requestId);
    vi.spyOn(api, "recover").mockResolvedValue({
      ok: true,
      value: {
        ...recovered,
        outcome: "committed",
        historicalState: {
          ...base,
          purpose: "operational",
          state: "active",
          expectedDigest: "a".repeat(64),
        },
        current: { ...base, purpose: "operational", blocked: "disabled" },
      },
    });
    render(<PostingControls />);
    await screen.findByRole("button", { name: label("recover") });
    password();
    click("recover");
    await waitFor(() =>
      expect(localStorage.getItem(postingPendingKey)).toBeNull(),
    );
    expect(screen.getAllByText(label("disabled"))).toHaveLength(2);
    expect(screen.queryByText(label("active"))).toBeNull();
  });
});
