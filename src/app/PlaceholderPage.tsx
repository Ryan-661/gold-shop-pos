import {
  IonCard,
  IonCardContent,
  IonCardHeader,
  IonCardTitle,
} from "@ionic/react";
import { useTranslation } from "react-i18next";
import { PageFrame } from "./PageFrame";
import type { AppRoute } from "./routes";

interface PlaceholderPageProps {
  readonly route?: AppRoute;
}

export function PlaceholderPage({ route }: PlaceholderPageProps) {
  const { t } = useTranslation();
  const title = route ? t(`nav.${route.labelKey}`) : t("status.notFound");

  return (
    <PageFrame title={title}>
      <div className="page-container">
        <p className="eyebrow">{t("app.title")}</p>
        <h1>{title}</h1>
        <IonCard className="status-card">
          <IonCardHeader>
            <IonCardTitle>{t("status.preview")}</IonCardTitle>
          </IonCardHeader>
          <IonCardContent>
            <p>{t("status.unavailable")}</p>
            <p>{t("status.rulesPending")}</p>
          </IonCardContent>
        </IonCard>
        <p className="offline-note">{t("status.offline")}</p>
      </div>
    </PageFrame>
  );
}
