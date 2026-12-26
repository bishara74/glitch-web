import { expect, test } from "@playwright/test";
import { doubleText, lostText } from "./helpers/text";

/* Places on the design's pictures, docs/design/screens/*-01, in CSS pixels. */
const languages = [
  {
    locale: "ar",
    home: "GLITCH، الصفحة الرئيسية",
    links: { "": "احجز", "/rewards": "المكافآت", "/visit": "زورنا", "/account": "سجّل دخول" },
    account: "حسابي",
    switchTo: "EN, English",
    phone: { mark: 338, switch: 68, account: 16 },
    desktop: { wordmark: 1288, wordmarkWidth: 79.9, signIn: 72 },
  },
  {
    locale: "en",
    home: "GLITCH, home page",
    links: { "": "Book", "/rewards": "Rewards", "/visit": "Visit", "/account": "Sign in" },
    account: "My account",
    switchTo: "العربية",
    phone: { mark: 16, switch: 277, account: 330 },
    desktop: { wordmark: 72, wordmarkWidth: 106.1, signIn: 1282 },
  },
];

// 2x like the pictures. Without the switch, Linux fits every letter to whole pixels and "Sign in"
// is 3px off.
test.use({ deviceScaleFactor: 2, launchOptions: { args: ["--font-render-hinting=none"] } });

for (const { locale, home, links, account, switchTo, phone, desktop } of languages) {
  test.describe(`the header in ${locale}`, () => {
    test("stands where the phone picture has it", async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`/${locale}`);
      const mark = await page.getByRole("img", { name: home }).boundingBox();
      expect(mark).toEqual({ x: phone.mark, y: 16, width: 36, height: 36 });

      const box = await page.getByRole("link", { name: switchTo }).boundingBox();
      expect(Math.abs((box?.x ?? 0) - phone.switch)).toBeLessThan(2);
      expect(box).toMatchObject({ y: 12, height: 44 });

      const button = page.getByRole("button", { name: account });
      expect(await button.boundingBox()).toEqual({
        x: phone.account,
        y: 12,
        width: 44,
        height: 44,
      });
      await expect(button).toHaveAttribute("aria-haspopup", "dialog");
      await expect(page.getByRole("link", { name: links["/rewards"] })).toBeHidden();
    });

    test("stands where the desktop picture has it", async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(`/${locale}`);
      const wordmark = await page.getByRole("img", { name: home }).boundingBox();
      expect(wordmark?.x).toBeCloseTo(desktop.wordmark, 0);
      expect(wordmark?.width).toBeCloseTo(desktop.wordmarkWidth, 0);
      expect(wordmark).toMatchObject({ y: 26, height: 28 });

      const signIn = await page.getByRole("button", { name: links["/account"] }).boundingBox();
      expect(Math.abs((signIn?.x ?? 0) - desktop.signIn)).toBeLessThan(2);
      expect(signIn).toMatchObject({ y: 18, height: 44 });

      for (const [path, name] of Object.entries(links)) {
        if (path === "/account") continue;
        const link = page.getByRole("banner").getByRole("link", { name, exact: true });
        await expect(link).toHaveAttribute("href", `/${locale}${path}`);
      }
      await expect(page.locator("header [aria-current=page]")).toHaveText(links[""]);
      await page.goto(`/${locale}/rewards`);
      await expect(page.locator("header [aria-current=page]")).toHaveText(links["/rewards"]);
    });

    test("fetches one logo and keeps its place while it loads", async ({ page }) => {
      for (const width of [390, 1440]) {
        // An open page swaps its logo when the window grows, and that request would be counted too.
        await page.goto("about:blank");
        await page.setViewportSize({ width, height: 844 });
        const logos: string[] = [];
        await page.route(/\.svg$/, async (route) => {
          logos.push(route.request().url());
          await route.abort();
        });
        await page.goto(`/${locale}`);
        const logo = page.getByRole("img", { name: home });
        const waiting = await logo.boundingBox();
        expect(logos).toHaveLength(1);
        await page.unroute(/\.svg$/);
        await page.reload();
        await expect
          .poll(() => logo.evaluate((image: HTMLImageElement) => image.naturalWidth))
          .toBeGreaterThan(0);
        const shown = await logo.boundingBox();
        expect(waiting?.height).toBe(shown?.height);
        expect(waiting?.y).toBe(shown?.y);
        // An image that failed shows its words instead, so the width is compared on the element.
        expect(shown?.width).toBeCloseTo(width === 390 ? 36 : desktop.wordmarkWidth, 0);
      }
    });

    test("has 44px targets and loses no text, also at 200%", async ({ page }) => {
      for (const width of [320, 390, 1024, 1440]) {
        await page.setViewportSize({ width, height: 800 });
        await page.goto(`/${locale}`);
        const small = await page.locator("header :is(a, button):visible").evaluateAll((targets) =>
          targets
            .map((target) => ({ text: target.textContent, box: target.getBoundingClientRect() }))
            .filter(({ box }) => box.width < 43.9 || box.height < 43.9)
            .map(({ text }) => text),
        );
        expect(small).toEqual([]);
        expect(await lostText(page, "header")).toEqual([]);
        await doubleText(page);
        expect(await lostText(page, "header")).toEqual([]);
      }
    });
  });
}

test("the language button keeps the dots of عربي inside at 200%", async ({ page }) => {
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/en");
    await doubleText(page);
    const box = await page.getByRole("link", { name: "العربية" }).boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(54);
  }
});
