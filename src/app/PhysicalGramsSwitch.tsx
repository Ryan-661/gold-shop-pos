import { useTranslation } from "react-i18next";
import { useDisplayPreferences } from "./DisplayPreferences";

export function PhysicalGramsSwitch() {
  const { t } = useTranslation();
  const { showPhysicalGrams, setShowPhysicalGrams } = useDisplayPreferences();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={showPhysicalGrams}
      aria-label={t("displaySettings.showPhysicalGrams")}
      className="physical-grams-switch"
      onClick={() => setShowPhysicalGrams(!showPhysicalGrams)}
    >
      <span>{t("displaySettings.showPhysicalGrams")}</span>
      <span className="physical-grams-switch-state" aria-hidden="true">
        {t(showPhysicalGrams ? "displaySettings.on" : "displaySettings.off")}
      </span>
    </button>
  );
}
