import {
  isUtcTimestamp,
  type BranchId,
  type CustomerId,
  type RecordId,
  type UtcTimestamp,
} from "../common";

/** Public-facing profile only. Identification documents belong in protected storage. */
export interface CustomerProfile {
  readonly id: CustomerId;
  readonly branchId: BranchId;
  readonly name: string;
  readonly burmeseName?: string;
  readonly phone?: string;
  readonly address?: string;
  readonly notes?: string;
  readonly createdAtUtc: UtcTimestamp;
  readonly updatedAtUtc: UtcTimestamp;
}

export interface ProtectedCustomerIdentifierReference {
  readonly id: RecordId;
  readonly customerId: CustomerId;
  readonly kindCode: string;
  readonly protectedStoreReference: string;
}

export function validateCustomerProfile(profile: CustomerProfile): void {
  if (
    !profile.id.trim() ||
    !profile.branchId.trim() ||
    !profile.name.trim() ||
    !isUtcTimestamp(profile.createdAtUtc) ||
    !isUtcTimestamp(profile.updatedAtUtc)
  ) {
    throw new Error("invalid_customer_profile");
  }
}
