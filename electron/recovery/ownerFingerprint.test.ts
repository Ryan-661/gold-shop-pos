import { describe, expect, it, vi } from "vitest";
import { captureOwnerFingerprint, ownerFingerprint } from "./ownerFingerprint";

describe("independently retained owner fingerprint", () => {
  const branch = "11111111-1111-4111-8111-111111111111";
  const owner = "22222222-2222-4222-8222-222222222222";
  const salt = "ab".repeat(32),
    verifier = "cd".repeat(32);
  it("binds branch, owner and complete credential without relying on archive-supplied authority", () => {
    const original = ownerFingerprint(branch, owner, salt, verifier);
    expect(captureOwnerFingerprint(original.toLowerCase())).toBe(original);
    expect(ownerFingerprint(branch, owner, salt, verifier)).toBe(original);
    for (const fields of [
      [owner, owner, salt, verifier],
      [branch, branch, salt, verifier],
      [branch, owner, verifier, verifier],
      [branch, owner, salt, salt],
    ])
      expect(
        ownerFingerprint(...(fields as [string, string, string, string])),
      ).not.toBe(original);
  });
  it("requires explicit primitive, complete evidence without coercion or getters", () => {
    const hook = vi.fn(() => {
      throw new Error("must_not_execute");
    });
    const object = Object.defineProperty(
      { toString: hook, [Symbol.toPrimitive]: hook },
      "value",
      { get: hook },
    );
    for (const value of [
      undefined,
      null,
      1,
      1n,
      true,
      [],
      object,
      new String("ab".repeat(32)),
      "",
      "ab".repeat(32),
    ])
      expect(() => captureOwnerFingerprint(value)).toThrow("recovery_failed");
    expect(() => ownerFingerprint(object, owner, salt, verifier)).toThrow(
      "recovery_failed",
    );
    expect(hook).not.toHaveBeenCalled();
  });
});
