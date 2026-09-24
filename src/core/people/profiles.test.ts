import { describe, expect, it } from "vitest";
import { validateCustomerProfile } from "./customer";
import { validateSupplierProfile } from "./supplier";

const timestamps = {
  createdAtUtc: "2026-09-25T00:00:00Z",
  updatedAtUtc: "2026-09-25T00:00:00Z",
};

describe("people profiles", () => {
  it("accepts Unicode names without a required identity document", () => {
    expect(() =>
      validateCustomerProfile({
        id: "customer-1",
        branchId: "branch-1",
        name: "မောင်မောင်",
        ...timestamps,
      }),
    ).not.toThrow();
  });

  it("requires a named supplier and customer in a branch", () => {
    expect(() =>
      validateSupplierProfile({
        id: "supplier-1",
        branchId: "branch-1",
        name: " ",
        ...timestamps,
      }),
    ).toThrow("invalid_supplier_profile");
    expect(() =>
      validateCustomerProfile({
        id: "customer-1",
        branchId: "",
        name: "Customer",
        ...timestamps,
      }),
    ).toThrow("invalid_customer_profile");
  });
});
