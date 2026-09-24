import type { ReactNode } from "react";
import {
  IonButtons,
  IonContent,
  IonHeader,
  IonMenuButton,
  IonPage,
  IonTitle,
  IonToolbar,
} from "@ionic/react";
import { LanguageSelector } from "./LanguageSelector";

interface PageFrameProps {
  readonly title: string;
  readonly children: ReactNode;
}

export function PageFrame({ title, children }: PageFrameProps) {
  return (
    <IonPage>
      <IonHeader>
        <IonToolbar className="app-toolbar">
          <IonButtons slot="start">
            <IonMenuButton menu="main-menu" autoHide={false} />
          </IonButtons>
          <IonTitle>{title}</IonTitle>
          <IonButtons slot="end">
            <LanguageSelector />
          </IonButtons>
        </IonToolbar>
      </IonHeader>
      <IonContent className="app-content">{children}</IonContent>
    </IonPage>
  );
}
