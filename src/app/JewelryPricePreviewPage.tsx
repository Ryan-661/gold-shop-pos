import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { rateEntryKey, useRateBoard } from "./useRateBoard";
import type { PurposeGoldRate } from "../core/gold/purposeRate";
import {
  IonCard,
  IonCardContent,
  IonCardHeader,
  IonCardTitle,
} from "@ionic/react";
import { useTranslation } from "react-i18next";
import { previewWeightInputPolicy } from "./previewWeightInput";
import { PageFrame } from "./PageFrame";
import { useDisplayPreferences } from "./DisplayPreferences";
import { PhysicalGramsSwitch } from "./PhysicalGramsSwitch";
import { physicalGramsDisplay } from "./physicalGramsDisplay";
import {
  calculateJewelryPreview,
  defaultPreviewPurityGradeId,
  formatExactPreviewValue,
  previewPurityGrades,
  type JewelryPreviewError,
  type JewelryPreviewField,
  type JewelryPreviewFields,
  type JewelryPreviewResult,
  type PhysicalSource,
} from "./jewelryPreviewModel";

interface PreviewDraft {
  readonly purityGradeId: string;
  readonly ratesByPurity: Readonly<Record<string, string>>;
  readonly physicalKyattha: string;
  readonly physicalPae: string;
  readonly physicalYway: string;
  readonly physicalSource: PhysicalSource;
  readonly physicalGrams: string;
  readonly workshopMakingYway: string;
  readonly shopProfitYway: string;
}

type WeightField =
  | "physicalKyattha"
  | "physicalPae"
  | "physicalYway"
  | "physicalGrams"
  | "workshopMakingYway"
  | "shopProfitYway";

const physicalFields = [
  { key: "physicalKyattha", label: "kyattha" },
  { key: "physicalPae", label: "pae" },
  { key: "physicalYway", label: "yway" },
] as const;

const equivalentFields = [
  { key: "workshopMakingYway", label: "workshopMaking" },
  { key: "shopProfitYway", label: "shopProfit" },
] as const;

function initialDraft(): PreviewDraft {
  return {
    purityGradeId: defaultPreviewPurityGradeId,
    ratesByPurity: {},
    physicalKyattha: "0",
    physicalPae: "0",
    physicalYway: "0",
    physicalSource: "traditional",
    physicalGrams: "0",
    workshopMakingYway: "0",
    shopProfitYway: "0",
  };
}

