import { expect, it } from "vitest";
import { runSharedServiceChecks } from "../../smoke/shared-service/checks";
import { checkSqliteTextCompatibility } from "../../smoke/shared-service/sqliteCompatibility";

it("exercises the same shared-service assertions without the Electron lifecycle", async () => {
  const result = await runSharedServiceChecks();
  expect(result.checks).toHaveLength(24);
  expect(Object.isFrozen(result)).toBe(true);
  expect(Object.isFrozen(result.checks)).toBe(true);
  expect(Object.isFrozen(result.serializedEvidence)).toBe(true);
  expect(result.serializedEvidence).toHaveLength(10);
  for (const text of result.serializedEvidence) {
    expect(JSON.parse(text).scope).toBe("owner_checked_rate_planning_only");
    expect(text).not.toContain("synthetic-electron-service-credential");
  }
  expect(checkSqliteTextCompatibility(result.serializedEvidence)).toMatch(
    /^\d+\.\d+\.\d+$/,
  );
});
