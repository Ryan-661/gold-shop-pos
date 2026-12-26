import { useState } from "react";
import { useTranslation } from "react-i18next";
import type {
  CsvExportDataset,
  CsvExportErrorCode,
} from "../services/csvExport";

export function CsvExportButton({
  dataset,
  fromDate = null,
  toDate = null,
  labelKey = "csvExport.button",
}: {
  readonly dataset: CsvExportDataset;
  readonly fromDate?: string | null;
  readonly toDate?: string | null;
  readonly labelKey?: string;
}) {
  const { t } = useTranslation();
  const api = window.csvExport;
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<CsvExportErrorCode | null>(null);

  if (!api) return null;

  async function handleExport() {
    if (!api || busy) return;
    setBusy(true);
    setStatus(null);
    setError(null);
    try {
      const result = await api.exportCsv({ dataset, fromDate, toDate }, "");
      if (result.ok) {
        if (result.value.status === "saved") {
          setStatus(
            t("csvExport.saved", {
              count: result.value.rowCount,
              fileName: result.value.fileName ?? "",
            }),
          );
        }
      } else {
        setError(result.error);
      }
    } catch {
      setError("export_storage_unavailable");
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="csv-export-control">
      <button
        type="button"
        className="secondary-button"
        disabled={busy}
        onClick={() => void handleExport()}
      >
        {busy ? t("csvExport.exporting") : t(labelKey)}
      </button>
      {status && (
        <span role="status" className="csv-export-status">
          {status}
        </span>
      )}
      {error && (
        <span role="alert" className="csv-export-error">
          {t(`csvExport.errors.${error}`)}
        </span>
      )}
    </span>
  );
}
