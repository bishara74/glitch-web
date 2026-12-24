import { expect, test } from "@playwright/test";

test.use({ deviceScaleFactor: 2, launchOptions: { args: ["--font-render-hinting=none"] } });

const languages = [
  {
    locale: "ar",
    phoneButton: "حسابي",
    desktopButton: "سجّل دخول",
    title: "أهلاً من جديد",
    phone: "رقم الموبايل",
    whatsapp: "كود على واتساب",
    close: "سكّر",
    invalid: "دخّل رقم موبايل صحيح، مثلاً 0599123456.",
    guard: "افتح الصفحة بالمتصفح",
  },
  {
    locale: "en",
    phoneButton: "My account",
    desktopButton: "Sign in",
    title: "Welcome back.",
    phone: "Mobile number",
    whatsapp: "WhatsApp code",
    close: "Close",
    invalid: "Enter a valid mobile number, e.g. 0599123456.",
    guard: "Open this page in your browser",
  },
] as const;

for (const language of languages) {
  test(`C5 opens, validates, and closes in ${language.locale}`, async ({
    page,
    isMobile,
  }, testInfo) => {
    await page.setViewportSize(
      isMobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    );
    await page.goto(`/${language.locale}?day=1`);
    const opener = page.getByRole("button", {
      name: isMobile ? language.phoneButton : language.desktopButton,
    });
    await opener.click();
    const dialog = page.getByRole("dialog", { name: language.title });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("button", { name: language.close })).toBeFocused();
    const buttons = await dialog.getByRole("button").allTextContents();
    expect(buttons.indexOf(language.whatsapp)).toBeLessThan(buttons.indexOf("Google"));
    await expect(dialog.getByRole("button", { name: "Facebook" })).toHaveCount(0);
    await page.screenshot({
      path: testInfo.outputPath(`${language.locale}-sign-in.png`),
      animations: "disabled",
    });

    const phone = dialog.getByRole("textbox", { name: language.phone });
    await phone.fill("123");
    await dialog.getByRole("button", { name: language.whatsapp }).click();
    await expect(dialog.getByText(language.invalid)).toBeVisible();
    await expect(phone).toBeFocused();
    await phone.fill("0599123456");
    await expect(dialog.getByText(language.invalid)).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
    expect(new URL(page.url()).searchParams.get("day")).toBe("1");
  });
}

