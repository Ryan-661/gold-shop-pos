import type {
  MediaAttachInput,
  MediaErrorCode,
  MediaTargetKind,
  SavedMediaAttachment,
} from "../core/mediaAttachment";

export type MediaAttachmentResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: MediaErrorCode };

export interface MediaAttachmentsApi {
  read(
    targetKind: MediaTargetKind,
    targetId: string,
  ): Promise<MediaAttachmentResult<SavedMediaAttachment | null>>;
  attach(
    input: MediaAttachInput,
    passphrase: string,
  ): Promise<MediaAttachmentResult<SavedMediaAttachment>>;
  remove(
    targetKind: MediaTargetKind,
    targetId: string,
    passphrase: string,
  ): Promise<MediaAttachmentResult<boolean>>;
}

declare global {
  interface Window {
    readonly mediaAttachments?: MediaAttachmentsApi;
  }
}
