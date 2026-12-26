import { useState } from "react";
import { useTranslation } from "react-i18next";
import type {
  InventoryMeasurementName,
  InventoryTraditionalComponent,
} from "../core/gold/inventoryRegistration";
import { parseScaleGramReadout } from "../core/gold/scaleReadout";
import type { InventoryMeasurementForm } from "./inventoryForm";
/** Shared physical-source widget; defaults preserve the reviewed inventory IDs/focus contract. */
export function PhysicalMeasurementInput({
  name,
  value,
  onChange,
  error,
  component,
  idPrefix = "inventory",
  errorId = "inventory-field-error",
}: {
  name: InventoryMeasurementName;
  value: InventoryMeasurementForm;
  onChange: (value: InventoryMeasurementForm) => void;
  error: boolean;
  component: InventoryTraditionalComponent | undefined;
  idPrefix?: string;
  errorId?: string;
}) {
  const { t } = useTranslation(),
    prefix = `${idPrefix}-${name}`;
  const [scaleRaw, setScaleRaw] = useState("");
  const [scaleError, setScaleError] = useState<string | null>(null);
  const invalid = (key?: InventoryTraditionalComponent) =>
    error && (component === undefined || component === key);
  const described = (key?: InventoryTraditionalComponent) =>
    `${prefix}-hint${invalid(key) ? ` ${errorId}` : ""}`;

  function applyScaleReadout(rawText: string) {
    const parsed = parseScaleGramReadout(rawText);
    if (parsed.ok) {
      setScaleError(null);
      setScaleRaw("");
      onChange({ ...value, unit: "gram", grams: parsed.gramsText });
    } else {
      setScaleError(parsed.error);
    }
  }

  return (
    <fieldset className="inventory-measurement">
      <legend>{t(`inventory.fields.${name}`)}</legend>
      <label className="inventory-check">
        <input
          id={`${prefix}-known`}
          type="checkbox"
          checked={value.known}
          onChange={(e) =>
            onChange({ ...value, known: e.currentTarget.checked })
          }
        />
        {t("inventory.knownMeasurement")}
      </label>
      {!value.known ? (
        <p className="inventory-missing">{t("inventory.unknown")}</p>
      ) : (
        <>
          <label htmlFor={`${prefix}-unit`}>{t("inventory.sourceUnit")}</label>
          <select
            id={`${prefix}-unit`}
            value={value.unit}
            onChange={(e) =>
              onChange({
                ...value,
                unit: e.currentTarget.value as InventoryMeasurementForm["unit"],
              })
            }
          >
            <option value="gram">{t("inventory.gramInput")}</option>
            <option value="traditional">
              {t("inventory.traditionalInput")}
            </option>
          </select>
          {value.unit === "gram" ? (
            <>
              <label htmlFor={`${prefix}-grams`}>
                {t("inventory.gramInput")}
              </label>
              <input
                id={`${prefix}-grams`}
                inputMode="decimal"
                maxLength={64}
                value={value.grams}
                aria-invalid={invalid()}
                aria-describedby={described()}
                onChange={(e) =>
                  onChange({ ...value, grams: e.currentTarget.value })
                }
              />
              <details className="scale-capture-helper">
                <summary>{t("scaleCapture.toggle")}</summary>
                <div className="scale-capture-row">
                  <input
                    id={`${prefix}-scale`}
                    type="text"
                    maxLength={80}
                    placeholder={t("scaleCapture.placeholder")}
                    value={scaleRaw}
                    onChange={(e) => {
                      setScaleRaw(e.currentTarget.value);
                      setScaleError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        applyScaleReadout(scaleRaw);
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => applyScaleReadout(scaleRaw)}
                  >
                    {t("scaleCapture.apply")}
                  </button>
                </div>
                {scaleError && (
                  <p role="alert" className="preview-field-hint">
                    {t(`scaleCapture.errors.${scaleError}`)}
                  </p>
                )}
              </details>
            </>
          ) : (
            <div className="inventory-components">
              {(["kyattha", "pae", "yway"] as const).map((key) => (
                <div key={key}>
                  <label htmlFor={`${prefix}-${key}`}>
                    {t(`jewelryPreview.units.${key}`)}
                  </label>
                  <input
                    id={`${prefix}-${key}`}
                    inputMode="decimal"
                    maxLength={64}
                    value={value[key]}
                    aria-invalid={invalid(key)}
                    aria-describedby={described(key)}
                    onChange={(e) =>
                      onChange({ ...value, [key]: e.currentTarget.value })
                    }
                  />
                </div>
              ))}
            </div>
          )}
          <p id={`${prefix}-hint`} className="preview-field-hint">
            {t(
              value.unit === "gram"
                ? "inventory.gramHint"
                : "inventory.traditionalHint",
            )}
          </p>
        </>
      )}
    </fieldset>
  );
}
