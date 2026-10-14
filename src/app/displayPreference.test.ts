// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  browserPreferenceStorage,
  gramsPreferenceKey,
  readGramsPreference,
  writeGramsPreference,
} from "./displayPreference";

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("device-local grams preference", () => {
  it.each([null, "", "on", "true", "false", "OFF", "{}", "invalid"])(
    "defaults safely to ON for %s",
    (stored) => {
      expect(
        readGramsPreference({ getItem: () => stored, setItem: vi.fn() }),
      ).toBe(true);
    },
  );
  it("persists only the nonfinancial preference and reads both states", () => {
    writeGramsPreference(false);
    expect(window.localStorage.getItem(gramsPreferenceKey)).toBe("off");
    expect(readGramsPreference()).toBe(false);
    writeGramsPreference(true);
    expect(readGramsPreference()).toBe(true);
    expect(window.localStorage.length).toBe(1);
  });
  it("handles an unavailable storage getter without throwing", () => {
    vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(browserPreferenceStorage()).toBeUndefined();
    expect(readGramsPreference()).toBe(true);
    expect(() => writeGramsPreference(false)).not.toThrow();
  });
  it("handles read/write failures", () => {
    const storage = {
      getItem: () => {
        throw new Error("read blocked");
      },
      setItem: () => {
        throw new Error("quota");
      },
    };
    expect(readGramsPreference(storage)).toBe(true);
    expect(() => writeGramsPreference(false, storage)).not.toThrow();
  });
});
