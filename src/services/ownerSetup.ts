export type SetupCode =
  | "ready"
  | "setup_success"
  | "setup_busy"
  | "setup_already_enrolled"
  | "setup_storage_unavailable"
  | "setup_input_invalid"
  | "setup_mismatch"
  | "setup_passphrase_short"
  | "setup_passphrase_large"
  | "setup_enrollment_failed";
export interface SetupInfo {
  readonly profile: string;
  readonly baseProfile: string;
  readonly account: string;
  readonly code: SetupCode;
}
export type SetupResult = { readonly code: SetupCode };
export interface OwnerSetupApi {
  inspect(): Promise<SetupInfo>;
  enroll(request: {
    profile: string;
    passphrase: string;
    repeat: string;
    reviewed: boolean;
  }): Promise<SetupResult>;
}
declare global {
  interface Window {
    ownerSetup?: OwnerSetupApi;
  }
}
