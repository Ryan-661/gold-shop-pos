import type { BranchId, DeviceId, UtcTimestamp } from "./common";

export type DevicePlatform = "windows" | "android" | "ios";

export interface TrustedDeviceRecord {
  readonly id: DeviceId;
  readonly name: string;
  readonly platform: DevicePlatform;
  readonly branchId: BranchId;
  readonly lastSeenAtUtc?: UtcTimestamp;
  readonly enabled: boolean;
}
