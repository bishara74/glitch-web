// @vitest-environment node
// The real center as it is today: ggLeap lists 4 PCs and no console, and the other stations are closed.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  consoleDevice,
  consoleSchema,
  linkStatus,
  machineDevice,
  machineSchema,
  unlinkedDevices,
  type AdminStation,
} from "@/features/admin/inventory";
import { setUpTestDatabase } from "@/server/db/testing/database";
import { createSyncWorld, linkEverything, pc } from "./testing/sync-world";

const db = setUpTestDatabase();
const four = ["pc-01", "pc-02", "pc-03", "pc-04"];
let logged: ReturnType<typeof vi.spyOn>;
beforeEach(async () => {
  logged = vi.spyOn(console, "error").mockImplementation(() => {});
  await linkEverything(db);
  await db.admin("update public.stations set ggleap_device_uuid = null where id <> all ($1)", [
    four,
  ]);
});
afterEach(() => logged.mockRestore());

function createSmallCenter() {
  const world = createSyncWorld(db);
  world.edit("machines/get-all", ({ Machines }: { Machines: object[] }) => ({
    Machines: Machines.slice(0, 4),
  }));
  world.edit("consoles/get-all", () => ({ Devices: [] }));
  return world;
}

describe("a center with 4 PCs and no console", () => {
  it("both syncs run without an error, and only the 4 are open on the map", async () => {
    const world = createSmallCenter();
    await world.tick(world.outbox.job, world.sync, world.live);
    const { rows } = await db.admin<{ job: string; ok: boolean; last_error: string | null }>(
      "select job, last_ok_at is not null as ok, last_error from public.gg_sync_state order by job",
    );
    expect(rows.length).toBeGreaterThanOrEqual(2);
    for (const row of rows) expect(row).toMatchObject({ ok: true, last_error: null });

    const live = await db.admin<{ station_id: string; state: string }>(
      "select station_id, state::text from public.station_live order by station_id",
    );
    expect(live.rows).toEqual(four.map((station_id) => ({ station_id, state: "free" })));
  });

  it("the health and stations pages see 4 linked devices and 38 stations without one", async () => {
    const world = createSmallCenter();
    await world.tick(world.live);
    const machines = await db.admin("select uuid, name from public.gg_machines order by name");
    const consoles = await db.admin("select uuid, name, raw from public.gg_consoles");
    const devices = [
      ...z.array(machineSchema).parse(machines.rows).map(machineDevice),
      ...z.array(consoleSchema).parse(consoles.rows).map(consoleDevice),
    ];
    expect(devices.map(({ name }) => name)).toEqual(["PC 01", "PC 02", "PC 03", "PC 04"]);
    const { rows: stations } = await db.admin<AdminStation>("select * from public.stations");
    expect(unlinkedDevices(stations, devices)).toEqual([]);
    const count = (wanted: string) =>
      stations.filter((station) => linkStatus(station, devices) === wanted).length;
    expect([count("linked"), count("unlinked"), count("missing")]).toEqual([4, 38, 0]);
  });

  it("the 4 can be booked, by us and by staff, and the others can't", async () => {
    const world = createSmallCenter();
    await world.tick(world.live);
    const { id } = await world.book({ stations: ["pc-04"] });
    expect(await world.outbox.sendNow(id)).toEqual({ status: "confirmed" });
    await world.staffBook({ Machines: [pc(1)] });
    // Staff may still book a PC that no station has.
    await world.staffBook({ Machines: [pc(30)] });
    await world.tick(world.sync);
    expect((await world.occupied()).toSorted()).toEqual(["pc-01 booking", "pc-04 booking"]);
    for (const [station, controllers] of [
      ["pc-34", null],
      ["ps-1", 1],
    ] as const) {
      expect(await world.tryToBook({ stations: [station], controllers })).toMatchObject({
        ok: false,
        reason: "station_unavailable",
        stations: [station],
      });
    }
  });
});
