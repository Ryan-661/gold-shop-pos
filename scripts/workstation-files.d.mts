export interface CandidateFile {
  path: string;
  bytes: number;
  sha256: string;
}
export interface CandidateManifest {
  format: "gold-shop-workstation-candidate-v1";
  livePosting: "disabled";
  files: CandidateFile[];
}
export const manifestName: string;
export function sha256(bytes: string | Uint8Array): string;
export function inventory(
  root: string,
  relative?: string,
): Promise<CandidateFile[]>;
export function verifyCandidate(
  root: string,
  expectedDigest: string,
): Promise<CandidateManifest>;
export function verifySyntheticCandidate(
  root: string,
  expectedDigest: string,
): Promise<{
  format: "gold-shop-synthetic-rehearsal-candidate-v1";
  postingCapability: "synthetic-fixtures-only";
  defaultPosting: "disabled";
  sourceCommit: string;
  sourceStatus: string;
  files: CandidateFile[];
}>;
