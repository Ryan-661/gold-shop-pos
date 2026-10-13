import { describe, expect, it } from "vitest";
import {
  APP_URL,
  DEV_URL,
  contentSecurityPolicy,
  isAllowedNavigation,
  isAllowedRequest,
} from "./security.js";

describe("desktop origin policy", () => {
  it("allows local production routes and only the fixed development origin", () => {
    for (const suffix of ["", "sales", "inventory/item-1?tab=weight#detail"]) {
      expect(isAllowedNavigation(APP_URL + suffix, false)).toBe(true);
      expect(isAllowedNavigation(DEV_URL + suffix, true)).toBe(true);
    }
    expect(isAllowedNavigation(DEV_URL, false)).toBe(false);
    expect(isAllowedNavigation(APP_URL, true)).toBe(false);
  });
  it.each([
    "https://example.com/sales",
    "file:///C:/secret.txt",
    "javascript:alert(1)",
    "data:text/html,hello",
    "pos://evil/sales",
    "pos://app.evil/sales",
    "pos://app:123/sales",
    "pos://user@app/sales",
    "http://127.0.0.1:5173/",
    "http://localhost:5174/",
    "http://127.0.0.1:5174.evil/",
    "http://user@127.0.0.1:5174/",
    "invalid",
  ])("rejects unrelated or ambiguous navigation %s", (url) => {
    expect(isAllowedNavigation(url, false)).toBe(false);
    expect(isAllowedNavigation(url, true)).toBe(false);
  });
  it("permits only Vite's development websocket", () => {
    expect(isAllowedRequest("ws://127.0.0.1:5174/?token=dev", true)).toBe(true);
    for (const url of [
      "ws://127.0.0.1:5174/",
      "wss://example.com/",
      "ws://127.0.0.1:5173/",
    ]) {
      expect(isAllowedRequest(url, false)).toBe(false);
    }
    expect(isAllowedRequest("ws://127.0.0.1:5173/", true)).toBe(false);
  });
  it("keeps production scripts strict and scopes development allowances", () => {
    expect(contentSecurityPolicy(false)).toContain("script-src 'self';");
    expect(contentSecurityPolicy(false)).not.toContain("unsafe-eval");
    expect(contentSecurityPolicy(false)).not.toContain("ws:");
    expect(contentSecurityPolicy(true)).toContain(
      "script-src 'self' 'unsafe-inline'",
    );
    for (const mode of [true, false]) {
      expect(contentSecurityPolicy(mode)).toContain("frame-src 'none'");
      expect(contentSecurityPolicy(mode)).toContain("frame-ancestors 'none'");
      expect(contentSecurityPolicy(mode)).toContain("form-action 'none'");
    }
  });
});
