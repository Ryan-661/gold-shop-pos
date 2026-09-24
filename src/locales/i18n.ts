import i18next from "i18next";
import { initReactI18next } from "react-i18next";
import en from "./en.json";
import my from "./my.json";

export type Language = "en" | "my";

const preferenceKey = "gold-shop-pos:preview-language";

function initialLanguage(): Language {
  if (typeof window === "undefined") return "en";
  try {
    return window.localStorage.getItem(preferenceKey) === "my" ? "my" : "en";
  } catch {
    return "en";
  }
}

export const i18n = i18next.createInstance();

void i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, my: { translation: my } },
  lng: initialLanguage(),
  fallbackLng: "en",
  supportedLngs: ["en", "my"],
  interpolation: { escapeValue: false },
  initImmediate: false,
});

export async function selectLanguage(language: Language): Promise<void> {
  await i18n.changeLanguage(language);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(preferenceKey, language);
    } catch {
      // The preview remains usable when browser storage is unavailable.
    }
  }
}
