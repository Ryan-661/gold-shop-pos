// Test-only main process. No test hook is exposed to the renderer or production entry.
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { app, BrowserWindow, session } from "electron";
import type {
  Event,
  Input,
  WebContentsDidStartNavigationEventParams,
} from "electron";
import { launchDesktop } from "./host.js";
import { APP_URL, DEV_URL } from "./security.js";

async function runSmoke(): Promise<void> {
  const relaunchIndex = process.argv.indexOf("--display-relaunch");
  const isRelaunch = relaunchIndex !== -1;
  const profileIndex = isRelaunch
    ? relaunchIndex
    : process.argv.indexOf("--smoke-profile");
  const suppliedProfile =
    profileIndex === -1 ? undefined : process.argv[profileIndex + 1];
  const profile =
    suppliedProfile ??
    (await mkdtemp(path.join(os.tmpdir(), "pos-desktop-smoke-")));
  app.setPath("userData", profile);
  const development = process.argv.includes("--dev");
  const timeout = setTimeout(() => {
    console.error("Desktop smoke timed out");
    app.exit(1);
  }, 45_000);
  let exitCode = 0;
  const errors: string[] = [];
  app.on("web-contents-created", (_event, contents) => {
    contents.on("console-message", (details) => {
      if (details.level === "error")
        errors.push(
          `${details.message} (${details.sourceId}:${details.lineNumber})`,
        );
    });
  });
  try {
    await app.whenReady();
    console.log(
      `Desktop smoke runtime: ${JSON.stringify({ electron: process.versions.electron, node: process.versions.node, chromium: process.versions.chrome, platform: process.platform, architecture: process.arch, development })}`,
    );
    if (!development)
      session
        .fromPartition("persist:pos-preview")
        .enableNetworkEmulation({ offline: true });
    const window = await launchDesktop(development);
    assert.equal(
      window.isVisible(),
      true,
      "Normal launch must show the window",
    );
    assert.equal(window.isMinimized(), false);
    const contents = window.webContents;
    const evaluate = (script: string): Promise<unknown> =>
      contents.executeJavaScript(script);
    async function waitFor(script: string): Promise<void> {
      for (let attempt = 0; attempt < 100; attempt++) {
        if (await evaluate(script)) return;
        await delay(50);
      }
      throw new Error(`Renderer condition failed: ${script}`);
    }
    async function settleViewport(width: number): Promise<void> {
      // Chromium's emulated viewport changes before Ionic applies its media-query state.
      // Wait for that state and paint; keep every overflow/hit-target/focus assertion below.
      await waitFor(`(() => {
        const pane = document.querySelector('ion-split-pane');
        return innerWidth === ${width} && pane?.classList.contains('hydrated') &&
          typeof pane.when === 'string' && pane.classList.contains('split-pane-visible') === matchMedia(pane.when).matches;
      })()`);
      await evaluate(
        "new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))",
      );
    }
    async function enterInput(id: string, value: string): Promise<void> {
      await evaluate(`(() => {
        const input = document.getElementById(${JSON.stringify(id)});
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(value)});
        input.dispatchEvent(new Event('input', { bubbles: true }));
      })()`);
    }
    async function selectPurity(value: string): Promise<void> {
      await evaluate(`(() => {
        const select = document.getElementById('purityGradeId');
        select.value = ${JSON.stringify(value)};
        select.dispatchEvent(new Event('change', { bubbles: true }));
      })()`);
      assert.equal(
        await evaluate("!!document.querySelector('.preview-results')"),
        false,
      );
    }
    async function expectPrice(expected: string): Promise<void> {
      await evaluate(
        "document.querySelector('.jewelry-preview-submit').click()",
      );
      await waitFor("!!document.querySelector('.preview-price-row dd')");
      assert.equal(
        await evaluate(
          "document.querySelector('.preview-price-row dd').textContent",
        ),
        `${expected} MMK`,
      );
    }
    if (isRelaunch) {
      await waitFor("document.documentElement.lang === 'my'");
      await evaluate("document.querySelector('a[href=\"/sales\"]').click()");
      await waitFor("!!document.querySelector('#purityGradeId')");
      assert.equal(
        await evaluate(
          "document.querySelector('[role=switch]').getAttribute('aria-checked')",
        ),
        "false",
      );
      assert.equal(
        await evaluate(
          "document.getElementById('shopSellRateMmkPerKyattha').value",
        ),
        "",
      );
      for (const [id, value] of Object.entries({
        shopSellRateMmkPerKyattha: "8000000",
        physicalPae: "1",
        physicalYway: "3",
        workshopMakingYway: "3",
        shopProfitYway: "1",
      }))
        await enterInput(id, value);
      await expectPrice("937,500");
      assert.equal(
        await evaluate("!!document.querySelector('.preview-grams-row')"),
        false,
      );
      await evaluate("document.querySelector('[role=switch]').click()");
      await waitFor("!!document.querySelector('.preview-grams-compact')");
      assert.equal(
        await evaluate(
          "document.querySelector('.preview-grams-compact').textContent",
        ),
        "≈ 1.403 g",
      );
      assert.equal(
        await evaluate(
          "document.querySelector('.preview-grams-exact').textContent",
        ),
        "1.4033013671875 g",
      );
      assert.deepEqual(errors, []);
      console.log(
        "Separate Electron process relaunch retained Burmese and grams OFF; unsaved draft cleared, exact price unchanged and grams ON restored.",
      );
      window.destroy();
      return;
    }
    const screenshots =
      process.env.POS_PREVIEW_SCREENSHOTS === "1"
        ? await mkdtemp(path.join(os.tmpdir(), "pos-grams-preview-"))
        : undefined;
    async function checkLayouts(language: "en" | "my"): Promise<void> {
      await evaluate(
        "document.querySelector('.preview-grams-details').open = true",
      );
      await evaluate("document.fonts.ready.then(() => true)");
      await evaluate(
        "document.getElementById('shopSellRateMmkPerKyattha').focus()",
      );
      const values = await evaluate(
        "Array.from(document.querySelectorAll('form input'), e => e.value)",
      );
      for (const width of [375, 487, 560, 561, 768, 780, 781, 899, 900, 1280]) {
        // Explicit CSS viewports avoid Windows DPI/minimum-window-size effects.
        contents.enableDeviceEmulation({
          screenPosition: "desktop",
          screenSize: { width, height: 900 },
          viewPosition: { x: 0, y: 0 },
          deviceScaleFactor: 1,
          viewSize: { width, height: 900 },
          scale: 1,
        });
        await settleViewport(width);
        await delay(100);
        assert.deepEqual(
          await evaluate(
            "Array.from(document.querySelectorAll('form input'), e => e.value)",
          ),
          values,
        );
        assert.equal(
          await evaluate(`(() => {
          const input = document.getElementById('shopSellRateMmkPerKyattha');
          const hint = document.getElementById('preview-rate-hint');
          const page = document.querySelector('.page-container');
          const result = document.querySelector('.preview-results-card');
          const controls = [...document.querySelectorAll('form input, form select, form button')];
          return document.activeElement === input && getComputedStyle(input).outlineStyle !== 'none'
            && hint.getBoundingClientRect().top - input.getBoundingClientRect().bottom >= 8
            && page.scrollWidth <= page.clientWidth && result.scrollWidth <= result.clientWidth
            && document.querySelector('.preview-grams-details').scrollWidth <= document.querySelector('.preview-grams-details').clientWidth
            && controls.every(control => {
              const rect = control.getBoundingClientRect();
              return rect.width >= 44 && rect.height >= 44 && rect.left >= 0 && rect.right <= innerWidth;
            });
        })()`),
          true,
          `Focused ${language} layout at ${width}px`,
        );
        if (screenshots && [375, 768, 1280].includes(width)) {
          for (const [name, selector] of [
            ["input", "#shopSellRateMmkPerKyattha"],
            ["result", ".preview-results-card"],
          ]) {
            await evaluate(
              `document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: 'center' })`,
            );
            await delay(100);
            await writeFile(
              path.join(screenshots, `${language}-${width}-${name}.png`),
              (await contents.capturePage()).toPNG(),
            );
          }
          await evaluate(
            "document.querySelector('.preview-grams-details summary').focus()",
          );
          await delay(100);
          assert.equal(
            await evaluate(`(() => {
            const summary = document.querySelector('.preview-grams-details summary');
            const exact = document.querySelector('.preview-grams-exact');
            return document.activeElement === summary && getComputedStyle(summary).outlineStyle !== 'none'
              && exact.getBoundingClientRect().top - summary.getBoundingClientRect().bottom >= 8;
          })()`),
            true,
            `Focused exact details ${language} at ${width}px`,
          );
          await writeFile(
            path.join(screenshots, `${language}-${width}-exact.png`),
            (await contents.capturePage()).toPNG(),
          );
          await evaluate(
            "document.getElementById('shopSellRateMmkPerKyattha').focus()",
          );
        }
      }
      contents.disableDeviceEmulation();
      console.log(
        `Focused ${language} layouts: 10 widths (375–1280 CSS px), controls, rate-help clearance, unchanged input and no horizontal overflow passed.`,
      );
    }
    async function reloadWithKeyboard(
      language: "en" | "my",
      gramsEnabled = true,
    ): Promise<void> {
      const expectedUrl = (development ? DEV_URL : APP_URL) + "sales";
      assert.equal(contents.getURL(), expectedUrl);
      assert.equal(contents.isLoadingMainFrame(), false);
      await evaluate("document.documentElement.dataset.smokeReload = 'old'");
      window.focus();
      contents.focus();
      for (let attempt = 0; attempt < 100 && !window.isFocused(); attempt++)
        await delay(50);
      assert.equal(window.isFocused(), true, "Keyboard target must be focused");
      assert.equal(contents.isFocused(), true);
      let started = 0;
      let completed = 0;
      let shortcutHandled = false;
      const onStart = (
        details: Event<WebContentsDidStartNavigationEventParams>,
      ): void => {
        if (
          details.isMainFrame &&
          !details.isSameDocument &&
          details.url === expectedUrl
        )
          started++;
      };
      const onFinish = (_event: Event, isMainFrame: boolean): void => {
        if (isMainFrame && started > 0) completed++;
      };
      const onInput = (event: Event, input: Input): void => {
        if (input.type === "keyDown" && input.control && input.key === "r")
          shortcutHandled = event.defaultPrevented;
      };
      contents.on("did-start-navigation", onStart);
      contents.on("did-frame-finish-load", onFinish);
      contents.on("before-input-event", onInput);
      try {
        contents.sendInputEvent({
          type: "keyDown",
          keyCode: "R",
          modifiers: ["control"],
        });
        contents.sendInputEvent({
          type: "keyUp",
          keyCode: "R",
          modifiers: ["control"],
        });
        for (let attempt = 0; attempt < 100 && completed === 0; attempt++)
          await delay(50);
        assert.equal(
          shortcutHandled,
          true,
          "Host must handle the Ctrl+R input",
        );
        assert.equal(
          started,
          1,
          "Ctrl+R must start a new main-frame navigation",
        );
        assert.equal(completed, 1, "The new main-frame load must complete");
      } finally {
        contents.off("did-start-navigation", onStart);
        contents.off("did-frame-finish-load", onFinish);
        contents.off("before-input-event", onInput);
      }
      await waitFor(
        `document.documentElement.lang === '${language}' && !!document.querySelector('#purityGradeId')`,
      );
      assert.equal(contents.getURL(), expectedUrl);
      assert.equal(
        await evaluate("document.documentElement.dataset.smokeReload"),
        undefined,
        "The previous document must have been replaced",
      );
      assert.equal(
        await evaluate(
          "document.querySelector('[role=switch]').getAttribute('aria-checked')",
        ),
        String(gramsEnabled),
      );
      assert.equal(
        await evaluate("!!document.querySelector('.preview-results')"),
        false,
        "Draft remains unsaved after reload",
      );
      console.log(
        `Focused Ctrl+R: new /sales main-frame load completed; ${language} and grams ${gramsEnabled ? "ON" : "OFF"} preferences retained; draft cleared.`,
      );
    }
    if (process.platform === "win32" || process.platform === "darwin") {
      assert.equal(
        app
          .getAppMetrics()
          .find((metric) => metric.pid === contents.getOSProcessId())
          ?.sandboxed,
        true,
      );
    }
    await waitFor("!!document.querySelector('a[href=\"/sales\"]')");
    await evaluate("document.querySelector('a[href=\"/sales\"]').click()");
    await waitFor("!!document.querySelector('#shopSellRateMmkPerKyattha')");
    assert.equal(
      contents.getURL(),
      (development ? DEV_URL : APP_URL) + "sales",
    );
    // React's native value setter and bubbling input event exercise the real adapter.
    await evaluate(`(() => {
    document.querySelector('.language-selector button[lang="en"]').click();
  })()`);
    await waitFor("document.documentElement.lang === 'en'");
    await reloadWithKeyboard("en");
    async function calculateExample(myanmarDigits = false): Promise<void> {
      for (const [id, value] of Object.entries({
        shopSellRateMmkPerKyattha: "8000000",
        physicalKyattha: "0",
        physicalPae: "1",
        physicalYway: "3",
        workshopMakingYway: "3",
        shopProfitYway: "1",
      })) {
        const text = myanmarDigits
          ? value.replace(/[0-9]/g, (digit) =>
              String.fromCharCode(0x1040 + Number(digit)),
            )
          : value;
        await enterInput(id, text);
        assert.equal(
          await evaluate(
            `document.getElementById(${JSON.stringify(id)}).value`,
          ),
          text,
        );
      }
      assert.equal(
        await evaluate("document.querySelector('#purityGradeId').value"),
        "15-pae",
      );
      await expectPrice("937,500");
      assert.match(
        String(
          await evaluate(
            "document.querySelector('.preview-results dd').textContent",
          ),
        ),
        /^11 /,
      );
      assert.match(
        String(
          await evaluate(
            "document.querySelector('.preview-selling-row dd').textContent",
          ),
        ),
        /^15 /,
      );
    }
    await calculateExample();
    async function selectSource(value: "traditional" | "gram"): Promise<void> {
      await evaluate(`(() => {
        const select = document.getElementById('physicalSource');
        select.value = ${JSON.stringify(value)};
        select.dispatchEvent(new Event('change', { bubbles: true }));
      })()`);
      await waitFor(
        `!!document.getElementById('${value === "gram" ? "physicalGrams" : "physicalYway"}')`,
      );
      assert.equal(
        await evaluate("!!document.querySelector('.preview-results')"),
        false,
      );
    }
    async function manualLayouts(
      language: string,
      label: string,
      inputId: string,
      invalid: boolean,
    ): Promise<void> {
      await evaluate("document.fonts.ready.then(() => true)");
      await evaluate(
        `document.getElementById(${JSON.stringify(inputId)}).focus()`,
      );
      for (const width of [375, 768, 1280]) {
        contents.enableDeviceEmulation({
          screenPosition: "desktop",
          screenSize: { width, height: 900 },
          viewPosition: { x: 0, y: 0 },
          deviceScaleFactor: 1,
          viewSize: { width, height: 900 },
          scale: 1,
        });
        await settleViewport(width);
        await delay(100);
        assert.equal(
          await evaluate(`(() => {
          const input = document.getElementById(${JSON.stringify(inputId)});
          const error = document.getElementById(${JSON.stringify(inputId + "-error")});
          const page = document.querySelector('.page-container');
          return document.activeElement === input && getComputedStyle(input).outlineStyle !== 'none'
            && page.scrollWidth <= page.clientWidth
            && (!${invalid} || (input.getAttribute('aria-invalid') === 'true' && error && error.getBoundingClientRect().top - input.getBoundingClientRect().bottom >= 8))
            && [...document.querySelectorAll('form input, form select, form button')].every(control => {
              const rect = control.getBoundingClientRect();
              return rect.width >= 44 && rect.height >= 44 && rect.left >= 0 && rect.right <= innerWidth;
            });
        })()`),
          true,
          `Manual source layout ${language}/${label}/${width}`,
        );
        if (screenshots) {
          for (const [name, selector] of [
            [label, `#${inputId}`],
            ...(label === "gram"
              ? [["gram-result", ".preview-results-card"]]
              : []),
          ]) {
            await evaluate(
              `document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'center'})`,
            );
            await delay(100); // Wait for the compositor after Ionic content scrolling.
            await writeFile(
              path.join(screenshots, `${language}-${width}-manual-${name}.png`),
              (await contents.capturePage()).toPNG(),
            );
          }
        }
      }
      contents.disableDeviceEmulation();
    }
    for (const language of ["en", "my"] as const) {
      await evaluate(
        `document.querySelector('.language-selector button[lang="${language}"]').click()`,
      );
      await waitFor(`document.documentElement.lang === '${language}'`);
      await enterInput("shopSellRateMmkPerKyattha", "8000000");
      await enterInput("physicalPae", "0");
      await enterInput("physicalYway", "၁၁.1");
      await enterInput("workshopMakingYway", "၃.25");
      await enterInput("shopProfitYway", "1.၂");
      await expectPrice("971,875");
      assert.match(
        String(
          await evaluate(
            "document.querySelector('.preview-physical-row dd').textContent",
          ),
        ),
        /^11\.1 /,
      );
      assert.match(
        String(
          await evaluate(
            "document.querySelector('.preview-selling-row dd').textContent",
          ),
        ),
        /^15\.55 /,
      );
      await manualLayouts(language, "traditional", "physicalYway", false);
      await selectSource("gram");
      await enterInput("physicalGrams", "၁.4၀3");
      await enterInput("workshopMakingYway", "3");
      await enterInput("shopProfitYway", "1");
      await expectPrice("612,253,250,000/653,173");
      assert.match(
        String(
          await evaluate(
            "document.querySelector('.preview-physical-row dd').textContent",
          ),
        ),
        /^7,183,360\/653,173 /,
      );
      await evaluate(
        `document.querySelector('.language-selector button[lang="${language === "en" ? "my" : "en"}"]').click()`,
      );
      assert.equal(
        await evaluate(
          "document.querySelector('.preview-price-row dd').textContent",
        ),
        "612,253,250,000/653,173 MMK",
      );
      assert.equal(
        await evaluate("document.getElementById('physicalGrams').value"),
        "၁.4၀3",
      );
      await evaluate(
        `document.querySelector('.language-selector button[lang="${language}"]').click()`,
      );
      await evaluate("document.querySelector('[role=switch]').click()");
      assert.equal(
        await evaluate("!!document.querySelector('.preview-grams-row')"),
        false,
      );
      assert.equal(
        await evaluate("document.getElementById('physicalGrams').value"),
        "၁.4၀3",
      );
      await expectPrice("612,253,250,000/653,173");
      await evaluate("document.querySelector('[role=switch]').click()");
      await manualLayouts(language, "gram", "physicalGrams", false);
      for (const [mode, id, bad, good] of [
        ["gram", "physicalGrams", "၁.4031", "၁.4၀3"],
        ["traditional", "physicalYway", "၁1.05", "၁၁.1"],
        ["traditional", "workshopMakingYway", "၃.251", "3"],
        ["traditional", "shopProfitYway", "1.၂5", "1"],
      ] as const) {
        await selectSource(mode);
        await enterInput(id, bad);
        await evaluate(
          "document.querySelector('.jewelry-preview-submit').click()",
        );
        await waitFor(`!!document.getElementById('${id}-error')`);
        assert.equal(
          await evaluate("!!document.querySelector('.preview-results')"),
          false,
        );
        assert.equal(
          await evaluate(`document.getElementById('${id}').value`),
          bad,
        );
        await manualLayouts(language, `${id}-error`, id, true);
        await enterInput(id, good);
      }
      await selectSource("gram");
      assert.equal(
        await evaluate("document.getElementById('physicalGrams').value"),
        "၁.4၀3",
      );
      await selectSource("traditional");
      assert.equal(
        await evaluate("document.getElementById('physicalYway').value"),
        "၁၁.1",
      );
      await calculateExample();
    }
    console.log(
      "Manual sources: exact fractional/gram prices, both drafts, inactive fields, display independence and all four precision errors passed; focused bilingual layouts at 375/768/1280px passed.",
    );
    await evaluate(
      "document.querySelector('.language-selector button[lang=\"en\"]').click()",
    );
    await waitFor("document.documentElement.lang === 'en'");
    assert.equal(
      await evaluate(
        "document.querySelector('.preview-price-row dd').textContent",
      ),
      "937,500 MMK",
    );
    assert.equal(
      await evaluate(
        "document.querySelector('.preview-results dd').textContent",
      ),
      "11 Yway",
    );
    assert.equal(
      await evaluate(
        "document.querySelector('.preview-selling-row dd').textContent",
      ),
      "15 Yway",
    );
    async function checkGramsToggle(): Promise<void> {
      const before = await evaluate(
        "[Array.from(document.querySelectorAll('form input'), e => e.value), document.querySelector('.preview-price-row dd').textContent, document.querySelector('.preview-selling-row dd').textContent]",
      );
      assert.equal(
        await evaluate(
          "document.querySelector('.preview-grams-compact').textContent",
        ),
        "≈ 1.403 g",
      );
      assert.equal(
        await evaluate(
          "document.querySelector('.preview-grams-exact').textContent",
        ),
        "1.4033013671875 g",
      );
      for (const enabled of [false, true]) {
        await evaluate("document.querySelector('[role=switch]').click()");
        await waitFor(
          `document.querySelector('[role=switch]').getAttribute('aria-checked') === '${enabled}'`,
        );
        assert.equal(
          await evaluate("!!document.querySelector('.preview-grams-row')"),
          enabled,
        );
        assert.deepEqual(
          await evaluate(
            "[Array.from(document.querySelectorAll('form input'), e => e.value), document.querySelector('.preview-price-row dd').textContent, document.querySelector('.preview-selling-row dd').textContent]",
          ),
          before,
        );
      }
    }
    await checkGramsToggle();
    await checkLayouts("en");
    const values = await evaluate(
      "Array.from(document.querySelectorAll('form input'), e => e.value)",
    );
    await evaluate(
      "document.querySelector('.language-selector button[lang=\"my\"]').click()",
    );
    await waitFor("document.documentElement.lang === 'my'");
    assert.deepEqual(
      await evaluate(
        "Array.from(document.querySelectorAll('form input'), e => e.value)",
      ),
      values,
    );
    assert.match(
      String(
        await evaluate(
          "document.querySelector('.preview-results dd').textContent",
        ),
      ),
      /^11 /,
    );
    assert.match(
      String(
        await evaluate(
          "document.querySelector('.preview-price-row dd').textContent",
        ),
      ),
      /^937,500 /,
    );
    await checkGramsToggle();
    await checkLayouts("my");
    if (screenshots)
      console.log(
        `Preview layout screenshots retained locally: ${screenshots}`,
      );
    assert.equal(
      await evaluate("document.body.textContent.includes('SHOP_SELL')"),
      false,
    );
    await selectPurity("16-pae");
    assert.equal(
      await evaluate(
        "document.getElementById('shopSellRateMmkPerKyattha').value",
      ),
      "",
    );
    await enterInput("shopSellRateMmkPerKyattha", "၉000000");
    await expectPrice("1,054,687.5");
    await selectPurity("15-pae");
    assert.equal(
      await evaluate(
        "document.getElementById('shopSellRateMmkPerKyattha').value",
      ),
      "8000000",
    );
    await enterInput("shopSellRateMmkPerKyattha", "၈၅၀၀၀၀၀");
    await expectPrice("996,093.75");
    await selectPurity("16-pae");
    assert.equal(
      await evaluate(
        "document.getElementById('shopSellRateMmkPerKyattha').value",
      ),
      "၉000000",
    );
    await expectPrice("1,054,687.5");
    await selectPurity("15-pae");
    assert.equal(
      await evaluate(
        "document.getElementById('shopSellRateMmkPerKyattha').value",
      ),
      "၈၅၀၀၀၀၀",
    );
    await expectPrice("996,093.75");
    await evaluate("document.querySelector('[role=switch]').click()");
    await waitFor(
      "document.querySelector('[role=switch]').getAttribute('aria-checked') === 'false'",
    );
    await reloadWithKeyboard("my", false);
    // Preview drafts are intentionally unsaved; display and language preferences survive reload.
    await calculateExample(true);
    assert.equal(
      await evaluate("!!document.querySelector('.preview-grams-row')"),
      false,
    );
    await evaluate("document.querySelector('[role=switch]').click()");
    await waitFor("!!document.querySelector('.preview-grams-compact')");
    await enterInput("physicalKyattha", "20");
    await enterInput("physicalPae", "0");
    await enterInput("physicalYway", "0");
    await expectPrice("160,250,000");
    assert.equal(
      await evaluate(
        "document.querySelector('.preview-grams-compact').textContent",
      ),
      "≈ 326.587 g",
    );
    assert.equal(
      await evaluate(
        "document.querySelector('.preview-grams-exact').textContent",
      ),
      "326.5865 g",
    );
    await calculateExample();
    for (const language of ["en", "my"] as const) {
      await evaluate(
        `document.querySelector('.language-selector button[lang="${language}"]').click()`,
      );
      await waitFor(`document.documentElement.lang === '${language}'`);
      await evaluate("document.querySelector('a[href=\"/settings\"]').click()");
      await waitFor("!!document.querySelector('.display-settings-page')");
      await evaluate("document.fonts.ready.then(() => true)");
      await waitFor(
        "document.querySelector('.display-settings-page').closest('ion-content').classList.contains('hydrated')",
      );
      // Ionic's entering content completes its initial focus setup asynchronously.
      await delay(300);
      assert.equal(
        await evaluate(
          "document.querySelector('[role=switch]').getAttribute('aria-checked')",
        ),
        "true",
      );
      await evaluate("document.querySelector('[role=switch]').focus()");
      for (const width of [375, 560, 561, 768, 899, 900, 1280]) {
        contents.enableDeviceEmulation({
          screenPosition: "desktop",
          screenSize: { width, height: 900 },
          viewPosition: { x: 0, y: 0 },
          deviceScaleFactor: 1,
          viewSize: { width, height: 900 },
          scale: 1,
        });
        await settleViewport(width);
        await delay(100);
        assert.deepEqual(
          await evaluate(`(() => {
          const control = document.querySelector('[role=switch]');
          const page = document.querySelector('.display-settings-page');
          const rect = control.getBoundingClientRect();
          return { focused: document.activeElement === control, outlined: getComputedStyle(control).outlineStyle !== 'none',
            noOverflow: page.scrollWidth <= page.clientWidth, usable: rect.width >= 44 && rect.height >= 44,
            contained: rect.left >= 0 && rect.right <= innerWidth, activeTag: document.activeElement.tagName };
        })()`),
          {
            focused: true,
            outlined: true,
            noOverflow: true,
            usable: true,
            contained: true,
            activeTag: "BUTTON",
          },
          `Focused Settings ${language} at ${width}px`,
        );
        if (screenshots && [375, 768, 1280].includes(width))
          await writeFile(
            path.join(screenshots, `${language}-${width}-settings.png`),
            (await contents.capturePage()).toPNG(),
          );
      }
      contents.disableDeviceEmulation();
      await evaluate("document.querySelector('[role=switch]').click()");
      await waitFor(
        "document.querySelector('[role=switch]').getAttribute('aria-checked') === 'false'",
      );
      await evaluate("document.querySelector('a[href=\"/sales\"]').click()");
      await waitFor("!!document.querySelector('#purityGradeId')");
      assert.equal(
        await evaluate(
          "document.querySelector('[role=switch]').getAttribute('aria-checked')",
        ),
        "false",
      );
      await calculateExample();
      assert.equal(
        await evaluate("!!document.querySelector('.preview-grams-row')"),
        false,
      );
      await evaluate("document.querySelector('[role=switch]').click()");
      await waitFor("!!document.querySelector('.preview-grams-row')");
    }
    console.log(
      "Shared Settings/Preview switches, ON default, exact/captured physical grams, both toggle states, halfway-up example and focused bilingual Settings layouts passed.",
    );
    await evaluate("document.querySelector('a[href=\"/inventory\"]').click()");
    await waitFor(
      "location.pathname === '/inventory' && !!document.querySelector('h1')",
    );
    await evaluate("document.querySelector('a[href=\"/sales\"]').click()");
    await waitFor("!!document.querySelector('#shopSellRateMmkPerKyattha')");
    const favicon = (await evaluate(`(async () => {
      const link = document.querySelector('link[rel="icon"]');
      const href = link?.getAttribute('href') ?? '';
      const [svg, ico] = await Promise.all([
        fetch(href),
        fetch('/favicon.ico'),
      ]);
      return {
        hasTitle: document.title.length > 0,
        svgStatus: svg.status,
        svgType: svg.headers.get('content-type') ?? '',
        icoStatus: ico.status,
        icoType: ico.headers.get('content-type') ?? '',
        icoBytes: (await ico.arrayBuffer()).byteLength,
      };
    })()`)) as {
      hasTitle: boolean;
      svgStatus: number;
      svgType: string;
      icoStatus: number;
      icoType: string;
      icoBytes: number;
    };
    assert.equal(favicon.hasTitle, true);
    assert.equal(favicon.svgStatus, 200);
    assert.equal(favicon.svgType.includes("image/svg+xml"), true);
    assert.equal(favicon.icoStatus, 200);
    assert.equal(
      development
        ? favicon.icoType.includes("icon")
        : favicon.icoType === "image/x-icon",
      true,
    );
    assert.equal(favicon.icoBytes > 0, true);
    assert.deepEqual(errors, []);
    console.log(
      `${development ? "Development" : "Offline production"} renderer: /sales reload, route navigation, English/Burmese, Myanmar/mixed digits, independent rates and exact 937,500 / 996,093.75 / 1,054,687.5 MMK with 11 physical / 15 equivalent passed; no application console errors.`,
    );

    assert.deepEqual(
      await evaluate(
        "[typeof require, typeof process, typeof window.electron, typeof window.ipcRenderer]",
      ),
      ["undefined", "undefined", "undefined", "undefined"],
    );
    assert.equal(await evaluate("Notification.requestPermission()"), "denied");
    await evaluate("window.open('https://example.com/', '_blank')");
    await delay(100);
    assert.equal(BrowserWindow.getAllWindows().length, 1);
    const oldUrl = contents.getURL();
    let prevented = false;
    contents.on("will-frame-navigate", (event) => {
      if (event.url === "https://example.com/")
        prevented = event.defaultPrevented;
    });
    await evaluate("location.href = 'https://example.com/'");
    await delay(100);
    assert.equal(prevented, true);
    assert.equal(contents.getURL(), oldUrl);
    assert.equal(
      await evaluate(
        "fetch('https://example.com/').then(() => false, () => true)",
      ),
      true,
    );
    if (!development) {
      assert.equal(
        await evaluate(`(() => {
      const script = document.createElement('script');
      script.textContent = 'window.inlineScriptExecuted = true';
      document.body.append(script);
      return window.inlineScriptExecuted === undefined;
    })()`),
        true,
      );
      assert.equal(
        await evaluate("fetch('/assets/missing.js').then(r => r.status)"),
        404,
      );
      assert.equal(
        await evaluate("fetch('/package.json').then(r => r.status)"),
        404,
      );
      let downloadPrevented = false;
      contents.session.on("will-download", (event) => {
        downloadPrevented = event.defaultPrevented;
      });
      contents.downloadURL(APP_URL + "index.html");
      for (let attempt = 0; attempt < 20 && !downloadPrevented; attempt++)
        await delay(50);
      assert.equal(downloadPrevented, true);
    }
    console.log(
      "Host security: OS sandbox, Node/privileged bridge absence, denied permissions/popups/external navigation/network passed.",
    );
    if (!development)
      console.log(
        "Production security: inline-script CSP, download denial, missing assets and file exposure checks passed.",
      );
    // The smoke launcher waits for process exit, then starts a second process with this profile.
    await evaluate("document.querySelector('[role=switch]').click()");
    await waitFor(
      "document.querySelector('[role=switch]').getAttribute('aria-checked') === 'false'",
    );
    await contents.session.flushStorageData();
    window.destroy();
  } catch (error) {
    exitCode = 1;
    console.error(error);
    console.error("Renderer errors:", errors);
  } finally {
    clearTimeout(timeout);
    // Chromium may still hold profile files until exit; cleanup is best-effort test data only.
    if (!suppliedProfile)
      await rm(profile, { recursive: true, force: true }).catch(
        () => undefined,
      );
    app.exit(exitCode);
  }
}
void runSmoke();
