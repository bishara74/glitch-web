import { randomUUID } from "node:crypto";
import { type Browser, expect, type Page, test } from "@playwright/test";
import en from "../../messages/en.json";
import { mapSnapshot } from "../../src/features/map/snapshot";
import { fakeIds } from "../../tools/fake-ggleap/seed";
import { createTestUser, deleteTestUser, queryStack, signIn, siteAddress } from "./helpers/sign-in";

/* Booking without signing in, against the local stack: from Book to staff's answer. */

// Stations no other browser test uses.
const seats = [
  { id: "pc-11", label: "11", device: fakeIds.machine(11) },
  { id: "pc-12", label: "12", device: fakeIds.machine(12) },
] as const;
const ids = seats.map(({ id }) => id);
const t = en.details.signup;

async function clean() {
  const mine = "select id from public.bookings where station_ids && $1";
  await queryStack("delete from public.station_occupancy where station_id = any($1)", [ids]);
  await queryStack(`delete from public.ggleap_outbox where booking_id in (${mine})`, [ids]);
  await queryStack("delete from public.bookings where station_ids && $1", [ids]);
  await queryStack("update public.stations set ggleap_device_uuid = null where id = any($1)", [
    ids,
  ]);
}

const tomorrow = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(
    Date.now() + 24 * 3_600_000,
  );

/** From the map to the request's page, as somebody with no account. Returns its address. */
async function ask(page: Page, label: string, name: string): Promise<string> {
  const map = `/en/book?d=pc&t=regular&s=${label}&day=${tomorrow()}&at=17:00&len=60`;
  const onward = page.getByRole("button", { name: en.book.continue, exact: true });
  // For 3 seconds the page may share a map read from before this station was linked, and drop it.
  await expect(async () => {
    await page.goto(map);
    await expect(onward).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 45_000 });
  await onward.click();
  await page.getByRole("button", { name: en.details.bookStation, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(t.title, { timeout: 20_000 });
  await page.getByLabel(t.name).fill(name);
  await page.getByLabel(t.phone).fill("0599000031");
  await page.getByLabel(t.username).fill(`g${randomUUID().slice(0, 8)}`);
  await page.getByLabel(t.password).fill(randomUUID().slice(0, 12));
  await page.getByRole("button", { name: t.confirm }).click();
  await expect(page).toHaveURL(/\/en\/book\/done\/[0-9a-f-]{36}$/, { timeout: 20_000 });
  return page.url();
}

const title = (page: Page) => page.getByRole("heading", { level: 1 });

async function opensElsewhere(browser: Browser, address: string) {
  const other = await browser.newContext({ baseURL: siteAddress() });
  try {
    const page = await other.newPage();
    await page.goto(address);
    await expect(title(page)).toHaveText(en.requestPage.signedOutTitle);
  } finally {
    await other.close();
  }
}

test.describe("booking without signing in", { tag: "@supabase" }, () => {
  test.skip(process.env.SUPABASE_LOCAL !== "1", "Needs a local Supabase stack");
  test.skip(({ isMobile }) => !isMobile, "One run is enough: it brings its own bookings");
  test.describe.configure({ mode: "serial" });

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

  for (const [seat, answer] of [
    [seats[0], "confirm"],
    [seats[1], "refuse"],
  ] as const) {
    test(`a guest asks, staff ${answer}, and can send it on WhatsApp`, async ({
      page,
      browser,
    }) => {
      test.setTimeout(150_000);
      const staff = await createTestUser();
      const name = `Guest ${randomUUID().slice(0, 8)}`;
      const staffContext = await browser.newContext({ baseURL: siteAddress() });
      try {
        await queryStack("update public.profiles set role = 'staff' where id = $1", [staff.id]);
        const address = await ask(page, seat.label, name);
        await expect(title(page)).toHaveText(en.requestPage.waitingTitle);
        await opensElsewhere(browser, address);

        const desk = await staffContext.newPage();
        await signIn(desk, staff, "/en/admin/requests");
        await desk.goto("/en/admin/requests");
        if (answer === "confirm") {
          await desk.getByRole("button", { name: `Confirm ${name}'s request` }).click();
          await expect(page.getByText(en.requestPage.held)).toBeVisible({ timeout: 30_000 });
          // What the outbox does once ggLeap has taken it.
          await queryStack(
            "update public.bookings set status = 'confirmed' where station_ids && $1",
            [[seat.id]],
          );
          await expect(title(page)).toHaveText(en.requestPage.confirmedTitle, { timeout: 30_000 });
          await expect(page.getByRole("main")).toContainText(en.requestPage.loginPreparing);
          await desk.reload();
        } else {
          await desk.getByRole("button", { name: `Refuse ${name}'s request` }).click();
          await desk.getByRole("dialog").getByText("The center is closed", { exact: true }).click();
          await desk.getByRole("button", { name: "Refuse request" }).click();
          await expect(title(page)).toHaveText(en.requestPage.refusedTitle, { timeout: 30_000 });
        }
        const link = desk
          .getByRole("link", { name: en.requestsPage.whatsappFor.replace("{name}", name) })
          .first();
        await expect(link).toHaveAttribute("href", /^https:\/\/wa\.me\/970599000031\?text=/, {
          timeout: 40_000,
        });
      } finally {
        await staffContext.close();
        await deleteTestUser(staff);
      }
    });
  }
});
