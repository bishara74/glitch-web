import { expect, test, type Page, type TestInfo } from "@playwright/test";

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
  await page.reload();
  await expect(page.getByRole("dialog", { name: "Welcome back." })).toBeHidden();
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
