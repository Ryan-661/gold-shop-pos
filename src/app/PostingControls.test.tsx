// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { i18n } from "../locales/i18n";
import { PostingControls, postingPendingKey } from "./PostingControls";
import type {
  OperationalPostingApi,
  PostingCommand,
  PostingRecovery,
  PostingReview,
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
  it.each(["restart", "lost preparation response"])(
    "shows the complete retained activation review before confirmation after %s",
    async (scenario) => {
      await i18n.changeLanguage(language);
      const state: PostingStatus = {
        ...base,
        purpose: "operational",
        revision: "4",
        expectedDigest: "a".repeat(64),
        sourceCommit: "1".repeat(40),
        blocked: "disabled",
      };
      const review: PostingReview = {
        instanceId: state.instanceId,
        revision: state.revision,
        expectedDigest: "b".repeat(64),
        sourceCommit: "2".repeat(40),
        readiness: {
          technical: "SYNTHETIC pending technical record",
          recovery: "SYNTHETIC pending replacement-machine record",
          human: "SIMULATED pending personal/printer record",
          opening: "SIMULATED pending opening record",
          singleWriter: "SIMULATED pending handover record",
        },
        contextDigest: "c".repeat(64),
        digest: "d".repeat(64),
      };
      const { api, command, recovered } = fixture(state);
      let captured: PostingCommand = {
        ...command,
        action: "activate",
        reason: "TEST recovered activation",
        review,
      };
      vi.spyOn(api, "review").mockResolvedValue({ ok: true, value: review });
      vi.spyOn(api, "recover").mockImplementation(async (id) => {
        expect(id).toBe(captured.requestId);
        return {
          ok: true,
          value: {
            ...recovered,
            command: captured,
            current: { ...state, pendingIds: [captured.requestId] },
          },
        };
      });
      if (scenario === "lost preparation response") {
        vi.spyOn(api, "prepare").mockImplementation(async (value) => {
          captured = value; // Main retained this exact command; its reply was lost.
          throw new Error("lost synthetic response");
        });
        const first = render(<PostingControls />);
        await screen.findByLabelText(label("expectedDigest"));
        input("posting-digest", review.expectedDigest);
        for (const [key, value] of Object.entries(review.readiness))
          input(`posting-${key}`, value);
        password();
        click("review");
        await screen.findByText(label("message.reviewed"));
        input("posting-reason", captured.reason);
        password();
        fireEvent.click(document.getElementById("posting-confirm")!);
        click("prepare");
        await screen.findByText(label("message.posting_storage"));
        expect(localStorage.getItem(postingPendingKey)).toBe(
          captured.requestId,
        );
        first.unmount();
      } else localStorage.setItem(postingPendingKey, captured.requestId);

      render(<PostingControls />);
      await screen.findByRole("button", { name: label("recover") });
      expect(
        screen.queryByRole("button", { name: label("commit") }),
      ).toBeNull();
      password();
      click("recover");
      await screen.findByRole("button", { name: label("commit") });
      const pending = screen.getByRole("region", {
        name:
          language === "en"
            ? "Captured review for pending activation"
            : "ဖွင့်ခွင့်စောင့်ဆိုင်းနေသော တောင်းဆိုချက်၏ သိမ်းထားသည့် စစ်ဆေးချက်",
      });
      const previous = screen.getByRole("region", {
        name: label("previousCandidate"),
      });
      for (const value of [state.expectedDigest!, state.sourceCommit!]) {
        expect(within(previous).getByText(value)).toBeTruthy();
        expect(within(pending).queryByText(value)).toBeNull();
      }
      for (const value of [
        review.instanceId,
        review.revision,
        review.expectedDigest,
        review.sourceCommit,
        ...Object.values(review.readiness),
        review.contextDigest,
        review.digest,
      ])
        expect(within(pending).getByText(value)).toBeTruthy();
      for (const key of Object.keys(review.readiness))
        expect(
          within(pending).getByText(label(`readiness.${key}`)),
        ).toBeTruthy();
      expect(within(pending).queryByRole("textbox")).toBeNull();
      expect(pending.querySelector("input, select, textarea")).toBeNull();
      expect(document.activeElement).toBe(within(pending).getByRole("heading"));
      const confirm = document.getElementById("posting-final-confirm")!;
      expect(
        pending.compareDocumentPosition(confirm) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      const commit = screen.getByRole("button", {
        name: label("commit"),
      }) as HTMLButtonElement;
      expect(commit.disabled).toBe(true);
      expect(
        (document.getElementById("posting-passphrase") as HTMLInputElement)
          .value,
      ).toBe("");
      password();
      fireEvent.click(confirm);
      expect(commit.disabled).toBe(false);
      click("commit");
      await waitFor(() =>
        expect(api.commit).toHaveBeenCalledWith(
          captured.requestId,
          "synthetic-ui-owner-passphrase",
        ),
      );
      expect(api.prepare).toHaveBeenCalledTimes(scenario === "restart" ? 0 : 1);
      expect(api.review).toHaveBeenCalledTimes(scenario === "restart" ? 0 : 1);
    },
  );
  it("keeps final activation confirmation blocked when recovered review is missing", async () => {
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
        command: { ...command, action: "activate", review: null },
      },
    });
    render(<PostingControls />);
    await screen.findByRole("button", { name: label("recover") });
    password();
    click("recover");
    await screen.findByRole("button", { name: label("commit") });
    password();
    fireEvent.click(document.getElementById("posting-final-confirm")!);
    const commit = screen.getByRole("button", {
      name: label("commit"),
    }) as HTMLButtonElement;
    expect(commit.disabled).toBe(true);
    expect(screen.getByRole("alert").textContent).toBe(
      label("reviewUnavailable"),
    );
    fireEvent.click(commit);
    expect(api.commit).not.toHaveBeenCalled();
    expect(localStorage.getItem(postingPendingKey)).toBe(command.requestId);
  });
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
  it("focuses the captured activation review heading synchronously during DOM commit before MutationObserver callbacks", async () => {
    await i18n.changeLanguage(language);
    const { api, command, recovered } = fixture({
      ...base,
      purpose: "operational",
      blocked: "disabled",
    });
    const review: PostingReview = {
      instanceId: base.instanceId,
      revision: base.revision,
      expectedDigest: "b".repeat(64),
      sourceCommit: "2".repeat(40),
      readiness: {
        technical: "SYNTHETIC pending technical record",
        recovery: "SYNTHETIC pending replacement-machine record",
        human: "SIMULATED pending personal/printer record",
        opening: "SIMULATED pending opening record",
        singleWriter: "SIMULATED pending handover record",
      },
      contextDigest: "c".repeat(64),
      digest: "d".repeat(64),
    };
    const captured: PostingCommand = {
      ...command,
      action: "activate",
      review,
    };
    localStorage.setItem(postingPendingKey, captured.requestId);
    vi.spyOn(api, "recover").mockResolvedValue({
      ok: true,
      value: { ...recovered, command: captured },
    });
    render(<PostingControls />);
    await screen.findByRole("button", { name: label("recover") });
    let activeAtCommit: Element | null = null;
    const observer = new MutationObserver(() => {
      if (document.getElementById("posting-commit") && !activeAtCommit) {
        activeAtCommit = document.activeElement;
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    password();
    click("recover");
    await screen.findByRole("button", { name: label("commit") });
    observer.disconnect();
    expect(activeAtCommit).toBe(
      document.getElementById("posting-pending-review-title"),
    );
  });
  it("supports 1-step live activation/pause and clears pending storage on prepare authorization failure", async () => {
    await i18n.changeLanguage(language);
    const { api } = fixture({
      ...base,
      blocked: "purpose",
    });
    api.activateLive = vi.fn(async () => ({
      ok: true as const,
      value: {
        ...base,
        purpose: "operational" as const,
        state: "active" as const,
        effective: true,
        blocked: null,
        revision: "2",
      },
    }));
    api.deactivateLive = vi.fn(async () => ({
      ok: true as const,
      value: {
        ...base,
        purpose: "operational" as const,
        state: "disabled" as const,
        effective: false,
        blocked: "disabled",
        revision: "3",
      },
    }));
    render(<PostingControls />);
    const activateBtn = (await screen.findByRole("button", {
      name: label("liveActivate"),
    })) as HTMLButtonElement;
    expect(activateBtn.disabled).toBe(true);
    password();
    fireEvent.click(document.getElementById("posting-live-confirm")!);
    expect(activateBtn.disabled).toBe(false);
    fireEvent.click(activateBtn);
    await screen.findByText(i18n.t("posting.message.live_activated"));
    expect(api.activateLive).toHaveBeenCalledTimes(1);

    const deactivateBtn = (await screen.findByRole("button", {
      name: label("liveDeactivate"),
    })) as HTMLButtonElement;
    password();
    fireEvent.click(document.getElementById("posting-live-confirm")!);
    fireEvent.click(deactivateBtn);
    await screen.findByText(i18n.t("posting.message.live_deactivated"));
    expect(api.deactivateLive).toHaveBeenCalledTimes(1);

    // Prepare typo must not deadlock localStorage
    vi.spyOn(api, "prepare").mockResolvedValueOnce({
      ok: false,
      error: "authorization_denied",
    });
    (document.getElementById("posting-advanced") as HTMLDetailsElement).open =
      true;
    input("posting-reason", "Test reason");
    fireEvent.change(document.getElementById("posting-action")!, {
      target: { value: "designate" },
    });
    password();
    fireEvent.click(document.getElementById("posting-confirm")!);
    fireEvent.click(document.getElementById("posting-prepare")!);
    await screen.findByText(i18n.t("posting.message.authorization_denied"));
    expect(localStorage.getItem(postingPendingKey)).toBeNull();
  });
});
