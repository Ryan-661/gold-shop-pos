import { useTranslation } from "react-i18next";
import { useDisplayPreferences } from "./DisplayPreferences";
import type {
  InventoryRegistration,
  InventoryMeasurement,
} from "../core/gold/inventoryRegistration";
import type { InventoryTag } from "../core/gold/inventoryTag";
import { formatExactPreviewValue } from "./jewelryPreviewModel";
import { formatExactGoldGrams } from "./operationsPresentation";

export function InventoryMeasurementView({
  measurement,
}: {
  measurement: InventoryMeasurement | null;
}) {
  const { t } = useTranslation();
  const { showPhysicalGrams } = useDisplayPreferences();
  if (measurement === null)
    return <span className="inventory-missing">{t("inventory.unknown")}</span>;
  const original = measurement.source;
  const standard = measurement.conversion.weightStandard;
  return (
    <>
      <span className="inventory-exact">
        {formatExactGoldGrams(
          t,
          measurement.conversion.exactValue,
          showPhysicalGrams,
          standard,
        )}
      </span>
      <details>
        <summary>{t("inventory.originalEvidence")}</summary>
        <p className="inventory-original">
          {original.unit === "gram"
            ? `${original.enteredText} g`
            : t("inventory.originalTraditional", original.components)}
        </p>
        <p>
          {t("inventory.standard", {
            id: standard.id,
            version: standard.version,
          })}
        </p>
        <p>
          {t("inventory.standardFactors", {
            grams: formatExactPreviewValue(standard.gramsPerKyattha),
            pae: standard.paePerKyattha,
            yway: standard.ywayPerPae,
          })}
        </p>
      </details>
    </>
  );
}
export function InventoryKnownFields({
  item,
  tag,
}: {
  item: InventoryRegistration;
  tag?: InventoryTag | null;
}) {
  const { t } = useTranslation();
  return (
    <>
      <dl className="inventory-facts">
        <dt>{t("inventory.fields.source")}</dt>
        <dd>{t(`inventory.sources.${item.draft.source}`)}</dd>
        {tag && (
          <>
            <dt>{t("inventory.tagCode")}</dt>
            <dd className="inventory-exact inventory-tag-badge">
              {tag.tagCode}
            </dd>
          </>
        )}
        <dt>{t("inventory.lookupCode")}</dt>
        <dd className="inventory-exact">{item.lookupCode}</dd>
        <dt>{t("inventory.fields.purityId")}</dt>
        <dd>
          {item.purity
            ? t("inventory.purityLabel", { ...item.purity.nominalPaeYway })
            : t("inventory.unknown")}
        </dd>
        {(["gross", "stone", "netGold"] as const).map((field) => (
          <div className="inventory-fact-pair" key={field}>
            <dt>{t(`inventory.fields.${field}`)}</dt>
            <dd>
              <InventoryMeasurementView
                measurement={item.measurements[field]}
              />
            </dd>
          </div>
        ))}
        <dt>{t("inventory.fields.location")}</dt>
        <dd>{item.draft.location ?? t("inventory.unknown")}</dd>
        <dt>{t("inventory.fields.supplierNote")}</dt>
        <dd>{item.draft.supplierNote ?? t("inventory.unknown")}</dd>
        <dt>{t("inventory.fields.workshopCostMmk")}</dt>
        <dd>
          {item.workshopCostMmk === null
            ? t("inventory.unknown")
            : `${formatExactPreviewValue(item.workshopCostMmk)} ${t("inventory.mmk")}`}
        </dd>
      </dl>
      <h2>{t("inventory.equivalents")}</h2>
      <p>{t("inventory.equivalentHint")}</p>
      <dl className="inventory-facts">
        <dt>{t("inventory.fields.makingYway")}</dt>
        <dd>
          {item.makingEquivalentYway === null
            ? t("inventory.unknown")
            : t("inventory.ywayValue", {
                amount: formatExactPreviewValue(item.makingEquivalentYway),
              })}
        </dd>
        <dt>{t("inventory.fields.profitYway")}</dt>
        <dd>
          {item.profitEquivalentYway === null
            ? t("inventory.unknown")
            : t("inventory.ywayValue", {
                amount: formatExactPreviewValue(item.profitEquivalentYway),
              })}
        </dd>
        <dt>{t("inventory.fields.note")}</dt>
        <dd>{item.draft.note ?? t("inventory.unknown")}</dd>
      </dl>
      {item.measurements.netGold === null && (
        <p className="inventory-missing">{t("inventory.noNetPricing")}</p>
      )}
    </>
  );
}
