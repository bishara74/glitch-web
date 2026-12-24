import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { doubleText, lostText } from "./helpers/text";

/* The booking page on a phone, on the dev page that has the pictures' data and no database. */

const sizes = { ar390: { width: 390, height: 844 }, ar320: { width: 320, height: 640 } };

const words = {
  ar: {
    pick: "اختار محطة أول",
    next: "متابعة",
    soon: "الحجز أونلاين بيفتح قريباً. لحد ما يفتح، احجز على الكاونتر.",
    what: "شو بدك تلعب؟",
    two: "اخترت محطتين",
    station: (label: string) => new RegExp(`^محطة ${label}،`),
    days: /يوم الحجز:/,
    sunday: /^الأحد 22/,
    off: "الحجز أونلاين واقف هلّأ. احكي معنا على الكاونتر.",
    stale: "آخر تحديث قبل 3 دقايق",
    offline: "ما في إنترنت. اللي شايفه ممكن يكون قديم.",
    full: "ولا محطة فاضية بهالوقت. جرّب يوم ثاني",
  },
  en: {
    pick: "Pick a station first",
    next: "Continue",
    soon: "Online booking opens soon. Until then, book at the counter.",
    what: "What do you want to play?",
    two: "2 stations picked",
    station: (label: string) => new RegExp(`^Station ${label},`),
    days: /Booking day:/,
    sunday: /^Sun 22/,
    off: "Online booking is off right now. Talk to us at the counter.",
    stale: "Last updated 3 minutes ago",
    offline: "You're offline. What you see may be out of date.",
    full: "Nothing free at this time. Try another day",
  },
};

const views = [
  { name: "Arabic at 390px", locale: "ar", size: sizes.ar390 },
  { name: "Arabic at 320px", locale: "ar", size: sizes.ar320 },
  { name: "English at 390px", locale: "en", size: sizes.ar390 },
] as const;

/** All the words of the screen but the map's, which its camera crops on purpose. */
const parts = [
  "header",
  "main div:has(> h1)",
  "[data-filters]",
  "[data-floors]",
  "[data-day-button=map]",
  "[data-book-bar]",
];

async function lostOutsideMap(page: Page): Promise<string[]> {
  const found: string[] = [];
  for (const part of parts) {
    if ((await page.locator(part).count()) > 0) found.push(...(await lostText(page, part)));
  }
  const sideways = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  return sideways > 0 ? [...found, `the page is ${sideways}px too wide`] : found;
}

/** Whether the floor buttons and the day button stand on each other. */
async function buttonsOverlap(page: Page): Promise<boolean> {
  const floors = await page.locator("[data-floors]").boundingBox();
  const day = await page.locator("[data-day-button=map]").boundingBox();
  if (!floors || !day) return false;
  return (
    floors.x < day.x + day.width &&
    day.x < floors.x + floors.width &&
    floors.y < day.y + day.height &&
    day.y < floors.y + floors.height
  );
}

async function open(page: Page, locale: string, query = "") {
  await page.goto(`/${locale}/dev/book?${query}`);
  await expect(page.locator(".floor-map")).toBeVisible();
}

const address = (page: Page) => new URL(page.url()).searchParams;
const main = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

