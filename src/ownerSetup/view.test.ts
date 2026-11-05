// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { waitFor } from "@testing-library/react";
import { mountOwnerSetup } from "./view";
import text from "./text.json";
import type { SetupInfo, SetupResult } from "../services/ownerSetup";
afterEach(() => document.body.replaceChildren());
const info: SetupInfo = {
  profile: "C:\\TEST\\profile <literal>",
  baseProfile: "C:\\TEST",
  account: "TEST",
  code: "ready",
};
it.each(["en", "my"] as const)(
  "%s identifies the profile, submits once, clears secrets and preserves language during busy",
  async (language) => {
    const root = document.createElement("main");
    document.body.append(root);
    let finish!: (v: SetupResult) => void;
    const enroll = vi.fn(
      () =>
        new Promise<SetupResult>((resolve) => {
          finish = resolve;
        }),
    );
    mountOwnerSetup(root, { inspect: async () => info, enroll });
    await waitFor(() => expect(root.querySelector("form")!.hidden).toBe(false));
    (
      root.querySelector(`button[lang=${language}]`) as HTMLButtonElement
    ).click();
    expect(root.querySelector("#setup-profile")!.textContent).toBe(
      info.profile,
    );
    expect(root.querySelector("literal")).toBeNull();
    const secret = root.querySelector<HTMLInputElement>("#setup-passphrase")!,
      repeat = root.querySelector<HTMLInputElement>("#setup-repeat")!,
      check = root.querySelector<HTMLInputElement>("#setup-reviewed")!;
    secret.value = "private synthetic phrase";
    repeat.value = secret.value;
    check.checked = true;
    root
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    root
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    expect(enroll).toHaveBeenCalledTimes(1);
    expect(secret.value).toBe("");
    expect(repeat.value).toBe("");
    expect(root.querySelector("fieldset")!.disabled).toBe(true);
    finish({ code: "setup_success" });
    await waitFor(() =>
      expect(root.querySelector("#setup-status")!.textContent).toBe(
        text[language].codes.setup_success,
      ),
    );
    expect(root.querySelector("form")!.hidden).toBe(true);
    expect(root.querySelector<HTMLElement>("#setup-next")!.hidden).toBe(false);
  },
);
it.each([
  "setup_already_enrolled",
  "setup_storage_unavailable",
  "setup_busy",
] as const)("keeps %s unavailable", async (code) => {
  const root = document.createElement("main");
  document.body.append(root);
  const enroll = vi.fn();
  const dispose = mountOwnerSetup(root, {
    inspect: async () => ({ ...info, code }),
    enroll,
  });
  await waitFor(() => expect(root.textContent).toContain(text.en.codes[code]));
  expect(root.querySelector("form")!.hidden).toBe(true);
  expect(enroll).not.toHaveBeenCalled();
  dispose();
  expect(root.childElementCount).toBe(0);
});
it("discards delayed inspection and clears secrets when the setup view is disposed", async () => {
  const root = document.createElement("main");
  document.body.append(root);
  let finish!: (v: SetupInfo) => void;
  const dispose = mountOwnerSetup(root, {
    inspect: () =>
      new Promise<SetupInfo>((resolve) => {
        finish = resolve;
      }),
    enroll: vi.fn(),
  });
  root.querySelector<HTMLInputElement>("#setup-passphrase")!.value =
    "unsaved synthetic text";
  dispose();
  finish(info);
  await Promise.resolve();
  expect(root.childElementCount).toBe(0);
});
it("requires complete bilingual resource keys", () => {
  expect(Object.keys(text.en).sort()).toEqual(Object.keys(text.my).sort());
  expect(Object.keys(text.en.codes).sort()).toEqual(
    Object.keys(text.my.codes).sort(),
  );
});
