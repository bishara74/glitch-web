import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import ar from "../../messages/ar.json";
import en from "../../messages/en.json";
import { doubleText, lostText } from "./helpers/text";

/* The phone's booking sheet, on the dev page that has the pictures' data and no database. */

const messages = { ar, en };
const phone = { width: 390, height: 844 };
const views = [
  { name: "Arabic at 390px", locale: "ar", size: phone },
  { name: "Arabic at 320px", locale: "ar", size: { width: 320, height: 640 } },
  { name: "English at 390px", locale: "en", size: phone },
] as const;

const picks = {
  pcs: "d=pc&t=vip&s=20,21,22",
  console: "d=ps5&t=regular&s=P1",
  wheel: "d=race&s=R1",
};

async function openSheet(page: Page, locale: keyof typeof messages, query: string) {
  await page.goto(`/${locale}/dev/book?desk=${query.includes("d=race") ? "race" : "1"}&${query}`);
  await expect(page.locator(".floor-map")).toBeVisible();
  const next = page.getByRole("button", { name: messages[locale].book.continue, exact: true });
  await next.click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toBeVisible();
  return { sheet, next };
}

const holdsFocus = (page: Page) =>
  page.evaluate(() => Boolean(document.activeElement?.closest("dialog[open]")));

for (const { name, locale, size } of views) {
  const t = messages[locale].details;
  test.describe(name, () => {
    test.use({ viewport: size });
    test.skip(({ isMobile }) => !isMobile, "These are a phone's sizes");
    test.beforeEach(({ page }) => page.emulateMedia({ reducedMotion: "reduce" }));

    test("keeps the focus inside, closes with Escape and returns to Continue", async ({ page }) => {
      const { sheet, next } = await openSheet(page, locale, picks.pcs);
      const change = sheet.getByRole("button", { name: t.changeStations });
      const book = sheet.locator("footer button");
      await expect(change).toBeFocused();

      await page.keyboard.press("Shift+Tab");
      await expect(book).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(change).toBeFocused();
      for (let step = 0; step < 20; step++) {
        await page.keyboard.press("Tab");
        expect(await holdsFocus(page)).toBe(true);
      }

      await page.keyboard.press("Escape");
      await expect(sheet).toBeHidden();
      await expect(next).toBeFocused();
    });

    test("Book leads to the details screen with the same seats", async ({ page }) => {
      const { sheet } = await openSheet(page, locale, picks.pcs);
      await sheet.locator("footer button").click();
      const title = messages[locale].details.signup.title;
      await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
      expect(new URL(page.url()).searchParams.get("s")).toBe("20,21,22");
    });

    test("closes for Change stations, and goes to the day list for Change day", async ({
      page,
    }) => {
      const { sheet, next } = await openSheet(page, locale, picks.pcs);
      await sheet.getByRole("button", { name: t.changeStations }).click();
      await expect(sheet).toBeHidden();
      await expect(next).toBeFocused();

      await next.click();
      await sheet.getByRole("button", { name: t.changeDay }).click();
      await expect(sheet).toBeHidden();
      await expect(page.getByRole("listbox")).toBeVisible();
      await expect(page.getByRole("option", { selected: true })).toBeFocused();
    });

    test("shows a taken station hatched, passes axe and lets it be removed", async ({ page }) => {
      const { sheet } = await openSheet(page, locale, `${picks.pcs}&at=20:00&len=120`);
      // 17 is booked in the sample data: adding it to the address stands for somebody taking it.
      await page.evaluate(() =>
        window.history.replaceState(null, "", location.href.replace("s=20", "s=17,20")),
      );
      const chip = sheet.getByRole("button", { name: t.removeTaken.replace("{number}", "17") });
      await expect(chip).toBeVisible();
      await expect(sheet.locator("footer button")).toHaveText(t.removeTakenFirst);
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      expect(await lostText(page, "dialog[open]")).toEqual([]);
      await chip.click();
      await expect(chip).toHaveCount(0);
      expect(new URL(page.url()).searchParams.get("s")).toBe("20,21,22");
    });

    for (const [what, query] of Object.entries(picks)) {
      test(`of the ${what} passes axe`, async ({ page }) => {
        await openSheet(page, locale, query);
        expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      });

      test(`of the ${what} loses no text, also at twice the size`, async ({ page }) => {
        const { sheet } = await openSheet(page, locale, query);
        expect(await lostText(page, "dialog[open]")).toEqual([]);
        await doubleText(page);
        expect(await lostText(page, "dialog[open]")).toEqual([]);
        for (const control of await sheet.locator("button:not([tabindex='-1'])").all()) {
          await control.scrollIntoViewIfNeeded();
          await expect(control).toBeInViewport({ ratio: 1 });
          const box = await control.boundingBox();
          expect(box?.height).toBeGreaterThanOrEqual(44);
          expect(box?.width).toBeGreaterThanOrEqual(44);
        }
      });
    }
  });
}

test.describe("on a phone", () => {
  test.use({ viewport: phone });
  test.skip(({ isMobile }) => !isMobile, "These are a phone's sizes");

  test("slides in, and not under reduced motion", async ({ page }) => {
    const seconds = () =>
      page
        .locator("dialog[open]")
        .evaluate((dialog) => getComputedStyle(dialog).transitionDuration);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await openSheet(page, "en", picks.pcs);
    expect(await seconds()).toContain("0.5s");
    await page.emulateMedia({ reducedMotion: "reduce" });
    expect(await seconds()).toBe("0s");
  });

  test("gives way to the panel when the screen turns wide", async ({ page }) => {
    const { sheet } = await openSheet(page, "en", picks.pcs);
    await page.setViewportSize({ width: 1100, height: 800 });
    await expect(sheet).toBeHidden();
    await expect(page.getByRole("complementary")).toBeVisible();
  });
});
