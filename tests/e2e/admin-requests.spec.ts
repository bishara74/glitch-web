import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import ar from "../../messages/ar.json";
import en from "../../messages/en.json";
import { fakeIds } from "../../tools/fake-ggleap/seed";
import { createTestUser, deleteTestUser, queryStack, signIn } from "./helpers/sign-in";
import { doubleText, lostText } from "./helpers/text";

/* The staff's booking requests: every state on the dev page, then staff on the real stack. */

const sideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

const smallTargets = (page: Page) =>
  page.evaluate(() => {
    const root = document.querySelector("dialog[open]") ?? document.querySelector("main");
    return [...(root?.querySelectorAll("a, button, label:has(input)") ?? [])]
      .filter((element) => element.checkVisibility())
      .map((element) => {
        const { width, height } = element.getBoundingClientRect();
        return { name: element.outerHTML.slice(0, 120), width, height };
      })
      .filter(({ width, height }) => width < 43.9 || height < 43.9);
  });

for (const [locale, messages] of [
  ["ar", ar],
  ["en", en],
] as const) {
  const words = messages.requestsPage;
  test.describe(`booking requests, ${locale}`, () => {
    test("200% text with both bars: the focused control is never covered", async ({
      page,
      context,
    }) => {
      await page.setViewportSize({ width: 320, height: 640 });
      await page.goto(`/${locale}/dev/requests?state=old`);
      await expect(page.getByText(words.liveOld)).toBeVisible();
      await doubleText(page);
      const bars = page.locator(".request-bars");
      const starts = (label: string) => new RegExp(`^${label.split("{name}")[0]}`);
      const controls = [words.refuseFor, words.noFor].map((label) =>
        page.getByRole("button", { name: starts(label) }).first(),
      );
      const clear = async (control: (typeof controls)[number]) => {
        await expect(async () => {
          const [button, foot] = await Promise.all([control.boundingBox(), bars.boundingBox()]);
          if (!button || !foot) throw new Error("not on screen");
          expect(foot.height).toBeLessThanOrEqual(640 * 0.34);
          expect(button.y).toBeGreaterThanOrEqual(0);
          expect(button.y + button.height).toBeLessThanOrEqual(foot.y + 1);
        }).toPass();
      };
      // The second bar arrives while a button low on the screen already has the focus.
      for (const control of controls) {
        await context.setOffline(false);
        await control.evaluate((element) => {
          element.blur();
          element.scrollIntoView({ block: "end" });
          element.focus({ preventScroll: true });
        });
        await context.setOffline(true);
        await expect(page.getByText(words.offline)).toBeVisible();
        await clear(control);
      }
      // And the focus arrives with both bars already there.
      for (const control of controls) {
        await control.evaluate((element) => {
          element.blur();
          element.scrollIntoView({ block: "end" });
          element.focus();
        });
        await clear(control);
      }
      const scrolling = new AxeBuilder({ page }).withRules(["scrollable-region-focusable"]);
      expect((await scrolling.analyze()).violations).toEqual([]);
    });

    test("320px: a bar never scrolls the page after a tap", async ({ page, context }) => {
      await page.setViewportSize({ width: 320, height: 640 });
      await page.goto(`/${locale}/dev/requests?state=mix`);
      const name = new RegExp(`^${words.yesFor.split("{name}")[0]}`);
      const yes = page.getByRole("button", { name });
      await expect(yes).toBeVisible();
      await yes.evaluate((element) => element.scrollIntoView({ block: "end" }));
      const where = async () => {
        // A released button is still scaling back, which moves its top edge by part of a pixel.
        await page.waitForFunction(() =>
          [...document.querySelectorAll("main li button")].every(
            (button) => button.getAnimations().length === 0,
          ),
        );
        return page.evaluate(() => [
          window.scrollY,
          ...[...document.querySelectorAll("main li button")].map(
            (button) => button.getBoundingClientRect().top,
          ),
        ]);
      };
      // A finger lands on the button and slides off: it has the focus, and nothing was sent.
      const tap = async () => {
        const box = await yes.boundingBox();
        if (!box) throw new Error("not on screen");
        await page.mouse.move(box.x + box.width / 2, box.y + 4);
        await page.mouse.down();
        await page.mouse.move(2, 2);
        await page.mouse.up();
        await expect(yes).toBeFocused();
      };
      await tap();
      const before = await where();
      await context.setOffline(true);
      await expect(page.getByText(words.offline)).toBeVisible();
      // Offline changes what the buttons say, not where the page is.
      await page.waitForTimeout(300);
      const offline = page.locator("main li button").filter({ hasText: words.offlineShort });
      await expect(offline.first()).toBeVisible();
      expect(await where()).toEqual(before);
      // And a tap while the bar is there, on a button that shows only its top above it.
      await page.evaluate(() => (document.activeElement as HTMLElement).blur());
      const [button, bars] = await Promise.all([
        yes.boundingBox(),
        page.locator(".request-bars").boundingBox(),
      ]);
      await page.evaluate((by) => window.scrollBy(0, by), (button?.y ?? 0) - (bars?.y ?? 0) + 12);
      const covered = await where();
      await tap();
      await page.waitForTimeout(300);
      expect(await where()).toEqual(covered);
    });

    test("320px: a clash leaves Refuse where it was", async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 640 });
      const drop = async (state: string) => {
        await page.goto(`/${locale}/dev/requests?state=${state}`);
        const card = page.getByRole("listitem").filter({ hasText: "K7QM4N" }).first();
        const [phone, refuse] = await Promise.all([
          card.locator('a[href^="tel:"]').boundingBox(),
          card
            .getByRole("button", { name: new RegExp(`^${words.refuseFor.split("{name}")[0]}`) })
            .boundingBox(),
        ]);
        return Math.round((refuse?.y ?? 0) - (phone?.y ?? 0));
      };
      expect(await drop("clash")).toBe(await drop("mix"));
    });

    for (const state of ["mix", "question", "clash", "late", "old", "empty", "error", "denied"]) {
      test(`${state}: axe, 320px and 200% text`, async ({ page }) => {
        await page.setViewportSize({ width: 320, height: 640 });
        await page.goto(`/${locale}/dev/requests?state=${state}`);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
        expect(await smallTargets(page)).toEqual([]);
        // The bars stick over the list, which scrolls under them: measure with them in the flow.
        await page.addStyleTag({ content: ".request-bars { position: static }" });
        expect(await lostText(page, "main")).toEqual([]);
        await doubleText(page);
        expect(await lostText(page, "main")).toEqual([]);
        expect(await sideways(page)).toBeLessThanOrEqual(0);
      });
    }

    test("the refuse dialog asks for a reason, at 320px and 200% too", async ({ page }) => {
      // Without the fade, which axe would read as too little contrast.
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.setViewportSize({ width: 320, height: 640 });
      await page.goto(`/${locale}/dev/requests`);
      const name = "رامي خليل";
      const opener = page.getByRole("button", { name: words.refuseFor.replace("{name}", name) });
      await opener.click();
      const dialog = page.getByRole("dialog", {
        name: words.refuseTitle.replace("<name></name>", name),
      });
      await expect(dialog).toContainText(words.customerSees);
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      expect(await smallTargets(page)).toEqual([]);
      await doubleText(page);
      expect(await lostText(page, "dialog[open]")).toEqual([]);
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await expect(opener).toBeFocused();
      await opener.click();
      await dialog.getByText(words.reasons.center_closed, { exact: true }).click();
      await dialog.getByRole("button", { name: words.refuseSubmit }).click();
      await expect(dialog).toBeHidden();
      await expect(page.locator("[data-result=refused]")).toHaveText(words.results.refused);
      // The card turned into its answer: the keyboard is still there.
      await expect(page.getByRole("listitem", { name })).toBeFocused();
    });

    test("confirm is one press, and offline it is read only", async ({ page, context }) => {
      await page.goto(`/${locale}/dev/requests?answer=sending`);
      const confirm = page.getByRole("button", {
        name: words.confirmFor.replace("{name}", "Sami Nasser"),
      });
      await context.setOffline(true);
      await expect(page.getByText(words.offline)).toBeVisible();
      await expect(confirm).toHaveAttribute("aria-disabled", "true");
      await context.setOffline(false);
      await confirm.click();
      await expect(page.locator("[data-result=sending]")).toHaveText(words.results.sending);
      await expect(confirm).toHaveCount(0);
    });
  });
}

