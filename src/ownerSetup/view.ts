import text from "./text.json";
import type {
  OwnerSetupApi,
  SetupCode,
  SetupInfo,
} from "../services/ownerSetup";

/** Setup-only renderer. No credential persistence, logging or operational API. */
export function mountOwnerSetup(root: HTMLElement, api: OwnerSetupApi) {
  root.innerHTML = `<nav aria-label="Language"><button type="button" lang="en">English</button><button type="button" lang="my">မြန်မာ</button></nav>
    <h1 data-text="title"></h1><p data-text="intro"></p>
    <dl><dt data-text="account"></dt><dd id="setup-account"></dd><dt data-text="profile"></dt><dd id="setup-profile"></dd><dt data-text="base"></dt><dd id="setup-base"></dd></dl>
    <p class="warning" data-text="warning"></p><p id="setup-status" role="status" aria-live="polite" tabindex="-1"></p>
    <form hidden><fieldset><label class="check"><input id="setup-reviewed" type="checkbox" required/><span data-text="review"></span></label>
    <label for="setup-passphrase" data-text="password"></label><input id="setup-passphrase" type="password" autocomplete="new-password" required aria-describedby="setup-hint setup-status"/>
    <label for="setup-repeat" data-text="repeat"></label><input id="setup-repeat" type="password" autocomplete="new-password" required aria-describedby="setup-hint setup-status"/>
    <p id="setup-hint" data-text="hint"></p><button id="setup-submit" type="submit" data-text="submit"></button></fieldset></form>
    <p id="setup-next" hidden data-text="next"></p>`;
  let language: keyof typeof text = "en",
    info: SetupInfo | undefined,
    code: SetupCode | "loading" = "loading",
    busy = false,
    live = true;
  const form = root.querySelector("form")!,
    fields = root.querySelector("fieldset")!,
    status = root.querySelector<HTMLElement>("#setup-status")!,
    first = root.querySelector<HTMLInputElement>("#setup-passphrase")!,
    repeat = root.querySelector<HTMLInputElement>("#setup-repeat")!,
    reviewed = root.querySelector<HTMLInputElement>("#setup-reviewed")!;
  function draw() {
    const t = text[language];
    document.documentElement.lang = language;
    document.title = t.title;
    for (const el of root.querySelectorAll<HTMLElement>("[data-text]"))
      el.textContent = t[el.dataset.text as keyof Omit<typeof t, "codes">];
    status.textContent = busy
      ? t.busy
      : code === "loading"
        ? t.loading
        : (t.codes[code] ?? t.codes.setup_enrollment_failed);
    form.hidden = info?.code !== "ready" || code === "setup_success";
    fields.disabled = busy;
    root.querySelector<HTMLElement>("#setup-next")!.hidden = ![
      "setup_success",
      "setup_already_enrolled",
    ].includes(code);
    if (info)
      for (const [id, value] of [
        ["setup-profile", info.profile],
        ["setup-base", info.baseProfile],
        ["setup-account", info.account],
      ])
        root.querySelector<HTMLElement>(`#${id}`)!.textContent = value!;
  }
  root.querySelectorAll<HTMLButtonElement>("button[lang]").forEach(
    (button) =>
      (button.onclick = () => {
        language = button.lang === "my" ? "my" : "en";
        draw();
      }),
  );
  form.onsubmit = (event) => {
    event.preventDefault();
    if (busy || info?.code !== "ready" || !reviewed.checked) return;
    const request = {
      profile: info.profile,
      passphrase: first.value,
      repeat: repeat.value,
      reviewed: true,
    };
    first.value = "";
    repeat.value = "";
    reviewed.checked = false;
    busy = true;
    draw();
    void api
      .enroll(request)
      .then((result) => {
        if (!live) return;
        code = result.code;
        if (
          [
            "setup_already_enrolled",
            "setup_storage_unavailable",
            "setup_enrollment_failed",
          ].includes(code)
        )
          info = { ...info!, code };
      })
      .catch(() => {
        if (live) {
          code = "setup_enrollment_failed";
          info = { ...info!, code };
        }
      })
      .finally(() => {
        if (live) {
          busy = false;
          draw();
          status.focus();
        }
      });
  };
  draw();
  void api
    .inspect()
    .then((value) => {
      if (live) {
        info = value;
        code = value.code;
        draw();
      }
    })
    .catch(() => {
      if (live) {
        code = "setup_storage_unavailable";
        draw();
      }
    });
  return () => {
    live = false;
    first.value = "";
    repeat.value = "";
    root.replaceChildren();
  };
}
