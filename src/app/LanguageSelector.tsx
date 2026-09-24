import { useTranslation } from "react-i18next";
import { selectLanguage, type Language } from "../locales/i18n";

export function LanguageSelector() {
  const { t, i18n } = useTranslation();
  const language: Language = i18n.resolvedLanguage === "my" ? "my" : "en";

  return (
    <div
      className="language-selector"
      role="group"
      aria-label={t("language.label")}
    >
      {(["my", "en"] as const).map((option) => (
        <button
          key={option}
          type="button"
          lang={option}
          aria-pressed={language === option}
          onClick={() => void selectLanguage(option)}
        >
          {t(`language.${option}`)}
        </button>
      ))}
    </div>
  );
}
