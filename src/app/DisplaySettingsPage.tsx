import { useTranslation } from "react-i18next";
import { PageFrame } from "./PageFrame";
import { PhysicalGramsSwitch } from "./PhysicalGramsSwitch";
import { ShopProfileControls } from "./ShopProfileControls";
import { PrinterRoutingControls } from "./PrinterRoutingControls";
import { BackupControls } from "./BackupControls";
import { PostingControls } from "./PostingControls";

export function DisplaySettingsPage() {
  const { t } = useTranslation();
  return (
    <PageFrame title={t("displaySettings.title")}>
      <div className="page-container display-settings-page">
        <h1>{t("displaySettings.title")}</h1>
        <PhysicalGramsSwitch />
        <p className="display-settings-hint">
          {t("displaySettings.deviceHint")}
        </p>
        <ShopProfileControls />
        <PrinterRoutingControls />
        <BackupControls />
        <PostingControls />
      </div>
    </PageFrame>
  );
}
