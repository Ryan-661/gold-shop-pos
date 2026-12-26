import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type {
  MediaErrorCode,
  MediaTargetKind,
  SavedMediaAttachment,
} from "../core/mediaAttachment";
import { useOwnerView } from "./OwnerSession";
import { compressImageFile } from "./photoCompression";

export function ItemPhotoPanel({
  targetKind,
  targetId,
}: {
  readonly targetKind: MediaTargetKind;
  readonly targetId: string;
}) {
  const { t } = useTranslation();
  const { allowed, generation } = useOwnerView();
  const api = window.mediaAttachments;
  const [photo, setPhoto] = useState<SavedMediaAttachment | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MediaErrorCode | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!api || !allowed || !targetId) return;
    let active = true;
    setError(null);
    void api.read(targetKind, targetId).then(
      (res) => {
        if (!active) return;
        if (res.ok) setPhoto(res.value);
        else setError(res.error);
      },
      () => {
        if (active) setError("media_storage_unavailable");
      },
    );
    return () => {
      active = false;
    };
  }, [api, allowed, generation, targetKind, targetId]);

  if (!api) return null;

  async function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    if (fileRef.current) fileRef.current.value = "";
    if (!file || !api || busy) return;
    setBusy(true);
    setError(null);
    try {
      const compressed = await compressImageFile(file);
      const res = await api.attach(
        {
          targetKind,
          targetId,
          mediaType: compressed.mediaType,
          dataBase64: compressed.dataBase64,
          width: compressed.width,
          height: compressed.height,
        },
        "",
      );
      if (res.ok) setPhoto(res.value);
      else setError(res.error);
    } catch (caught) {
      const code = caught instanceof Error ? caught.message : "";
      setError(
        code === "media_too_large"
          ? "media_too_large"
          : code === "invalid_media_input"
            ? "invalid_media_input"
            : "media_storage_unavailable",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleRemove() {
    if (!api || !photo || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.remove(targetKind, targetId, "");
      if (res.ok) setPhoto(null);
      else setError(res.error);
    } catch {
      setError("media_storage_unavailable");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="item-photo-panel"
      aria-labelledby={`photo-heading-${targetKind}-${targetId}`}
    >
      <h3 id={`photo-heading-${targetKind}-${targetId}`}>
        {t("mediaPhoto.title")}
      </h3>
      {photo ? (
        <div className="item-photo-preview">
          <img
            src={photo.dataUrl}
            alt={t("mediaPhoto.alt")}
            className="item-photo-thumb"
          />
          <p className="item-photo-meta">
            {photo.width}×{photo.height} ·{" "}
            {Math.max(1, Math.round(photo.byteSize / 1024))} KB
          </p>
        </div>
      ) : (
        <p className="operations-subtle">{t("mediaPhoto.empty")}</p>
      )}
      <div className="item-photo-actions">
        <label className="secondary-button item-photo-upload">
          {busy
            ? t("mediaPhoto.saving")
            : photo
              ? t("mediaPhoto.replace")
              : t("mediaPhoto.upload")}
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            disabled={busy}
            onChange={(e) => void handleFileChange(e)}
          />
        </label>
        {photo && (
          <button
            type="button"
            className="secondary-button"
            disabled={busy}
            onClick={() => void handleRemove()}
          >
            {t("mediaPhoto.remove")}
          </button>
        )}
      </div>
      {error && <p role="alert">{t(`mediaPhoto.errors.${error}`)}</p>}
    </section>
  );
}
