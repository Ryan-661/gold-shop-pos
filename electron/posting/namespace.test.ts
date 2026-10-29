import { expect, it } from "vitest";
import { postingRuntimeNamespace } from "../workstation";
it.each([
  [true, [], null, "operational"],
  [true, [], "synthetic-root", "synthetic"],
  [false, [], null, "disabled"],
  [false, ["--sales-lab"], null, "lab"],
  [false, ["--dev"], null, "synthetic"],
  [false, ["--enable-live"], null, "disabled"],
] as const)(
  "resolves only trusted launch namespaces %j %j %j",
  (packaged, args, rehearsal, expected) => {
    expect(postingRuntimeNamespace(packaged, args, rehearsal)).toBe(expected);
  },
);
it.each(["--sales-lab", "--dev"])(
  "rejects packaged %s before selecting a profile",
  (flag) => {
    expect(() => postingRuntimeNamespace(true, [flag], null)).toThrow(
      "invalid_packaged_namespace",
    );
  },
);
