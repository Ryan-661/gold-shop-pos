// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import expensePolicy from "../config/expense-categories.json";
import {
  captureExpenseCommand,
  EXPENSE_POLICY_VERSION,
} from "../core/operations/shopExpenses";
import { i18n } from "../locales/i18n";
import type {
  OwnerSessionApi,
  OwnerSessionState,
} from "../services/ownerSession";
import type {
  ExpenseWorkspace,
  PreparedExpense,
  SavedExpense,
  ShopExpensesApi,
} from "../services/shopExpenses";
import { OwnerSessionProvider } from "./OwnerSession";
import { ShopExpensesPage } from "./ShopExpensesPage";

const TODAY = "2026-12-11";
const AT_UTC = "2026-12-11T04:15:00.000Z";
const PENDING_ID = "11111111-1111-4111-8111-111111111111";
const RECORD_ID = "22222222-2222-4222-8222-222222222222";

const read = vi.fn<ShopExpensesApi["read"]>();
const prepare = vi.fn<ShopExpensesApi["prepare"]>();
const commit = vi.fn<ShopExpensesApi["commit"]>();
const recover = vi.fn<ShopExpensesApi["recover"]>();
const abandon = vi.fn<ShopExpensesApi["abandon"]>();
const print = vi.fn<ShopExpensesApi["print"]>();

let sessionState: OwnerSessionState;

function makePrepared(
  overrides: Record<string, unknown> = {},
): PreparedExpense {
  const command = captureExpenseCommand({
    policyVersion: EXPENSE_POLICY_VERSION,
    categoryPolicyVersion: expensePolicy.version,
    retryId: PENDING_ID,
    date: TODAY,
    category: "utilities",
    payee: "TEST YESC ရန်ကုန်လျှပ်စစ်",
    description: "TEST December electricity bill",
    totalMmk: "125000",
    payment: {
      cash: "125000",
      mmqr: "0",
      bank: "0",
      provider: null,
      electronicVerified: false,
    },
    ...overrides,
  });
  return {
    id: command.retryId,
    command,
    actorId: "owner-1",
    branchId: "branch-1",
    deviceId: "device-1",
    preparedAtUtc: AT_UTC,
  };
}

function makeSaved(prepared = makePrepared()): SavedExpense {
  return {
    id: RECORD_ID,
    reference: "EXP-000001",
    counter: "1",
    prepared,
    atUtc: AT_UTC,
  };
}

function makeWorkspace(
  overrides: Partial<ExpenseWorkspace> = {},
): ExpenseWorkspace {
  return {
    today: TODAY,
    postingEnabled: true,
    locked: false,
    totalCount: 0,
    activeTotalMmk: "0",
    todayActiveTotalMmk: "0",
    records: [],
    pending: null,
    ...overrides,
  };
}

beforeEach(() => {
  localStorage.clear();
  vi.resetAllMocks();
  read.mockResolvedValue({ ok: true, value: makeWorkspace() });
  prepare.mockImplementation(async (cmd) => ({
    ok: true,
    value: {
      id: cmd.retryId,
      command: cmd,
      actorId: "owner-1",
      branchId: "branch-1",
      deviceId: "device-1",
      preparedAtUtc: AT_UTC,
    },
  }));
  commit.mockResolvedValue({ ok: true, value: makeSaved() });
  recover.mockResolvedValue({ ok: true, value: { status: "abandoned" } });
  abandon.mockResolvedValue({ ok: true, value: { abandoned: true } });
  print.mockResolvedValue({ ok: true, value: "printed" });

  Object.defineProperty(window, "shopExpenses", {
    configurable: true,
    value: {
      read,
      prepare,
      commit,
      recover,
      abandon,
      print,
    } satisfies ShopExpensesApi,
  });

  sessionState = {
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
      status: async () => sessionState,
      signIn: async () => ({ ok: true, value: sessionState }),
      lock: async () => {},
      onChanged: () => () => {},
    } satisfies OwnerSessionApi,
  });
});

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, "shopExpenses");
  Reflect.deleteProperty(window, "ownerSession");
});

async function mount(language: "en" | "my", initialEntry = "/expenses") {
  await i18n.changeLanguage(language);
  render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <OwnerSessionProvider>
        <ShopExpensesPage />
      </OwnerSessionProvider>
    </MemoryRouter>,
  );
  await waitFor(() =>
    expect(document.getElementById("expense-load")).not.toBeNull(),
  );
}

