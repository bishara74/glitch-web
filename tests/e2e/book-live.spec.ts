import { type Browser, expect, type Page, test } from "@playwright/test";
import { mapSnapshot } from "../../src/features/map/snapshot";
import { fakeIds } from "../../tools/fake-ggleap/seed";
import { queryStack, siteAddress } from "./helpers/sign-in";

/* The booking page against the local stack: what one person books, another sees. */

const stations = [
  { id: "pc-05", label: "05", device: fakeIds.machine(5) },
  { id: "pc-06", label: "06", device: fakeIds.machine(6) },
];
const [first, second] = stations as [(typeof stations)[number], (typeof stations)[number]];

/* Linked as the live job would want them, so that a tick in another test changes nothing. */
async function link(linked: boolean) {
  for (const { id, device } of stations) {
    await queryStack("update public.stations set ggleap_device_uuid = $2 where id = $1", [
      id,
      linked ? device : null,
    ]);
  }
  await queryStack("delete from public.station_live where station_id = any($1)", [
    stations.map(({ id }) => id),
  ]);
}

const release = () =>
  queryStack("delete from public.station_occupancy where station_id = any($1)", [
    stations.map(({ id }) => id),
  ]);

/** A staff block from now on, long enough to cover whatever window the page shows. */
const block = (station: string) =>
  queryStack(
    `insert into public.station_occupancy (station_id, during, kind)
     values ($1, tstzrange(date_trunc('minute', now()), date_trunc('minute', now()) + interval '72 hours'), 'block')`,
    [station],
  );

async function visit(browser: Browser, prepare?: (page: Page) => Promise<void>): Promise<Page> {
  const context = await browser.newContext({
    baseURL: siteAddress(),
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  await prepare?.(page);
  await page.goto("/en/book?d=pc&t=regular");
  await expect(page.locator(".floor-map")).toBeVisible();
  return page;
}

const seat = (page: Page, label: string, state: "free" | "booked") =>
  page.getByRole("button", { name: new RegExp(`^Station ${label},.*, ${state}`) });

test.describe("the live booking page", { tag: "@supabase" }, () => {
  test.describe.configure({ mode: "serial" });
  test.skip(process.env.SUPABASE_LOCAL !== "1", "Needs a local Supabase stack");
  test.skip(({ isMobile }) => !isMobile, "One run is enough: it brings its own phones");

  test.beforeAll(async ({ request }) => {
    await release();
    await link(true);
    // An earlier browser test can leave a shared snapshot from before these stations were linked.
    // Wait for the fixture to reach the Data API before measuring delivery over Realtime.
    await expect
      .poll(
        async () => {
          const response = await request.get(new URL("/api/map/state", siteAddress()).href);
          if (!response.ok()) return null;
          const { closedStations } = mapSnapshot.parse(await response.json());
          return closedStations.filter((id) => stations.some((station) => station.id === id));
        },
        { message: "The map snapshot exposes both linked test stations", timeout: 10_000 },
      )
      .toEqual([]);
  });
  test.afterAll(async () => {
    await release();
    await link(false);
  });
  test.afterEach(async () => void (await release()));

  test("shows a change in a second browser within 2 seconds", async ({ browser }) => {
    const [one, two] = [await visit(browser), await visit(browser)];
    for (const page of [one, two]) await expect(seat(page, first.label, "free")).toBeVisible();
    // The channel is up a moment after the page is; a change before then comes with the next read.
    await two.waitForTimeout(8000);
    // With the reads cut off, only Realtime can bring the change.
    for (const page of [one, two]) {
      await page.route("**/api/map/state", (route) => route.abort());
    }

    await block(first.id);
    await expect(seat(two, first.label, "booked")).toBeVisible({ timeout: 2000 });
    await expect(seat(one, first.label, "booked")).toBeVisible({ timeout: 2000 });

    await release();
    await expect(seat(two, first.label, "free")).toBeVisible({ timeout: 2000 });
  });

  test("takes a station out of a selection when somebody else books it", async ({ browser }) => {
    let firstRead: Promise<unknown> | undefined;
    const page = await visit(browser, async (page) => {
      // The feed asks for the map once the page has hydrated; before that, a click does nothing.
      firstRead = page.waitForRequest("**/api/map/state", { timeout: 10_000 });
      firstRead.catch(() => {}); // The await below reports it, also if the visit fails first.
    });
    await firstRead;
    await seat(page, second.label, "free").click();
    await expect(page.getByText("1 station picked").filter({ visible: true })).toBeVisible();
    await page.waitForTimeout(3000);
    await block(second.id);
    await expect(page.getByRole("status").filter({ hasText: second.label })).toBeVisible();
    await expect(page.getByText("No stations yet").filter({ visible: true })).toBeVisible();
    expect(new URL(page.url()).searchParams.get("s")).toBeNull();
  });

  test("shows a change within 30 seconds with the socket blocked", async ({ browser }) => {
    test.setTimeout(90_000);
    const page = await visit(browser, (page) =>
      page.routeWebSocket(/\/realtime\//, (socket) => void socket.close()),
    );
    await expect(seat(page, first.label, "free")).toBeVisible();
    // Past the catch-up read at 6 seconds, so that the next read on its timer has to bring it.
    await page.waitForTimeout(8000);
    await block(first.id);
    await expect(seat(page, first.label, "booked")).toBeVisible({ timeout: 30_000 });
  });

  test("shows the booking page itself at home, in both languages", async ({ browser }) => {
    const page = await visit(browser);
    for (const [locale, title] of [
      ["ar", "اختار محطتك"],
      ["en", "Pick your station."],
    ] as const) {
      await page.goto(`/${locale}`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
      await expect(page.locator(".floor-map")).toBeVisible();
      await expect(page.locator("[data-day-button=map]")).toBeVisible();
    }
  });

  test("says when the map is old and when the line is gone", async ({ browser }) => {
    await queryStack("update public.map_status set live_at = now()", []);
    let firstRead: Promise<unknown> | undefined;
    const page = await visit(browser, async (page) => {
      // The feed asks for the map once its timers run; before that, moving the clock does nothing.
      firstRead = page.waitForRequest("**/api/map/state", { timeout: 10_000 });
      firstRead.catch(() => {}); // The await below reports it, also if the visit fails first.
      await page.clock.install();
      await page.routeWebSocket(/\/realtime\//, (socket) => void socket.close());
      await page.route("**/api/map/state", (route) => route.abort());
    });
    await firstRead;
    await page.clock.runFor("08:00");
    await expect(
      page
        .getByText(/^(Last updated \d+ minutes ago|We couldn't update)/)
        .filter({ visible: true }),
    ).toBeVisible();

    await page.context().setOffline(true);
    await expect(page.getByText("You're offline. What you see may be out of date.")).toBeVisible();
    await page.context().setOffline(false);
  });
});
