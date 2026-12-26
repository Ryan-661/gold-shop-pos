import { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { parseInventoryImportCsv } from "../core/gold/inventoryCsvImport";
import type {
  InventoryBulkRegisterOutcome,
  InventoryErrorCode,
} from "../services/inventory";

export function InventoryCsvImportPanel() {
  const { t } = useTranslation();
  const api = window.inventory;
  const [csvText, setCsvText] = useState("");
  const [batchRetryId, setBatchRetryId] = useState<string>(() =>
    crypto.randomUUID(),
  );
  const [passphrase, setPassphrase] = useState("");
  const [reviewed, setReviewed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [templateNotice, setTemplateNotice] = useState<string | null>(null);
  const [error, setError] = useState<InventoryErrorCode | null>(null);
  const [outcome, setOutcome] = useState<InventoryBulkRegisterOutcome | null>(
    null,
  );
  const fileRef = useRef<HTMLInputElement>(null);

  const parsed = useMemo(
    () => (csvText.trim() ? parseInventoryImportCsv(csvText) : null),
    [csvText],
  );

  if (!api?.registerBulk) return null;

  async function handleSaveTemplate() {
    if (!api?.saveImportTemplate) return;
    setTemplateNotice(null);
    const res = await api.saveImportTemplate();
    if (res.ok && res.value.status === "saved") {
      setTemplateNotice(
        t("inventoryImport.templateSaved", {
          fileName: res.value.fileName ?? "",
        }),
      );
    }
  }

  function handleFileSelected(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    if (fileRef.current) fileRef.current.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setCsvText(reader.result);
        setBatchRetryId(crypto.randomUUID());
        setReviewed(false);
        setOutcome(null);
        setError(null);
      }
    };
    reader.readAsText(file, "utf-8");
  }

  async function handleImport(event: React.FormEvent) {
    event.preventDefault();
    if (
      !api?.registerBulk ||
      busy ||
      !parsed ||
      parsed.fatalError !== null ||
      parsed.errorCount > 0 ||
      parsed.validCount === 0 ||
      !reviewed ||
      !passphrase.trim()
    )
      return;
    setBusy(true);
    setError(null);
    const secret = passphrase;
    setPassphrase("");
    try {
      const res = await api.registerBulk({ batchRetryId, csvText }, secret);
      if (res.ok) {
        setOutcome(res.value);
        setCsvText("");
        setReviewed(false);
        setBatchRetryId(crypto.randomUUID());
      } else {
        setError(res.error);
      }
    } catch {
      setError("inventory_storage_unavailable");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="settings-card inventory-csv-import"
      aria-labelledby="csv-import-heading"
    >
      <h2 id="csv-import-heading">{t("inventoryImport.title")}</h2>
      <p className="settings-card-hint">{t("inventoryImport.hint")}</p>
      <div className="operations-link-row">
        {api.saveImportTemplate && (
          <button
            type="button"
            className="secondary-button"
            onClick={() => void handleSaveTemplate()}
          >
            {t("inventoryImport.downloadTemplate")}
          </button>
        )}
        <label className="secondary-button item-photo-upload">
          {t("inventoryImport.chooseFile")}
          <input
            ref={fileRef}
            type="file"
            accept=".csv,text/csv"
            onChange={handleFileSelected}
          />
        </label>
      </div>
      {templateNotice && <p role="status">{templateNotice}</p>}

      <label>
        <span>{t("inventoryImport.pasteLabel")}</span>
        <textarea
          rows={6}
          value={csvText}
          onChange={(e) => {
            setCsvText(e.currentTarget.value);
            setBatchRetryId(crypto.randomUUID());
            setReviewed(false);
            setOutcome(null);
            setError(null);
          }}
        />
      </label>

      {parsed && (
        <div className="inventory-csv-preview">
          {parsed.fatalError ? (
            <p role="alert">
              {t(`inventoryImport.fatal.${parsed.fatalError}`)}
            </p>
          ) : (
            <>
              <p role="status">
                {t("inventoryImport.summary", {
                  valid: parsed.validCount,
                  errors: parsed.errorCount,
                })}
              </p>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>{t("inventoryImport.columns.row")}</th>
                      <th>{t("inventoryImport.columns.title")}</th>
                      <th>{t("inventoryImport.columns.purity")}</th>
                      <th>{t("inventoryImport.columns.tag")}</th>
                      <th>{t("inventoryImport.columns.status")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {parsed.rows.slice(0, 50).map((row) => (
                      <tr key={row.rowNumber}>
                        <td>{row.rowNumber}</td>
                        <td>{row.titlePreview || "—"}</td>
                        <td>{row.purityPreview || "—"}</td>
                        <td>
                          {row.customTagCode ?? t("inventoryImport.autoTag")}
                        </td>
                        <td>
                          {row.errorCode
                            ? `${row.errorCode}${row.errorField ? ` (${row.errorField})` : ""}`
                            : t("inventoryImport.rowValid")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {parsed.errorCount === 0 && parsed.validCount > 0 && (
                <form
                  onSubmit={(e) => void handleImport(e)}
                  className="settings-form"
                >
                  <label className="settings-checkbox">
                    <input
                      type="checkbox"
                      checked={reviewed}
                      onChange={(e) => setReviewed(e.currentTarget.checked)}
                    />
                    <span>
                      {t("inventoryImport.confirmBatch", {
                        count: parsed.validCount,
                      })}
                    </span>
                  </label>
                  <label>
                    <span>{t("rates.passphrase")}</span>
                    <input
                      type="password"
                      autoComplete="off"
                      value={passphrase}
                      disabled={busy}
                      onChange={(e) => setPassphrase(e.currentTarget.value)}
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={busy || !reviewed || !passphrase.trim()}
                  >
                    {busy
                      ? t("inventoryImport.importing")
                      : t("inventoryImport.importButton", {
                          count: parsed.validCount,
                        })}
                  </button>
                </form>
              )}
            </>
          )}
        </div>
      )}

      {error && <p role="alert">{t(`inventory.errors.${error}`)}</p>}
      {outcome && (
        <div role="status" className="settings-success">
          <p>
            {t("inventoryImport.importedSummary", { count: outcome.count })}
          </p>
          <Link to="/inventory">{t("inventory.back")}</Link>
        </div>
      )}
    </section>
  );
}
