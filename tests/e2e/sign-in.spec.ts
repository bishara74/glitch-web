import { randomUUID } from "node:crypto";
import {
  expect,
  test,
  type APIRequestContext,
  type BrowserContext,
  type Page,
  type TestInfo,
} from "@playwright/test";
import ar from "../../messages/ar.json";
import en from "../../messages/en.json";
import { addBooking, browserMark } from "./helpers/short-link";

test.use({ deviceScaleFactor: 2, launchOptions: { args: ["--font-render-hinting=none"] } });

const standIn = process.env.SIGN_IN_STAND_IN === "1";
const whatsappEnabled = standIn && process.env.SIGN_IN_STAND_IN_WHATSAPP === "1";

function authStandIn(baseURL: string | undefined) {
  if (!standIn || !baseURL) throw new Error("The local sign-in stand-in is required");
  const url = new URL(baseURL);
  if (url.hostname !== "localhost") throw new Error("The stand-in must be local");
  url.port = String(Number(url.port) + 1000);
  return url;
}

test.beforeEach(async ({ page, request, baseURL }) => {
  if (!standIn) return;
  await request.post(new URL("/_stand-in/reset-limits", authStandIn(baseURL)).href);
  await page.route("https://challenges.cloudflare.com/turnstile/**", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `window.turnstile = {
      render(host, options) {
        const token = "stand-in-captcha-" + crypto.randomUUID();
        queueMicrotask(() => {
          host.dataset.testChallenge = options.action;
          host.dataset.testSize = options.size;
          host.dataset.testLanguage = options.language;
          options.callback(token);
        });
        return token;
      },
      remove() {},
    };`,
    }),
  );
});

const languages = [
  {
    locale: "ar",
    account: "حسابي",
    signIn: "سجّل دخول",
    title: "أهلاً من جديد",
    email: "البريد الإلكتروني",
    emailCode: "كود بالبريد الإلكتروني",
    whatsapp: "كود على واتساب",
    phone: "رقم الموبايل",
    code: "كود من 6 أرقام",
    send: "ابعث الكود",
    resend: "ابعث الكود مرة ثانية",
    close: "سكّر",
    back: "ارجع لخيارات تسجيل الدخول",
    success: "تم تسجيل الدخول.",
    guard: "افتح الصفحة بالمتصفح",
  },
  {
    locale: "en",
    account: "My account",
    signIn: "Sign in",
    title: "Welcome back.",
    email: "Email address",
    emailCode: "Email code",
    whatsapp: "WhatsApp code",
    phone: "Mobile number",
    code: "6-digit code",
    send: "Send code",
    resend: "Resend code",
    close: "Close",
    back: "Back to sign-in options",
    success: "You’re signed in.",
    guard: "Open this page in your browser",
  },
] as const;

type Language = (typeof languages)[number];

async function openSheet(page: Page, mobile: boolean, language: Language) {
  const opener = page.getByRole("button", { name: mobile ? language.account : language.signIn });
  await opener.click();
  return opener;
}

async function openPage(page: Page, mobile: boolean, language: Language) {
  await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 });
  await page.goto(`/${language.locale}/dev/book?day=2#station`);
  return openSheet(page, mobile, language);
}

async function capture(page: Page, info: TestInfo, language: Language, state: string) {
  const flag = whatsappEnabled ? "shown" : "hidden";
  await page.screenshot({
    path: info.outputPath(`${language.locale}-${info.project.name}-${flag}-${state}.png`),
    animations: "disabled",
  });
}

for (const language of languages) {
  test(
    `sign-in methods and email validation in ${language.locale}`,
    { tag: "@auth-stand-in" },
    async ({ page, isMobile }, testInfo) => {
      const opener = await openPage(page, isMobile, language);
      const dialog = page.getByRole("dialog");
      const button = (name: string) => dialog.getByRole("button", { name, exact: true });
      await expect(dialog).toHaveAccessibleName(language.title);
      await expect(button(language.close)).toBeFocused();
      await expect(dialog.getByRole("button")).toHaveText([
        language.close,
        "Google",
        language.emailCode,
        ...(whatsappEnabled ? [language.whatsapp] : []),
      ]);
      await expect(button("Google")).toHaveClass(/bg-amber/);
      if (whatsappEnabled) await expect(button(language.whatsapp)).toHaveClass(/underline/);
      await capture(page, testInfo, language, "methods");

      await button(language.emailCode).click();
      const email = dialog.getByRole("textbox", { name: language.email });
      await expect(email).toBeFocused();
      await capture(page, testInfo, language, "email-entry");
      if (standIn) {
        await expect(dialog.locator('[data-test-challenge="account-otp"]')).toHaveCount(1);
        await email.fill("invalid");
        await button(language.send).click();
        await expect(email).toHaveAttribute("aria-invalid", "true");
        await expect(email).toBeFocused();
      }
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await expect(opener).toBeFocused();
      await opener.click();
      await expect(email).not.toHaveAttribute("aria-invalid", "true");
      await button(language.close).click();
    },
  );
}

