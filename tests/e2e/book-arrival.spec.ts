import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import ar from "../../messages/ar.json";
import en from "../../messages/en.json";
import { doubleText, lostText } from "./helpers/text";

/*
 * A connection that drops around the press of Book. The dev page really sends over the network
 * (?answer=wire), and the test stands in for the server, so it can cut the line at any moment.
 */

type Messages = typeof en;
const picked = "d=pc&t=vip&s=20&at=20:00&len=120";

async function press(page: Page, messages: Messages, isMobile: boolean) {
  const t = messages.details;
  if (isMobile) {
    await page.getByRole("button", { name: messages.book.continue, exact: true }).click();
  }
  await page
    .getByRole("button", { name: isMobile ? t.bookStation : t.bookOneStation, exact: true })
    .click();
}

/** The sentence as it is seen: the copy for screen readers alone is not one. */
const shown = (page: Page, text: string) =>
  page.locator("p.type-note-strong").filter({ hasText: text, visible: true });
const title = (page: Page) => page.getByRole("heading", { level: 1 });
const find = (page: Page, status: "found" | "none") =>
  page.route("**/api/booking/find", (route) =>
    route.fulfill({ json: status === "found" ? { status, id: "sample" } : { status } }),
  );

/** Cuts the line while the request is on it, as a phone that loses its signal does. */
async function drop(page: Page) {
  let sent = 0;
  await page.route("**/dev/book/send", async (route) => {
    sent += 1;
    await page.context().setOffline(true);
    await route.abort("connectionreset");
  });
  return () => sent;
}

for (const [locale, messages] of [
  ["ar", ar],
  ["en", en],
] as const) {
  test.describe(`a connection dropped after Book, ${locale}`, () => {
    test.beforeEach(async ({ page }) => {
      await page.clock.install();
      await page.goto(`/${locale}/dev/book?desk=1&answer=wire&${picked}`);
    });

    test("it had arrived: its page opens by itself", async ({ page, isMobile }) => {
      const sent = await drop(page);
      await find(page, "found");
      await press(page, messages, isMobile);
      await expect(shown(page, messages.details.refused.unavailable)).toBeVisible();
      // Still on our page, with no connection.
      await page.clock.runFor(60_000);
      expect(new URL(page.url()).pathname).toBe(`/${locale}/dev/book`);
      await page.context().setOffline(false);
      await expect(title(page)).toHaveText(messages.requestPage.waitingTitle);
      await expect(page.getByText(messages.requestPage.earlier)).toHaveCount(0);
      expect(sent()).toBe(1);
    });

    test("it had not: says so, and sends nothing by itself", async ({ page, isMobile }) => {
      const sent = await drop(page);
      await find(page, "none");
      await press(page, messages, isMobile);
      await expect(shown(page, messages.details.refused.unavailable)).toBeVisible();
      await page.clock.runFor(11_000);
      await page.context().setOffline(false);
      await expect(shown(page, messages.details.refused.not_arrived)).toBeVisible();
      await page.clock.runFor(600_000);
      expect(sent()).toBe(1);
      expect(new URL(page.url()).searchParams.get("s")).toBe("20");
    });

    test("it arrived, then the line went: waits, then opens", async ({ page, isMobile }) => {
      await page.route("**/dev/book/send", async (route) => {
        await page.context().setOffline(true);
        await route.fulfill({ status: 204 });
      });
      await press(page, messages, isMobile);
      await expect(shown(page, messages.details.arrivedOffline)).toBeVisible();
      await page.clock.runFor(60_000);
      expect(new URL(page.url()).pathname).toBe(`/${locale}/dev/book`);
      await page.context().setOffline(false);
      await expect(title(page)).toHaveText(messages.requestPage.waitingTitle);
    });
  });

  test.describe(`the new sentences, ${locale}`, () => {
    test.beforeEach(async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.clock.install();
    });

    async function check(page: Page, isMobile: boolean, text: string, layer: string) {
      await expect(shown(page, text)).toBeVisible();
      // A status region that is not held still says it.
      await expect(page.locator("[role=status]").filter({ hasText: text }).first()).toBeAttached();
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      expect(await lostText(page, layer)).toEqual([]);
      await doubleText(page);
      expect(await lostText(page, layer)).toEqual([]);
      const sideways = () =>
        page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
      if (isMobile) expect(await sideways()).toBeLessThanOrEqual(0);
    }

    const narrow = (page: Page, isMobile: boolean) =>
      isMobile ? page.setViewportSize({ width: 320, height: 640 }) : Promise.resolve();

    for (const [state, query, key] of [
      ["did not arrive", "answer=lost&find=none", "not_arrived"],
      ["arrived, then offline", "answer=sent&reach=0", "arrivedOffline"],
    ] as const) {
      test(`${state}: axe, 320px and 200% text`, async ({ page, isMobile }) => {
        await narrow(page, isMobile);
        await page.goto(`/${locale}/dev/book?desk=1&${query}&${picked}`);
        await press(page, messages, isMobile);
        if (key === "not_arrived") await page.clock.runFor(16_000);
        const text =
          key === "not_arrived"
            ? messages.details.refused.not_arrived
            : messages.details.arrivedOffline;
        await check(page, isMobile, text, isMobile ? "dialog[open]" : "aside");
      });
    }

    test("arrived while choosing something else: offers it", async ({ page, isMobile }) => {
      await narrow(page, isMobile);
      await page.goto(`/${locale}/dev/book?desk=1&answer=lost&find=found&${picked}`);
      await press(page, messages, isMobile);
      const layer = isMobile ? "dialog[open]" : "aside";
      await page
        .locator(layer)
        .getByRole("button", { name: messages.details.more, exact: true })
        .click();
      // The page has taken the longer booking in before anything is looked up.
      await expect(page.locator(layer)).toContainText(/20:00.{1,6}23:00/);
      await page.clock.runFor(6_000);
      const open = page.getByRole("button", { name: messages.details.signup.openWaiting });
      await expect(open.filter({ visible: true })).toBeVisible();
      await check(page, isMobile, messages.details.refused.arrived_earlier, layer);
      await open.filter({ visible: true }).click();
      await expect(title(page)).toHaveText(messages.requestPage.waitingTitle);
    });

    test("the details screen, arrived then offline", async ({ page, isMobile }) => {
      await narrow(page, isMobile);
      await page.goto(`/${locale}/dev/book/signup?answer=sent&reach=0&login=0`);
      await page.getByLabel(messages.details.signup.name).fill("Rami Khoury");
      await page.getByLabel(messages.details.signup.phone).fill("0599123456");
      await page.getByRole("button", { name: messages.details.signup.confirm }).click();
      await check(page, isMobile, messages.details.arrivedOffline, "form");
    });
  });
}
