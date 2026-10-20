import { describe, expect, it } from "vitest";
import { appRoutes } from "../app/routes";
import en from "./en.json";
import my from "./my.json";
import { i18n } from "./i18n";

function translationKeys(value: unknown, prefix = ""): string[] {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return [prefix];
  }
  return Object.entries(value as Record<string, unknown>).flatMap(
    ([key, child]) => translationKeys(child, prefix ? `${prefix}.${key}` : key),
  );
}

describe("localization", () => {
  it("consistently names the operating shop owner in the identified Rates/Inventory/Sales keys", () => {
    for (const value of [
      my.rates.intro,
      my.rates.setupRequired,
      my.rates.notCurrent,
      my.rates.passphrase,
      my.rates.reviewHint,
      my.rates.previewIntro,
      my.rates.messages.authorization_denied,
      my.rates.messages.rate_not_enrolled,
      my.inventory.ownerHint,
      my.inventory.finalize,
      my.inventory.actor,
      my.checkout.print,
      my.checkout.finalize,
      my.checkout.locked,
    ]) {
      expect(value).toContain("ဆိုင်ရှင်");
      expect(value).not.toContain("ပိုင်ရှင်");
    }
    expect(my.rates.passphrase).toBe("ဆိုင်ရှင်စကားဝှက်");
  });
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
    expect(translationKeys(my).sort()).toEqual(translationKeys(en).sort());
    for (const language of [en, my]) {
      for (const key of translationKeys(language)) {
        expect(
          i18n.getResource(language === en ? "en" : "my", "translation", key),
        ).toBeTruthy();
      }
    }
  });
});
