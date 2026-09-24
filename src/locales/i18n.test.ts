import { describe, expect, it } from "vitest";
import { appRoutes } from "../app/routes";
import en from "./en.json";
import my from "./my.json";
import { i18n } from "./i18n";

describe("localization", () => {
  it("loads every route title in English and Burmese", async () => {
    for (const language of ["en", "my"] as const) {
      await i18n.changeLanguage(language);
      for (const route of appRoutes) {
        expect(i18n.t(`nav.${route.labelKey}`)).toBeTruthy();
        expect(i18n.t(`nav.${route.labelKey}`)).not.toBe(
          `nav.${route.labelKey}`,
        );
      }
    }
    expect(en.nav.pawn).not.toBe(my.nav.pawn);
  });

  it("has matching translation keys in both locales", () => {
    for (const section of ["app", "language", "nav", "status"] as const) {
      expect(Object.keys(my[section]).sort()).toEqual(
        Object.keys(en[section]).sort(),
      );
    }
  });
});
