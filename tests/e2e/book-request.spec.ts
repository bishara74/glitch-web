import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, type Route, test } from "@playwright/test";
import ar from "../../messages/ar.json";
import en from "../../messages/en.json";
import { mapSnapshot } from "../../src/features/map/snapshot";
import { fakeIds } from "../../tools/fake-ggleap/seed";
import { bookThePick } from "./helpers/booking";
import { createTestUser, deleteTestUser, queryStack, signIn, siteAddress } from "./helpers/sign-in";
import { doubleText, lostText } from "./helpers/text";

/* Sending a request and following it: every state on the dev pages, then the real stack. */

const sideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

const states = {
  waiting: "waitingTitle",
  notime: "waitingTitle",
  checking: "waitingTitle",
  confirmed: "confirmedTitle",
  racing: "confirmedTitle",
  preparing: "confirmedTitle",
  atcounter: "confirmedTitle",
  booked: "confirmedTitle",
  arrived: "confirmedTitle",
  noshow: "no_showTitle",
  refused: "refusedTitle",
  expired: "expiredTitle",
  failed: "failedTitle",
  cancelled: "cancelledTitle",
  over: "overTitle",
  notfound: "notFoundTitle",
  signedout: "signedOutTitle",
  unavailable: "unavailableTitle",
} as const;

for (const [locale, messages] of [
  ["ar", ar],
  ["en", en],
] as const) {
  test.describe(`the page of a request, ${locale}`, () => {
    for (const [state, title] of Object.entries(states)) {
      test(`${state}: axe, 320px and 200% text`, async ({ page }) => {
        await page.setViewportSize({ width: 320, height: 640 });
        await page.goto(`/${locale}/dev/book/done?state=${state}`);
        await expect(page.getByRole("heading", { level: 1 })).toHaveText(
          messages.requestPage[title],
        );
        expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
        const mine = page.getByRole("link", { name: messages.requestPage.myBookings });
        const leadsThere = ["confirmedTitle", "waitingTitle"].includes(title);
        await expect(mine).toHaveCount(leadsThere ? 1 : 0);
        expect(await lostText(page, "main")).toEqual([]);
        await doubleText(page);
        expect(await lostText(page, "main")).toEqual([]);
        expect(await sideways(page)).toBeLessThanOrEqual(0);
        for (const control of await page.locator("main").locator("a, button").all()) {
          const box = await control.boundingBox();
          expect(box?.height).toBeGreaterThanOrEqual(44);
        }
      });
    }

    test("booked: says when being late cancels it", async ({ page }) => {
      await page.goto(`/${locale}/dev/book/done?state=booked`);
      const [before = "", after = ""] = messages.requestPage.late.split(/\{count.*?\}\}/);
      await expect(
        page.getByRole("listitem").filter({ hasText: before }).filter({ hasText: after }),
      ).toContainText("15");
    });

    test("offline, it says that what it shows may be old", async ({ page, context }) => {
      await page.goto(`/${locale}/dev/book/done?state=waiting`);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await context.setOffline(true);
      await expect(page.getByText(messages.requestPage.offline)).toBeVisible();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        messages.requestPage.waitingTitle,
      );
    });

    const refusals = [
      { reason: "station_taken", named: "pc-21" },
      { reason: "too_many_requests", named: "" },
      { reason: "unavailable", named: "" },
    ] as const;

    test.describe("Book, refused", () => {
      test.skip(({ isMobile }) => !isMobile, "The phone's sheet, at its smallest");

      for (const { reason, named } of refusals) {
        test(`${reason}: says why above the button and keeps the choice`, async ({ page }) => {
          await page.emulateMedia({ reducedMotion: "reduce" });
          await page.setViewportSize({ width: 320, height: 640 });
          await page.goto(
            `/${locale}/dev/book?desk=1&d=pc&t=vip&s=20,21,22&at=20:00&len=120&answer=${reason}&named=${named}`,
          );
          await page.getByRole("button", { name: messages.book.continue, exact: true }).click();
          const sheet = page.getByRole("dialog");
          await sheet.locator("footer button").click();
          await expect(sheet.getByRole("status")).not.toBeEmpty();
          expect(new URL(page.url()).searchParams.get("s")).toBe("20,21,22");
          expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
          expect(await lostText(page, "dialog[open]")).toEqual([]);
          await doubleText(page);
          expect(await lostText(page, "dialog[open]")).toEqual([]);
        });
      }
    });

    test("Book, sent, leads to the waiting page", async ({ page, isMobile }) => {
      await page.goto(`/${locale}/dev/book?desk=1&d=pc&t=vip&s=20&answer=sent`);
      const t = messages.details;
      if (isMobile) {
        await page.getByRole("button", { name: messages.book.continue, exact: true }).click();
      }
      await page
        .getByRole("button", { name: isMobile ? t.bookStation : t.bookOneStation, exact: true })
        .click();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        messages.requestPage.waitingTitle,
      );
    });
  });
}

