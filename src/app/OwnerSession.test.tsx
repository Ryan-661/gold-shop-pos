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
import { useState } from "react";
import { MemoryRouter } from "react-router-dom";
import {
  OwnerSessionProvider,
  useOwnerCredential,
  useOwnerAttempt,
} from "./OwnerSession";
import { i18n } from "../locales/i18n";
import {
  JewelrySaleHistoryPage,
  SavedSaleVoucher,
} from "./JewelrySaleHistoryPage";
import { fixtureVoucher } from "../core/gold/saleVoucher.test-support";
import { GoldRatesPage } from "./GoldRatesPage";
import { fixtureRateBoard } from "./goldRates.test-support";
import type {
  OwnerSessionApi,
  OwnerSessionState,
} from "../services/ownerSession";
import type { JewelrySaleApi } from "../services/jewelrySale";
import type { GoldRateApi } from "../services/goldRateManagement";
let state: OwnerSessionState, listener: (s: OwnerSessionState) => void;
const signIn = vi.fn<OwnerSessionApi["signIn"]>();
const credential = "synthetic-ui-owner-passphrase";
const emit = (active: boolean) => {
  state = { ...state, active, generation: state.generation + 1 };
  listener(state);
};
beforeEach(() => {
  localStorage.clear();
  state = {
    active: false,
    enrolled: true,
    generation: 0,
    reason: "manual",
    idleMilliseconds: 600000,
    absoluteMilliseconds: 28800000,
  };
  signIn.mockReset();
  signIn.mockImplementation(async () => {
    emit(true);
    return { ok: true, value: state };
  });
  Object.defineProperty(window, "ownerSession", {
    configurable: true,
    value: {
      status: async () => state,
      signIn,
      lock: async () => emit(false),
      onChanged: (f: typeof listener) => {
        listener = f;
        return () => {};
      },
    } satisfies OwnerSessionApi,
  });
});
afterEach(() => {
  cleanup();
  for (const k of ["ownerSession", "jewelrySales", "goldRates"])
    Reflect.deleteProperty(window, k);
});
async function login() {
  fireEvent.change(document.getElementById("owner-session-passphrase")!, {
    target: { value: credential },
  });
  fireEvent.submit(
    document.getElementById("owner-session-passphrase")!.closest("form")!,
  );
  await waitFor(() =>
    expect(document.getElementById("owner-session-lock")).not.toBeNull(),
  );
}
function Draft() {
  const [draft, setDraft] = useState(""),
    [reviewed, setReviewed] = useState(false),
    [value, setValue] = useState(""),
    [busy, setBusy] = useState(false);
  const { canAuthorize, showPassphrase } = useOwnerCredential();
  const attempt = useOwnerAttempt(() => {
    setReviewed(false);
    setBusy(false);
  });
  async function load() {
    const valid = attempt();
    setBusy(true);
    await new Promise<void>((r) => {
      resolve = r;
    });
    if (valid()) {
      setValue("protected stale result");
      setBusy(false);
    }
  }
  return (
    <>
      <input
        aria-label="draft"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
      />
      <input
        aria-label="review"
        type="checkbox"
        checked={reviewed}
        onChange={(e) => setReviewed(e.target.checked)}
      />
      <button onClick={() => void load()} disabled={!canAuthorize || busy}>
        inspect
      </button>
      <p>{value}</p>
      <p>{showPassphrase ? "passphrase-required" : "routine-session"}</p>
    </>
  );
}
let resolve: () => void;
it.each(["en", "my"])(
  "%s permits printing again after lock without accepting an old completion",
  async (language) => {
    await i18n.changeLanguage(language);
    let finish!: (v: Awaited<ReturnType<JewelrySaleApi["print"]>>) => void;
    const print = vi
      .fn<JewelrySaleApi["print"]>()
      .mockImplementationOnce(
        () =>
          new Promise((r) => {
            finish = r;
          }),
      )
      .mockResolvedValue({ ok: true, value: { printed: true } });
    Object.defineProperty(window, "jewelrySales", {
      configurable: true,
      value: { print },
    });
    render(
      <MemoryRouter>
        <OwnerSessionProvider>
          <SavedSaleVoucher sale={fixtureVoucher()} />
        </OwnerSessionProvider>
      </MemoryRouter>,
    );
    await login();
    fireEvent.click(document.getElementById("sale-print")!);
    expect(print).toHaveBeenCalledTimes(1);
    fireEvent.click(document.getElementById("owner-session-lock")!);
    await login();
    fireEvent.click(document.getElementById("sale-print")!);
    await waitFor(() => expect(print).toHaveBeenCalledTimes(2));
    await act(async () => finish({ ok: false, error: "sale_print_failed" }));
    expect(
      document.querySelector('.owner-session-content [role="alert"]'),
    ).toBeNull();
    expect(
      (document.getElementById("sale-print") as HTMLButtonElement).disabled,
    ).toBe(false);
  },
);
it.each(["en", "my"])(
  "%s hides immediately, retains draft, resets review and ignores old completion after new sign-in",
  async (language) => {
    await i18n.changeLanguage(language);
    render(
      <OwnerSessionProvider>
        <Draft />
      </OwnerSessionProvider>,
    );
    await login();
    fireEvent.change(screen.getByLabelText("draft"), {
      target: { value: "unsaved TEST" },
    });
    fireEvent.click(screen.getByLabelText("review"));
    fireEvent.click(screen.getByText("inspect"));
    fireEvent.click(document.getElementById("owner-session-lock")!);
    expect(
      document.querySelector(".owner-session-content")!.hasAttribute("hidden"),
    ).toBe(true);
    expect(
      document.querySelector(".owner-session-content")!.hasAttribute("inert"),
    ).toBe(true);
    await login();
    await act(async () => resolve());
    expect((screen.getByLabelText("draft") as HTMLInputElement).value).toBe(
      "unsaved TEST",
    );
    expect((screen.getByLabelText("review") as HTMLInputElement).checked).toBe(
      false,
    );
    expect(screen.queryByText("protected stale result")).toBeNull();
    expect(screen.getByText("routine-session")).toBeTruthy();
    expect(JSON.stringify(localStorage)).not.toContain(credential);
  },
);
it("guards empty/duplicate sign-in, clears typed credential and rejects denial", async () => {
  await i18n.changeLanguage("en");
  let finish!: (v: Awaited<ReturnType<OwnerSessionApi["signIn"]>>) => void;
  signIn.mockImplementationOnce(
    () =>
      new Promise((r) => {
        finish = r;
      }),
  );
  render(
    <OwnerSessionProvider>
      <Draft />
    </OwnerSessionProvider>,
  );
  const field = await screen.findByLabelText(i18n.t("ownerSession.passphrase")),
    form = field.closest("form")!;
  fireEvent.submit(form);
  expect(signIn).not.toHaveBeenCalled();
  fireEvent.change(field, { target: { value: credential } });
  fireEvent.submit(form);
  fireEvent.submit(form);
  expect(signIn).toHaveBeenCalledTimes(1);
  expect((field as HTMLInputElement).value).toBe("");
  await act(async () => finish({ ok: false, error: "authorization_denied" }));
  expect(screen.getByRole("alert")).toBeTruthy();
  expect(
    document.querySelector(".owner-session-content")!.hasAttribute("hidden"),
  ).toBe(true);
});
it.each(["en", "my"])(
  "%s uses session history without redundant credentials and clears old load on lock",
  async (language) => {
    await i18n.changeLanguage(language);
    let finish!: (v: Awaited<ReturnType<JewelrySaleApi["history"]>>) => void;
    const history = vi.fn<JewelrySaleApi["history"]>().mockImplementation(
      () =>
        new Promise((r) => {
          finish = r;
        }),
    );
    Object.defineProperty(window, "jewelrySales", {
      configurable: true,
      value: { history },
    });
    render(
      <MemoryRouter>
        <OwnerSessionProvider>
          <JewelrySaleHistoryPage />
        </OwnerSessionProvider>
      </MemoryRouter>,
    );
    await login();
    expect(document.getElementById("sale-history-passphrase")).toBeNull();
    fireEvent.click(document.getElementById("sale-history-load")!);
    await waitFor(() => expect(history).toHaveBeenCalled());
    expect(history.mock.calls[0]![1]).toBe("");
    fireEvent.click(document.getElementById("owner-session-lock")!);
    await login();
    await act(async () =>
      finish({ ok: false, error: "sale_storage_unavailable" }),
    );
    expect(
      document.querySelector('.owner-session-content [role="alert"]'),
    ).toBeNull();
  },
);
it.each(["en", "my"])(
  "%s leaves daily confirmation explicit and official publication requires a fresh passphrase",
  async (language) => {
    await i18n.changeLanguage(language);
    const write = vi.fn<GoldRateApi["write"]>();
    Object.defineProperty(window, "goldRates", {
      configurable: true,
      value: {
        read: async () => ({ ok: true, value: fixtureRateBoard() }),
        history: async () => ({ ok: true, value: [] }),
        write,
        onChanged: () => () => {},
      } satisfies GoldRateApi,
    });
    render(
      <MemoryRouter>
        <OwnerSessionProvider>
          <GoldRatesPage />
        </OwnerSessionProvider>
      </MemoryRouter>,
    );
    await login();
    await waitFor(() =>
      expect(document.querySelectorAll(".rate-card").length).toBeGreaterThan(0),
    );
    const card = document.querySelector(".rate-card")!,
      check = card.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(check.checked).toBe(false);
    expect(write).not.toHaveBeenCalled();
    const amount = card.querySelector(
      'input:not([type="checkbox"]):not([type="password"])',
    )!;
    fireEvent.change(amount, { target: { value: "8500000" } });
    fireEvent.click(check);
    expect(card.querySelector('input[type="password"]')).not.toBeNull();
    const publish = Array.from(card.querySelectorAll("button")).find(
      (b) => b.textContent === i18n.t("rates.publish"),
    )!;
    expect(publish.disabled).toBe(true);
    expect(write).not.toHaveBeenCalled();
  },
);
