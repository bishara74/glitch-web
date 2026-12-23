import { existsSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { type Browser, expect, type Page, test } from "@playwright/test";
import { locales } from "@/i18n/locales";
import { type Box, compare, type Difference, scale } from "./compare";
import { designFile, outputFolder, readPicture, writeComparison } from "./pictures";
import { designNow, type Screen, screens } from "./screens";

/* `pnpm design:compare`. It measures and never fails because of a difference. */

const sizes = {
  phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
  desktop: { viewport: { width: 1440, height: 900 } },
  /** High enough for a large floor. */
  map: { viewport: { width: 1440, height: 1000 } },
};
const listedBoxes = 12;

async function openPage(browser: Browser, screen: Screen, baseURL?: string): Promise<Page> {
  const device = /^(?:phone|desktop)/.exec(screen.picture)?.[0] as "phone" | "desktop" | undefined;
  const context = await browser.newContext({
    ...sizes[device ?? "map"],
    baseURL,
    deviceScaleFactor: scale,
    timezoneId: "Asia/Hebron",
  });
  const page = await context.newPage();
  await page.clock.setFixedTime(designNow);
  return page;
}

/** Takes pictures until two in a row are the same. Animations are shown at their end. */
async function takePicture(page: Page, path: string): Promise<Buffer> {
  await page.evaluate(() => document.fonts.ready);
  let last = await page.screenshot({ animations: "disabled" });
  for (let attempt = 0; attempt < 10; attempt++) {
    await page.waitForTimeout(100);
    const next = await page.screenshot({ animations: "disabled", path });
    if (next.equals(last)) return next;
    last = next;
  }
  throw new Error("The page keeps changing.");
}

/** Where the part to compare lies on our page. */
async function placeOnPage(page: Page, element: string, crop: Box): Promise<Box> {
  const target = page.locator(element);
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  const view = page.viewportSize();
  if (!box || !view) throw new Error(`${element} is not on the page.`);
  const place = { ...crop, x: box.x, y: box.y };
  const fits =
    place.x >= 0 &&
    place.y >= 0 &&
    place.x + place.w <= view.width &&
    place.y + place.h <= view.height;
  if (!fits) throw new Error(`The crop does not fit on the screen from the corner of ${element}.`);
  return place;
}

const written = ({ x, y, w, h }: Box) => `x ${x}, y ${y}, w ${w}, h ${h}`;

/** Says what was compared, so that a part never reads as the whole screen. */
function describe(
  name: string,
  { count, boxes }: Difference,
  crop?: Box,
  element?: string,
): string {
  const part = crop ? `only ${written(crop)}` : "whole picture";
  const place = crop && element ? ", position on the page not checked" : "";
  const lines = boxes
    .slice(0, listedBoxes)
    .map((box) => `  ${written({ ...box, x: box.x + (crop?.x ?? 0), y: box.y + (crop?.y ?? 0) })}`);
  if (boxes.length > listedBoxes) lines.push(`  and ${boxes.length - listedBoxes} smaller ones`);
  return [`${name}, ${part}${place}: ${count} pixels differ`, ...lines].join("\n");
}

for (const screen of screens) {
  for (const locale of screen.picture.includes("*") ? locales : (["en"] as const)) {
    const picture = screen.picture.replace("*", locale);
    const name = screen.part ? `${picture}.${screen.part}` : picture;
    test(name, async ({ browser, baseURL }) => {
      const original = designFile(picture);
      expect(existsSync(original), `${original} exists`).toBe(true);
      const appFile = `${outputFolder}/${name}.png`;
      const comparisonFile = `${outputFolder}/${name}.compare.png`;
      await mkdir(outputFolder, { recursive: true });
      // A run that stops half way must not leave an old picture that looks new.
      await Promise.all([appFile, comparisonFile].map((file) => rm(file, { force: true })));

      const page = await openPage(browser, screen, baseURL);
      const response = await page.goto(`/${locale}${screen.path}`, { waitUntil: "networkidle" });
      expect(response?.status(), `${screen.path} opens`).toBe(200);
      await screen.steps?.(page, locale);
      // Otherwise the last button pressed shows its hover style.
      await page.mouse.move(0, 0);

      const crop = screen.crop && "ar" in screen.crop ? screen.crop[locale] : screen.crop;
      const place = crop && screen.element ? await placeOnPage(page, screen.element, crop) : crop;
      const taken = await takePicture(page, appFile);
      const [design, app] = await Promise.all([
        readPicture(original, crop),
        readPicture(taken, place),
      ]);
      const difference = compare(design, app);
      await writeComparison(comparisonFile, design, app, difference);
      console.log(describe(name, difference, crop, screen.element));
      await page.context().close();
    });
  }
}