/** A request for another station that nobody has answered, as a lost connection leaves it. */
const leaveUnanswered = (page: Page) =>
  page.addInitScript(() => {
    const request = {
      key: "00000000-0000-4000-8000-000000000002",
      at: 0,
      choice: { stationIds: ["pc-25"], startsAt: "", endsAt: "", controllers: null },
    };
    window.sessionStorage.setItem("glitch.unanswered-booking", JSON.stringify(request));
  });

for (const [locale, messages] of [
  ["ar", ar],
  ["en", en],
] as const) {
  test.describe(`an earlier request without an answer, ${locale}`, () => {
    test.skip(({ isMobile }) => !isMobile, "The phone's sheet, at its smallest");

    for (const [answer, line] of [
      ["found", messages.requestPage.earlier],
      ["unavailable", messages.details.refused.checking_signed_in],
    ] as const) {
      test(`${answer}: says so, at 320px and 200% text`, async ({ page }) => {
        await page.emulateMedia({ reducedMotion: "reduce" });
        await page.setViewportSize({ width: 320, height: 640 });
        await leaveUnanswered(page);
        await page.goto(`/${locale}/dev/book?desk=1&d=pc&t=vip&s=20&at=20:00&answer=${answer}`);
        await page.getByRole("button", { name: messages.book.continue, exact: true }).click();
        await page.getByRole("button", { name: messages.details.bookStation, exact: true }).click();
        await expect(page.getByText(line).filter({ visible: true })).toBeVisible();
        expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
        await doubleText(page);
        const layer = answer === "found" ? "main" : "dialog[open]";
        expect(await lostText(page, layer)).toEqual([]);
      });
    }
  });
}

/** Every fetch of the next page's content, which the router makes before it changes the page. */
const onTheWay = (page: Page, handle: (route: Route) => Promise<void>) =>
  page.route("**/dev/book/done**", (route) =>
    route.request().resourceType() === "document" ? route.fallback() : handle(route),
  );

const later = (ms: number) => (route: Route) =>
  new Promise<void>((done) => setTimeout(done, ms)).then(() => route.continue());

test.describe("from ok until the request's page shows", () => {
  const t = en.details;

  async function book(page: Page, isMobile: boolean) {
    await page.goto("/en/dev/book?desk=1&d=pc&t=vip&s=20&answer=sent");
    if (isMobile) {
      await page.getByRole("button", { name: en.book.continue, exact: true }).click();
    }
    await page
      .getByRole("button", { name: isMobile ? t.bookStation : t.bookOneStation, exact: true })
      .click();
  }

  const arrived = (page: Page) =>
    expect(page.getByRole("heading", { level: 1 })).toHaveText(en.requestPage.waitingTitle, {
      timeout: 20_000,
    });

  test("a slow change: nothing moves, and Back finds a fresh map", async ({ page, isMobile }) => {
    await onTheWay(page, later(5000));
    await book(page, isMobile);
    const sending = page.getByRole("button", { name: t.submitting });
    await expect(sending).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: t.submitting })).toHaveCount(1);
    const address = page.url();
    // Where the pointer goes: a station on the map, the sheet's own controls, beside the sheet.
    const station = page.locator(".floor-map button").first();
    const box = await station.boundingBox();
    if (box) await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.click(5, 120);
    // Where the keyboard goes.
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    const inBooking = () =>
      page.evaluate(() =>
        Boolean(document.activeElement?.closest(".floor-map, aside, .sheet-body")),
      );
    for (let step = 0; step < 12; step++) {
      await page.keyboard.press("Tab");
      expect(await inBooking()).toBe(false);
    }
    // On a phone the keyboard is kept in the sheet, on its busy button; a desktop's goes on to the
    // header, whose links are not part of the booking.
    if (isMobile) await page.keyboard.press("Enter");
    await expect(sending).toBeVisible();
    expect(page.url()).toBe(address);
    await arrived(page);

    await page.goBack();
    await expect(page.locator(".floor-map")).toBeVisible();
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(sending).toHaveCount(0);
    expect(new URL(page.url()).searchParams.get("s")).toBeNull();
    await expect(page.locator("[inert]")).toHaveCount(0);
    await expect(page.getByText(/No longer free|Someone just took/)).toHaveCount(0);
  });

  test("a change that takes too long is made by loading the page", async ({ page, isMobile }) => {
    await onTheWay(page, later(60_000));
    await book(page, isMobile);
    const loaded = page.waitForRequest(
      (request) => request.resourceType() === "document" && request.url().includes("/done"),
      { timeout: 15_000 },
    );
    await loaded;
    await arrived(page);
    await page.unrouteAll({ behavior: "ignoreErrors" });
  });

  test("a failed change still arrives", async ({ page, isMobile }) => {
    await onTheWay(page, (route) => route.abort());
    await book(page, isMobile);
    await arrived(page);
  });
});

