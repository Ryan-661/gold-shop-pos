import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type {
  InstalledPrinterInfo,
  PrinterRoutingConfig,
  PrinterRoutingErrorCode,
} from "../services/printerRouting";
import type { JewelryTagLayout } from "../core/gold/jewelryTagPrint";
import { useOwnerView } from "./OwnerSession";
import {
  readScannerSoundPreference,
  writeScannerSoundPreference,
} from "./scannerFeedback";

const DEFAULT_CONFIG: PrinterRoutingConfig = {
  version: "PRINTER-ROUTING-V1",
  voucherPrinter: null,
  voucherSilent: false,
  tagPrinter: null,
  tagSilent: false,
  tagLayout: "thermal_rattail",
};

export function PrinterRoutingControls() {
  const { t } = useTranslation();
  const { allowed, generation } = useOwnerView();
  const api = window.printerRouting;
  const [config, setConfig] = useState<PrinterRoutingConfig>(DEFAULT_CONFIG);
  const [printers, setPrinters] = useState<readonly InstalledPrinterInfo[]>([]);
  const [scannerSound, setScannerSound] = useState<boolean>(
    readScannerSoundPreference,
  );
  const [busy, setBusy] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [error, setError] = useState<PrinterRoutingErrorCode | null>(null);

  async function refresh() {
    if (!api || !allowed) return;
    setError(null);
    try {
      const result = await api.read();
      if (result.ok) {
        setConfig(result.value.config);
        setPrinters(result.value.printers);
      } else {
        setError(result.error);
      }
    } catch {
      setError("printer_routing_unavailable");
    }
  }

  useEffect(() => {
    void refresh();
  }, [api, allowed, generation]);

  function toggleScannerSound(checked: boolean) {
    setScannerSound(checked);
    writeScannerSoundPreference(checked);
  }

  if (!api) return null;

  async function handleSave(event: React.FormEvent) {
    event.preventDefault();
    if (!api || busy) return;
    setBusy(true);
    setSavedNotice(false);
    setError(null);
    try {
      const result = await api.save({
        voucherPrinter: config.voucherPrinter,
        voucherSilent: config.voucherSilent,
        tagPrinter: config.tagPrinter,
        tagSilent: config.tagSilent,
        tagLayout: config.tagLayout,
      });
      if (result.ok) {
        setConfig(result.value);
        setSavedNotice(true);
      } else {
        setError(result.error);
      }
    } catch {
      setError("printer_routing_unavailable");
    } finally {
      setBusy(false);
    }
  }

  const voucherMissing =
    config.voucherPrinter !== null &&
    printers.length > 0 &&
    !printers.some((p) => p.name === config.voucherPrinter);
  const tagMissing =
    config.tagPrinter !== null &&
    printers.length > 0 &&
    !printers.some((p) => p.name === config.tagPrinter);

  return (
    <section
      className="settings-card printer-routing-card"
      aria-labelledby="printer-routing-heading"
    >
      <h2 id="printer-routing-heading">{t("printerRouting.title")}</h2>
      <p className="settings-card-hint">{t("printerRouting.hint")}</p>
      <form onSubmit={(e) => void handleSave(e)} className="settings-form">
        <div className="settings-grid-2">
          <div className="settings-field-group">
            <label htmlFor="voucher-printer-select">
              {t("printerRouting.voucherPrinter")}
            </label>
            <select
              id="voucher-printer-select"
              value={config.voucherPrinter ?? ""}
              onChange={(e) => {
                const value = e.currentTarget.value || null;
                setConfig({
                  ...config,
                  voucherPrinter: value,
                  voucherSilent: value !== null ? config.voucherSilent : false,
                });
              }}
            >
              <option value="">{t("printerRouting.systemDialog")}</option>
              {voucherMissing && (
                <option value={config.voucherPrinter!}>
                  {config.voucherPrinter} ({t("printerRouting.disconnected")})
                </option>
              )}
              {printers.map((p) => (
                <option key={p.name} value={p.name}>
                  {p.displayName}
                  {p.isDefault ? ` (${t("printerRouting.osDefault")})` : ""}
                </option>
              ))}
            </select>
            <label className="settings-checkbox">
              <input
                type="checkbox"
                checked={config.voucherSilent}
                disabled={config.voucherPrinter === null}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    voucherSilent: e.currentTarget.checked,
                  })
                }
              />
              <span>{t("printerRouting.silentPrint")}</span>
            </label>
          </div>

          <div className="settings-field-group">
            <label htmlFor="tag-printer-select">
              {t("printerRouting.tagPrinter")}
            </label>
            <select
              id="tag-printer-select"
              value={config.tagPrinter ?? ""}
              onChange={(e) => {
                const value = e.currentTarget.value || null;
                setConfig({
                  ...config,
                  tagPrinter: value,
                  tagSilent: value !== null ? config.tagSilent : false,
                });
              }}
            >
              <option value="">{t("printerRouting.systemDialog")}</option>
              {tagMissing && (
                <option value={config.tagPrinter!}>
                  {config.tagPrinter} ({t("printerRouting.disconnected")})
                </option>
              )}
              {printers.map((p) => (
                <option key={p.name} value={p.name}>
                  {p.displayName}
                  {p.isDefault ? ` (${t("printerRouting.osDefault")})` : ""}
                </option>
              ))}
            </select>
            <label className="settings-checkbox">
              <input
                type="checkbox"
                checked={config.tagSilent}
                disabled={config.tagPrinter === null}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    tagSilent: e.currentTarget.checked,
                  })
                }
              />
              <span>{t("printerRouting.silentPrint")}</span>
            </label>
          </div>
        </div>

        <div className="settings-grid-2">
          <label>
            <span>{t("printerRouting.defaultTagLayout")}</span>
            <select
              value={config.tagLayout}
              onChange={(e) =>
                setConfig({
                  ...config,
                  tagLayout: e.currentTarget.value as JewelryTagLayout,
                })
              }
            >
              <option value="thermal_rattail">
                {t("jewelryTags.layouts.thermal_rattail")}
              </option>
              <option value="a4_sheet">
                {t("jewelryTags.layouts.a4_sheet")}
              </option>
            </select>
          </label>
          <div className="settings-field-group">
            <label className="settings-checkbox">
              <input
                type="checkbox"
                checked={scannerSound}
                onChange={(e) => toggleScannerSound(e.currentTarget.checked)}
              />
              <span>{t("printerRouting.scannerBeep")}</span>
            </label>
          </div>
        </div>

        {error && <p role="alert">{t(`printerRouting.errors.${error}`)}</p>}
        {savedNotice && (
          <p role="status" className="settings-success">
            {t("printerRouting.saved")}
          </p>
        )}
        <div className="settings-actions">
          <button type="submit" disabled={busy}>
            {busy ? t("printerRouting.saving") : t("printerRouting.saveButton")}
          </button>
          <button
            type="button"
            className="secondary-button"
            onClick={() => void refresh()}
            disabled={busy}
          >
            {t("printerRouting.refreshPrinters")}
          </button>
        </div>
      </form>
    </section>
  );
}
