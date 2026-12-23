import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { missingRingSides } from "./helpers/cutRing";
import { doubleText, lostText } from "./helpers/text";

const languages = [
  {
    locale: "ar",
    towardsNext: "ArrowLeft",
    towardsPrevious: "ArrowRight",
    openSheet: "افتح الشيت",
    openDialog: "افتح النافذة",
    sheetTitle: "تفاصيل الحجز",
    dialogTitle: "تلغي الحجز؟",
    changeStations: "غيّر المحطات",
    keep: "خلّي الحجز",
    book: "احجز 3 محطات",
    twice: "جرّب تضغط مرتين",
    offline: "بدون إنترنت",
    remove: "شيل المحطة",
    details: "تفاصيل حجز",
    cancel: "الغي حجز",
    list: "حجوزاتك",
  },
  {
    locale: "en",
    towardsNext: "ArrowRight",
    towardsPrevious: "ArrowLeft",
    openSheet: "Open the sheet",
    openDialog: "Open the dialog",
    sheetTitle: "Booking details",
    dialogTitle: "Cancel the booking?",
    changeStations: "Change stations",
    keep: "Keep the booking",
    book: "Book 3 stations",
    twice: "Try pressing twice",
    offline: "Offline",
    remove: "Remove station",
    details: "Details of booking",
    cancel: "Cancel booking",
    list: "Your bookings",
  },
];

/** Presses a key until focus is back where it started. Fails when it leaves the layer. */
async function goRound(page: Page, key: "Tab" | "Shift+Tab"): Promise<number> {
  const spot = () =>
    page.evaluate(() => {
      const now = document.activeElement;
      const layer = document.querySelector("dialog[open]");
      return layer && now ? [...layer.querySelectorAll("*")].indexOf(now) : -1;
    });
  const start = await spot();
  expect(start).toBeGreaterThanOrEqual(0);
  for (let stops = 1; stops < 40; stops++) {
    await page.keyboard.press(key);
    const now = await spot();
    expect(now, `focus left the layer after ${stops} × ${key}`).toBeGreaterThanOrEqual(0);
    if (now === start) return stops;
  }
  throw new Error("Focus never came back round");
}

/** The headings the browser hands to a screen reader. Playwright's own roles ignore inertness. */
async function headingsReadOut(page: Page): Promise<unknown[]> {
  const devtools = await page.context().newCDPSession(page);
  const { nodes } = await devtools.send("Accessibility.getFullAXTree");
  await devtools.detach();
  return nodes
    .filter(({ ignored, role }) => !ignored && role?.value === "heading")
    .map(({ name }) => name?.value);
}

