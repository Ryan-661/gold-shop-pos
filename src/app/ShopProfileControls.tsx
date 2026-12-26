import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  EMPTY_SHOP_PROFILE,
  type ShopProfileDraft,
  type ShopProfileErrorCode,
} from "../core/shopProfile";
import { useOwnerView } from "./OwnerSession";

export function ShopProfileControls() {
  const { t } = useTranslation();
  const { allowed, generation } = useOwnerView();
  const api = window.shopProfile;
  const [draft, setDraft] = useState<ShopProfileDraft>(EMPTY_SHOP_PROFILE);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [error, setError] = useState<ShopProfileErrorCode | null>(null);

  useEffect(() => {
    if (!api || !allowed) return;
    let active = true;
    void api.read().then(
      (result) => {
        if (!active) return;
        if (result.ok) {
          if (result.value) {
            setDraft({
              nameEn: result.value.nameEn,
              nameMy: result.value.nameMy,
              addressEn: result.value.addressEn,
              addressMy: result.value.addressMy,
              phone: result.value.phone,
              footerEn: result.value.footerEn,
              footerMy: result.value.footerMy,
            });
          } else {
            setDraft(EMPTY_SHOP_PROFILE);
          }
          setError(null);
        } else {
          setError(result.error);
        }
        setLoaded(true);
      },
      () => {
        if (active) {
          setError("shop_profile_storage_unavailable");
          setLoaded(true);
        }
      },
    );
    return () => {
      active = false;
    };
  }, [api, allowed, generation]);

  if (!api) return null;

  async function handleSave(event: React.FormEvent) {
    event.preventDefault();
    if (!api || busy) return;
    setBusy(true);
    setSavedNotice(false);
    setError(null);
    try {
      const result = await api.save(draft, "");
      if (result.ok) {
        setDraft({
          nameEn: result.value.nameEn,
          nameMy: result.value.nameMy,
          addressEn: result.value.addressEn,
          addressMy: result.value.addressMy,
          phone: result.value.phone,
          footerEn: result.value.footerEn,
          footerMy: result.value.footerMy,
        });
        setSavedNotice(true);
      } else {
        setError(result.error);
      }
    } catch {
      setError("shop_profile_storage_unavailable");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="settings-card shop-profile-card"
      aria-labelledby="shop-profile-heading"
    >
      <h2 id="shop-profile-heading">{t("shopProfile.title")}</h2>
      <p className="settings-card-hint">{t("shopProfile.hint")}</p>
      {!loaded ? (
        <p role="status">{t("inventory.loading")}</p>
      ) : (
        <form onSubmit={(e) => void handleSave(e)} className="settings-form">
          <div className="settings-grid-2">
            <label>
              <span>{t("shopProfile.nameEn")}</span>
              <input
                type="text"
                maxLength={120}
                value={draft.nameEn}
                onChange={(e) =>
                  setDraft({ ...draft, nameEn: e.currentTarget.value })
                }
              />
            </label>
            <label>
              <span>{t("shopProfile.nameMy")}</span>
              <input
                type="text"
                maxLength={120}
                value={draft.nameMy}
                onChange={(e) =>
                  setDraft({ ...draft, nameMy: e.currentTarget.value })
                }
              />
            </label>
            <label>
              <span>{t("shopProfile.addressEn")}</span>
              <textarea
                rows={2}
                maxLength={300}
                value={draft.addressEn}
                onChange={(e) =>
                  setDraft({ ...draft, addressEn: e.currentTarget.value })
                }
              />
            </label>
            <label>
              <span>{t("shopProfile.addressMy")}</span>
              <textarea
                rows={2}
                maxLength={300}
                value={draft.addressMy}
                onChange={(e) =>
                  setDraft({ ...draft, addressMy: e.currentTarget.value })
                }
              />
            </label>
            <label>
              <span>{t("shopProfile.phone")}</span>
              <input
                type="text"
                maxLength={80}
                value={draft.phone}
                onChange={(e) =>
                  setDraft({ ...draft, phone: e.currentTarget.value })
                }
              />
            </label>
          </div>
          <div className="settings-grid-2">
            <label>
              <span>{t("shopProfile.footerEn")}</span>
              <textarea
                rows={2}
                maxLength={500}
                value={draft.footerEn}
                onChange={(e) =>
                  setDraft({ ...draft, footerEn: e.currentTarget.value })
                }
              />
            </label>
            <label>
              <span>{t("shopProfile.footerMy")}</span>
              <textarea
                rows={2}
                maxLength={500}
                value={draft.footerMy}
                onChange={(e) =>
                  setDraft({ ...draft, footerMy: e.currentTarget.value })
                }
              />
            </label>
          </div>
          {error && <p role="alert">{t(`shopProfile.errors.${error}`)}</p>}
          {savedNotice && (
            <p role="status" className="settings-success">
              {t("shopProfile.saved")}
            </p>
          )}
          <div className="settings-actions">
            <button type="submit" disabled={busy}>
              {busy ? t("shopProfile.saving") : t("shopProfile.saveButton")}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
