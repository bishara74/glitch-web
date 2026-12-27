import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { doubleText, lostText } from "./helpers/text";
import ar from "../../messages/ar.json";
import en from "../../messages/en.json";

/* "Your booking" beside the map, on the dev page with the desktop pictures' data. */

test.skip(({ isMobile }) => isMobile, "These are a desktop's sizes");

const words = {
  ar: {
    panel: "حجزك",
    book: "احجز 3 محطات",
    pick: "اختار محطة أول",
    taken: (time: string) => `${time}، محجوز`,
    remove: (label: string) => `شيل المحطة ${label}`,
    longer: "أكثر",
    days: /يوم الحجز:/,
    station: (label: string) => new RegExp(`^محطة ${label}،`),
    full: "ولا محطة فاضية بهالوقت. جرّب وقت ثاني",
  },
  en: {
    panel: "Your booking",
    book: "Book 3 stations",
    pick: "Pick a station first",
    taken: (time: string) => `${time}, taken`,
    remove: (label: string) => `Remove station ${label}`,
    longer: "Longer",
    days: /Booking day:/,
    station: (label: string) => new RegExp(`^Station ${label},`),
    full: "Nothing free at this time. Try another time",
  },
};

const picked = "desk=1&d=pc&t=vip&s=20,21,22&at=20:00&len=120";

async function open(page: Page, locale: string, query = picked) {
  await page.goto(`/${locale}/dev/book?${query}`);
  await expect(page.locator(".floor-map")).toBeVisible();
}

const address = (page: Page) => new URL(page.url()).searchParams;
const panel = (page: Page, name: string) => page.getByRole("complementary", { name });

/** Text the panel or the column beside it would lose. The map crops itself on purpose. */
async function lost(page: Page): Promise<string[]> {
  const found: string[] = [];
  for (const part of ["header", "aside", "[data-filters]", "main h1", "[data-day-button=bar]"]) {
    found.push(...(await lostText(page, part)));
  }
  const sideways = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  return sideways > 0 ? [...found, `the page is ${sideways}px too wide`] : found;
}