for (const text of languages) {
  test.describe(`interface pieces in ${text.locale}`, () => {
    test.beforeEach(async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto(`/${text.locale}/dev/ui`);
    });

    test("arrow keys move through the filters in the direction they point", async ({ page }) => {
      const pc = page.getByRole("radio", { name: "PC" });
      const ps5 = page.getByRole("radio", { name: "PS5" });
      await pc.focus();
      const from = await pc.boundingBox();
      await page.keyboard.press(text.towardsNext);
      await expect(ps5).toBeChecked();
      await expect(ps5).toBeFocused();
      const to = await ps5.boundingBox();
      expect(Math.sign((to?.x ?? 0) - (from?.x ?? 0))).toBe(
        text.towardsNext === "ArrowRight" ? 1 : -1,
      );
      await page.keyboard.press(text.towardsPrevious);
      await expect(pc).toBeChecked();
      // Space on the chosen one clears it, as a tap does.
      await page.keyboard.press("Space");
      await expect(pc).not.toBeChecked();
    });

    for (const layer of ["sheet", "dialog"] as const) {
      const opener = layer === "sheet" ? text.openSheet : text.openDialog;
      const title = layer === "sheet" ? text.sheetTitle : text.dialogTitle;
      const first = layer === "sheet" ? text.changeStations : text.keep;

      test(`the ${layer} keeps the focus and gives it back`, async ({ page }) => {
        const button = page.getByRole("button", { name: opener });
        const dialog = page.getByRole("dialog", { name: title });
        await button.focus();
        await page.keyboard.press("Enter");
        await expect(dialog).toBeVisible();
        await expect(dialog.getByRole("button", { name: first })).toBeFocused();

        const forward = await goRound(page, "Tab");
        expect(forward).toBeGreaterThan(1);
        expect(await goRound(page, "Shift+Tab")).toBe(forward);

        // The page behind takes no focus and no presses, and is hidden from screen readers.
        await button.evaluate((element) => element.focus());
        await expect(button).not.toBeFocused();
        expect(await headingsReadOut(page)).toEqual([title]);

        await page.keyboard.press("Escape");
        await expect(dialog).toBeHidden();
        await expect(button).toBeFocused();
      });

      test(`the ${layer} closes with a press beside it, not inside it`, async ({ page }) => {
        const button = page.getByRole("button", { name: opener });
        const dialog = page.getByRole("dialog", { name: title });
        await button.click();
        await dialog.getByRole("heading", { name: title }).click();
        await expect(dialog).toBeVisible();
        await page.mouse.click(10, 10);
        await expect(dialog).toBeHidden();
        await expect(button).toBeFocused();
        // It opens again: the state followed.
        await button.click();
        await expect(dialog).toBeVisible();
      });

      test(`axe finds nothing in the open ${layer}`, async ({ page }) => {
        await page.getByRole("button", { name: opener }).click();
        await expect(page.getByRole("dialog", { name: title })).toBeVisible();
        expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      });

      test(`the ${layer} loses no text at 200% on a 320px phone`, async ({ page }) => {
        await page.setViewportSize({ width: 320, height: 640 });
        await doubleText(page);
        await page.getByRole("button", { name: opener }).click();
        const dialog = page.getByRole("dialog", { name: title });
        await expect(dialog).toBeVisible();
        expect(await lostText(page, "dialog[open]")).toEqual([]);
        // Everything can be scrolled to and pressed.
        for (const button of await dialog.getByRole("button").all()) {
          await button.scrollIntoViewIfNeeded();
          await expect(button).toBeInViewport({ ratio: 0.9 });
        }
      });
    }

    test("selecting text and letting go beside the sheet keeps it open", async ({ page }) => {
      await page.getByRole("button", { name: text.openSheet }).click();
      const sheet = page.getByRole("dialog", { name: text.sheetTitle });
      const field = sheet.getByRole("textbox");
      await field.fill("Rami Khoury");
      await field.scrollIntoViewIfNeeded();
      const box = await field.boundingBox();
      if (!box) throw new Error("No field");
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(10, 10, { steps: 5 });
      await page.mouse.up();
      await expect(sheet).toBeVisible();
      await page.mouse.click(10, 10);
      await expect(sheet).toBeHidden();
    });

    test("focus comes back when the sheet and the question over it close at once", async ({
      page,
    }) => {
      const opener = page.getByRole("button", { name: `${text.details} 4822` });
      await opener.click();
      await page.getByRole("button", { name: `${text.cancel} 4822` }).click();
      const question = page.getByRole("dialog", { name: text.dialogTitle });
      await question.getByRole("button", { name: `${text.cancel} 4822` }).click();
      await expect(page.locator("dialog[open]")).toHaveCount(0);
      await expect(opener).toBeFocused();
    });

    test("closing only the question gives focus back inside the sheet", async ({ page }) => {
      await page.getByRole("button", { name: `${text.details} 4822` }).click();
      const ask = page.locator(".sheet[open]").getByRole("button", { name: `${text.cancel} 4822` });
      await ask.click();
      await page.keyboard.press("Escape");
      await expect(page.locator("dialog[open]")).toHaveCount(1);
      await expect(ask).toBeFocused();
    });

    test("focus goes to the list when the answer removes the button that asked", async ({
      page,
    }) => {
      const ask = page.getByRole("button", { name: `${text.cancel} 4823` });
      await ask.click();
      await page
        .locator("dialog[open]")
        .getByRole("button", { name: `${text.cancel} 4823` })
        .click();
      await expect(ask).toHaveCount(0);
      await expect(page.getByRole("group", { name: text.list })).toBeFocused();
    });

    test("forced colours draw a border round every button but the quiet ones", async ({ page }) => {
      await page.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" });
      const bare = () =>
        page.evaluate(() => {
          const root = document.querySelector("dialog[open]") ?? document;
          const quiet = (element: Element) =>
            getComputedStyle(element).textDecorationLine === "underline";
          const things = [
            ...root.querySelectorAll("button, input:not([type=radio]), .rounded-1, [data-piece] a"),
          ].filter((element) => element.checkVisibility() && !quiet(element));
          return {
            looked: things.length,
            bare: things
              .filter((element) => {
                const { borderTopStyle, borderTopWidth } = getComputedStyle(element);
                return borderTopStyle === "none" || borderTopWidth === "0px";
              })
              .map((element) => element.outerHTML.slice(0, 160)),
          };
        });
      const whole = await bare();
      expect(whole.looked).toBeGreaterThan(25);
      expect(whole.bare).toEqual([]);
      for (const opener of [text.openSheet, text.openDialog]) {
        await page.getByRole("button", { name: opener }).click();
        await expect(page.locator("dialog[open]")).toBeVisible();
        expect((await bare()).bare).toEqual([]);
        await page.keyboard.press("Escape");
      }
    });

    test("the sheet makes room for the keyboard of an iPhone", async ({ page }) => {
      await page.getByRole("button", { name: text.openSheet }).click();
      const sheet = page.getByRole("dialog", { name: text.sheetTitle });
      await expect(sheet).toBeVisible();
      const height = page.viewportSize()?.height ?? 0;
      // An iPhone's keyboard makes the visual view smaller and leaves the page alone.
      await page.evaluate((view) => {
        const visual = window.visualViewport;
        if (!visual) throw new Error("No visual viewport");
        Object.defineProperty(visual, "height", { value: view - 300, configurable: true });
        visual.dispatchEvent(new Event("resize"));
      }, height);
      const book = sheet.getByRole("button", { name: text.book });
      await expect
        .poll(async () => {
          const box = await book.boundingBox();
          return box ? box.y + box.height : Infinity;
        })
        .toBeLessThanOrEqual(height - 300);
      const box = await sheet.boundingBox();
      expect(box?.y).toBeGreaterThanOrEqual(0);
    });

    test("a busy button keeps its size and sends once", async ({ page }) => {
      const button = page.getByRole("button", { name: text.twice });
      const before = await button.boundingBox();
      await button.dblclick();
      await expect(button).toHaveAttribute("aria-busy", "true");
      expect(await button.boundingBox()).toEqual(before);
      await expect(page.getByText(/^(انبعت|Sent) 1$/)).toBeVisible();
    });

    test("removing a station moves the focus to the next one", async ({ page }) => {
      const remove = (number: string) =>
        page.getByRole("button", { name: `${text.remove} ${number}` });
      await remove("21").focus();
      await page.keyboard.press("Enter");
      await expect(remove("22")).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(remove("20")).toBeFocused();
    });

    test("the offline bar follows the connection", async ({ page, context }) => {
      await page.getByRole("button", { name: text.offline, exact: true }).click();
      const bar = page.locator("[data-piece=offline] [role=status]");
      await expect(bar).toBeEmpty();
      await context.setOffline(true);
      await expect(bar).not.toBeEmpty();
      await context.setOffline(false);
      await expect(bar).toBeEmpty();
    });

    test("axe finds nothing on the page", async ({ page }) => {
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    });

    test("every target is at least 44px", async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 640 });
      const small = () =>
        page.evaluate(() => {
          const root = document.querySelector("dialog[open]") ?? document;
          return [...root.querySelectorAll("a, button, input")]
            .filter((element) => element.checkVisibility())
            .map((element) => {
              const { width, height } = element.getBoundingClientRect();
              return { name: element.outerHTML.slice(0, 120), width, height };
            })
            .filter(({ width, height }) => width < 43.9 || height < 43.9);
        });
      expect(await small()).toEqual([]);
      for (const opener of [text.openSheet, text.openDialog]) {
        await page.getByRole("button", { name: opener }).click();
        await expect(page.locator("dialog[open]")).toBeVisible();
        expect(await small()).toEqual([]);
        await page.keyboard.press("Escape");
      }
    });

    test("loses no text on a 320px phone, also at 200%", async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 640 });
      expect(await lostText(page)).toEqual([]);
      await doubleText(page);
      expect(await lostText(page)).toEqual([]);
      const sideways = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(sideways).toBeLessThanOrEqual(0);
    });

    test("the focus ring is whole on filters and the button in a sheet", async ({ page }) => {
      await page.getByRole("radio", { name: "PC" }).focus();
      await page.keyboard.press(text.towardsNext);
      const filters = page.locator("[data-piece=segmented] fieldset").first();
      expect(await missingRingSides(filters, 6)).toEqual([]);
      await page.getByRole("button", { name: text.openSheet }).click();
      await page.keyboard.press("Shift+Tab");
      const book = page.getByRole("button", { name: text.book });
      await expect(book).toBeFocused();
      expect(await missingRingSides(book, 10)).toEqual([]);
    });
  });
}

test("the sheet slides, and stands still for readers who ask for less motion", async ({ page }) => {
  await page.goto("/en/dev/ui");
  const moving = () =>
    page.evaluate(() => {
      const style = (selector: string, pseudo?: string) => {
        const element = document.querySelector(selector);
        if (!element) throw new Error(selector);
        return getComputedStyle(element, pseudo);
      };
      return {
        sheet: style(".sheet")
          .transitionDuration.split(", ")
          .some((time) => time !== "0s"),
        dialog: style(".dialog")
          .transitionDuration.split(", ")
          .some((time) => time !== "0s"),
        busy: style(".working", "::before").animationName !== "none",
        skeleton: style(".skeleton").animationName !== "none",
      };
    });
  expect(await moving()).toEqual({ sheet: true, dialog: true, busy: true, skeleton: true });
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(await moving()).toEqual({ sheet: false, dialog: false, busy: false, skeleton: false });
});

test("a filter keeps the dots of عادي inside at 200%", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/ar/dev/ui");
  await doubleText(page);
  const option = page.locator('[data-piece="segmented"] label').filter({ hasText: "عادي" });
  expect((await option.first().boundingBox())?.height).toBeGreaterThanOrEqual(54);
});