const supabase = { tag: "@supabase" };

test.describe("staff answer requests", supabase, () => {
  test.skip(process.env.SUPABASE_LOCAL !== "1", "Needs a local Supabase stack");
  test.skip(({ isMobile }) => !isMobile, "One run is enough: it brings its own bookings");

  // Stations no other browser test uses.
  const seats = [
    { id: "pc-13", device: fakeIds.machine(13), name: `Confirm ${randomUUID().slice(0, 8)}` },
    { id: "pc-14", device: fakeIds.machine(14), name: `Refuse ${randomUUID().slice(0, 8)}` },
  ] as const;
  const ids = seats.map(({ id }) => id);

  async function clean() {
    const mine = "select id from public.bookings where customer_name = any($1)";
    const names = [seats.map(({ name }) => name)];
    await queryStack("delete from public.station_occupancy where station_id = any($1)", [ids]);
    await queryStack(`delete from public.ggleap_outbox where booking_id in (${mine})`, names);
    await queryStack("delete from public.bookings where customer_name = any($1)", names);
    await queryStack("update public.stations set ggleap_device_uuid = null where id = any($1)", [
      ids,
    ]);
  }

  // The hooks of a skipped run still run, and would take the phone run's bookings away.
  const skipped = () => !test.info().project.use.isMobile;

  test.beforeAll(async () => {
    if (skipped()) return;
    const start = new Date(Date.now() + 24 * 3_600_000);
    start.setUTCHours(15, 0, 0, 0);
    const end = new Date(start.getTime() + 3_600_000);
    for (const [index, { id, device, name }] of seats.entries()) {
      await queryStack("update public.stations set ggleap_device_uuid = $2 where id = $1", [
        id,
        device,
      ]);
      await queryStack("select private.book_stations($1, $2, $3, $4, $5, $6, null, null, null)", [
        randomUUID(),
        [id],
        start,
        end,
        name,
        `+97059900001${index}`,
      ]);
    }
    const made = await queryStack("select 1 from public.bookings where station_ids && $1", [ids]);
    expect(made, "both requests were made").toHaveLength(seats.length);
  });
  test.afterAll(async () => void (skipped() || (await clean())));

  test("a customer is turned away, and staff confirm one and refuse one", async ({ page }) => {
    test.setTimeout(90_000);
    const path = "/en/admin/requests";
    const [customer, staff] = [await createTestUser(), await createTestUser()];
    try {
      await queryStack("update public.profiles set role = 'staff' where id = $1", [staff.id]);
      await signIn(page, customer, path);
      await page.goto(path);
      await expect(page.getByRole("heading", { name: "Staff only" })).toBeVisible();

      await page.context().clearCookies();
      await signIn(page, staff, path);
      await page.goto(path);
      const [yes, no] = seats;
      await page.getByRole("button", { name: `Confirm ${yes.name}'s request` }).click();
      // Without ggLeap it is on its way; with it, it is there.
      await expect(
        page.getByRole("listitem", { name: yes.name }).locator("[data-result]"),
      ).toHaveAttribute("data-result", /^(confirmed|sending)$/, { timeout: 30_000 });

      await page.getByRole("button", { name: `Refuse ${no.name}'s request` }).click();
      await page.getByRole("dialog").getByText("The center is closed", { exact: true }).click();
      await page.getByRole("button", { name: "Refuse request" }).click();
      await expect(page.getByRole("listitem", { name: no.name })).toContainText(
        en.requestsPage.results.refused,
        { timeout: 30_000 },
      );

      const rows = await queryStack<{ customer_name: string; status: string }>(
        "select customer_name, status from public.bookings where customer_name = any($1)",
        [seats.map(({ name }) => name)],
      );
      const status = Object.fromEntries(rows.map((row) => [row.customer_name, row.status]));
      expect(status[yes.name]).toMatch(/^(confirmed|pending_sync)$/);
      expect(status[no.name]).toBe("refused");
    } finally {
      await Promise.all([deleteTestUser(customer), deleteTestUser(staff)]);
    }
  });
});