for (const locale of ["ar", "en"] as const) {
  const t = words[locale];
  test.describe(`at 1440 in ${locale}`, () => {
    test.use({ viewport: { width: 1440, height: 900 } });

    test("shows the panel beside the map and no phone bar", async ({ page }) => {
      await open(page, locale);
      const aside = await panel(page, t.panel).boundingBox();
      const map = await page.locator("[data-map]").boundingBox();
      expect(map).toMatchObject({ width: 680, height: 540 });
      const isBeside =
        (aside?.x ?? 0) + (aside?.width ?? 0) <= (map?.x ?? 0) ||
        (aside?.x ?? 0) >= (map?.x ?? 0) + (map?.width ?? 0);
      expect(isBeside).toBe(true);
      await expect(page.locator("[data-book-bar]")).toBeHidden();
      await expect(page.locator(".floor-map")).toHaveCount(1);
      expect(await lost(page)).toEqual([]);
    });

    test("marks Book in the header on both of the page's addresses", async ({ page }) => {
      for (const path of [`/${locale}`, `/${locale}/book`]) {
        await page.goto(path);
        const marked = page.locator("header [aria-current=page]");
        await expect(marked).toHaveCSS("text-decoration-line", "underline");
        await expect(marked).toHaveAttribute("href", new RegExp(`^/${locale}/?$`));
      }
    });

    test("picks a start, a length and books with the keyboard", async ({ page }) => {
      await open(page, locale);
      const aside = panel(page, t.panel);
      await expect(aside.getByRole("button", { name: t.taken("18:00") })).toBeDisabled();
      const start = aside.getByRole("button", { name: "21:00", exact: true });
      await start.focus();
      await page.keyboard.press("Enter");
      await expect(start).toHaveAttribute("aria-pressed", "true");
      expect(address(page).get("at")).toBe("21:00");

      await aside.getByRole("button", { name: t.longer }).click();
      await expect.poll(() => address(page).get("len")).toBe("180");
      // Midnight is closing time here.
      await expect(aside.getByRole("button", { name: t.longer })).toHaveAttribute(
        "aria-disabled",
        "true",
      );

      await aside.getByRole("button", { name: t.book }).click();
      // Without an account, Book leads to the details screen with the same choice.
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        { ar, en }[locale].details.signup.title,
      );
      expect(address(page).get("at")).toBe("21:00");
    });

    test("strikes a start for a picked station and stops + before a taken range", async ({
      page,
    }) => {
      // 01 is booked from 20:00 to 22:00, and every station from 19:00 to 20:00.
      await open(page, locale, "desk=1&d=pc&t=regular&booked=01");
      const aside = panel(page, t.panel);
      const nine = aside.getByRole("button", { name: "21:00", exact: true });
      await expect(nine).toBeEnabled();
      await page.getByRole("button", { name: t.station("01") }).click();
      await expect(aside.getByRole("button", { name: t.taken("21:00") })).toBeDisabled();
      await expect(nine).toHaveCount(0);

      const longer = aside.getByRole("button", { name: t.longer });
      await longer.click();
      await longer.click();
      // From 16:00 three hours reach 19:00, where the taken range starts.
      await expect.poll(() => address(page).get("len")).toBe("180");
      await expect(longer).toHaveAttribute("aria-disabled", "true");
    });

    test("sends the keyboard to the start times when nothing lit is free", async ({ page }) => {
      const booked = "booked=01,02,05,06,07,08,10,13,14";
      await open(page, locale, `desk=1&d=pc&t=regular&at=20:00&${booked}`);
      const aside = panel(page, t.panel);
      await aside.getByRole("button", { name: t.full }).focus();
      await page.keyboard.press("Enter");
      const first = aside.getByRole("button", { name: "16:00", exact: true });
      await expect(first).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(aside.getByRole("button", { name: t.full })).toHaveCount(0);
    });

    test("removes a picked station and keeps the keyboard", async ({ page }) => {
      await open(page, locale);
      const aside = panel(page, t.panel);
      await aside.getByRole("button", { name: t.remove("20") }).focus();
      await page.keyboard.press("Enter");
      await expect(aside.getByRole("button", { name: t.remove("21") })).toBeFocused();
      expect(address(page).get("s")).toBe("21,22");
      await expect(aside.getByRole("button", { name: t.remove("22") })).toBeVisible();
      await page.keyboard.press("Enter");
      await expect(aside.getByRole("button", { name: t.remove("22") })).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(aside.getByRole("button", { name: t.pick })).toHaveAttribute(
        "aria-disabled",
        "true",
      );
    });

    test("gives the map its whole box, with no buttons to leave room for", async ({ page }) => {
      await open(page, locale);
      // The floors' labels and outlines reach within a few pixels of the foot, as in the pictures.
      await expect
        .poll(async () => {
          const box = await page.locator("[data-map]").boundingBox();
          const map = await page.locator(".floor-map").boundingBox();
          return Math.round(map?.height ?? 0) - Math.round(box?.height ?? -1);
        })
        .toBe(0);
    });

    test("hardly shifts while it loads", async ({ page }) => {
      await page.addInitScript(() => {
        const state = window as unknown as { shift: number };
        state.shift = 0;
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            const { value, hadRecentInput } = entry as unknown as {
              value: number;
              hadRecentInput: boolean;
            };
            if (!hadRecentInput) state.shift += value;
          }
        }).observe({ type: "layout-shift", buffered: true });
      });
      await open(page, locale);
      await page.waitForLoadState("networkidle");
      const shift = await page.evaluate(() => (window as unknown as { shift: number }).shift);
      expect(shift).toBeLessThan(0.05);
    });

    test("has the day button after the filters, with its list below", async ({ page }) => {
      await open(page, locale);
      const button = page.getByRole("button", { name: t.days });
      await button.click();
      const list = await page.getByRole("listbox").boundingBox();
      const box = await button.boundingBox();
      expect(list?.y).toBeGreaterThan((box?.y ?? 0) + (box?.height ?? 0));
      await page.keyboard.press("Escape");
      await expect(button).toBeFocused();
    });

    for (const query of [
      picked,
      "desk=1&d=ps5&t=vip",
      "desk=race&d=race&s=R1",
      "desk=1&d=pc&t=regular&at=20:00&booked=01,02,05,06,07,08,10,13,14",
      "desk=1&day=2026-11-22&off=1&stale=3",
    ]) {
      test(`?${query} passes axe and keeps its words at 200% text`, async ({ page }) => {
        await page.emulateMedia({ reducedMotion: "reduce" });
        await open(page, locale, query);
        expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
        await doubleText(page);
        await expect.poll(() => lost(page)).toEqual([]);
      });
    }
  });

  for (const width of [1024, 768]) {
    test(`at ${width} in ${locale} nothing is lost`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await open(page, locale);
      const isDesktop = width >= 1024;
      await expect(panel(page, t.panel))[isDesktop ? "toBeVisible" : "toBeHidden"]();
      await expect(page.locator("[data-book-bar]"))[isDesktop ? "toBeHidden" : "toBeVisible"]();
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      if (isDesktop) expect(await lost(page)).toEqual([]);
    });
  }
}
