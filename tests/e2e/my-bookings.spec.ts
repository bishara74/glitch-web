import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, type APIRequestContext, type Locator, type Page, test } from "@playwright/test";
import ar from "../../messages/ar.json";
import en from "../../messages/en.json";
import { mapSnapshot } from "../../src/features/map/snapshot";
import { fakeIds } from "../../tools/fake-ggleap/seed";
import { bookThePick } from "./helpers/booking";
import { startGgleap } from "./helpers/ggleap";
import { openStaffDesk } from "./helpers/staff";
import { testEnv } from "./test-env";
import { queryStack, siteAddress } from "./helpers/sign-in";
import { doubleText, lostText } from "./helpers/text";

/* "My bookings": every state on the dev pages, then from a guest's Book to a cancel. */

const sideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** axe, 320px and 200% text, and controls of at least 44px. */
async function holds(page: Page, root = "main") {
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.setViewportSize({ width: 320, height: 640 });
  expect(await lostText(page, root)).toEqual([]);
  await doubleText(page);
  expect(await lostText(page, root)).toEqual([]);
  expect(await sideways(page)).toBeLessThanOrEqual(0);
  for (const control of await page.locator(root).locator("a, button").all()) {
    expect((await control.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  }
}

/** As long as a person takes to read before pressing: see `settleMs`. */
const read = (page: Page) => page.waitForTimeout(800);

const tooLate = (line: string) => new RegExp(line.split("{count")[0] ?? line);

for (const [locale, messages] of [
  ["ar", ar],
  ["en", en],
] as const) {
  const t = messages.myBookings;
  const open = async (page: Page, query = "state=list") => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`/${locale}/dev/account/bookings?${query}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(t.title);
  };
  const cards = (page: Page) => page.locator("main li[data-state]");
  const half = (page: Page, name: string) => page.getByRole("radio", { name }).check();

  test.describe(`my bookings, ${locale}`, () => {
    test("lists the upcoming and the past", async ({ page }) => {
      await open(page);
      await expect(cards(page)).toHaveCount(2);
      await half(page, t.past);
      await expect(cards(page)).toHaveCount(4);
      await half(page, t.upcoming);
      await cards(page).first().getByRole("link").click();
      await expect(page).toHaveURL(new RegExp(`/${locale}/book/done/`));
    });

    test("past: a finished one, and one nobody came for with words and a way to book", async ({
      page,
    }) => {
      await open(page);
      await half(page, t.past);
      const released = page.locator('main li[data-state="no_show"]');
      await expect(released).toContainText(t.tags.no_show);
      await expect(released).toContainText(t.noShow);
      await expect(page.locator('main li[data-state="over"]')).toHaveCount(1);
      await holds(page);
      await released.getByRole("link", { name: messages.requestPage.bookAgain }).click();
      await expect(page).toHaveURL(new RegExp(`/${locale}/book$`));
    });

    for (const state of ["list", "toolate", "empty", "guest", "signedout", "unavailable"]) {
      test(`${state}: axe, 320px and 200% text`, async ({ page }) => {
        await open(page, `state=${state}`);
        await holds(page);
      });
    }

    test("cancels after asking, and moves the card to the past half", async ({ page }) => {
      await open(page);
      const first = cards(page).first().getByRole("button", { name: t.cancel });
      await first.click();
      const dialog = page.getByRole("dialog");
      await expect(dialog.getByRole("button", { name: t.keep })).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await expect(first).toBeFocused();
      await expect(cards(page)).toHaveCount(2);
      await read(page);
      await first.click();
      await read(page);
      await dialog.getByRole("button", { name: t.cancel }).click();
      await expect(cards(page)).toHaveCount(1);
      const done = t.cancelled.split(" {")[0] ?? t.cancelled;
      await expect(page.getByRole("status").filter({ hasText: done })).toBeVisible();
      await expect(page.locator("main p:focus")).toContainText(done);
      await half(page, t.past);
      await expect(cards(page)).toHaveCount(5);
    });

    test("the question holds at 320px and 200% text", async ({ page }) => {
      await open(page);
      await cards(page).first().getByRole("button", { name: t.cancel }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await holds(page, "dialog[open]");
    });

    test("without an answer, says that it is not known", async ({ page }) => {
      await open(page, "state=list&cancel=lost");
      await cards(page).first().getByRole("button", { name: t.cancel }).click();
      await read(page);
      await page.getByRole("dialog").getByRole("button", { name: t.cancel }).click();
      await expect(page.getByText(t.problems.unknown)).toBeVisible();
      await expect(cards(page)).toHaveCount(2);
      await holds(page);
    });

    test("too late, the button is off and says why", async ({ page }) => {
      await open(page, "state=toolate");
      const off = page.getByRole("button", { name: tooLate(t.tooLate) });
      await expect(off).toHaveAttribute("aria-disabled", "true");
      await off.click({ force: true });
      await expect(page.getByRole("dialog")).toHaveCount(0);
    });

    test("offline, it is read-only and says why", async ({ page, context }) => {
      await open(page);
      await context.setOffline(true);
      await expect(page.getByText(t.offline)).toBeVisible();
      const off = page.getByRole("button", { name: t.needInternet });
      await expect(off).toHaveCount(2);
      await off.first().click({ force: true });
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await cards(page).first().getByRole("link").click();
      await expect(cards(page)).toHaveCount(2);
    });

    test("the removal question and its failure: axe, 320px and 200% text", async ({ page }) => {
      await open(page, "state=guest&forget=fails");
      await page.getByRole("button", { name: t.remove }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await holds(page, "dialog[open]");
      await read(page);
      await page.getByRole("dialog").getByRole("button", { name: t.removeConfirm }).click();
      await expect(page.getByText(t.removeFailed)).toBeVisible();
      await holds(page);
    });

    test("offline, removing is off and says why", async ({ page, context }) => {
      await open(page, "state=guest");
      await context.setOffline(true);
      const off = page.getByRole("button", { name: t.removeNeedsInternet });
      await expect(off).toHaveAttribute("aria-disabled", "true");
      await off.click({ force: true });
      await expect(page.getByRole("dialog")).toHaveCount(0);
    });

    test("a guest reaches it from the header's sheet", async ({ page }) => {
      await page.goto(`/${locale}/dev/account/bookings?state=empty`);
      await page.locator("header button[aria-haspopup=dialog]").click();
      await expect(
        page.getByRole("dialog").getByRole("link", { name: messages.signIn.myBookings }),
      ).toHaveAttribute("href", `/${locale}/account/bookings`);
    });
  });
}

/* Two quick presses in one place, with a real pointer: what is under it changes in between. */
for (const [locale, messages] of [
  ["ar", ar],
  ["en", en],
] as const) {
  const t = messages.myBookings;

  for (const width of [undefined, 320]) {
    test.describe(`a double press, ${locale}${width ? ` at ${width}px` : ""}`, () => {
      const dialog = (page: Page) => page.getByRole("dialog");
      const first = (page: Page) => page.locator("main li[data-state]").first();
      const middle = async (target: Locator) => {
        const box = await target.boundingBox();
        if (!box) throw new Error("Not on the screen");
        return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      };

      /* By the keyboard, so that the page stays scrolled where the test put it. */
      async function ask(page: Page) {
        const button = first(page).getByRole("button", { name: t.cancel });
        await button.evaluate((element: HTMLElement) => element.focus({ preventScroll: true }));
        await page.keyboard.press("Enter");
        await expect(dialog(page)).toBeVisible();
      }

      /** Opens the question with `under` lying below its answer. Returns where to press. */
      async function arrange(page: Page, answer: string, under: (page: Page) => Locator) {
        await page.emulateMedia({ reducedMotion: "reduce" });
        if (width) await page.setViewportSize({ width, height: 640 });
        await page.goto(`/${locale}/dev/account/bookings?state=list&cancel=slow`);
        await expect(first(page)).toBeVisible();
        await ask(page);
        const point = await middle(dialog(page).getByRole("button", { name: answer }));
        await page.keyboard.press("Escape");
        await expect(dialog(page)).toBeHidden();
        const behind = await middle(under(page));
        await page.evaluate((by) => window.scrollBy(0, by), behind.y - point.y);
        await ask(page);
        return point;
      }

      async function twice(page: Page, { x, y }: { x: number; y: number }, apart: number) {
        await page.mouse.click(x, y);
        await page.waitForTimeout(apart);
        await page.mouse.click(x, y);
      }

      const stayed = async (page: Page) => {
        // Long enough for a page that was asked for to arrive.
        await page.waitForTimeout(1000);
        expect(new URL(page.url()).pathname).toBe(`/${locale}/dev/account/bookings`);
      };

      for (const apart of [150, 300]) {
        test(`${apart}ms apart on "Cancel booking" does not cancel unread`, async ({ page }) => {
          const button = (at: Page) => first(at).getByRole("button", { name: t.cancel });
          await page.emulateMedia({ reducedMotion: "reduce" });
          if (width) await page.setViewportSize({ width, height: 640 });
          await page.goto(`/${locale}/dev/account/bookings?state=list`);
          await expect(first(page)).toBeVisible();
          await ask(page);
          const danger = await dialog(page).getByRole("button", { name: t.cancel }).boundingBox();
          const answer = await middle(dialog(page).getByRole("button", { name: t.cancel }));
          await page.keyboard.press("Escape");
          await expect(dialog(page)).toBeHidden();
          const behind = await middle(button(page));
          await page.evaluate((by) => window.scrollBy(0, by), behind.y - answer.y);
          await page.waitForTimeout(800);
          // A place that is the card's button now and the question's answer next. A page that
          // cannot scroll far enough leaves the two only partly over each other.
          const card = await button(page).boundingBox();
          if (!card || !danger) throw new Error("Not on the screen");
          const top = Math.max(card.y, danger.y);
          const bottom = Math.min(card.y + card.height, danger.y + danger.height);
          expect(bottom - top).toBeGreaterThan(2);
          const point = { x: answer.x, y: (top + bottom) / 2 };
          await twice(page, point, apart);
          await expect(dialog(page)).toBeVisible();
          await expect(page.locator("main li[data-state]")).toHaveCount(2);
          // Once it has been there to read, a press answers it.
          await page.waitForTimeout(800);
          await page.mouse.click(answer.x, answer.y);
          await expect(page.locator("main li[data-state]")).toHaveCount(1);
        });
      }

      const chips = (page: Page) => first(page).getByRole("list");

      test("on the answer does not open the card underneath", async ({ page }) => {
        const point = await arrange(page, t.cancel, chips);
        await page.waitForTimeout(800);
        await twice(page, point, 120);
        await stayed(page);
        await expect(page.getByRole("button", { name: t.cancelling })).toBeVisible();
      });

      test(`on "Keep it" does nothing more`, async ({ page }) => {
        const point = await arrange(page, t.keep, chips);
        await twice(page, point, 120);
        await stayed(page);
        await expect(dialog(page)).toBeHidden();
        await expect(page.locator("main li[data-state]")).toHaveCount(2);
        // Later the card takes presses again.
        await first(page).getByRole("link").click();
        await expect(page).toHaveURL(new RegExp(`/${locale}/book/done/`));
      });
    });
  }
}

test.describe("a guest books and cancels", { tag: "@supabase" }, () => {
  test.skip(process.env.SUPABASE_LOCAL !== "1", "Needs a local Supabase stack");
  test.skip(({ isMobile }) => !isMobile, "One run is enough: it brings its own bookings");

  // A station no other browser test uses.
  const seat = { id: "pc-08", label: "08", device: fakeIds.machine(8) };
  const taken = () =>
    queryStack("select 1 from public.station_occupancy where station_id = $1", [seat.id]);

  async function clean() {
    const mine = "select id from public.bookings where station_ids && $1";
    await queryStack("delete from public.station_occupancy where station_id = $1", [seat.id]);
    await queryStack(`delete from public.ggleap_outbox where booking_id in (${mine})`, [[seat.id]]);
    await queryStack("delete from public.bookings where station_ids && $1", [[seat.id]]);
    await queryStack("update public.stations set ggleap_device_uuid = null where id = $1", [
      seat.id,
    ]);
  }

  let ggleap: Awaited<ReturnType<typeof startGgleap>> | undefined;

  /**
   * One turn of the clock, which nothing turns here. The outbox is told not to wait for its next try;
   * the job itself still runs only every 30 seconds.
   */
  async function tick(request: APIRequestContext) {
    await queryStack(
      `update public.ggleap_outbox set next_attempt_at = now()
       where booking_id in (select id from public.bookings where station_ids && $1)`,
      [[seat.id]],
    );
    await request.post(new URL("/api/jobs/tick", siteAddress()).href, {
      headers: { authorization: `Bearer ${testEnv.JOB_SECRET}` },
    });
  }
  const inGgleap = (request: APIRequestContext, count: number) =>
    expect
      .poll(
        async () => {
          await tick(request);
          return (await ggleap?.bookings())?.length;
        },
        { timeout: 90_000, intervals: [3_000] },
      )
      .toBe(count);

  // The hooks of a skipped run still run, and would take the phone run's bookings away.
  const skipped = () => !test.info().project.use.isMobile;

  test.beforeAll(async ({ request }) => {
    if (skipped()) return;
    // The clock's own spec may have the fake's port for a few minutes.
    test.setTimeout(300_000);
    await clean();
    ggleap = await startGgleap(seat.device);
    await queryStack("update public.stations set ggleap_device_uuid = $2 where id = $1", [
      seat.id,
      seat.device,
    ]);
    // The map's snapshot is shared, and may be from before this station was linked.
    await expect
      .poll(
        async () => {
          const response = await request.get(new URL("/api/map/state", siteAddress()).href);
          if (!response.ok()) return null;
          const { closedStations } = mapSnapshot.parse(await response.json());
          return closedStations.some((id) => id === seat.id);
        },
        { timeout: 30_000 },
      )
      .toBe(false);
  });
  test.afterAll(async () => {
    ggleap?.close();
    if (!skipped()) await clean();
  });

  test("from Book to a cancel, and the seat is free again", async ({ page, browser, request }) => {
    test.setTimeout(300_000);
    const signup = en.details.signup;
    const tomorrow = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(
      Date.now() + 24 * 3_600_000,
    );
    await bookThePick(
      page,
      `/en/book?d=pc&t=regular&s=${seat.label}&day=${tomorrow}&at=17:00&len=60`,
    );
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(signup.title, {
      timeout: 20_000,
    });
    const name = `Guest ${randomUUID().slice(0, 8)}`;
    await page.getByLabel(signup.name).fill(name);
    await page.getByLabel(signup.phone).fill("0599000032");
    await page.getByLabel(signup.username).fill(`g${randomUUID().slice(0, 8)}`);
    await page.getByLabel(signup.password).fill(randomUUID().slice(0, 12));
    await page.getByRole("button", { name: signup.confirm }).click();
    await expect(page).toHaveURL(/\/en\/book\/done\/[0-9a-f-]{36}$/, { timeout: 20_000 });
    expect(await taken()).toHaveLength(1);

    const staff = await openStaffDesk(browser);
    try {
      await staff.desk.getByRole("button", { name: `Confirm ${name}'s request` }).click();
      await inGgleap(request, 1);
    } finally {
      await staff.close();
    }
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      en.requestPage.confirmedTitle,
      { timeout: 60_000 },
    );
    await page.getByRole("link", { name: en.requestPage.myBookings }).click();
    await page.getByRole("button", { name: en.myBookings.cancel }).click();
    await page.waitForTimeout(800);
    await page.getByRole("dialog").getByRole("button", { name: en.myBookings.cancel }).click();
    await expect(page.getByText(/booking is cancelled/)).toBeVisible({ timeout: 30_000 });
    await expect.poll(async () => (await taken()).length).toBe(0);
    // A later turn of the clock takes it out of ggLeap too.
    await inGgleap(request, 0);
  });
});