for (const { name, locale, size } of views) {
  const t = words[locale];
  test.describe(name, () => {
    test.use({ viewport: size });
    test.skip(({ isMobile }) => !isMobile, "These are a phone's sizes");

    test("picks stations and says that online booking opens soon", async ({ page }) => {
      await open(page, locale);
      await expect(page.getByText(t.what).filter({ visible: true })).toBeVisible();
      await expect(main(page, t.pick)).toHaveAttribute("aria-disabled", "true");

      await open(page, locale, "d=pc&t=regular");
      await page.getByRole("button", { name: t.station("01") }).click();
      await page.getByRole("button", { name: t.station("02") }).click();
      await expect(page.getByText(t.two)).toHaveAttribute("aria-live", "polite");
      await expect(page.getByText(/^01.*02.*8/)).toBeVisible();
      expect(address(page).get("s")).toBe("01,02");

      await main(page, t.next).click();
      await expect(page.getByRole("status").filter({ hasText: t.soon })).toBeVisible();
      expect(address(page).get("s")).toBe("01,02");
    });

    test("puts the button under the summary on a narrow phone only", async ({ page }) => {
      await open(page, locale, "d=pc&t=regular&s=01");
      const line = await page.locator("[data-book-bar] p", { hasText: /^01/ }).boundingBox();
      const button = await main(page, t.next).boundingBox();
      const isUnder = (button?.y ?? 0) >= (line?.y ?? 0) + (line?.height ?? 0);
      expect(isUnder).toBe(size.width < 360);
    });

    test("chooses a day from the list with the keyboard", async ({ page }) => {
      await open(page, locale, "d=pc&t=regular&s=01");
      const button = page.getByRole("button", { name: t.days });
      await button.click();
      const list = page.getByRole("listbox");
      await expect(list.getByRole("option")).toHaveCount(7);
      await expect(list.getByRole("option").first()).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(list).toBeHidden();
      await expect(button).toBeFocused();

      await page.keyboard.press("Enter");
      for (let step = 0; step < 3; step++) await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Enter");
      await expect(list).toBeHidden();
      await expect(button).toBeFocused();
      await expect(button).toHaveText(t.sunday);
      await expect(button).toHaveCSS("background-color", "rgb(255, 255, 255)");
      expect(address(page).get("day")).toBe("2026-11-22");
      expect(address(page).get("s")).toBeNull();
    });

    test("keeps the whole day list over the floor buttons with larger text", async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await open(page, locale);
      await doubleText(page);
      await page.getByRole("button", { name: t.days }).click();
      for (const option of await page.getByRole("option").all()) {
        await option.scrollIntoViewIfNeeded();
        const isOnTop = await option.evaluate((element) => {
          const { x, y, width, height } = element.getBoundingClientRect();
          return [0.1, 0.5, 0.9].every((part) =>
            element.contains(document.elementFromPoint(x + width * part, y + height / 2)),
          );
        });
        expect(isOnTop).toBe(true);
      }
    });

    test("keeps every control large enough and inside the screen", async ({ page }) => {
      for (const query of ["", "d=pc&t=vip&s=20,21,22", "off=1&stale=3"]) {
        await open(page, locale, query);
        for (const control of [
          page.getByRole("button", { name: t.days }),
          ...(await page.locator("[data-floors] button").all()),
        ]) {
          const box = await control.boundingBox();
          expect(box?.height).toBeGreaterThanOrEqual(40);
          expect((box?.x ?? -1) >= 0 && (box?.x ?? 0) + (box?.width ?? 0) <= size.width).toBe(true);
        }
        expect(await buttonsOverlap(page)).toBe(false);
        expect(await lostOutsideMap(page)).toEqual([]);
        await doubleText(page);
        await expect.poll(() => buttonsOverlap(page)).toBe(false);
        expect(await lostOutsideMap(page)).toEqual([]);
      }
    });

    for (const query of [
      "",
      "d=pc&t=regular",
      "d=ps5&t=vip&s=P7",
      "d=race&s=R1",
      "day=2026-11-22&off=1&stale=3",
      "d=pc&t=regular&booked=01,02,05,06,07,08,10,13,14",
    ]) {
      test(`?${query} passes axe`, async ({ page }) => {
        await page.emulateMedia({ reducedMotion: "reduce" });
        await open(page, locale, query);
        expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      });
    }

    test("passes axe with the day list open", async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await open(page, locale);
      await page.getByRole("button", { name: t.days }).click();
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    });

    test("says when booking is off, the map is old, nothing is free or the line is gone", async ({
      page,
    }) => {
      await open(page, locale, "off=1&stale=3");
      await expect(page.getByText(t.off).filter({ visible: true })).toBeVisible();
      await expect(page.getByText(t.stale).filter({ visible: true })).toBeVisible();
      await expect(main(page, t.pick)).toHaveCount(0);

      await open(page, locale, "d=pc&t=regular&booked=01,02,05,06,07,08,10,13,14");
      await expect(page.getByText(t.full).filter({ visible: true })).toBeVisible();
    });
  });
}

test.describe("on a phone", () => {
  test.use({ viewport: sizes.ar390 });
  test.skip(({ isMobile }) => !isMobile, "These are a phone's sizes");

  test("one booking holds one type of device", async ({ page }) => {
    await open(page, "en", "t=vip");
    await page.getByRole("button", { name: words.en.station("20") }).click();
    await expect(page.getByRole("button", { name: words.en.station("P7") })).toBeDisabled();
    await page.getByRole("radio", { name: "PS5" }).click();
    await expect(page.getByText("No stations yet").filter({ visible: true })).toBeVisible();
    expect(address(page).get("s")).toBeNull();
  });

  test("a taken station leaves a typed selection, and is named", async ({ page }) => {
    await open(page, "en", "s=P2");
    await expect(page.getByRole("status").filter({ hasText: "P2" })).toBeVisible();
    expect(address(page).get("s")).toBeNull();
    await page.getByRole("radio", { name: "PC" }).click();
    await page.getByRole("radio", { name: "Regular" }).click();
    await page.getByRole("button", { name: words.en.station("01") }).click();
    await expect(page.getByText("1 station picked").filter({ visible: true })).toBeVisible();
  });

  test("the racing seat in a typed address turns Racing on", async ({ page }) => {
    await open(page, "en", "s=R1");
    await expect(page.getByRole("radio", { name: "Racing" })).toBeChecked();
    await expect(page.getByText("Racing picked")).toBeVisible();
    await expect(page.getByText("R1 · ₪10 per 30 min")).toBeVisible();
  });
});

