import { useOwnerCredential, useOwnerAttempt } from "./OwnerSession";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { PageFrame } from "./PageFrame";
import purityDefinitions from "../config/purity-grades.json";
import {
  InventoryInputError,
  inventoryMeasurementNames,
  normalizeInventoryDraft,
  type InventoryTraditionalComponent,
} from "../core/gold/inventoryRegistration";
import type {
  InventoryErrorCode,
  InventoryRegisterRequest,
} from "../services/inventory";
import {
  clearPendingInventory,
  readPendingInventory,
  savePendingInventory,
} from "./inventoryPending";
import {
  inventoryDraftFromForm,
  inventoryForm,
  type InventoryForm,
} from "./inventoryForm";

import { captureCustomTagCode } from "../core/gold/inventoryTag";
import { InventoryCsvImportPanel } from "./InventoryCsvImportPanel";
import { PhysicalMeasurementInput as MeasurementInput } from "./PhysicalMeasurementInput";
export function InventoryRegisterPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const api = window.inventory;
  const [initial] = useState(readPendingInventory);
  const [form, setForm] = useState(() => inventoryForm(initial.request?.draft));
  const [customTagCode, setCustomTagCode] = useState(
    () => initial.request?.customTagCode ?? "",
  );
  const [importMode, setImportMode] = useState(false);
  const [pending, setPending] = useState<
    { request: InventoryRegisterRequest; uncertain: boolean } | undefined
  >(() =>
    initial.request ? { request: initial.request, uncertain: true } : undefined,
  );
  const [blocked, setBlocked] = useState(initial.blocked);
  const [busy, setBusy] = useState(false);
  const {
    secret: passphrase,
    setSecret: setPassphrase,
    canAuthorize,
    showPassphrase,
  } = useOwnerCredential();
  const [reviewed, setReviewed] = useState("");
  const [error, setError] = useState<InventoryErrorCode | "pendingStorage">();
  const [field, setField] = useState("");
  const [component, setComponent] = useState<InventoryTraditionalComponent>();
  const [validationAttempt, setValidationAttempt] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);
  const reviewKey = JSON.stringify({ form, customTagCode });
  const locked = busy || !!pending;
  useEffect(() => {
    if (
      !validationAttempt ||
      error !== "invalid_inventory_input" ||
      locked ||
      blocked
    )
      return;
    // Wait for error attributes and any definite-denial unlock to render. Group
    // relationship errors mark the known measurement controls in form order.
    const target = Array.from(
      formRef.current?.querySelectorAll<
        HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
      >('[aria-invalid="true"]') ?? [],
    ).find(
      (control) =>
        !control.matches(":disabled") &&
        !("readOnly" in control && control.readOnly),
    );
    target?.focus({ preventScroll: true });
    target?.scrollIntoView?.({ block: "center", inline: "nearest" });
  }, [validationAttempt, error, locked, blocked]);
  const update = (
    key: keyof Omit<InventoryForm, "measurements">,
    value: string,
  ) => setForm({ ...form, [key]: value });
  const ownerAttempt = useOwnerAttempt(() => {
    setBusy(false);
    setReviewed("");
    if (pending) setPending({ ...pending, uncertain: true });
  });

  async function submit() {
    const sessionValid = ownerAttempt();

    if (!api || busy || blocked || (!pending && reviewed !== reviewKey)) return;
    setError(undefined);
    setField("");
    setComponent(undefined);
    let request = pending?.request;
    if (!request) {
      try {
        const normalizedTag = captureCustomTagCode(customTagCode);
        request = {
          operation: "register_inventory",
          retryId: crypto.randomUUID(),
          draft: normalizeInventoryDraft(inventoryDraftFromForm(form)).draft,
          ...(normalizedTag !== null ? { customTagCode: normalizedTag } : {}),
        };
      } catch (caught) {
        if (!sessionValid()) return;

        setError("invalid_inventory_input");
        setField(
          caught instanceof InventoryInputError ? caught.field : "record",
        );
        setComponent(
          caught instanceof InventoryInputError ? caught.component : undefined,
        );
        setValidationAttempt((attempt) => attempt + 1);
        return;
      }
      try {
        savePendingInventory(request);
      } catch {
        if (!sessionValid()) return;

        setBlocked(true);
        setError("pendingStorage");
        return;
      }
    }
    const original = request;
    setPending({ request: original, uncertain: pending?.uncertain ?? false });
    setBusy(true);
    const secret = passphrase;
    setPassphrase("");
    try {
      const result = await api.register(original, secret);
      if (!sessionValid()) return;

      if (result.ok) {
        // If local cleanup fails, keep a recoverable original identity; never mint another.
        try {
          clearPendingInventory();
        } catch {
          if (!sessionValid()) return;

          /* A replay remains safe on next opening. */
        }
        navigate(`/inventory/${result.value.itemId}`, { replace: true });
      } else {
        setError(result.error);
        setField(result.field ?? "");
        setComponent(result.component);
        if (result.error === "invalid_inventory_input")
          setValidationAttempt((attempt) => attempt + 1);
        const definite = [
          "authorization_denied",
          "invalid_inventory_input",
          "inventory_not_enrolled",
          "inventory_clock_blocked",
        ].includes(result.error);
        if (pending?.uncertain || !definite)
          setPending({ request: original, uncertain: true });
        else {
          try {
            clearPendingInventory();
            setPending(undefined);
          } catch {
            if (!sessionValid()) return;

            setPending({ request: original, uncertain: true });
            setError("pendingStorage");
          }
        }
      }
    } catch {
      if (!sessionValid()) return;

      setPending({ request: original, uncertain: true });
      setError("inventory_storage_unavailable");
    } finally {
      if (sessionValid()) {
        setBusy(false);
      }
    }
  }
  const grades = purityDefinitions.filter((grade) => grade.active);
  return (
    <PageFrame title={t("nav.inventory")}>
      <div className="page-container inventory-page">
        <Link to="/inventory">{t("inventory.back")}</Link>
        <h1>{t("inventory.new")}</h1>
        <p>{t("inventory.boundary")}</p>
        {api?.registerBulk && !pending && (
          <div className="operations-link-row">
            <button
              type="button"
              className={!importMode ? "operations-button" : "secondary-button"}
              onClick={() => setImportMode(false)}
            >
              {t("inventoryImport.singleMode")}
            </button>
            <button
              type="button"
              className={importMode ? "operations-button" : "secondary-button"}
              onClick={() => setImportMode(true)}
            >
              {t("inventoryImport.bulkMode")}
            </button>
          </div>
        )}
        {!api ? (
          <p role="status">{t("inventory.desktopOnly")}</p>
        ) : importMode ? (
          <InventoryCsvImportPanel />
        ) : (
          <form
            ref={formRef}
            className="inventory-form"
            noValidate
            autoComplete="off"
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            {(blocked || error === "pendingStorage") && (
              <p role="alert">{t("inventory.errors.pendingStorage")}</p>
            )}
            {pending?.uncertain && (
              <p role="status">{t("inventory.uncertain")}</p>
            )}
            <fieldset disabled={locked || blocked} className="inventory-draft">
              <label htmlFor="inventory-source">
                {t("inventory.fields.source")}
              </label>
              <select
                id="inventory-source"
                value={form.source}
                aria-invalid={field === "source"}
                aria-describedby={
                  field === "source" ? "inventory-field-error" : undefined
                }
                onChange={(event) =>
                  update("source", event.currentTarget.value)
                }
              >
                <option value="">{t("inventory.chooseSource")}</option>
                <option value="EXISTING_STOCK">
                  {t("inventory.sources.EXISTING_STOCK")}
                </option>
                <option value="NEW_INTAKE">
                  {t("inventory.sources.NEW_INTAKE")}
                </option>
              </select>
              <p className="preview-field-hint">{t("inventory.sourceHint")}</p>
              <label htmlFor="inventory-title">
                {t("inventory.fields.title")}
              </label>
              <input
                id="inventory-title"
                maxLength={160}
                value={form.title}
                aria-invalid={field === "title"}
                aria-describedby={
                  field === "title" ? "inventory-field-error" : undefined
                }
                onChange={(event) => update("title", event.currentTarget.value)}
              />
              <label htmlFor="inventory-tagCode">
                {t("inventory.fields.tagCode")}
              </label>
              <input
                id="inventory-tagCode"
                maxLength={32}
                placeholder={t("inventory.tagCodePlaceholder")}
                value={customTagCode}
                aria-invalid={field === "tagCode"}
                aria-describedby={
                  field === "tagCode" ? "inventory-field-error" : undefined
                }
                onChange={(event) =>
                  setCustomTagCode(event.currentTarget.value)
                }
              />
              <label htmlFor="inventory-purityId">
                {t("inventory.fields.purityId")}
              </label>
              <select
                id="inventory-purityId"
                value={form.purityId}
                aria-invalid={field === "purityId"}
                aria-describedby={
                  field === "purityId" ? "inventory-field-error" : undefined
                }
                onChange={(event) =>
                  update("purityId", event.currentTarget.value)
                }
              >
                <option value="">{t("inventory.unknown")}</option>
                {grades.map((grade) => (
                  <option key={grade.id} value={grade.id}>
                    {t("inventory.purityLabel", grade.nominalPaeYway)}
                  </option>
                ))}
              </select>
              <p>{t("inventory.measurementHint")}</p>
              <div className="inventory-measurements">
                {inventoryMeasurementNames.map((name) => (
                  <MeasurementInput
                    key={name}
                    name={name}
                    value={form.measurements[name]}
                    error={field === name || field === "measurements"}
                    component={field === name ? component : undefined}
                    onChange={(value) =>
                      setForm({
                        ...form,
                        measurements: { ...form.measurements, [name]: value },
                      })
                    }
                  />
                ))}
              </div>
              {(
                [
                  "location",
                  "supplierNote",
                  "workshopCostMmk",
                  "makingYway",
                  "profitYway",
                  "note",
                ] as const
              ).map((key) => (
                <div className="preview-field" key={key}>
                  <label htmlFor={`inventory-${key}`}>
                    {t(`inventory.fields.${key}`)}
                  </label>
                  <input
                    id={`inventory-${key}`}
                    value={form[key]}
                    maxLength={
                      key === "note"
                        ? 1000
                        : key === "supplierNote"
                          ? 300
                          : key === "location"
                            ? 160
                            : 64
                    }
                    inputMode={
                      ["workshopCostMmk", "makingYway", "profitYway"].includes(
                        key,
                      )
                        ? "decimal"
                        : "text"
                    }
                    aria-invalid={field === key}
                    aria-describedby={
                      field === key ? "inventory-field-error" : undefined
                    }
                    onChange={(event) => update(key, event.currentTarget.value)}
                  />
                </div>
              ))}
              <p>{t("inventory.equivalentHint")}</p>
              <label className="inventory-check">
                <input
                  id="inventory-reviewed"
                  type="checkbox"
                  checked={!!pending || reviewed === reviewKey}
                  onChange={(event) =>
                    setReviewed(event.currentTarget.checked ? reviewKey : "")
                  }
                />
                {t("inventory.review")}
              </label>
            </fieldset>
            {error && error !== "pendingStorage" && (
              <p id="inventory-field-error" role="alert">
                {t(`inventory.errors.${error}`)}{" "}
                {field &&
                  t("inventory.checkField", {
                    field: `${t(`inventory.fields.${field}`, {
                      defaultValue: t("inventory.record"),
                    })}${component ? ` (${t(`jewelryPreview.units.${component}`)})` : ""}`,
                  })}
              </p>
            )}

            {showPassphrase && (
              <>
                <label htmlFor="inventory-passphrase">
                  {t("rates.passphrase")}
                </label>
                <input
                  id="inventory-passphrase"
                  type="password"
                  value={passphrase}
                  autoComplete="off"
                  maxLength={1024}
                  disabled={busy || blocked}
                  onChange={(event) => setPassphrase(event.currentTarget.value)}
                />
              </>
            )}

            <p>{t("inventory.ownerHint")}</p>
            <button
              id="inventory-finalize"
              type="submit"
              disabled={
                busy ||
                blocked ||
                !canAuthorize ||
                (!pending && reviewed !== reviewKey)
              }
            >
              {t(pending?.uncertain ? "inventory.retry" : "inventory.finalize")}
            </button>
          </form>
        )}
      </div>
    </PageFrame>
  );
}