const supabase = { tag: "@supabase" };

test.describe("from Book to the staff's answer", supabase, () => {
  test.skip(process.env.SUPABASE_LOCAL !== "1", "Needs a local Supabase stack");
  test.skip(({ isMobile }) => !isMobile, "One run is enough: it brings its own bookings");
  test.describe.configure({ mode: "serial" });

  // Stations no other browser test uses.
  const seats = [
    { id: "pc-09", label: "09", device: fakeIds.machine(9) },
    { id: "pc-10", label: "10", device: fakeIds.machine(10) },
  ] as const;
  const ids = seats.map(({ id }) => id);

  async function clean() {
    const mine = "select id from public.bookings where station_ids && $1";
    await queryStack("delete from public.station_occupancy where station_id = any($1)", [ids]);
    await queryStack(`delete from public.ggleap_outbox where booking_id in (${mine})`, [ids]);
    await queryStack("delete from public.bookings where station_ids && $1", [ids]);
    await queryStack("update public.stations set ggleap_device_uuid = null where id = any($1)", [
      ids,
    ]);
  }

  // The hooks of a skipped run still run, and would take the phone run's bookings away.
  const skipped = () => !test.info().project.use.isMobile;

  test.beforeAll(async ({ request }) => {
    if (skipped()) return;
    await clean();
    for (const { id, device } of seats) {
      await queryStack("update public.stations set ggleap_device_uuid = $2 where id = $1", [
        id,
        device,
      ]);
    }
    // The map's snapshot is shared, and may be from before these stations were linked.
    await expect
      .poll(
        async () => {
          const response = await request.get(new URL("/api/map/state", siteAddress()).href);
          if (!response.ok()) return null;
          const { closedStations } = mapSnapshot.parse(await response.json());
          return closedStations.filter((id) => ids.some((mine) => mine === id));
        },
        { message: "The map snapshot exposes both linked stations", timeout: 30_000 },
      )
      .toEqual([]);
  });
  test.afterAll(async () => void (skipped() || (await clean())));

  const tomorrow = () =>
    new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(
      Date.now() + 24 * 3_600_000,
    );

  for (const [seat, answer] of [
    [seats[0], "confirm"],
    [seats[1], "refuse"],
  ] as const) {
    test(`a customer asks, staff ${answer}, and the page shows it`, async ({
      page,
      browser,
      baseURL,
    }) => {
      test.setTimeout(120_000);
      const [customer, staff] = [await createTestUser(), await createTestUser()];
      const name = `Ask ${randomUUID().slice(0, 8)}`;
      const staffContext = await browser.newContext({ baseURL });
      try {
        await queryStack(
          "update public.profiles set full_name = $2, phone_e164 = $3 where id = $1",
          [customer.id, name, "+970599000021"],
        );
        await queryStack("update public.profiles set role = 'staff' where id = $1", [staff.id]);

        const map = `/en/book?d=pc&t=regular&s=${seat.label}&day=${tomorrow()}&at=17:00&len=60`;
        await signIn(page, customer, map);
        await bookThePick(page, map);
        await expect(page).toHaveURL(/\/en\/book\/done\/[0-9a-f-]{36}$/, { timeout: 20_000 });
        const title = page.getByRole("heading", { level: 1 });
        await expect(title).toHaveText(en.requestPage.waitingTitle);
        await expect(page.getByRole("main")).toContainText("We're keeping your seats until");

        const desk = await staffContext.newPage();
        await signIn(desk, staff, "/en/admin/requests");
        await desk.goto("/en/admin/requests");
        if (answer === "confirm") {
          await desk.getByRole("button", { name: `Confirm ${name}'s request` }).click();
          // There is no ggLeap here: it is on its way, and the customer is not told "booked" yet.
          await expect(page.getByText(en.requestPage.held)).toBeVisible({ timeout: 30_000 });
          await expect(title).toHaveText(en.requestPage.waitingTitle);
          // What the outbox does once ggLeap has taken it.
          await queryStack(
            "update public.bookings set status = 'confirmed' where station_ids && $1",
            [[seat.id]],
          );
          await expect(title).toHaveText(en.requestPage.confirmedTitle, { timeout: 30_000 });
        } else {
          await desk.getByRole("button", { name: `Refuse ${name}'s request` }).click();
          await desk.getByRole("dialog").getByText("The center is closed", { exact: true }).click();
          await desk.getByRole("button", { name: "Refuse request" }).click();
          await expect(title).toHaveText(en.requestPage.refusedTitle, { timeout: 30_000 });
          await expect(page.getByRole("main")).toContainText(en.requestPage.reasons.center_closed);
        }
      } finally {
        await staffContext.close();
        await Promise.all([deleteTestUser(customer), deleteTestUser(staff)]);
      }
    });
  }
});
