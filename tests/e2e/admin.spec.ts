import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { fakeIds } from "../../tools/fake-ggleap/seed";
import {
  createTestUser,
  deleteTestUser,
  queryStack,
  signIn,
  type TestUser,
} from "./helpers/sign-in";

const stationsPath = "/en/admin/stations";
const healthPath = "/en/admin/health";

async function userWithRole(role: "customer" | "staff" | "owner") {
  const user = await createTestUser();
  try {
    await queryStack("update public.profiles set role = $2 where id = $1", [user.id, role]);
    return user;
  } catch (error) {
    await deleteTestUser(user);
    throw error;
  }
}

async function mapping(id: string) {
  const [station] = await queryStack<{ ggleap_device_uuid: string | null; active: boolean }>(
    "select ggleap_device_uuid, active from public.stations where id = $1",
    [id],
  );
  return station;
}

async function editStation(page: Page, label: string) {
  await page.getByRole("button", { name: `Edit station ${label}`, exact: true }).click();
  return page.getByRole("dialog");
}

test.describe("station and system health administration", { tag: "@supabase" }, () => {
  test.skip(process.env.SUPABASE_LOCAL !== "1", "Needs a local Supabase stack");

  test("customers and visitors cannot enter the admin; staff can view but cannot edit", async ({
    page,
  }) => {
    for (const path of [stationsPath, healthPath]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { name: "Staff only" })).toBeVisible();
    }

    const customer = await userWithRole("customer");
    let staff: TestUser | undefined;
    try {
      staff = await userWithRole("staff");
      await signIn(page, customer, stationsPath);
      for (const path of [stationsPath, healthPath]) {
        await page.goto(path);
        await expect(page.getByRole("heading", { name: "Staff only" })).toBeVisible();
      }
      await page.context().clearCookies();
      await signIn(page, staff, stationsPath);
      await expect(page.getByRole("heading", { name: "Stations", exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "Edit station 01" })).toHaveCount(0);
      await page.goto(healthPath);
      await expect(page.getByRole("heading", { name: "System health" })).toBeVisible();
    } finally {
      await Promise.all([deleteTestUser(customer), ...(staff ? [deleteTestUser(staff)] : [])]);
    }
  });

  test("an owner links compatible devices, handles conflicting saves, and sees unlinked devices and job health", async ({
    page,
    isMobile,
  }) => {
    // The two projects share these inventory fixtures. Exercise their mutations once.
    test.skip(isMobile, "The desktop run owns the shared database fixtures");
    test.setTimeout(60_000);
    const machine = fakeIds.machine(34);
    const racing = fakeIds.console(8);
    const stationIds = ["pc-01", "pc-02", "race-1"];
    const links = await Promise.all(stationIds.map(mapping));
    test.skip(
      links.some((station) => station?.ggleap_device_uuid !== null || !station.active),
      "Needs three unlinked, active test stations",
    );
    const used = await queryStack(
      "select id from public.stations where ggleap_device_uuid in ($1, $2)",
      [machine, racing],
    );
    test.skip(used.length !== 0, "The fake devices must not already be linked");

    let owner: TestUser | undefined;
    let machineInserted = false;
    let racingInserted = false;
    const job = `test-${randomUUID()}`;
    const lastRun = "2026-12-23T12:34:00Z";
    const lastOk = "2026-12-23T12:33:00Z";
    try {
      // The real-clock E2E test also polls the fake ggLeap server. Use devices that it returns,
      // so a concurrent tick cannot remove these fixtures. Leave existing cache rows alone.
      machineInserted =
        (
          await queryStack(
            `insert into public.gg_machines (uuid, name, state, raw, synced_at)
         values ($1, 'PC 34', 'ReadyForUser', '{}', now()) on conflict do nothing returning uuid`,
            [machine],
          )
        ).length > 0;
      racingInserted =
        (
          await queryStack(
            `insert into public.gg_consoles (uuid, name, in_use, users, guests, raw, synced_at)
         values ($1, 'R1', false, '{}', 0, '{"Type":"Ps4"}', now())
         on conflict do nothing returning uuid`,
            [racing],
          )
        ).length > 0;
      await queryStack(
        `insert into public.gg_sync_state (job, last_run_at, last_ok_at, last_error)
         values ($1, $2, $3, 'Test job error')`,
        [job, lastRun, lastOk],
      );
      owner = await userWithRole("owner");
      await signIn(page, owner, healthPath);
      await expect(page.getByRole("heading", { name: "System health" })).toBeVisible();
      await expect(page.getByText("PC 34", { exact: true })).toBeVisible();
      const jobRow = page
        .getByRole("row")
        .filter({ has: page.getByRole("rowheader", { name: job }) });
      await expect(jobRow.getByText("Test job error", { exact: true })).toBeVisible();
      expect(
        await jobRow
          .locator("time")
          .evaluateAll((times) =>
            times.map((time) => new Date(time.getAttribute("datetime") ?? "").toISOString()),
          ),
      ).toEqual([new Date(lastRun).toISOString(), new Date(lastOk).toISOString()]);

      const desktop = page.viewportSize();
      if (!desktop) throw new Error("The desktop test must have a viewport");
      for (const width of [320, 390]) {
        await page.setViewportSize({ width, height: 844 });
        const region = page
          .getByRole("region", { name: "Background jobs", exact: true })
          .and(page.locator("div[role=region]"));
        await expect(jobRow.getByText("Last run", { exact: true })).toBeVisible();
        await expect(jobRow.getByText("Last success", { exact: true })).toBeVisible();
        await expect(jobRow.getByText("Failed", { exact: true })).toBeVisible();
        await expect(jobRow.getByText("Test job error", { exact: true })).toBeVisible();
        expect(await region.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(
          1,
        );
        const cells = await jobRow.locator("time, bdi").evaluateAll((elements) =>
          elements.map((element) => {
            const bounds = element.getBoundingClientRect();
            return { left: bounds.left, right: bounds.right };
          }),
        );
        expect(cells).toHaveLength(4);
        for (const cell of cells) {
          expect(cell.left).toBeGreaterThanOrEqual(0);
          expect(cell.right).toBeLessThanOrEqual(width);
        }
      }
      await page.setViewportSize(desktop);

      await page.goto(stationsPath);
      const first = await editStation(page, "01");
      const firstDevice = first.getByLabel("Linked ggLeap device");
      await expect(firstDevice.locator(`option[value="${racing}"]`)).toHaveCount(0);
      await firstDevice.selectOption(machine);
      await first.getByLabel("Active", { exact: true }).uncheck();

      // Two forms saw the same unlinked device. The unique database link decides who wins.
      const secondPage = await page.context().newPage();
      try {
        await secondPage.goto(stationsPath);
        const second = await editStation(secondPage, "02");
        await second.getByLabel("Linked ggLeap device").selectOption(machine);

        await first.getByRole("button", { name: "Save changes" }).click();
        await page.getByRole("button", { name: "Confirm change", exact: true }).click();
        await expect(page.getByText("Changes saved.", { exact: true })).toBeVisible();
        await expect
          .poll(() => mapping("pc-01"))
          .toEqual({ ggleap_device_uuid: machine, active: false });

        await second.getByRole("button", { name: "Save changes" }).click();
        await expect(second.getByRole("status")).toHaveText(
          "That device is already linked. Close this form and choose another device.",
        );
        expect(await mapping("pc-02")).toEqual({ ggleap_device_uuid: null, active: true });
      } finally {
        await secondPage.close();
      }

      await page.reload();
      const race = await editStation(page, "R1");
      const raceDevice = race.getByLabel("Linked ggLeap device");
      await expect(raceDevice.locator(`option[value="${machine}"]`)).toHaveCount(0);
      await raceDevice.selectOption(racing);
      await race.getByRole("button", { name: "Save changes" }).click();
      await expect(page.getByText("Changes saved.", { exact: true })).toBeVisible();
      await expect
        .poll(() => mapping("race-1"))
        .toEqual({ ggleap_device_uuid: racing, active: true });

      await page.reload();
      const unlink = await editStation(page, "R1");
      await unlink.getByLabel("Linked ggLeap device").selectOption("");
      await unlink.getByRole("button", { name: "Save changes" }).click();
      await page.getByRole("button", { name: "Confirm change", exact: true }).click();
      await expect(page.getByText("Changes saved.", { exact: true })).toBeVisible();
      await expect
        .poll(() => mapping("race-1"))
        .toEqual({ ggleap_device_uuid: null, active: true });
    } finally {
      await queryStack(
        `update public.stations set ggleap_device_uuid = null, active = true
         where id = any($1::text[]) and (ggleap_device_uuid is null or ggleap_device_uuid in ($2, $3))
           and (ggleap_device_uuid is not null or not active)`,
        [stationIds, machine, racing],
      );
      await queryStack("delete from public.gg_sync_state where job = $1", [job]);
      if (machineInserted)
        await queryStack("delete from public.gg_machines where uuid = $1", [machine]);
      if (racingInserted)
        await queryStack("delete from public.gg_consoles where uuid = $1", [racing]);
      if (owner) await deleteTestUser(owner);
    }
  });
});