test.describe("after a pick was taken", () => {
  test.use({ viewport: sizes.ar390 });
  test.skip(({ isMobile }) => !isMobile, "These are a phone's sizes");

  test("Continue answers, and the old line does not come back", async ({ page }) => {
    await open(page, "en", "d=pc&t=regular&s=01,02&booked=02");
    const gone = page.getByRole("status").filter({ hasText: "No longer free" });
    const soon = page.getByRole("status").filter({ hasText: words.en.soon });
    await expect(gone).toBeVisible();
    await main(page, words.en.next).click();
    await expect(soon).toBeVisible();

    const third = page.getByRole("button", { name: words.en.station("05") });
    await third.click();
    await expect(soon).toHaveCount(0);
    await third.click();
    await expect(page.getByText("1 station picked")).toBeVisible();
    await expect(gone).toHaveCount(0);
    await expect(soon).toHaveCount(0);
  });
});

test("the day button covers no seat on a tall middle screen", async ({ page, isMobile }) => {
  test.skip(isMobile, "The desktop project sets the sizes");
  for (const [width, height] of [
    [700, 900],
    [768, 1024],
  ] as const) {
    await page.setViewportSize({ width, height });
    await open(page, "en", "d=pc&t=vip");
    await expect
      .poll(async () => {
        const day = await page.locator("[data-day-button=map]").boundingBox();
        let lowest = 0;
        for (const label of ["19", "24"]) {
          const seat = await page
            .getByRole("button", { name: words.en.station(label) })
            .boundingBox();
          lowest = Math.max(lowest, (seat?.y ?? 0) + (seat?.height ?? 0));
        }
        return lowest - (day?.y ?? 0);
      })
      .toBeLessThanOrEqual(0);
  }
});

test.describe("the first paint", () => {
  test.skip(({ isMobile }) => isMobile, "The desktop project sets the sizes");
  const screens = [
    [320, 640],
    [390, 844],
    [768, 1024],
  ] as const;

  test("fits the map in its box before the scripts arrive", async ({ page }) => {
    await page.route("**/*.js", (route) => route.abort());
    for (const [width, height] of screens) {
      await page.setViewportSize({ width, height });
      await open(page, "ar", "d=pc&t=vip");
      const box = await page.locator("[data-map]").boundingBox();
      const world = await page.locator(".map-world").boundingBox();
      if (!box || !world) throw new Error("No map on the page");
      expect(world.x).toBeGreaterThanOrEqual(box.x - 1);
      expect(world.y).toBeGreaterThanOrEqual(box.y - 1);
      expect(world.x + world.width).toBeLessThanOrEqual(box.x + box.width + 1);
      expect(world.y + world.height).toBeLessThanOrEqual(box.y + box.height + 1);
    }
  });

  test("shifts nothing when the page takes over", async ({ page }) => {
    await page.addInitScript(() => {
      const held = window as unknown as { shifted: number };
      held.shifted = 0;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          held.shifted += (entry as unknown as { value: number }).value;
        }
      }).observe({ type: "layout-shift", buffered: true });
    });
    for (const [width, height] of screens) {
      await page.setViewportSize({ width, height });
      await page.goto("/ar/dev/book?d=pc&t=vip", { waitUntil: "load" });
      await page.waitForTimeout(1000);
      const shifted = await page.evaluate(() => (window as unknown as { shifted: number }).shifted);
      expect(shifted, `${width}px`).toBeLessThan(0.05);
    }
  });
});

test("nothing breaks between a phone and a desktop", async ({ page, isMobile }) => {
  test.skip(isMobile, "The desktop project sets the widths");
  for (const width of [600, 768, 1023, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await open(page, "ar", "d=pc&t=vip&s=20");
    await expect(main(page, width < 1024 ? words.ar.next : "احجز المحطة")).toBeVisible();
    if (width < 1024) expect(await lostOutsideMap(page)).toEqual([]);
  }
});

test("browser zoom enlarges the map", async ({ page, isMobile }) => {
  test.skip(isMobile, "A phone zooms by pinching, which enlarges everything");
  const mapWidth = async (width: number, height: number) => {
    await page.setViewportSize({ width, height });
    await open(page, "ar");
    const world = page.locator(".map-world");
    await expect.poll(async () => (await world.boundingBox())?.width ?? 0).toBeGreaterThan(0);
    await page.waitForTimeout(800);
    return (await world.boundingBox())?.width ?? 0;
  };
  // 200% zoom halves the window in CSS pixels, and each of them is drawn twice as large.
  const unzoomed = await mapWidth(1280, 800);
  expect((await mapWidth(640, 400)) * 2).toBeGreaterThan(unzoomed * 1.9);
});