test.describe("Sign-in with the local stand-in", { tag: "@auth-stand-in" }, () => {
  test.skip(!standIn, "Needs the message-free Auth stand-in");
  test.use({ userAgent: "Mozilla/5.0 Instagram 350.0" });

  for (const language of languages) {
    for (const method of ["email", "whatsapp"] as const) {
      test(`${method} code works inside an app in ${language.locale}`, async ({
        page,
        isMobile,
      }, info) => {
        const phone = method === "whatsapp";
        test.skip(phone && !whatsappEnabled, "WhatsApp feature is disabled");
        if (phone && language.locale === "en" && !isMobile) await page.clock.install();
        await openPage(page, isMobile, language);
        const dialog = page.getByRole("dialog");
        const button = (name: string) => dialog.getByRole("button", { name, exact: true });
        await button(phone ? language.whatsapp : language.emailCode).click();
        const field = dialog.getByRole("textbox", {
          name: phone ? language.phone : language.email,
        });
        await expect(field).toBeFocused();
        if (phone) await capture(page, info, language, "whatsapp-entry");
        const suffix = language.locale === "ar" ? (isMobile ? "01" : "02") : isMobile ? "03" : "04";
        const recipient = phone ? `05991234${suffix}` : `player${suffix}@example.test`;
        await field.fill(recipient);
        await expect(dialog.locator('[data-test-challenge="account-otp"]')).toHaveCount(1);
        await button(language.send).click();
        const code = dialog.getByRole("textbox", { name: language.code });
        await expect(code).toBeFocused();
        await capture(page, info, language, `${method}-code`);

        await code.fill("000000");
        await button(language.signIn).click();
        await expect(code).toHaveAttribute("aria-invalid", "true");
        await code.fill("١٢٣ ۴۵۶");
        await expect(code).toHaveValue("123456");
        await page.keyboard.press("Escape");
        await expect(dialog).toBeHidden();
        await openSheet(page, isMobile, language);
        await expect(code).toHaveValue("123456");

        if (phone && language.locale === "en" && !isMobile) {
          await expect(dialog.getByRole("button", { name: /Resend in/ })).toBeDisabled();
          await page.clock.fastForward(61_000);
          await expect(dialog.getByRole("button", { name: /Resend in/ })).toBeDisabled();
          await page.clock.fastForward(140_000);
          await expect(dialog.locator('[data-test-challenge="account-otp"]')).toHaveCount(1);
          await button(language.resend).click();
          await expect(code).toHaveValue("");
          await code.fill("123456");
        }
        await button(language.signIn).click();
        await expect(page.getByRole("link", { name: language.account })).toBeFocused();
        await expect(dialog).toBeHidden();
        await expect(page.getByRole("banner").getByRole("status")).toHaveText(language.success);
        await expect(page).toHaveURL(new RegExp(`/${language.locale}/dev/book\\?day=2#station$`));

        const cookies = (await page.context().cookies()).filter(({ name }) =>
          /-auth-token(\.\d+)?$/.test(name),
        );
        expect(cookies.length).toBeGreaterThan(0);
        expect(cookies.every(({ httpOnly }) => httpOnly)).toBe(true);
        await page.reload();
        await expect(page.getByRole("link", { name: language.account })).toBeVisible();
      });
    }
  }
});

