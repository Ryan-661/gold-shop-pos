export type PostingPurpose = "unclassified" | "synthetic" | "operational";
export interface PostingState {
  readonly instanceId: string;
  readonly sourceInstanceId: string | null;
  readonly workstationId: string | null;
  readonly purpose: PostingPurpose;
  readonly state: "disabled" | "active";
  readonly revision: string;
  readonly lastEventId: string | null;
  readonly expectedDigest: string | null;
  readonly sourceCommit: string | null;
}
export interface PostingStatus extends PostingState {
  readonly branchId: string | null;
  readonly effective: boolean;
  readonly blocked: string | null;
  readonly pendingIds: readonly string[];
  readonly installedArtifact?: {
    readonly digest: string;
    readonly sourceCommit: string;
  } | null;
  readonly updatePending?: boolean;
}
export interface PostingReadiness {
  readonly technical: string;
  readonly recovery: string;
  readonly human: string;
  readonly opening: string;
  readonly singleWriter: string;
}
export interface PostingReview {
  readonly contextDigest: string;
  readonly instanceId: string;
  readonly revision: string;
  readonly expectedDigest: string;
  readonly sourceCommit: string;
  readonly readiness: PostingReadiness;
  readonly digest: string;
}
export interface PostingCommand {
  readonly requestId: string;
  readonly action: "designate" | "activate" | "deactivate";
  readonly instanceId: string;
  readonly expectedRevision: string;
  readonly reason: string;
  readonly review: PostingReview | null;
}
export interface PostingRecovery {
  readonly command: PostingCommand | null;
  readonly outcome: "prepared" | "committed" | "abandoned" | "not_prepared";
  readonly historicalState: PostingState | null;
  readonly current: PostingStatus;
}
export type PostingErrorCode =
  | "posting_invalid"
  | "posting_blocked"
  | "posting_stale"
  | "posting_storage"
  | "authorization_denied";
export type PostingResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: PostingErrorCode };
export interface OperationalPostingApi {
  status(): Promise<PostingResult<PostingStatus>>;
  review(
    expectedDigest: string,
    readiness: PostingReadiness,
    passphrase: string,
  ): Promise<PostingResult<PostingReview>>;
  prepare(
    command: PostingCommand,
    passphrase: string,
  ): Promise<PostingResult<PostingRecovery>>;
  commit(
    requestId: string,
    passphrase: string,
  ): Promise<PostingResult<PostingRecovery>>;
  recover(
    requestId: string,
    passphrase: string,
  ): Promise<PostingResult<PostingRecovery>>;
  abandon(
    requestId: string,
    passphrase: string,
  ): Promise<PostingResult<PostingRecovery>>;
  activateLive?(
    reason: string,
    passphrase: string,
  ): Promise<PostingResult<PostingStatus>>;
  deactivateLive?(
    reason: string,
    passphrase: string,
  ): Promise<PostingResult<PostingStatus>>;
}
declare global {
  interface Window {
    readonly operationalPosting?: OperationalPostingApi;
  }
}
