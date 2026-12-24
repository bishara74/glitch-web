import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { lostText, doubleText } from "./helpers/text";

const languages = [
  {
    locale: "ar",
    dir: "rtl",
    other: { locale: "en", dir: "ltr", name: "EN, English" },
    home: {
      title: "اختار محطتك",
      intro: "اختار النوع، المنطقة بتضوي، وبعدين دوس على المحطات اللي بدك ياها.",
      introWide:
        "اختار النوع والمنطقة بتضوي على الخريطة. دوس على المحطات الفاضية اللي بدك ياها، إلك لحالك أو للشلة كلها.",
    },
    missing: { title: "هاي الصفحة مش موجودة", back: "ارجع للصفحة الرئيسية" },
  },
  {
    locale: "en",
    dir: "ltr",
    other: { locale: "ar", dir: "rtl", name: "العربية" },
    home: {
      title: "Pick your station.",
      intro: "Choose a type, its zone lights up, then tap the stations you want.",
      introWide:
        "Choose a type and its zone lights up on the map. Click the free stations you want, one for you or one for the whole crew.",
    },
    missing: { title: "This page doesn't exist.", back: "Go to the home page" },
  },
];

async function expectLanguage(page: Page, locale: string, dir: string): Promise<void> {
  await expect(page.locator("html")).toHaveAttribute("lang", locale);
  await expect(page.locator("html")).toHaveAttribute("dir", dir);
}

async function savedLanguage(page: Page): Promise<string | undefined> {
  return (await page.context().cookies()).find(({ name }) => name === "NEXT_LOCALE")?.value;
}

for (const { locale, dir, other, home, missing } of languages) {
  test.describe(`in ${locale}`, () => {
    test("the home page says what it should", async ({ page }) => {
      expect((await page.goto(`/${locale}`))?.status()).toBe(200);
      await expectLanguage(page, locale, dir);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(home.title);
      // While the page streams, the loading screen's copy of the line is still in the document.
      const intro = (page.viewportSize()?.width ?? 0) >= 1024 ? home.introWide : home.intro;
      await expect(page.getByText(intro).filter({ visible: true })).toBeVisible();
      await expect(page).toHaveTitle(/GLITCH/);
      const bars = page.locator('meta[name="theme-color"]');
      await expect(bars).toHaveAttribute("content", "#0E1416");
      expect(await savedLanguage(page)).toBeUndefined();
    });

    test("the switch keeps the page and its query, and is remembered", async ({ page }) => {
      const rest = "/dev-switch/deep?seats=20,21&day=2&name=%D8%B1%D8%A7%D9%85%D9%8A";
      for (const address of ["?seats=20,21&day=2#map", rest]) {
        await page.context().clearCookies();
        await page.goto(`/${locale}${address}`);
        const before = new URL(page.url());
        const link = page.getByRole("link", { name: other.name });
        await expect(link).toHaveAttribute("href", /day=2/);
        await link.click();
        await page.waitForURL((url) => url.pathname.startsWith(`/${other.locale}`));
        const after = new URL(page.url());
        expect(after.pathname).toBe(before.pathname.replace(`/${locale}`, `/${other.locale}`));
        expect([...after.searchParams]).toEqual([...before.searchParams]);
        expect(after.hash).toBe(before.hash);
        await expectLanguage(page, other.locale, other.dir);
        expect(await savedLanguage(page)).toBe(other.locale);
      }
      await page.goto("/");
      await expect(page).toHaveURL(new RegExp(`/${other.locale}$`));
    });

    test("a broken address is a 404 in the same language", async ({ page }) => {
      for (const broken of ["%zz", "%E0%A4%A"]) {
        expect((await page.goto(`/${locale}/${broken}`))?.status()).toBe(404);
        await expect(page.getByRole("heading", { level: 1 })).toHaveText(missing.title);
        await expectLanguage(page, locale, dir);
        await page.getByRole("link", { name: other.name }).click();
        await expect(page).toHaveURL(new RegExp(`/${other.locale}/`));
        await expectLanguage(page, other.locale, other.dir);
      }
    });

    test("the switch works from the keyboard", async ({ page }) => {
      await page.goto(`/${locale}`);
      const link = page.getByRole("link", { name: other.name });
      // After the logo, and on a desktop also after the pages.
      const stops = (page.viewportSize()?.width ?? 0) >= 1024 ? 5 : 2;
      for (let stop = 0; stop < stops; stop++) await page.keyboard.press("Tab");
      await expect(link).toBeFocused();
      await expect(link).toHaveCSS("outline", "2px solid rgb(253, 173, 7)");
      const box = await link.boundingBox();
      expect(box?.width).toBeGreaterThanOrEqual(44);
      expect(box?.height).toBeGreaterThanOrEqual(44);
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(new RegExp(`/${other.locale}$`));
    });

    test("an unknown address is a 404 in the same language", async ({ page }) => {
      expect((await page.goto(`/${locale}/nothing/here`))?.status()).toBe(404);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(missing.title);
      await expectLanguage(page, locale, dir);
      await page.getByRole("link", { name: missing.back }).click();
      await expect(page).toHaveURL(new RegExp(`/${locale}$`));
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(home.title);
    });

    for (const { name, path, title } of [
      { name: "home page", path: "", title: home.title },
      { name: "404", path: "/nothing", title: missing.title },
    ]) {
      test(`the ${name} has no accessibility violations`, async ({ page }) => {
        await page.emulateMedia({ reducedMotion: "reduce" });
        await page.goto(`/${locale}${path}`);
        await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
        expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      });

      test(`the ${name} loses no text on a 320px phone or a desktop, also at 200%`, async ({
        page,
      }) => {
        for (const width of [320, 390, 1440]) {
          await page.setViewportSize({ width, height: 800 });
          await page.goto(`/${locale}${path}`);
          await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
          expect(await lostText(page)).toEqual([]);
          await doubleText(page);
          expect(await lostText(page)).toEqual([]);
          const sideways = await page.evaluate(() => {
            const { scrollWidth, clientWidth } = document.documentElement;
            return scrollWidth - clientWidth;
          });
          expect(sideways).toBeLessThanOrEqual(0);
        }
      });
    }

    test("nothing moves for readers who ask for less motion", async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto(`/${locale}`);
      const running = await page.evaluate(() => document.getAnimations().length);
      expect(running).toBe(0);
    });
  });
}

test("a broken address outside the pages is a plain 404", async ({ request }) => {
  for (const address of ["/api/%zz", "/b/%E0%A4%A", "/ar/%zz.png"]) {
    expect((await request.get(address)).status()).toBe(404);
  }
});

test("the phone's language is not used to guess", async ({ browser }) => {
  const context = await browser.newContext({ locale: "en-US" });
  const page = await context.newPage();
  await page.goto("/");
  await expect(page).toHaveURL(/\/ar$/);
  await context.close();
});

test("an address without a language gets one and keeps its query", async ({ page }) => {
  await page.goto("/nothing?day=2");
  await expect(page).toHaveURL(/\/ar\/nothing\?day=2$/);
});
