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
import { StocktakingPage } from "./StocktakingPage";
import { OwnerSessionProvider } from "./OwnerSession";
import { i18n } from "../locales/i18n";
import { fixtureStockCount } from "../core/stocktaking.test-support";
import type { StocktakingApi } from "../services/stocktaking";
import type {
  OwnerSessionApi,
  OwnerSessionState,
} from "../services/ownerSession";
const recover = vi.fn<StocktakingApi["recover"]>(),
  list = vi.fn<StocktakingApi["list"]>(),
  detail = vi.fn<StocktakingApi["detail"]>(),
  write = vi.fn<StocktakingApi["write"]>(),
  print = vi.fn<StocktakingApi["print"]>();
let state: OwnerSessionState, emit: (s: OwnerSessionState) => void;
const count = fixtureStockCount();
beforeEach(() => {
  localStorage.clear();
  vi.resetAllMocks();
  list.mockResolvedValue({
    ok: true,
    value: [
      { id: count.id, startedAtUtc: count.startedAtUtc, finalized: false },
    ],
  });
  detail.mockResolvedValue({ ok: true, value: count });
  write.mockResolvedValue({
    ok: true,
    value: { countId: count.id, eventId: count.id, replayed: false },
  });
  print.mockResolvedValue({ ok: true, value: true });
  Object.defineProperty(window, "stocktaking", {
    configurable: true,
    value: { list, detail, write, print, recover } satisfies StocktakingApi,
  });
  state = {
    active: true,
    enrolled: true,
    generation: 1,
    reason: "manual",
    idleMilliseconds: 600000,
    absoluteMilliseconds: 28800000,
  };
  Object.defineProperty(window, "ownerSession", {
    configurable: true,
    value: {
      status: async () => state,
      signIn: async () => ({ ok: true, value: state }),
      lock: async () => {
        state = { ...state, active: false, generation: state.generation + 1 };
        emit(state);
      },
      onChanged: (f) => {
        emit = f;
        return () => {};
      },
    } satisfies OwnerSessionApi,
  });
});
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, "stocktaking");
  Reflect.deleteProperty(window, "ownerSession");
});
async function mount(language: "en" | "my") {
  await i18n.changeLanguage(language);
  render(
    <MemoryRouter>
      <OwnerSessionProvider>
        <StocktakingPage />
      </OwnerSessionProvider>
    </MemoryRouter>,
  );
  await waitFor(() =>
    expect(document.getElementById("stocktaking-start")).not.toBeNull(),
  );
}
async function open() {
  fireEvent.click(
    await screen.findByRole("button", { name: new RegExp(count.id) }),
  );
  await waitFor(() =>
    expect(document.getElementById("stocktaking-code")).not.toBeNull(),
  );
}
it.each(["en", "my"] as const)(
  "%s routine counting uses Enter, exact display and explicit review without another password",
  async (language) => {
    await mount(language);
    await open();
    expect(document.querySelectorAll('input[type="password"]')).toHaveLength(0);
    fireEvent.change(document.getElementById("stocktaking-code")!, {
      target: { value: count.expected[0]!.lookupCode },
    });
    fireEvent.submit(
      document.getElementById("stocktaking-code")!.closest("form")!,
    );
    await waitFor(() => expect(write).toHaveBeenCalledTimes(1));
    expect(write.mock.calls[0]![0]).toMatchObject({
      operation: "scan",
      countId: count.id,
      code: count.expected[0]!.lookupCode,
    });
    await waitFor(() =>
      expect(
        (document.getElementById("stocktaking-code") as HTMLInputElement)
          .disabled,
      ).toBe(false),
    );
    expect(
      (document.getElementById("stocktaking-finalize") as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    fireEvent.click(document.getElementById("stocktaking-reviewed")!);
    expect(
      (document.getElementById("stocktaking-finalize") as HTMLButtonElement)
        .disabled,
    ).toBe(false);
    fireEvent.change(document.getElementById("stocktaking-code")!, {
      target: { value: "changed" },
    });
    expect(
      (document.getElementById("stocktaking-finalize") as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    fireEvent.click(document.getElementById("stocktaking-print")!);
    await waitFor(() => expect(print).toHaveBeenCalledWith(count.id, language));
  },
);
it.each(["en", "my"] as const)(
  "%s lock during a pending write hides data and preserves the uncertain request through denied retries and remount",
  async (language) => {
    let resolve!: (v: Awaited<ReturnType<StocktakingApi["write"]>>) => void;
    write.mockReturnValueOnce(new Promise((r) => (resolve = r)));
    await mount(language);
    await open();
    fireEvent.change(document.getElementById("stocktaking-code")!, {
      target: { value: "TEST unknown" },
    });
    fireEvent.submit(
      document.getElementById("stocktaking-code")!.closest("form")!,
    );
    const saved = localStorage.getItem("pos-stocktaking-request-v1");
    expect(saved).not.toBeNull();
    fireEvent.click(document.getElementById("owner-session-lock")!);
    await act(async () => {
      resolve({
        ok: true,
        value: { countId: count.id, eventId: count.id, replayed: false },
      });
    });
    expect(document.getElementById("stocktaking-code")).toBeNull();
    expect(localStorage.getItem("pos-stocktaking-request-v1")).toBe(saved);
    await act(async () => {
      state = { ...state, active: true, generation: state.generation + 1 };
      emit(state);
    });
    recover.mockResolvedValue({ ok: false, error: "authorization_denied" });
    fireEvent.click(document.getElementById("stocktaking-retry")!);
    await waitFor(() => expect(recover).toHaveBeenCalledTimes(1));
    expect(localStorage.getItem("pos-stocktaking-request-v1")).toBe(saved);
    expect(
      (document.getElementById("stocktaking-start") as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    cleanup();
    await mount(language);
    expect(document.getElementById("stocktaking-retry")).not.toBeNull();
    expect(
      (document.getElementById("stocktaking-start") as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  },
);
it.each(["en", "my"] as const)(
  "%s prevents stale-count finalization while retaining observations and offering a fresh count",
  async (language) => {
    detail.mockResolvedValue({ ok: true, value: { ...count, stale: true } });
    await mount(language);
    await open();
    expect(
      (document.getElementById("stocktaking-reviewed") as HTMLInputElement)
        .disabled,
    ).toBe(true);
    expect(
      (document.getElementById("stocktaking-finalize") as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(
      (document.getElementById("stocktaking-start") as HTMLButtonElement)
        .disabled,
    ).toBe(false);
  },
);
it.each(["en", "my"] as const)(
  "%s recovered uncommitted finalization only reads until the owner reviews again",
  async (language) => {
    const pending = {
      operation: "finalize",
      retryId: crypto.randomUUID(),
      countId: count.id,
      reviewed: true,
    } as const;
    localStorage.setItem("pos-stocktaking-request-v1", JSON.stringify(pending));
    recover.mockResolvedValue({
      ok: true,
      value: { status: "uncommitted", count },
    });
    await mount(language);
    fireEvent.click(document.getElementById("stocktaking-retry")!);
    await waitFor(() =>
      expect(
        document.getElementById("stocktaking-recovery-reviewed"),
      ).not.toBeNull(),
    );
    expect(write).not.toHaveBeenCalled();
    expect(
      (document.getElementById("stocktaking-retry") as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    fireEvent.click(document.getElementById("stocktaking-recovery-reviewed")!);
    fireEvent.click(document.getElementById("stocktaking-retry")!);
    await waitFor(() => expect(write).toHaveBeenCalledWith(pending));
  },
);
it.each(["en", "my"] as const)(
  "%s committed recovery clears only the matching pending request without repeating a write",
  async (language) => {
    const pending = {
      operation: "start",
      retryId: crypto.randomUUID(),
    } as const;
    localStorage.setItem("pos-stocktaking-request-v1", JSON.stringify(pending));
    recover.mockResolvedValue({
      ok: true,
      value: {
        status: "committed",
        outcome: { countId: count.id, eventId: count.id, replayed: true },
      },
    });
    await mount(language);
    fireEvent.click(document.getElementById("stocktaking-retry")!);
    await waitFor(() =>
      expect(localStorage.getItem("pos-stocktaking-request-v1")).toBeNull(),
    );
    expect(write).not.toHaveBeenCalled();
  },
);
