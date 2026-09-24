import { IonButton } from "@ionic/react";
import { useTranslation } from "react-i18next";
import { PageFrame } from "./PageFrame";

const workflowKeys = [
  "new",
  "active",
  "dueToday",
  "overdue",
  "detail",
  "payment",
  "extend",
  "redeem",
] as const;

export function PawnOverviewPage() {
  const { t } = useTranslation();
  const title = t("nav.pawn");
  return (
    <PageFrame title={title}>
      <div className="page-container">
        <p className="eyebrow">{t("app.title")}</p>
        <h1>{title}</h1>
        <p className="offline-note" id="pawn-disabled-reason">
          {t("pawn.disabledReason")}
        </p>
        <div className="workflow-grid">
          {workflowKeys.map((key) => (
            <section className="workflow-card" key={key}>
              <h2>{t(`pawn.${key}`)}</h2>
              <IonButton disabled aria-describedby="pawn-disabled-reason">
                {t("pawn.unavailable")}
              </IonButton>
            </section>
          ))}
        </div>
      </div>
    </PageFrame>
  );
}
