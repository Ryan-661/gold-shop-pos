import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { exactRational } from "../core/common";
import { normalizeWeightDigits } from "../core/gold/manualWeightInput";
import {
  captureExpenseCommand,
  EXPENSE_CATEGORIES,
  type ExpenseErrorCode,
  type PreparedExpense,
} from "../core/operations/shopExpenses";
import type { ExpenseWorkspace } from "../services/shopExpenses";
import { CsvExportButton } from "./CsvExportButton";
import { formatExactPreviewValue } from "./jewelryPreviewModel";
import { useOwnerView } from "./OwnerSession";

function displayMmk(value: string): string {
  return formatExactPreviewValue(
    exactRational(normalizeWeightDigits(value).trim() || "0", "1"),
  );
}

export function ShopExpensesPanel({
  selectedDate,
  onChanged,
}: {
  readonly selectedDate: string | null;
  readonly onChanged?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const language = i18n.resolvedLanguage === "my" ? "my" : "en";
  const { allowed, generation } = useOwnerView();
  const api = window.shopExpenses;

  const [workspace, setWorkspace] = useState<ExpenseWorkspace | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ExpenseErrorCode | null>(null);
  const [categoryCode, setCategoryCode] = useState<string>(
    EXPENSE_CATEGORIES[0]?.code ?? "other",
  );
  const [payee, setPayee] = useState("");
  const [note, setNote] = useState("");
  const [cash, setCash] = useState("");
  const [mmqr, setMmqr] = useState("0");
  const [bank, setBank] = useState("0");
  const [provider, setProvider] = useState("");
  const [reviewed, setReviewed] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  async function refresh() {
    if (!api || !allowed) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.read({ date: selectedDate }, "");
      if (res.ok) setWorkspace(res.value);
      else if (res.error !== "expense_disabled") setError(res.error);
    } catch {
      setError("expense_storage_unavailable");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, [api, allowed, generation, selectedDate]);

  if (!api || !allowed) return null;

  const openPending: PreparedExpense | null = workspace?.pending[0] ?? null;

  async function handlePrepare(event: React.FormEvent) {
    event.preventDefault();
    if (!api || !workspace || busy) return;
    setError(null);
    setNotice(null);
    let command;
    try {
      const mmqrClean = normalizeWeightDigits(mmqr).trim() || "0";
      const bankClean = normalizeWeightDigits(bank).trim() || "0";
      const cashClean = normalizeWeightDigits(cash).trim() || "0";
      const needsProvider = BigInt(mmqrClean) > 0n || BigInt(bankClean) > 0n;
      command = captureExpenseCommand({
        operation: "record_expense",
        retryId: crypto.randomUUID(),
        date: workspace.today,
        categoryCode,
        payee,
        note,
        payment: {
          cash: cashClean,
          mmqr: mmqrClean,
          bank: bankClean,
          provider: needsProvider ? provider.trim() || null : null,
        },
      });
    } catch {
      setError("invalid_expense_input");
      return;
    }

    setBusy(true);
    try {
      const res = await api.prepare(command, "");
      if (res.ok) {
        setReviewed(false);
        await refresh();
      } else {
        setError(res.error);
      }
    } catch {
      setError("expense_storage_unavailable");
    } finally {
      setBusy(false);
    }
  }

  async function handleCommit() {
    if (!api || !openPending || !reviewed || busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.commit(openPending.id, true, "");
      if (res.ok) {
        setPayee("");
        setNote("");
        setCash("");
        setMmqr("0");
        setBank("0");
        setProvider("");
        setReviewed(false);
        setNotice(
          t("shopExpenses.savedNotice", { reference: res.value.reference }),
        );
        await refresh();
        onChanged?.();
      } else {
        setError(res.error);
      }
    } catch {
      setError("expense_storage_unavailable");
    } finally {
      setBusy(false);
    }
  }

  async function handleAbandon() {
    if (!api || !openPending || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.abandon(openPending.id, "");
      if (res.ok) {
        setReviewed(false);
        await refresh();
      } else {
        setError(res.error);
      }
    } catch {
      setError("expense_storage_unavailable");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="operations-section shop-expenses-panel"
      aria-labelledby="shop-expenses-heading"
    >
      <div className="operations-badge-row">
        <h2 id="shop-expenses-heading">{t("shopExpenses.title")}</h2>
        <CsvExportButton
          dataset="expenses"
          fromDate={workspace?.selectedDate ?? selectedDate}
          toDate={workspace?.selectedDate ?? selectedDate}
        />
      </div>
      <p className="operations-subtle">{t("shopExpenses.hint")}</p>

      {error && <p role="alert">{t(`shopExpenses.errors.${error}`)}</p>}
      {notice && <p role="status">{notice}</p>}

      {workspace && workspace.enabled && !openPending && (
        <form
          className="shop-expenses-form"
          onSubmit={(e) => void handlePrepare(e)}
        >
          <div className="settings-grid-2">
            <label>
              <span>{t("shopExpenses.category")}</span>
              <select
                id="expense-category"
                value={categoryCode}
                disabled={busy}
                onChange={(e) => setCategoryCode(e.currentTarget.value)}
              >
                {EXPENSE_CATEGORIES.map((cat) => (
                  <option key={cat.code} value={cat.code}>
                    {language === "my" ? cat.my : cat.en}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>{t("shopExpenses.payee")}</span>
              <input
                id="expense-payee"
                type="text"
                maxLength={160}
                value={payee}
                disabled={busy}
                onChange={(e) => setPayee(e.currentTarget.value)}
              />
            </label>
            <label>
              <span>{t("shopExpenses.cash")}</span>
              <input
                id="expense-cash"
                inputMode="numeric"
                maxLength={24}
                value={cash}
                disabled={busy}
                onChange={(e) => setCash(e.currentTarget.value)}
              />
            </label>
            <label>
              <span>{t("shopExpenses.mmqr")}</span>
              <input
                id="expense-mmqr"
                inputMode="numeric"
                maxLength={24}
                value={mmqr}
                disabled={busy}
                onChange={(e) => setMmqr(e.currentTarget.value)}
              />
            </label>
            <label>
              <span>{t("shopExpenses.bank")}</span>
              <input
                id="expense-bank"
                inputMode="numeric"
                maxLength={24}
                value={bank}
                disabled={busy}
                onChange={(e) => setBank(e.currentTarget.value)}
              />
            </label>
            <label>
              <span>{t("shopExpenses.provider")}</span>
              <input
                id="expense-provider"
                type="text"
                maxLength={100}
                value={provider}
                disabled={busy}
                onChange={(e) => setProvider(e.currentTarget.value)}
              />
            </label>
          </div>
          <label>
            <span>{t("shopExpenses.note")}</span>
            <input
              id="expense-note"
              type="text"
              maxLength={300}
              value={note}
              disabled={busy}
              onChange={(e) => setNote(e.currentTarget.value)}
            />
          </label>
          <div className="settings-actions">
            <button id="expense-prepare" type="submit" disabled={busy}>
              {t("shopExpenses.prepareButton")}
            </button>
          </div>
        </form>
      )}

      {openPending && (
        <div className="operations-card" role="status">
          <h3>{t("shopExpenses.pendingTitle")}</h3>
          <p>
            {language === "my"
              ? openPending.command.categoryLabelMy
              : openPending.command.categoryLabelEn}{" "}
            — {displayMmk(openPending.command.totalMmk)} {t("inventory.mmk")} (
            {openPending.command.note})
          </p>
          <label className="settings-checkbox">
            <input
              id="expense-reviewed"
              type="checkbox"
              checked={reviewed}
              onChange={(e) => setReviewed(e.currentTarget.checked)}
            />
            <span>{t("shopExpenses.confirmReview")}</span>
          </label>
          <div className="settings-actions">
            <button
              id="expense-commit"
              type="button"
              disabled={busy || !reviewed}
              onClick={() => void handleCommit()}
            >
              {t("shopExpenses.commitButton")}
            </button>
            <button
              id="expense-abandon"
              type="button"
              className="secondary-button"
              disabled={busy}
              onClick={() => void handleAbandon()}
            >
              {t("shopExpenses.abandonButton")}
            </button>
          </div>
        </div>
      )}

      {workspace && (
        <div className="shop-expenses-list">
          <p>
            <strong>
              {t("shopExpenses.dayTotal", {
                date: workspace.selectedDate,
                amount: displayMmk(workspace.totalMmk),
              })}
            </strong>
          </p>
          {workspace.records.length === 0 ? (
            <p className="operations-subtle">{t("shopExpenses.empty")}</p>
          ) : (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>{t("shopExpenses.columns.reference")}</th>
                    <th>{t("shopExpenses.columns.category")}</th>
                    <th>{t("shopExpenses.columns.payee")}</th>
                    <th>{t("shopExpenses.columns.note")}</th>
                    <th>{t("shopExpenses.columns.total")}</th>
                  </tr>
                </thead>
                <tbody>
                  {workspace.records.map((rec) => (
                    <tr key={rec.id}>
                      <td>{rec.reference}</td>
                      <td>
                        {language === "my"
                          ? rec.command.categoryLabelMy
                          : rec.command.categoryLabelEn}
                      </td>
                      <td>{rec.command.payee || "—"}</td>
                      <td>{rec.command.note}</td>
                      <td>
                        {displayMmk(rec.command.totalMmk)} {t("inventory.mmk")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