export function JewelryPricePreviewPage() {
  const { t, i18n } = useTranslation();
  const { showPhysicalGrams } = useDisplayPreferences();
  const { api, board, error: rateError, refresh } = useRateBoard();
  const [rateNotice, setRateNotice] = useState(false);
  const [previewRateKey, setPreviewRateKey] = useState("");
  const calculationAttempt = useRef(0);
  const purityGrades = useMemo(
    () => previewPurityGrades(new Date().toISOString()),
    [],
  );
  const [draft, setDraft] = useState<PreviewDraft>(initialDraft);
  const [errors, setErrors] = useState<
    Partial<Record<JewelryPreviewField, JewelryPreviewError>>
  >({});
  const [generalError, setGeneralError] = useState<JewelryPreviewError>();
  const [preview, setPreview] =
    useState<Extract<JewelryPreviewResult, { ok: true }>>();
  const officialEntry = board?.rates.find(
    (entry) =>
      entry.purityGradeId === draft.purityGradeId &&
      entry.purpose === "SHOP_SELL",
  );
  const currentRateKey = rateEntryKey(officialEntry);
  const calculation =
    api && (rateError || previewRateKey !== currentRateKey)
      ? undefined
      : preview?.calculation;
  useEffect(() => {
    if (rateError) setPreview(undefined);
  }, [rateError]);

  const selectedRate = api
    ? officialEntry?.current
      ? formatExactPreviewValue(officialEntry.current.quote.mmkPerKyattha)
      : ""
    : (draft.ratesByPurity[draft.purityGradeId] ?? "");
  const grams =
    calculation && showPhysicalGrams
      ? physicalGramsDisplay(calculation.itemWeights.physicalNetGoldWeight)
      : undefined;
  const selectedGrade = purityGrades.find(
    (grade) => grade.id === draft.purityGradeId,
  );
  const selectedGradeName = selectedGrade
    ? i18n.resolvedLanguage === "my"
      ? selectedGrade.names.my
      : selectedGrade.names.en
    : "";

  function clearPreview() {
    ++calculationAttempt.current;
    setRateNotice(false);
    setPreview(undefined);
    setErrors({});
    setGeneralError(undefined);
  }

  function changePurity(purityGradeId: string) {
    setDraft((previous) => ({ ...previous, purityGradeId }));
    clearPreview();
  }

  function changeRate(rate: string) {
    setDraft((previous) => ({
      ...previous,
      ratesByPurity: {
        ...previous.ratesByPurity,
        [previous.purityGradeId]: rate,
      },
    }));
    clearPreview();
  }

  function changeWeight(field: WeightField, value: string) {
    setDraft((previous) => ({ ...previous, [field]: value }));
    clearPreview();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const attempt = ++calculationAttempt.current;
    const fields: JewelryPreviewFields = {
      purityGradeId: draft.purityGradeId,
      shopSellRateMmkPerKyattha: selectedRate,
      physicalKyattha: draft.physicalKyattha,
      physicalPae: draft.physicalPae,
      physicalYway: draft.physicalYway,
      physicalSource: draft.physicalSource,
      physicalGrams: draft.physicalGrams,
      workshopMakingYway: draft.workshopMakingYway,
      shopProfitYway: draft.shopProfitYway,
    };
    let official: PurposeGoldRate<"SHOP_SELL"> | undefined;
    let at: string | undefined;
    if (api) {
      const fresh = await refresh();
      if (attempt !== calculationAttempt.current) return;
      const entry = fresh?.rates.find(
        (r) =>
          r.purityGradeId === fields.purityGradeId && r.purpose === "SHOP_SELL",
      );
      if (!entry?.valid || !entry.current) {
        setPreview(undefined);
        setRateNotice(true);
        return;
      }
      official = { ...entry.current.quote, rateType: "SHOP_SELL" };
      at = fresh?.atUtc;
      setPreviewRateKey(rateEntryKey(entry));
      setRateNotice(false);
    }
    const result = calculateJewelryPreview(fields, at, official);
    if (result.ok) {
      setPreview(result);
      setErrors({});
      setGeneralError(undefined);
    } else {
      setPreview(undefined);
      setErrors(result.errors);
      setGeneralError(result.generalError);
    }
  }

  function fieldError(field: JewelryPreviewField) {
    const error = errors[field];
    return error ? (
      <p id={`${field}-error`} className="preview-field-error">
        {t(`jewelryPreview.errors.${error}`, previewWeightInputPolicy)}
      </p>
    ) : null;
  }

  return (
    <PageFrame title={t("jewelryPreview.title")}>
      <div className="page-container jewelry-preview-page">
        <p className="eyebrow">{t("jewelryPreview.previewOnly")}</p>
        <h1>{t("jewelryPreview.title")}</h1>
        {window.jewelrySales && (
          <>
            <Link to="/checkout">{t("checkout.open")}</Link>
            {" · "}
            <Link to="/sale-history">{t("checkout.history")}</Link>
          </>
        )}
        <p className="jewelry-preview-intro">
          {t(api ? "rates.previewIntro" : "jewelryPreview.intro")}
        </p>
        {api && (
          <>
            <Link to="/rates">{t("rates.manage")}</Link>
            {(rateError ||
              rateNotice ||
              !officialEntry?.valid ||
              (!!preview && !calculation)) && (
              <p role="status" className="preview-field-error">
                {t(
                  rateError
                    ? `rates.messages.${rateError}`
                    : "rates.previewUnavailable",
                )}
              </p>
            )}
          </>
        )}
        <PhysicalGramsSwitch />
        <div className="jewelry-preview-layout">
          <IonCard className="jewelry-preview-card">
            <IonCardHeader>
              <IonCardTitle>
                {t(api ? "rates.previewInputs" : "jewelryPreview.inputsTitle")}
              </IonCardTitle>
            </IonCardHeader>
            <IonCardContent>
              <form onSubmit={submit} noValidate autoComplete="off">
                <div className="preview-field">
                  <label htmlFor="purityGradeId">
                    {t("jewelryPreview.purity")}
                  </label>
                  <select
                    id="purityGradeId"
                    value={draft.purityGradeId}
                    onChange={(event) =>
                      changePurity(event.currentTarget.value)
                    }
                    aria-invalid={Boolean(errors.purityGradeId)}
                    aria-describedby={
                      errors.purityGradeId ? "purityGradeId-error" : undefined
                    }
                  >
                    {purityGrades.map((grade) => (
                      <option key={grade.id} value={grade.id}>
                        {i18n.resolvedLanguage === "my"
                          ? grade.names.my
                          : grade.names.en}
                      </option>
                    ))}
                  </select>
                  {fieldError("purityGradeId")}
                </div>

                <div className="preview-field">
                  <label htmlFor="shopSellRateMmkPerKyattha">
                    {t(
                      api
                        ? "rates.selectedSellingRate"
                        : "jewelryPreview.shopSellRate",
                    )}
                  </label>
                  <input
                    id="shopSellRateMmkPerKyattha"
                    type="text"
                    inputMode="decimal"
                    value={selectedRate}
                    readOnly={!!api}
                    onChange={(event) => changeRate(event.currentTarget.value)}
                    aria-invalid={Boolean(errors.shopSellRateMmkPerKyattha)}
                    aria-describedby={
                      errors.shopSellRateMmkPerKyattha
                        ? "shopSellRateMmkPerKyattha-error"
                        : "preview-rate-hint"
                    }
                  />
                  <p id="preview-rate-hint" className="preview-field-hint">
                    {api
                      ? t("rates.previewRateHint")
                      : t("jewelryPreview.rateHint", {
                          purity: selectedGradeName,
                        })}
                  </p>
                  {fieldError("shopSellRateMmkPerKyattha")}
                </div>

                <fieldset className="preview-fieldset">
                  <legend>{t("jewelryPreview.physicalGroup")}</legend>
                  <div className="preview-field">
                    <label htmlFor="physicalSource">
                      {t("jewelryPreview.physicalSource")}
                    </label>
                    <select
                      id="physicalSource"
                      value={draft.physicalSource}
                      onChange={(event) => {
                        const physicalSource = event.currentTarget.value;
                        if (
                          physicalSource !== "traditional" &&
                          physicalSource !== "gram"
                        )
                          return;
                        setDraft((previous) => ({
                          ...previous,
                          physicalSource,
                        }));
                        clearPreview();
                      }}
                    >
                      <option value="traditional">
                        {t("jewelryPreview.traditionalSource")}
                      </option>
                      <option value="gram">
                        {t("jewelryPreview.gramSource")}
                      </option>
                    </select>
                  </div>
                  <p className="preview-field-hint">
                    {t(
                      draft.physicalSource === "gram"
                        ? "jewelryPreview.gramHint"
                        : "jewelryPreview.physicalHint",
                      previewWeightInputPolicy,
                    )}
                  </p>
                  {draft.physicalSource === "gram" ? (
                    <div className="preview-field">
                      <label htmlFor="physicalGrams">
                        {t("jewelryPreview.physicalGrams")}
                      </label>
                      <input
                        id="physicalGrams"
                        type="text"
                        inputMode="decimal"
                        value={draft.physicalGrams}
                        onChange={(event) =>
                          changeWeight(
                            "physicalGrams",
                            event.currentTarget.value,
                          )
                        }
                        aria-invalid={Boolean(errors.physicalGrams)}
                        aria-describedby={
                          errors.physicalGrams
                            ? "physicalGrams-error"
                            : undefined
                        }
                      />
                      {fieldError("physicalGrams")}
                    </div>
                  ) : (
                    <div className="preview-field-grid preview-physical-grid">
                      {physicalFields.map((field) => (
                        <div className="preview-field" key={field.key}>
                          <label htmlFor={field.key}>
                            {t(`jewelryPreview.units.${field.label}`)}
                          </label>
                          <input
                            id={field.key}
                            type="text"
                            inputMode={
                              field.key === "physicalYway"
                                ? "decimal"
                                : "numeric"
                            }
                            value={draft[field.key]}
                            onChange={(event) =>
                              changeWeight(field.key, event.currentTarget.value)
                            }
                            aria-invalid={Boolean(errors[field.key])}
                            aria-describedby={
                              errors[field.key]
                                ? `${field.key}-error`
                                : undefined
                            }
                          />
                          {fieldError(field.key)}
                        </div>
                      ))}
                    </div>
                  )}
                </fieldset>

                <fieldset className="preview-fieldset">
                  <legend>{t("jewelryPreview.equivalentGroup")}</legend>
                  <p className="preview-field-hint">
                    {t(
                      "jewelryPreview.equivalentHint",
                      previewWeightInputPolicy,
                    )}
                  </p>
                  <div className="preview-field-grid">
                    {equivalentFields.map((field) => (
                      <div className="preview-field" key={field.key}>
                        <label htmlFor={field.key}>
                          {t(`jewelryPreview.${field.label}`)}
                        </label>
                        <input
                          id={field.key}
                          type="text"
                          inputMode="decimal"
                          value={draft[field.key]}
                          onChange={(event) =>
                            changeWeight(field.key, event.currentTarget.value)
                          }
                          aria-invalid={Boolean(errors[field.key])}
                          aria-describedby={
                            errors[field.key] ? `${field.key}-error` : undefined
                          }
                        />
                        {fieldError(field.key)}
                      </div>
                    ))}
                  </div>
                </fieldset>

                {(Object.keys(errors).length > 0 || generalError) && (
                  <p role="alert" className="preview-error-summary">
                    {generalError
                      ? t(`jewelryPreview.errors.${generalError}`)
                      : t("jewelryPreview.errors.fixFields")}
                  </p>
                )}
                <button
                  type="submit"
                  className="jewelry-preview-submit"
                  disabled={!!api && (!!rateError || !officialEntry?.valid)}
                >
                  {t("jewelryPreview.calculate")}
                </button>
              </form>
            </IonCardContent>
          </IonCard>

          <IonCard className="jewelry-preview-card preview-results-card">
            <IonCardHeader>
              <IonCardTitle>{t("jewelryPreview.resultTitle")}</IonCardTitle>
            </IonCardHeader>
            <IonCardContent>
              {calculation ? (
                <div aria-live="polite" className="preview-results">
                  <dl>
                    <div className="preview-physical-row">
                      <dt>{t("jewelryPreview.physicalResult")}</dt>
                      <dd>
                        {formatExactPreviewValue(
                          calculation.itemWeights.physicalNetGoldWeight.yway,
                        )}{" "}
                        {t("jewelryPreview.units.yway")}
                      </dd>
                    </div>
                    {grams && (
                      <div className="preview-grams-row">
                        <dt>{t("displaySettings.convertedPhysicalWeight")}</dt>
                        <dd>
                          <span className="preview-grams-compact">
                            ≈ {grams.compact} {t("displaySettings.gram")}
                          </span>
                          <details className="preview-grams-details">
                            <summary>{t("displaySettings.exactValue")}</summary>
                            <span className="preview-grams-exact">
                              {grams.exact} {t("displaySettings.gram")}
                            </span>
                            <p>{t("displaySettings.conversionHint")}</p>
                          </details>
                        </dd>
                      </div>
                    )}
                    <div className="preview-selling-row">
                      <dt>{t("jewelryPreview.sellingResult")}</dt>
                      <dd>
                        {formatExactPreviewValue(
                          calculation.itemWeights.sellingEquivalentWeight.yway,
                        )}{" "}
                        {t("jewelryPreview.units.yway")}
                      </dd>
                    </div>
                    <div>
                      <dt>
                        {t(
                          api
                            ? "rates.officialRateUsed"
                            : "jewelryPreview.rateUsed",
                        )}
                      </dt>
                      <dd>
                        {formatExactPreviewValue(
                          calculation.shopSellRate.mmkPerKyattha,
                        )}{" "}
                        {t("jewelryPreview.units.mmkPerKyattha")}
                      </dd>
                    </div>
                    <div className="preview-price-row">
                      <dt>{t("jewelryPreview.goldBasedPrice")}</dt>
                      <dd>
                        {formatExactPreviewValue(calculation.goldBasedPriceMmk)}{" "}
                        {t("jewelryPreview.units.mmk")}
                      </dd>
                    </div>
                  </dl>
                  <p className="preview-field-hint">
                    {t("jewelryPreview.exactNote")}
                  </p>
                </div>
              ) : (
                <p>{t("jewelryPreview.noResult")}</p>
              )}
              <p className="preview-limitation">
                {t("jewelryPreview.limitation")}
              </p>
            </IonCardContent>
          </IonCard>
        </div>
      </div>
    </PageFrame>
  );
}
