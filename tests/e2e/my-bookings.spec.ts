import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import ar from "../../messages/ar.json";
import en from "../../messages/en.json";
import { mapSnapshot } from "../../src/features/map/snapshot";
import { fakeIds } from "../../tools/fake-ggleap/seed";
import { bookThePick } from "./helpers/booking";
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
      await expect(cards(page)).toHaveCount(3);
      await half(page, t.upcoming);
      await cards(page).first().getByRole("link").click();
      await expect(page).toHaveURL(new RegExp(`/${locale}/book/done/`));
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
      await first.click();
      await dialog.getByRole("button", { name: t.cancel }).click();
      await expect(cards(page)).toHaveCount(1);
      const done = t.cancelled.split(" {")[0] ?? t.cancelled;
      await expect(page.getByRole("status").filter({ hasText: done })).toBeVisible();
      await expect(page.locator("main p:focus")).toContainText(done);
      await half(page, t.past);
      await expect(cards(page)).toHaveCount(4);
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

    test("a guest reaches it from the header's sheet", async ({ page }) => {
      await page.goto(`/${locale}/dev/account/bookings?state=empty`);
      await page.locator("header button[aria-haspopup=dialog]").click();
      await expect(
        page.getByRole("dialog").getByRole("link", { name: messages.signIn.myBookings }),
      ).toHaveAttribute("href", `/${locale}/account/bookings`);
    });
  });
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

  // The hooks of a skipped run still run, and would take the phone run's bookings away.
  const skipped = () => !test.info().project.use.isMobile;

  test.beforeAll(async ({ request }) => {
    if (skipped()) return;
    await clean();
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
  test.afterAll(async () => void (skipped() || (await clean())));

  test("from Book to a cancel, and the seat is free again", async ({ page }) => {
    test.setTimeout(150_000);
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
    await page.getByLabel(signup.name).fill(`Guest ${randomUUID().slice(0, 8)}`);
    await page.getByLabel(signup.phone).fill("0599000032");
    await page.getByLabel(signup.username).fill(`g${randomUUID().slice(0, 8)}`);
    await page.getByLabel(signup.password).fill(randomUUID().slice(0, 12));
    await page.getByRole("button", { name: signup.confirm }).click();
    await expect(page).toHaveURL(/\/en\/book\/done\/[0-9a-f-]{36}$/, { timeout: 20_000 });
    expect(await taken()).toHaveLength(1);

    // What staff and the outbox do once ggLeap has taken it.
    await queryStack("update public.bookings set status = 'confirmed' where station_ids && $1", [
      [seat.id],
    ]);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      en.requestPage.confirmedTitle,
      { timeout: 30_000 },
    );
    await page.getByRole("link", { name: en.requestPage.myBookings }).click();
    await page.getByRole("button", { name: en.myBookings.cancel }).click();
    await page.getByRole("dialog").getByRole("button", { name: en.myBookings.cancel }).click();
    await expect(page.getByText(/booking is cancelled/)).toBeVisible({ timeout: 30_000 });
    await expect.poll(async () => (await taken()).length).toBe(0);
  });
});