test.describe("Sign-in with the local stand-in", { tag: "@auth-stand-in" }, () => {
  test.skip(process.env.SIGN_IN_STAND_IN !== "1", "Needs the message-free Auth stand-in");
  for (const language of languages) {
    test(`sends, verifies and returns to the same page in ${language.locale}`, async ({
      page,
      isMobile,
    }, testInfo) => {
      await page.clock.install();
      await page.setViewportSize(
        isMobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
      );
      await page.goto(`/${language.locale}?day=2#station`);
      await page
        .getByRole("button", { name: isMobile ? language.phoneButton : language.desktopButton })
        .click();
      const dialog = page.getByRole("dialog", { name: language.title });
      // These are sent to the process in tests/e2e/helpers/otp-stand-in.ts, never to a provider.
      const ending = language.locale === "ar" ? (isMobile ? "01" : "02") : isMobile ? "03" : "04";
      await dialog.getByRole("textbox", { name: language.phone }).fill(`05991234${ending}`);
      await dialog.getByRole("button", { name: language.whatsapp }).click();
      const code = dialog.getByRole("textbox", {
        name: language.locale === "ar" ? "كود التحقّق" : "Verification code",
      });
      await expect(code).toBeVisible();
      await expect(code).toBeFocused();
      await page.screenshot({
        path: testInfo.outputPath(`${language.locale}-verification.png`),
        animations: "disabled",
      });
      await code.fill("000000");
      await dialog
        .getByRole("button", { name: language.locale === "ar" ? "سجّل دخول" : "Sign in" })
        .click();
      await expect(code).toHaveAttribute("aria-invalid", "true");
      await code.fill("١٢٣ ۴۵۶");
      await expect(code).toHaveValue("123456");
      await page.mouse.click(2, 2);
      await expect(dialog).toBeHidden();
      await page
        .getByRole("button", { name: isMobile ? language.phoneButton : language.desktopButton })
        .click();
      await expect(code).toHaveValue("123456");
      const resend = dialog.getByRole("button", { name: /Resend in|ابعث الكود بعد/ });
      await expect(resend).toBeDisabled();
      await page.clock.fastForward(61_000);
      await dialog
        .getByRole("button", {
          name: language.locale === "ar" ? "ابعث الكود مرة ثانية" : "Resend code",
        })
        .click();
      await expect(
        dialog.getByRole("status").filter({ hasText: /We sent another code|بعتنالك كود ثاني/ }),
      ).toBeVisible();
      await expect(code).toHaveValue("");
      if (language.locale === "en" && !isMobile) {
        await page.clock.fastForward(61_000);
        await dialog.getByRole("button", { name: "Resend code" }).click();
        await expect(
          dialog.getByRole("status").filter({ hasText: "We sent a code" }),
        ).toBeVisible();
        await expect(
          dialog.getByRole("status").filter({ hasText: "We sent another code" }),
        ).toBeVisible();
      }
      await code.fill("123 456");
      await dialog
        .getByRole("button", { name: language.locale === "ar" ? "سجّل دخول" : "Sign in" })
        .click();
      await expect(dialog).toBeHidden();
      await expect(page.getByRole("link", { name: language.phoneButton })).toBeFocused();
      await expect(page.getByRole("banner").getByRole("status")).toHaveText(
        language.locale === "ar" ? "تم تسجيل الدخول." : "You’re signed in.",
      );
      const address = new URL(page.url());
      expect(address.pathname + address.search + address.hash).toBe(
        `/${language.locale}?day=2#station`,
      );
      const cookies = (await page.context().cookies()).filter(({ name }) =>
        /-auth-token(\.\d+)?$/.test(name),
      );
      expect(cookies.length).toBeGreaterThan(0);
      expect(cookies.every(({ httpOnly }) => httpOnly)).toBe(true);
      await page.reload();
      await expect(page.getByRole("link", { name: language.phoneButton })).toBeVisible();
    });
  }
  test("a provider throttle uses the provider notice without claiming the local ten-minute limit", async ({
    page,
    isMobile,
  }) => {
    await page.goto("/en");
    await page.getByRole("button", { name: isMobile ? "My account" : "Sign in" }).click();
    const dialog = page.getByRole("dialog", { name: "Welcome back." });
    await dialog.getByRole("textbox", { name: "Mobile number" }).fill("0599123499");
    await dialog.getByRole("button", { name: "WhatsApp code" }).click();
    await expect(dialog.getByRole("alert")).toHaveText(
      "The sign-in service is asking you to wait. Try again shortly.",
    );
  });
  test("Google success returns from the stand-in to the chosen page", async ({
    page,
    isMobile,
  }) => {
    await page.goto("/en?day=4#station");
    await page.route("**/auth/v1/authorize?**", async (route) => {
      const requested = new URL(route.request().url());
      const callback = new URL(requested.searchParams.get("redirect_to") ?? "");
      expect(callback.searchParams.get("next")).toBe("/en?day=4#station");
      callback.searchParams.set("code", "stand-in-google-code");
      await route.fulfill({ status: 302, headers: { location: callback.href } });
    });
    await page.getByRole("button", { name: isMobile ? "My account" : "Sign in" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Google" }).click();
    await expect(page.getByRole("link", { name: "My account" })).toBeVisible();
    const address = new URL(page.url());
    expect(address.pathname + address.search + address.hash).toBe("/en?day=4#station");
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
      test(`offers instructions before any sign-in in ${language.locale}`, async ({
        page,
        isMobile,
      }, testInfo) => {
        await page.setViewportSize(
          isMobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
        );
        await page.goto(`/${language.locale}`);
        await page
          .getByRole("button", { name: isMobile ? language.phoneButton : language.desktopButton })
          .click();
        const dialog = page.getByRole("dialog", { name: language.guard });
        await expect(dialog).toBeVisible();
        await expect(dialog.getByRole("listitem")).toHaveCount(3);
        await expect(dialog.getByRole("button", { name: language.whatsapp })).toHaveCount(0);
        await expect(dialog.getByRole("button", { name: "Google" })).toHaveCount(0);
        if (agent.startsWith("Instagram"))
          await page.screenshot({
            path: testInfo.outputPath(`${language.locale}-browser-guard.png`),
            animations: "disabled",
          });
        await dialog.getByRole("button", { name: language.close }).click();
        await expect(dialog).toBeHidden();
      });
    }
  });
}
