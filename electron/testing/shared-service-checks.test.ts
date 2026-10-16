import { expect, it } from "vitest";
import { runSharedServiceChecks } from "../../smoke/shared-service/checks";

it("exercises the same shared-service assertions without the Electron lifecycle", async () => {
  const passed = await runSharedServiceChecks();
  expect(passed).toHaveLength(24);
  expect(Object.isFrozen(passed)).toBe(true);
});
