import { useTranslation } from "react-i18next";
import type {
  InventoryMeasurementName,
  InventoryTraditionalComponent,
} from "../core/gold/inventoryRegistration";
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
  const invalid = (key?: InventoryTraditionalComponent) =>
    error && (component === undefined || component === key);
  const described = (key?: InventoryTraditionalComponent) =>
    `${prefix}-hint${invalid(key) ? ` ${errorId}` : ""}`;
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