test.describe("Google with the local stand-in", { tag: "@auth-stand-in" }, () => {
  test.skip(!standIn, "Needs the message-free Auth stand-in");
  test("Google success returns from the stand-in to the chosen page", async ({
    page,
    isMobile,
  }) => {
    await page.goto("/en?day=4#station");
    await page.route("**/auth/v1/authorize?**", async (route) => {
      const requested = new URL(route.request().url());
      const callback = new URL(requested.searchParams.get("redirect_to") ?? "");
      expect(callback.searchParams.get("next")).toBe("/en?day=4#station");
      callback.searchParams.set("code", "stand-in-google:google-only@example.test");
      await route.fulfill({ status: 302, headers: { location: callback.href } });
    });
    await page.getByRole("button", { name: isMobile ? "My account" : "Sign in" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Google" }).click();
    await expect(page.getByRole("link", { name: "My account" })).toBeVisible();
    const address = new URL(page.url());
    expect(address.pathname + address.search + address.hash).toBe("/en?day=4#station");
  });
});

test.describe("Confirmed customer identity", { tag: "@auth-stand-in" }, () => {
  test.skip(!standIn, "Needs the message-free Auth stand-in");
  const language = languages[1];

  async function google(page: Page, mobile: boolean, email: string) {
    await page.route(
      "**/auth/v1/authorize?**",
      async (route) => {
        const request = new URL(route.request().url());
        const callback = new URL(request.searchParams.get("redirect_to") ?? "");
        callback.searchParams.set("code", "stand-in-google:" + email);
        await route.fulfill({ status: 302, headers: { location: callback.href } });
      },
      { times: 1 },
    );
    await openSheet(page, mobile, language);
    await page.getByRole("dialog").getByRole("button", { name: "Google" }).click();
    await expect(page.getByRole("link", { name: "My account" })).toBeVisible();
  }

  async function emailCode(page: Page, mobile: boolean, email: string) {
    await openSheet(page, mobile, language);
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Email code" }).click();
    await dialog.getByRole("textbox", { name: "Email address" }).fill(email);
    await expect(dialog.locator('[data-test-challenge="account-otp"]')).toHaveCount(1);
    await dialog.getByRole("button", { name: "Send code" }).click();
    const code = dialog.getByRole("textbox", { name: "6-digit code" });
    await code.fill("123456");
    await dialog.getByRole("button", { name: "Sign in", exact: true }).click();
  }

  for (const first of ["Google", "email"] as const) {
    test(`links the same confirmed address with ${first} first and retires an unconfirmed password`, async ({
      page,
      request,
      baseURL,
      isMobile,
    }) => {
      const fake = authStandIn(baseURL);
      const email = `linked-${first.toLowerCase()}-${isMobile ? "phone" : "desktop"}@example.test`;
      const password = "stand-in-unconfirmed-password";
      const unconfirmed = await request.post(new URL("/auth/v1/signup", fake).href, {
        data: { email, password },
      });
      expect(unconfirmed.ok()).toBe(true);
      expect(await unconfirmed.json()).not.toHaveProperty("email_confirmed_at");

      await page.goto("/en");
      if (first === "Google") await google(page, isMobile, email);
      else await emailCode(page, isMobile, email);
      await expect(page.getByRole("link", { name: "My account" })).toBeVisible();

      const before = await request.get(
        new URL("/_stand-in/identity?email=" + encodeURIComponent(email), fake).href,
      );
      const profile = await before.json();
      expect(profile).toEqual({ id: expect.any(String), phone: null, phoneVerifiedAt: null });
      const passwordLogin = await request.post(
        new URL("/auth/v1/token?grant_type=password", fake).href,
        { data: { email, password } },
      );
      expect(passwordLogin.status()).toBe(400);

      await page.context().clearCookies();
      await page.goto("/en");
      if (first === "Google") await emailCode(page, isMobile, email);
      else await google(page, isMobile, email);
      await expect(page.getByRole("link", { name: "My account" })).toBeVisible();
      const after = await request.get(
        new URL("/_stand-in/identity?email=" + encodeURIComponent(email), fake).href,
      );
      expect(await after.json()).toEqual(profile);
      const cookies = (await page.context().cookies()).filter(({ name }) =>
        /-auth-token(?:[.]\d+)?$/.test(name),
      );
      const cookie = cookies
        .map(({ value }) => value)
        .join("")
        .replace(/^base64-/, "");
      const result = JSON.parse(Buffer.from(cookie, "base64url").toString());
      expect(result.user.id).toBe(profile.id);
    });
  }

  test("leaves focus where the customer moved during verification", async ({ page, isMobile }) => {
    await page.goto("/en");
    await emailCode(page, isMobile, `slow-focus-${isMobile ? "phone" : "desktop"}@example.test`);
    await page.keyboard.press("Escape");
    const next = page.getByRole("link", { name: /GLITCH/ }).first();
    await next.focus();
    await expect(page.getByRole("link", { name: "My account" })).toBeVisible();
    await expect(next).toBeFocused();
  });
});

test.describe("Sign-in follow-up", { tag: "@auth-stand-in" }, () => {
  test.skip(!standIn, "Needs the message-free Auth stand-in");

  async function emailForm(page: Page, isMobile: boolean, language: Language, recipient: string) {
    await page.goto("/" + language.locale + "/dev/book");
    await page.getByRole("button", { name: isMobile ? language.account : language.signIn }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: language.emailCode }).click();
    await dialog.getByRole("textbox", { name: language.email }).fill(recipient);
    return dialog;
  }

  test("keeps the server CAPTCHA refusal visible when the next token arrives", async ({
    page,
    isMobile,
  }) => {
    await page.route("https://challenges.cloudflare.com/turnstile/**", (route) =>
      route.fulfill({
        contentType: "application/javascript",
        body: `
        let widgets = 0;
        window.turnstile = { render(host, options) {
          const count = ++widgets;
          queueMicrotask(() => {
            host.dataset.testChallenge = String(count);
            options.callback(count === 1 ? "refused-locally" : "stand-in-captcha-" + crypto.randomUUID());
          });
          return String(count);
        }, remove() {} };
      `,
      }),
    );
    const dialog = await emailForm(page, isMobile, languages[1], "captcha-refusal@example.test");
    await expect(dialog.locator("[data-test-challenge='1']")).toBeAttached();
    await dialog.getByRole("button", { name: "Send code" }).click();
    await expect(dialog.locator("[data-test-challenge='2']")).toBeAttached();
    await expect(dialog.getByRole("alert")).toHaveText(
      "Complete the security check, then send the code.",
    );
    await dialog.getByRole("textbox", { name: "Email address" }).fill("captcha-retry@example.test");
    await expect(dialog.getByRole("alert")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Send code" }).click();
    await expect(dialog.getByRole("textbox", { name: "6-digit code" })).toBeVisible();
  });

  test("retries a failed Turnstile script on the next Send", async ({ page, isMobile }) => {
    let requests = 0;
    const { promise: failFirst, resolve: fail } = Promise.withResolvers<void>();
    await page.route("https://challenges.cloudflare.com/turnstile/**", async (route) => {
      if (++requests === 1) {
        await failFirst;
        return route.abort("failed");
      }
      return route.fulfill({
        contentType: "application/javascript",
        body: 'window.turnstile = { render(host, options) { queueMicrotask(() => options.callback("stand-in-captcha-" + crypto.randomUUID())); return "stub"; }, remove() {} };',
      });
    });
    const dialog = await emailForm(page, isMobile, languages[1], "script-retry@example.test");
    const send = dialog.getByRole("button", { name: "Send code" });
    try {
      await send.click();
      await expect(send).toHaveAttribute("aria-busy", "true");
    } finally {
      fail();
    }
    await expect(dialog.getByRole("alert")).toHaveText(
      "The security check didn’t finish. Try again or reload the page.",
    );
    expect(requests).toBe(1);
    await send.click();
    await expect(dialog.getByRole("textbox", { name: "6-digit code" })).toBeVisible();
    expect(requests).toBe(2);
  });

  for (const method of ["email", "whatsapp"] as const) {
    const phone = method === "whatsapp";
    const address = phone ? "0599123464" : "retention@example.test";
    const alias = phone ? "+970 599 123 464" : "RETENTION@example.test";
    const other = phone ? "0599123465" : "other-recipient@example.test";
    const methodName = phone ? "WhatsApp code" : "Email code";
    const field = phone ? "Mobile number" : "Email address";

    async function openMethod(page: Page, isMobile: boolean) {
      await page.clock.install();
      await page.goto("/en/dev/book");
      await openSheet(page, isMobile, languages[1]);
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("button", { name: methodName }).click();
      return dialog;
    }

    test(
      "clears " + method + " details on close, idle and visibility deadlines",
      async ({ page, isMobile }) => {
        test.skip(phone && !whatsappEnabled, "WhatsApp is disabled");
        const dialog = await openMethod(page, isMobile);
        const input = dialog.getByRole("textbox", { name: field });
        await input.fill(address);
        await page.keyboard.press("Escape");
        await expect(dialog).toBeHidden();
        await openSheet(page, isMobile, languages[1]);
        await expect(input).toHaveValue("");

        await input.fill(address);
        await page.clock.fastForward(590_000);
        await expect(input).toHaveValue(address);
        await input.fill(other);
        await page.clock.fastForward(590_000);
        await expect(input).toHaveValue(other);
        await page.clock.fastForward(11_000);
        await expect(input).toHaveValue("");

        await input.fill(address);
        await expect(dialog.locator("[data-test-challenge]")).toBeAttached();
        await dialog.getByRole("button", { name: "Send code" }).click();
        const code = dialog.getByRole("textbox", { name: "6-digit code" });
        await code.fill("123");
        await page.keyboard.press("Escape");
        await expect(dialog).toBeHidden();
        await page.clock.fastForward(590_000);
        const hiddenCode = page.locator('dialog input[autocomplete="one-time-code"]');
        await expect(hiddenCode).toHaveValue("123");
        await page.clock.setSystemTime((await page.evaluate(() => Date.now())) + 12_000);
        await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
        await expect(hiddenCode).toHaveCount(0);
        await openSheet(page, isMobile, languages[1]);
        await expect(input).toHaveValue("");
        await expect(code).toHaveCount(0);
      },
    );

    test(
      "keeps each " + method + " recipient’s resend cooldown when editing",
      async ({ page, isMobile }) => {
        test.skip(phone && !whatsappEnabled, "WhatsApp is disabled");
        const dialog = await openMethod(page, isMobile);
        const input = dialog.getByRole("textbox", { name: field });
        const send = dialog.getByRole("button", { name: "Send code" });
        const change = dialog.getByRole("button", {
          name: phone ? "Change number" : "Change email",
        });
        const waiting = dialog.getByRole("button", { name: /Resend in/ });
        await input.fill(address);
        await expect(dialog.locator("[data-test-challenge]")).toBeAttached();
        await send.click();
        await change.click();
        await input.fill(alias);
        await expect(waiting).toBeDisabled();
        await input.press("Enter");
        await expect(input).toBeVisible();
        await input.fill(other);
        await expect(send).toBeEnabled();
        await send.click();
        await change.click();
        await input.fill(address);
        await expect(waiting).toBeDisabled();
        await page.clock.fastForward(phone ? 201_000 : 61_000);
        await expect(send).toBeEnabled();
      },
    );
  }

  test("keeps email and WhatsApp at 60 and 200 seconds across the methods screen", async ({
    page,
    isMobile,
  }) => {
    await page.clock.install();
    const language = languages[1];
    const dialog = await emailForm(page, isMobile, language, "resend-follow-up@example.test");
    const button = (name: string) => dialog.getByRole("button", { name, exact: true });
    await expect(dialog.locator("[data-test-challenge]")).toBeAttached();
    await button(language.send).click();
    const code = dialog.getByRole("textbox", { name: language.code });
    await code.fill("123");
    await expect(button("Resend in 60s")).toBeDisabled();
    await button(language.back).click();
    if (whatsappEnabled) {
      await button(language.whatsapp).click();
      await dialog.getByRole("textbox", { name: language.phone }).fill("0599123473");
      await expect(dialog.locator("[data-test-challenge]")).toBeAttached();
      await button(language.send).click();
      await expect(button("Resend in 200s")).toBeDisabled();
      await button(language.back).click();
    }
    await page.clock.fastForward(61_000);
    await button(language.emailCode).click();
    await expect(code).toHaveValue("123");
    await expect(button(language.resend)).toBeEnabled();
    if (whatsappEnabled) {
      await button(language.back).click();
      await button(language.whatsapp).click();
      await expect(code).toBeVisible();
      await expect(dialog.getByRole("button", { name: /Resend in/ })).toBeDisabled();
    }
  });

  for (const outcome of ["ready", "error", "timeout", "reopen"] as const) {
    test(
      "settles a send started before CAPTCHA loads (" + outcome + ")",
      async ({ page, isMobile }) => {
        await page.clock.install();
        const { promise: delayed, resolve: release } = Promise.withResolvers<void>();
        await page.route("https://challenges.cloudflare.com/turnstile/**", async (route) => {
          await delayed;
          if (outcome === "error") return route.abort("failed");
          return route.fulfill({
            contentType: "application/javascript",
            body: 'window.turnstile = { render(host, options) { queueMicrotask(() => options.callback("stand-in-captcha-" + crypto.randomUUID())); return "stub"; }, remove() {} };',
          });
        });

        const language = languages[1];
        const dialog = await emailForm(page, isMobile, language, "captcha-follow-up@example.test");
        const send = dialog.getByRole("button", { name: language.send });
        const error = dialog.getByRole("alert");
        try {
          await send.click();
          await expect(send).toHaveAttribute("aria-busy", "true");
          await expect(dialog.getByText("Sending code…")).toBeVisible();
          await expect(error).toHaveCount(0);
          if (outcome === "reopen") {
            await page.keyboard.press("Escape");
            await expect(dialog).toBeHidden();
            await openSheet(page, isMobile, language);
            const input = dialog.getByRole("textbox", { name: language.email });
            await expect(input).toHaveValue("");
            await input.fill("captcha-reopen@example.test");
            await expect(send).toBeEnabled();
            await send.click();
          }
          if (outcome === "timeout") {
            await page.clock.fastForward(31_000);
            await expect(error).toHaveText(
              "The security check didn’t finish. Try again or reload the page.",
            );
          }
        } finally {
          release();
        }
        if (outcome === "ready" || outcome === "reopen") {
          await expect(dialog.getByRole("textbox", { name: language.code })).toBeVisible();
          await expect(error).toHaveCount(0);
        } else if (outcome === "error") {
          await expect(error).toHaveText(
            "The security check didn’t finish. Try again or reload the page.",
          );
          await expect(send).toBeEnabled();
        } else {
          await expect(error).toHaveCount(0);
          await expect(send).toBeEnabled();
          await expect(dialog.getByRole("textbox", { name: language.code })).toHaveCount(0);
        }
      },
    );
  }

  for (const language of languages) {
    test(
      "localizes the compact CAPTCHA and provider throttle in " + language.locale,
      async ({ page }) => {
        await page.setViewportSize({ width: 320, height: 844 });
        const dialog = await emailForm(
          page,
          true,
          language,
          "provider-limited-follow-up@example.test",
        );
        const captcha = dialog.locator("[data-test-challenge]");
        await expect(captcha).toHaveAttribute("data-test-size", "compact");
        await expect(captcha).toHaveAttribute("data-test-language", language.locale);
        await dialog.getByRole("button", { name: language.send }).click();
        await dialog.getByRole("textbox", { name: language.code }).fill("123456");
        await dialog.getByRole("button", { name: language.signIn, exact: true }).click();
        await expect(dialog.getByRole("alert")).toHaveText(
          language.locale === "ar"
            ? "جرّبت أكثر من اللازم. جرّب بعد شوي."
            : "Too many attempts. Try again shortly.",
        );
      },
    );
  }
});

test.describe("A booking's short link", { tag: "@auth-stand-in" }, () => {
  test.skip(!standIn, "Needs the message-free Auth stand-in");
  const language = languages[1];
  const signedOut = "Sign in to see your booking.";
  const waiting = "We got your request.";

  /** Every title the page shows on its way, also one that is there for a moment. */
  const watchTitles = (page: Page) =>
    page.addInitScript(() => {
      const seen = ((window as { titles?: string[] }).titles = [] as string[]);
      new MutationObserver(() => {
        const title = document.querySelector("h1")?.textContent;
        if (title && seen.at(-1) !== title) seen.push(title);
      }).observe(document, { subtree: true, childList: true });
    });
  const titlesSeen = (page: Page) =>
    page.evaluate(() => (window as { titles?: string[] }).titles ?? []);

  test("opens for its owner and ends on the id; another browser learns nothing", async ({
    page,
    browser,
    request,
    baseURL,
  }) => {
    await page.context().addCookies([{ name: "NEXT_LOCALE", value: "en", url: baseURL ?? "" }]);
    // Any details page gives the browser its secret. Without a choice it then sends the browser on
    // to the map, after it has loaded: left to happen, that would overtake the next goto.
    await page.goto("/en/book/signup");
    await page.waitForURL(/\/en\/book\/?(\?|$)/);
    const mine = await browserMark(page.context());
    const booking = await addBooking(request, authStandIn(baseURL), { browser: mine, email: null });

    await watchTitles(page);
    await page.goto(`/b/${booking.code.toLowerCase()}`);
    await expect(page).toHaveURL(`${baseURL}/en/book/done/${booking.id}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(waiting);
    expect(await titlesSeen(page)).toEqual([waiting]);

    const other = await browser.newContext({ baseURL });
    try {
      const stranger = await other.newPage();
      const unknown = booking.code === "ZZZZZZ" ? "YYYYYY" : "ZZZZZZ";
      const screens = [];
      for (const code of [booking.code, unknown]) {
        await stranger.goto(`/b/${code}`);
        // A browser that never chose a language gets Arabic.
        await expect(stranger.getByRole("heading", { level: 1 })).toHaveText("سجّل دخول لتشوف حجزك");
        expect(new URL(stranger.url()).pathname).toBe(`/ar/book/done/${code}`);
        screens.push(await stranger.getByRole("main").innerText());
        await other.clearCookies();
      }
      expect(screens[0]).toBe(screens[1]);
    } finally {
      await other.close();
    }
  });

  for (const [locale, messages] of [
    ["ar", ar],
    ["en", en],
  ] as const) {
    test(`a guest removes the bookings from this browser, ${locale}`, async ({
      page,
      request,
      baseURL,
    }) => {
      const t = messages.myBookings;
      const signedOutTitle = messages.requestPage.signedOutTitle;
      await page.context().addCookies([{ name: "NEXT_LOCALE", value: locale, url: baseURL ?? "" }]);
      await page.goto(`/${locale}/book/signup`);
      await page.waitForURL(new RegExp(`/${locale}/book/?(\\?|$)`));
      const mine = await browserMark(page.context());
      const booking = await addBooking(request, authStandIn(baseURL), {
        browser: mine,
        email: null,
      });
      const address = `${baseURL}/${locale}/book/done/${booking.id}`;
      await page.goto(address);
      await page.evaluate(() => {
        window.sessionStorage.setItem("glitch.details-draft", "{}");
        window.sessionStorage.setItem("glitch.unanswered-booking", "{}");
      });
      // Inside the app, so that Back has a page that Next.js kept.
      await page.getByRole("link", { name: messages.requestPage.myBookings }).click();
      await expect(page.locator("main li[data-state]")).toHaveCount(1);
      await page.getByRole("button", { name: t.remove }).click();
      // As long as it takes to read it: see `settleMs`.
      await page.waitForTimeout(800);
      await page.getByRole("dialog").getByRole("button", { name: t.removeConfirm }).click();

      await expect(page.locator("main p:focus")).toHaveText(t.removed);
      await expect(page.getByText(t.signedOutTitle)).toBeVisible();
      await expect(page.locator("main li[data-state]")).toHaveCount(0);
      const cookies = await page.context().cookies();
      expect(cookies.map(({ name }) => name)).not.toContain("glitch-browser");
      const storage = await page.evaluate(() => [
        window.sessionStorage.getItem("glitch.details-draft"),
        window.sessionStorage.getItem("glitch.unanswered-booking"),
      ]);
      expect(storage).toEqual([null, null]);

      await page.goBack();
      await expect(page).toHaveURL(address);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(signedOutTitle);
      await page.goto(address);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(signedOutTitle);
      await expect(page.getByRole("main")).not.toContainText(booking.code);
    });
  }

  /** A guest's details screen for a real choice: tomorrow evening. */
  const details = () => {
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(
      Date.now() + 24 * 3_600_000,
    );
    return `/en/book/signup?d=pc&t=vip&s=20&day=${day}&at=20:00&len=60`;
  };

  /** Makes this browser a guest with a booking, and removes it from another tab. */
  async function booked(page: Page, request: APIRequestContext, baseURL: string) {
    await page.goto("/en/book/signup");
    await page.waitForURL(/\/en\/book\/?(\?|$)/);
    const browser = await browserMark(page.context());
    return addBooking(request, authStandIn(baseURL), { browser, email: null });
  }

  async function remove(page: Page) {
    const t = en.myBookings;
    await page.goto("/en/account/bookings");
    await page.getByRole("button", { name: t.remove }).click();
    // As long as it takes to read it: see `settleMs`.
    await page.waitForTimeout(800);
    await page.getByRole("dialog").getByRole("button", { name: t.removeConfirm }).click();
    await expect(page.locator("main p:focus")).toHaveText(t.removed);
  }

  const secretOf = async (context: BrowserContext) =>
    (await context.cookies()).find(({ name }) => name === "glitch-browser")?.value;

  for (const action of ["openDetails", "bookWithDetails"] as const) {
    test(`an answer of ${action} after the removal brings nothing back`, async ({
      page,
      context,
      request,
      baseURL,
    }) => {
      await booked(page, request, baseURL ?? "");
      const before = await secretOf(context);
      const late = await context.newPage();
      // This tab is not told of the removal, as one whose answer is already on its way.
      await late.addInitScript(() => {
        const add = window.addEventListener.bind(window);
        window.addEventListener = (...given: Parameters<typeof add>) => {
          if (given[0] !== "storage") add(...given);
        };
      });
      let release = () => {};
      const removed = new Promise<void>((resolve) => (release = resolve));
      let held: string | undefined;
      let isWanted = action === "openDetails";
      await late.route("**/en/book/signup?**", async (route) => {
        if (route.request().method() !== "POST" || !isWanted) return route.continue();
        isWanted = false;
        const response = await route.fetch();
        held = response.headers()["set-cookie"] ?? "";
        await removed;
        await route.fulfill({ response });
      });
      const t = en.details.signup;
      const opened = late.waitForResponse((each) => each.request().method() === "POST");
      await late.goto(details());
      if (action === "bookWithDetails") {
        await opened;
        await late.getByLabel(t.name).fill("Rami Khoury");
        await late.getByLabel(t.phone).fill("0599123456");
        await late.getByLabel(t.username).fill("rami_k");
        await late.getByLabel(t.password).fill("secret-pc");
        isWanted = true;
        await late.getByRole("button", { name: t.confirm }).click();
      }
      await expect.poll(() => held).toBeDefined();
      await remove(page);
      const arrived = late.waitForResponse((each) => each.request().method() === "POST");
      release();
      await (await arrived).finished();

      expect(before).toBeDefined();
      expect(await secretOf(context)).toBeUndefined();
      expect(held).not.toContain("glitch-browser");
    });
  }

  test("a removal reaches the other tabs", async ({ page, context, request, baseURL }) => {
    const booking = await booked(page, request, baseURL ?? "");
    const form = await context.newPage();
    await form.goto(details());
    const name = form.getByLabel(en.details.signup.name);
    await name.fill("Rami Khoury");
    await form.evaluate(() => window.sessionStorage.setItem("glitch.unanswered-booking", "{}"));
    const status = await context.newPage();
    await status.goto(`/en/book/done/${booking.id}`);
    await expect(status.getByRole("main")).toContainText(booking.code);

    await remove(page);

    await expect(status.getByRole("heading", { level: 1 })).toHaveText(
      en.requestPage.signedOutTitle,
    );
    await expect(name).toHaveValue("");
    const kept = await form.evaluate(() => [
      window.sessionStorage.getItem("glitch.details-draft"),
      window.sessionStorage.getItem("glitch.unanswered-booking"),
    ]);
    expect(kept).toEqual([null, null]);
  });

  for (const way of ["Google", "Email code"] as const) {
    test(`signing in with ${way} from the signed-out screen comes back to the booking`, async ({
      page,
      request,
      baseURL,
      isMobile,
    }) => {
      const email = `short-${way === "Google" ? "g" : "e"}-${randomUUID()}@example.test`;
      const booking = await addBooking(request, authStandIn(baseURL), { browser: null, email });
      const address = `/en/book/done/${booking.code}`;
      await page.route("**/auth/v1/authorize?**", async (route) => {
        const asked = new URL(route.request().url());
        const callback = new URL(asked.searchParams.get("redirect_to") ?? "");
        expect(callback.searchParams.get("next")).toBe(address);
        callback.searchParams.set("code", "stand-in-google:" + email);
        await route.fulfill({ status: 302, headers: { location: callback.href } });
      });
      await page.goto(address);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(signedOut);
      await openSheet(page, isMobile, language);
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("button", { name: way }).click();
      if (way === "Email code") {
        await dialog.getByRole("textbox", { name: "Email address" }).fill(email);
        await expect(dialog.locator('[data-test-challenge="account-otp"]')).toHaveCount(1);
        await dialog.getByRole("button", { name: "Send code" }).click();
        await dialog.getByRole("textbox", { name: "6-digit code" }).fill("123456");
        await dialog.getByRole("button", { name: "Sign in", exact: true }).click();
      }
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(waiting);
      await expect(page).toHaveURL(`${baseURL}/en/book/done/${booking.id}`);
    });
  }
});

test("Google sends the browser back to the exact page and explains a cancelled sign-in", async ({
  page,
  isMobile,
}) => {
  await page.goto("/en?day=1&name=%D8%B1#seat");
  await page.route("**/auth/v1/authorize?**", async (route) => {
    const url = new URL(route.request().url());
    expect(url.searchParams.get("provider")).toBe("google");
    expect(url.searchParams.get("code_challenge_method")).toBe("s256");
    const redirectTo = new URL(url.searchParams.get("redirect_to") ?? "");
    expect(redirectTo.searchParams.get("next")).toBe("/en?day=1&name=%D8%B1#seat");
    redirectTo.searchParams.set("error", "access_denied");
    await route.fulfill({ status: 302, headers: { location: redirectTo.href } });
  });
  await page.getByRole("button", { name: isMobile ? "My account" : "Sign in" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Google" }).click();
  await expect(page.getByRole("dialog", { name: "Welcome back." }).getByRole("alert")).toHaveText(
    "Sign-in didn't work. Try again.",
  );
  const back = new URL(page.url());
  expect(back.pathname + back.hash).toBe("/en#seat");
  expect(back.searchParams.get("day")).toBe("1");
  expect(back.searchParams.get("name")).toBe("ر");
  expect(back.searchParams.has("sign_in")).toBe(false);
  const dialog = page.getByRole("dialog", { name: "Welcome back." });
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(
    page.getByRole("button", { name: isMobile ? "My account" : "Sign in" }),
  ).toBeFocused();
  await page.reload();
  await expect(dialog).toBeHidden();
});

test("a cancelled staff sign-in shows the staff error and consumes the marker", async ({
  page,
}) => {
  await page.goto("/en/admin/stations?sign_in=failed&source=staff#form");
  await expect(page.getByText("Couldn't start sign-in. Try again.")).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Welcome back." })).toBeHidden();
  await expect(page).toHaveURL(/\/en\/admin\/stations\?source=staff#form$/);
  await page.reload();
  await expect(page.getByText("Couldn't start sign-in. Try again.")).toBeHidden();
});

for (const agent of ["Instagram 350.0", "[FBAN/FBIOS;FBAV/480.0]", "WhatsApp/2.24.18"]) {
  test.describe(`browser guard for ${agent}`, () => {
    test.use({ userAgent: `Mozilla/5.0 ${agent}` });
    test("staff see instructions before Google can start", async ({ page }) => {
      await page.goto("/en/admin/stations");
      await expect(
        page.getByRole("main").getByRole("heading", { name: "Open this page in your browser" }),
      ).toBeVisible();
      await expect(page.getByRole("main").getByRole("listitem")).toHaveCount(3);
      await expect(page.getByRole("main").getByRole("button", { name: /Google/ })).toHaveCount(0);
    });

    for (const language of languages) {
      test(
        `Google alone shows browser instructions in ${language.locale}`,
        { tag: "@auth-stand-in" },
        async ({ page, isMobile }, info) => {
          const authorizations: string[] = [];
          await page.route("**/auth/v1/authorize?**", async (route) => {
            authorizations.push(route.request().url());
            await route.abort();
          });
          await openPage(page, isMobile, language);
          const dialog = page.getByRole("dialog");
          const button = (name: string) => dialog.getByRole("button", { name, exact: true });
          await expect(dialog).toHaveAccessibleName(language.title);
          await expect(button(language.emailCode)).toBeVisible();
          await expect(button(language.whatsapp)).toHaveCount(whatsappEnabled ? 1 : 0);
          await button("Google").click();
          await expect(dialog).toHaveAccessibleName(language.guard);
          await expect(dialog.getByRole("listitem")).toHaveCount(3);
          if (agent.startsWith("Instagram")) await capture(page, info, language, "google-browser");
          await button(language.back).click();
          await expect(dialog).toHaveAccessibleName(language.title);
          await expect(button("Google")).toBeFocused();
          expect(authorizations).toEqual([]);
        },
      );
    }
  });
}
