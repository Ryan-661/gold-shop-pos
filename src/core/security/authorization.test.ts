import { describe, expect, it } from "vitest";
import { hasExplicitPermission, type PermissionGrant } from "./authorization";

describe("explicit permission grants", () => {
  it("denies missing, inactive and wrong-branch grants", () => {
    const grants: PermissionGrant[] = [
      {
        staffId: "staff-1",
        branchId: "branch-1",
        permission: "sale.create",
        active: false,
      },
      {
        staffId: "staff-1",
        branchId: "branch-2",
        permission: "sale.create",
        active: true,
      },
    ];
    expect(
      hasExplicitPermission(grants, "staff-1", "branch-1", "sale.create"),
    ).toBe(false);
    expect(
      hasExplicitPermission(grants, "staff-1", "branch-2", "sale.create"),
    ).toBe(true);
    expect(
      hasExplicitPermission([], "staff-1", "branch-1", "sale.create"),
    ).toBe(false);
  });
});