describe("ShopExpensesPage UI", () => {
  it.each(["en", "my"] as const)(
    "%s prepares, reviews, commits EXP-000001 with Myanmar digits & active OwnerSession (no extra password), prints, and links to /corrections",
    async (language) => {
      await mount(language);
      expect(document.querySelectorAll('input[type="password"]')).toHaveLength(
        0,
      );

      fireEvent.click(document.getElementById("expense-load")!);
      await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
      await waitFor(() =>
        expect(document.getElementById("expense-payee")).not.toBeNull(),
      );

      fireEvent.change(document.getElementById("expense-category")!, {
        target: { value: "utilities" },
      });
      fireEvent.change(document.getElementById("expense-payee")!, {
        target: { value: "TEST YESC ရန်ကုန်လျှပ်စစ်" },
      });
      fireEvent.change(document.getElementById("expense-description")!, {
        target: { value: "TEST December electricity bill" },
      });
      // Cash auto-syncs with totalMmk while untouched
      fireEvent.change(document.getElementById("expense-total")!, {
        target: { value: "၁၂၅၀၀၀" },
      });
      expect(
        (document.getElementById("expense-cash") as HTMLInputElement).value,
      ).toBe("၁၂၅၀၀၀");

      fireEvent.click(document.getElementById("expense-prepare")!);
      await waitFor(() => expect(prepare).toHaveBeenCalledTimes(1));
      expect(prepare.mock.calls[0]![0]).toMatchObject({
        category: "utilities",
        totalMmk: "125000",
        payment: {
          cash: "125000",
          mmqr: "0",
          bank: "0",
          provider: null,
          electronicVerified: false,
        },
      });

      await waitFor(() =>
        expect(document.getElementById("expense-commit")).not.toBeNull(),
      );
      expect(
        (document.getElementById("expense-commit") as HTMLButtonElement)
          .disabled,
      ).toBe(true);

      fireEvent.click(document.getElementById("expense-reviewed")!);
      expect(
        (document.getElementById("expense-commit") as HTMLButtonElement)
          .disabled,
      ).toBe(false);

      const saved = makeSaved();
      read.mockResolvedValueOnce({
        ok: true,
        value: makeWorkspace({
          totalCount: 1,
          activeTotalMmk: "125000",
          todayActiveTotalMmk: "125000",
          records: [
            {
              record: saved,
              effectivePayee: saved.prepared.command.payee,
              effectiveDescription: saved.prepared.command.description,
              hasDescriptiveCorrection: false,
              reversed: false,
              reversedAtUtc: null,
              refundMmk: "0",
            },
          ],
        }),
      });

      fireEvent.click(document.getElementById("expense-commit")!);
      await waitFor(() => expect(commit).toHaveBeenCalledTimes(1));
      await waitFor(() =>
        expect(document.querySelector("[data-expense-saved]")).not.toBeNull(),
      );
      expect(
        document.querySelector("[data-expense-saved]")!.textContent,
      ).toContain("EXP-000001");

      fireEvent.click(document.getElementById("expense-print-saved")!);
      await waitFor(() =>
        expect(print).toHaveBeenCalledWith(RECORD_ID, language, ""),
      );

      const hrefs = Array.from(document.querySelectorAll("a")).map((a) =>
        a.getAttribute("href"),
      );
      expect(hrefs).toContain("/corrections?kind=expense&reference=EXP-000001");
      expect(
        document.querySelector('[data-expense-record="EXP-000001"]'),
      ).not.toBeNull();
    },
  );

  it("enforces electronicVerified checkbox on mixed Cash + MMQR payments and supports ?reference= deep-linking", async () => {
    const saved = makeSaved(
      makePrepared({
        category: "packaging_supplies",
        totalMmk: "100000",
        payment: {
          cash: "40000",
          mmqr: "60000",
          bank: "0",
          provider: "KBZPay",
          electronicVerified: true,
        },
      }),
    );
    read.mockResolvedValueOnce({
      ok: true,
      value: makeWorkspace({
        totalCount: 1,
        activeTotalMmk: "100000",
        todayActiveTotalMmk: "100000",
        records: [
          {
            record: saved,
            effectivePayee: saved.prepared.command.payee,
            effectiveDescription: saved.prepared.command.description,
            hasDescriptiveCorrection: false,
            reversed: false,
            reversedAtUtc: null,
            refundMmk: "0",
          },
        ],
      }),
    });

    await mount("en", "/expenses?reference=EXP-000001");
    expect(
      (document.getElementById("expense-search") as HTMLInputElement).value,
    ).toBe("EXP-000001");
    fireEvent.click(document.getElementById("expense-load")!);
    await waitFor(() =>
      expect(document.querySelector("[data-expense-saved]")).not.toBeNull(),
    );

    // Try preparing mixed payment without checking electronicVerified -> invalid_expense alert
    fireEvent.change(document.getElementById("expense-payee")!, {
      target: { value: "TEST Packaging Vendor" },
    });
    fireEvent.change(document.getElementById("expense-description")!, {
      target: { value: "TEST Pouches" },
    });
    fireEvent.change(document.getElementById("expense-total")!, {
      target: { value: "100000" },
    });
    fireEvent.change(document.getElementById("expense-cash")!, {
      target: { value: "40000" },
    });
    fireEvent.change(document.getElementById("expense-mmqr")!, {
      target: { value: "60000" },
    });
    fireEvent.click(document.getElementById("expense-prepare")!);
    expect(await screen.findByRole("alert")).not.toBeNull();
    expect(prepare).not.toHaveBeenCalled();

    // Check electronicVerified + provider -> succeeds
    fireEvent.change(document.getElementById("expense-provider")!, {
      target: { value: "KBZPay" },
    });
    fireEvent.click(document.getElementById("expense-electronic-verified")!);
    fireEvent.click(document.getElementById("expense-prepare")!);
    await waitFor(() => expect(prepare).toHaveBeenCalledTimes(1));
  });

  it("recovers unresolved pending expense from localStorage pointer and allows abandoning cleanly", async () => {
    localStorage.setItem("pos-shop-expense-pending-v1", PENDING_ID);
    const pendingPrepared = makePrepared();
    read.mockResolvedValueOnce({
      ok: true,
      value: makeWorkspace({
        pending: {
          status: "prepared",
          prepared: pendingPrepared,
          available: true,
        },
      }),
    });

    await mount("en");
    // Uncertain banner and recover button appear until verified
    expect(document.getElementById("expense-recover")).not.toBeNull();

    fireEvent.click(document.getElementById("expense-load")!);
    await waitFor(() =>
      expect(document.querySelector("[data-expense-prepared]")).not.toBeNull(),
    );
    expect(document.getElementById("expense-recover")).toBeNull();

    fireEvent.click(document.getElementById("expense-abandon")!);
    await waitFor(() => expect(abandon).toHaveBeenCalledWith(PENDING_ID, ""));
    expect(localStorage.getItem("pos-shop-expense-pending-v1")).toBeNull();
  });
});
