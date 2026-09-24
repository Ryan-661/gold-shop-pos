import {
  isUtcTimestamp,
  type BranchId,
  type RecordId,
  type UtcTimestamp,
} from "../common";

export interface SupplierProfile {
  readonly id: RecordId;
  readonly branchId: BranchId;
  readonly name: string;
  readonly contactName?: string;
  readonly phone?: string;
  readonly address?: string;
  readonly notes?: string;
  readonly createdAtUtc: UtcTimestamp;
  readonly updatedAtUtc: UtcTimestamp;
}

export function validateSupplierProfile(profile: SupplierProfile): void {
  if (
    !profile.id.trim() ||
    !profile.branchId.trim() ||
    !profile.name.trim() ||
    !isUtcTimestamp(profile.createdAtUtc) ||
    !isUtcTimestamp(profile.updatedAtUtc)
  ) {
    throw new Error("invalid_supplier_profile");
  }
}
