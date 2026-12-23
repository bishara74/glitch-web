// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setUpTestDatabase } from "@/server/db/testing/database";
import { createWorld } from "@/server/ggleap/testing/world";
import { fakeIds } from "../../../tools/fake-ggleap/seed";
import { createLiveSync, type LiveApi } from "./syncLive";
import { testLiveStore, testTickStore } from "./testing/store";
import { runTick } from "./tick";

const db = setUpTestDatabase();
const SECOND = 1000;

let logged: ReturnType<typeof vi.spyOn>;
beforeEach(async () => {
  logged = vi.spyOn(console, "error").mockImplementation(() => {});
  await db.admin(`
    delete from public.gg_sync_state;
    delete from public.station_live;
    delete from public.gg_machines;
    delete from public.gg_consoles;
    update public.map_status set live_at = null;
    update public.stations set ggleap_device_uuid = null;
    update private.tick_lease set tick = null, until = null;
    -- What Realtime will send to every open map, one message for each row written.
    create table private.sent (station_id text, state text);
    create function private.note_sent() returns trigger language plpgsql as $$
    begin
      insert into private.sent values (coalesce(new.station_id, old.station_id), new.state::text);
      return null;
    end $$;
    create trigger note_sent after insert or update or delete on public.station_live
      for each row execute function private.note_sent();`);
});
afterEach(() => logged.mockRestore());

const link = (station: string, device: string | null) =>
  db.admin("update public.stations set ggleap_device_uuid = $2 where id = $1", [station, device]);

/** The real client, tick and SQL against the fake ggLeap. It is 12:00, which is opening time. */
function setUp(change: (api: LiveApi) => Partial<LiveApi> = () => ({})) {
  const world = createWorld(db);
  const { clock } = world;
  const live = createLiveSync({
    api: { ...world.api, ...change(world.api) },
    store: testLiveStore(db),
    startTimer: clock.startTimer,
  });
  const store = testTickStore(db, clock);
  /** When the latest tick began. The clock moves on while it works. */
  const latest = { began: 0 };
  const tick = () => {
    latest.began = clock.time;
    return runTick({ jobs: [live], store, now: Date.now });
  };
  return {
    ...world,
    latest,
    tick,
    async nextTick(after = 30 * SECOND) {
      clock.time += after;
      return tick();
    },
    calls: () => world.count("machines/get-all") + world.count("consoles/get-all"),
  };
}

async function stations(): Promise<Record<string, string>> {
  const { rows } = await db.admin<{ station_id: string; state: string }>(
    "select station_id, state::text from public.station_live order by station_id",
  );
  return Object.fromEntries(rows.map(({ station_id, state }) => [station_id, state]));
}
async function sent(): Promise<string[]> {
  const { rows } = await db.admin<{ line: string }>(
    "with s as (delete from private.sent returning *) select concat(station_id, ' ', state) as line from s",
  );
  return rows.map(({ line }) => line).sort();
}
async function liveAt(): Promise<number | null> {
  const { rows } = await db.admin<{ at: number | null }>(
    "select extract(epoch from live_at)::float8 * 1000 as at from public.map_status",
  );
  return rows[0]?.at ?? null;
}
async function lastError(): Promise<string | null> {
  const { rows } = await db.admin<{ last_error: string | null }>(
    "select last_error from public.gg_sync_state where job = 'live'",
  );
  return rows[0]?.last_error ?? null;
}

describe("the map follows ggLeap within one tick", () => {
  it("when somebody logs in at PC 07 and out again", async () => {
    await link("pc-07", fakeIds.machine(7));
    const { control, tick, nextTick } = setUp();
    await tick();
    expect(await stations()).toEqual({ "pc-07": "free" });

    const pc = { name: "PC 07", state: "UserLoggedIn" };
    await control("machine", { ...pc, userUuid: fakeIds.testUser });
    await nextTick();
    expect(await stations()).toEqual({ "pc-07": "playing" });

    await control("machine", { name: "PC 07", state: "ReadyForUser" });
    await nextTick();
    expect(await stations()).toEqual({ "pc-07": "free" });
  });

  it("when a customer, then a guest, plays at P1", async () => {
    await link("ps-1", fakeIds.console(1));
    const { control, tick, nextTick } = setUp();
    await tick();
    expect(await stations()).toEqual({ "ps-1": "free" });
    for (const [change, state] of [
      [{ users: [fakeIds.testUser] }, "playing"],
      [{ users: [], guests: ["Guest 1"] }, "playing"],
      [{ guests: [] }, "free"],
    ] as const) {
      await control("console", { name: "PS5 1", ...change });
      await nextTick();
      expect(await stations()).toEqual({ "ps-1": state });
    }
  });

  it("when R1's linked PS4 is free, playing, then offline", async () => {
    await link("race-1", fakeIds.console(8));
    const { control, tick, nextTick } = setUp();
    await tick();
    expect(await stations()).toEqual({ "race-1": "free" });
    await control("console", { name: "R1", users: [fakeIds.testUser] });
    await nextTick();
    expect(await stations()).toEqual({ "race-1": "playing" });
    await control("console", { name: "R1", deleted: true });
    await nextTick();
    expect(await stations()).toEqual({ "race-1": "offline" });
  });
});

describe("links between stations and devices", () => {
  it("a station without a device has no row, and a device without a station is kept for staff", async () => {
    await link("pc-01", fakeIds.machine(1));
    await setUp().tick();
    expect(await stations()).toEqual({ "pc-01": "free" });
    const { rows } = await db.admin(
      `select (select count(*)::int from public.gg_machines) as machines,
              (select count(*)::int from public.gg_consoles) as consoles,
              (select array_agg(name) from public.gg_machines where station_id = 'pc-01') as linked,
              (select count(*)::int from public.gg_machines where station_id is null) as unlinked`,
    );
    expect(rows).toEqual([{ machines: 34, consoles: 8, linked: ["PC 01"], unlinked: 33 }]);
  });

  it("a station that loses its device loses its row, and one that changes it follows the new one", async () => {
    await link("pc-01", fakeIds.machine(1));
    await link("pc-02", fakeIds.machine(2));
    const { control, tick, nextTick } = setUp();
    await control("machine", { name: "PC 03", state: "UserLoggedIn", hasGuest: true });
    await tick();
    await link("pc-01", null);
    await link("pc-02", fakeIds.machine(3));
    await nextTick();
    expect(await stations()).toEqual({ "pc-02": "playing" });
  });

  it("a device ggLeap no longer returns is offline and leaves the cache, and it can come back", async () => {
    await link("ps-1", fakeIds.console(1));
    // A device that was never there.
    await link("pc-34", "00000000-0000-4000-8001-000000000099");
    const { control, tick, nextTick } = setUp();
    await tick();
    expect(await stations()).toEqual({ "pc-34": "offline", "ps-1": "free" });

    await control("console", { name: "PS5 1", deleted: true });
    await nextTick();
    expect(await stations()).toEqual({ "pc-34": "offline", "ps-1": "offline" });
    const kept = await db.admin("select 1 from public.gg_consoles where name = 'PS5 1'");
    expect(kept.count).toBe(0);

    await control("console", { name: "PS5 1", deleted: false });
    await nextTick();
    expect(await stations()).toMatchObject({ "ps-1": "free" });
  });

  it("a PC station linked to a console by mistake is offline", async () => {
    await link("pc-01", fakeIds.console(1));
    await setUp().tick();
    expect(await stations()).toEqual({ "pc-01": "offline" });
  });
});

describe("what is written", () => {
  it("is only the station that changed", async () => {
    await link("pc-01", fakeIds.machine(1));
    await link("pc-02", fakeIds.machine(2));
    await link("ps-1", fakeIds.console(1));
    const { control, tick, nextTick, latest } = setUp();
    await tick();
    expect(await sent()).toEqual(["pc-01 free", "pc-02 free", "ps-1 free"]);
    await nextTick();
    expect(await sent()).toEqual([]);
    expect(await liveAt()).toBe(latest.began);

    await control("machine", { name: "PC 02", state: "UserLoggedIn", hasGuest: true });
    // A PC that restarts is still free, so nobody has to hear about it.
    await control("machine", { name: "PC 01", state: "Restarting" });
    await nextTick();
    expect(await sent()).toEqual(["pc-02 playing"]);
  });

  it("keeps no name of a guest or a customer anywhere", async () => {
    const { control, tick } = setUp();
    await control("console", { name: "PS5 1", guests: ["Lina K."], users: [fakeIds.user(4)] });
    await tick();
    const { rows } = await db.admin<{ all: string }>(
      `select concat((select jsonb_agg(m) from public.gg_machines m),
                     (select jsonb_agg(c) from public.gg_consoles c)) as all`,
    );
    expect(rows[0]?.all).toContain("PS5 1");
    expect(rows[0]?.all).not.toMatch(/lina/i);
  });
});

describe("when ggLeap fails", () => {
  /** Both stations are free on the map, then both get a player. */
  async function bothInUse(change?: Parameters<typeof setUp>[0]) {
    await link("pc-01", fakeIds.machine(1));
    await link("ps-1", fakeIds.console(1));
    const all = setUp(change);
    await all.tick();
    all.clock.time += 30 * SECOND;
    await all.control("machine", { name: "PC 01", state: "UserLoggedIn", hasGuest: true });
    await all.control("console", { name: "PS5 1", guests: ["Guest 1"] });
    return { ...all, before: await liveAt() };
  }

  it.each([
    ["consoles/get-all", { "pc-01": "playing", "ps-1": "free" }, "consoles"],
    ["machines/get-all", { "pc-01": "free", "ps-1": "playing" }, "machines"],
  ])("only on %s, the other kind is right and live_at stays", async (endpoint, expected, name) => {
    const { control, tick, before } = await bothInUse();
    await control("fail", { endpoint, status: 400, count: 1 });
    expect(await tick()).toMatchObject({ status: "done", jobs: [{ name: "live", ok: false }] });
    expect(await stations()).toEqual(expected);
    expect(await liveAt()).toBe(before);
    expect(await lastError()).toContain(`${name}: validation`);
  });

  type Entry = Record<string, unknown>;
  type Machines = { Machines: Entry[] };
  type Devices = { Devices: Entry[] };

  it.each([
    ["an id that is no UUID", { Uuid: "Lina K." }],
    ["no id", { Uuid: null }],
    ["no name", { Name: null }],
    ["a name with half a character", { Name: "PC \ud83d" }],
    ["a name with a zero byte", { Name: "PC \0" }],
  ])("to describe one PC, which has %s, all others are still saved", async (_case, change) => {
    const { edit, tick, latest, logs } = await bothInUse();
    await link("pc-02", fakeIds.machine(2));
    edit<Machines>("machines/get-all", ({ Machines }) => ({
      Machines: Machines.map((pc) => (pc.Name === "PC 02" ? { ...pc, ...change } : pc)),
    }));
    expect(await tick()).toMatchObject({ jobs: [{ name: "live", ok: false }] });
    expect(await stations()).toEqual({ "pc-01": "playing", "pc-02": "offline", "ps-1": "playing" });
    // ggLeap did answer for both kinds, so the map is not old.
    expect(await liveAt()).toBe(latest.began);
    expect(await lastError()).toBe("Error: machines: 1 left out, unreadable");
    expect(JSON.stringify([logs, logged.mock.calls])).not.toContain("Lina");
  });

  it("to describe one console, the same", async () => {
    const { edit, tick } = await bothInUse();
    edit<Devices>("consoles/get-all", ({ Devices }) => ({
      Devices: [{ ...Devices[1], Uuid: "bad-id" }, ...Devices.toSpliced(1, 1)],
    }));
    await tick();
    expect(await stations()).toEqual({ "pc-01": "playing", "ps-1": "playing" });
    expect(await lastError()).toBe("Error: consoles: 1 left out, unreadable");
  });

  it("by naming a device twice, everything is saved, and the one in use wins", async () => {
    const { edit, tick } = await bothInUse();
    edit<Machines>("machines/get-all", ({ Machines }) => ({
      Machines: [...Machines, { ...Machines[0], State: "ReadyForUser", HasGuest: false }],
    }));
    edit<Devices>("consoles/get-all", ({ Devices }) => ({ Devices: [...Devices, ...Devices] }));
    await tick();
    expect(await stations()).toEqual({ "pc-01": "playing", "ps-1": "playing" });
    expect(await lastError()).toBe(
      "Error: machines: 1 listed more than once; consoles: 8 listed more than once",
    );
  });

  it("to describe any PC at all, that is no answer: the PCs stay as they were", async () => {
    const { edit, tick, before } = await bothInUse();
    edit<Machines>("machines/get-all", ({ Machines }) => ({
      Machines: Machines.map((pc) => ({ ...pc, Uuid: "bad-id" })),
    }));
    await tick();
    expect(await stations()).toEqual({ "pc-01": "free", "ps-1": "playing" });
    expect(await liveAt()).toBe(before);
    expect(await lastError()).toContain("machines: server");
  });

  it("again and again on consoles, the tries end in time for the PCs", async () => {
    const { control, tick, clock, latest } = await bothInUse();
    await control("fail", { endpoint: "consoles/get-all", status: 503, count: 9 });
    await tick();
    // The third wait, of 4 seconds, is cut short.
    expect(clock.waits).toEqual(expect.arrayContaining([500, 1500, 4000]));
    expect(clock.time).toBeGreaterThan(latest.began + 5 * SECOND);
    expect(await stations()).toEqual({ "pc-01": "playing", "ps-1": "free" });
    expect(await lastError()).toContain("consoles: server");
  });

  it("on both, nothing changes, and the next tick puts it right", async () => {
    const { control, tick, nextTick, latest, before } = await bothInUse();
    await control("fail", { status: 400, count: 2 });
    await tick();
    expect(await stations()).toEqual({ "pc-01": "free", "ps-1": "free" });
    expect(await liveAt()).toBe(before);
    await nextTick();
    expect(await stations()).toEqual({ "pc-01": "playing", "ps-1": "playing" });
    expect(await liveAt()).toBe(latest.began);
    expect(await lastError()).toBeNull();
  });

  it("by never answering for consoles, the PCs are still written inside the job's time", async () => {
    let hanging = false;
    const hang: LiveApi["getConsoles"] = ({ signal }) =>
      new Promise((resolve) => {
        const error = { kind: "timeout", message: "No answer" } as const;
        signal?.addEventListener("abort", () => resolve({ ok: false, error }));
        // The PCs have answered long before.
        setTimeout(() => all.clock.advance(5 * SECOND), 200);
      });
    const all = await bothInUse((api) => ({
      getConsoles: (options) => (hanging ? hang(options) : api.getConsoles(options)),
    }));
    hanging = true;
    const started = all.clock.time;
    expect(await all.tick()).toMatchObject({ status: "done", jobs: [{ ok: false }] });
    expect(all.clock.time - started).toBe(5 * SECOND);
    expect(await stations()).toEqual({ "pc-01": "playing", "ps-1": "free" });
    expect(await liveAt()).toBe(all.before);
    expect(await lastError()).toContain("consoles: timeout");
  });

  it("with our own limiter full, it is no call of ours", async () => {
    const { use, tick } = await bothInUse();
    await use(20);
    await tick();
    expect(await lastError()).toContain("rate_limited");
    const { rows } = await db.admin(
      "select calls_today::int as calls from public.gg_sync_state where job = 'live'",
    );
    // The two of the first tick.
    expect(rows).toEqual([{ calls: 2 }]);
  });
});

describe("how often", () => {
  const start = async (time: string) => {
    const all = setUp();
    all.clock.time = Date.parse(time);
    await all.tick();
    expect(all.calls()).toBe(2);
    return all;
  };
  /** The calls in the five and a half minutes after, at a tick every 30 seconds. */
  async function callsAfter({ nextTick, calls }: Awaited<ReturnType<typeof start>>) {
    const before = calls();
    for (let count = 0; count < 11; count++) await nextTick();
    return calls() - before;
  }

  it.each([
    ["in the evening", "2026-12-23T18:00:00Z"],
    ["from half an hour before opening", "2026-12-23T09:30:00Z"],
    ["until half an hour after closing", "2026-12-24T00:24:00Z"],
  ])("every 30 seconds %s", async (_when, time) => {
    expect(await callsAfter(await start(time))).toBe(22);
  });

  it.each([
    ["at 05:00", "2026-12-23T03:00:00Z"],
    ["from half an hour after closing", "2026-12-24T00:30:00Z"],
  ])("every 5 minutes %s", async (_when, time) => {
    expect(await callsAfter(await start(time))).toBe(2);
  });

  it("allows for a tick that comes a little early while closed", async () => {
    const all = await start("2026-12-23T03:00:00Z");
    all.clock.time = all.latest.began;
    await all.nextTick(270 * SECOND);
    expect(all.calls()).toBe(2);
    await all.nextTick(29 * SECOND);
    expect(all.calls()).toBe(4);
  });

  it("every 5 minutes on a closed day", async () => {
    await db.admin("insert into public.closures (date) values ('2026-12-23')");
    expect(await callsAfter(await start("2026-12-23T18:00:00Z"))).toBe(2);
  });

  it("by the offset an owner forces", async () => {
    // 11:10 by the time zone data, so closed; 12:10 with the override.
    await db.admin("update public.settings set utc_offset_override_minutes = 180");
    expect(await callsAfter(await start("2026-12-23T09:10:00Z"))).toBe(22);
  });

  it("starts again within one tick when the center opens", async () => {
    const all = await start("2026-12-23T09:29:00Z");
    await all.nextTick();
    expect(all.calls()).toBe(2);
    await all.nextTick();
    expect(all.calls()).toBe(4);
  });

  it("tries again at the next tick after a failure, also while closed", async () => {
    const all = setUp();
    all.clock.time = Date.parse("2026-12-23T03:00:00Z");
    await all.control("fail", { status: 400, count: 1 });
    await all.tick();
    expect(await liveAt()).toBeNull();
    await all.nextTick();
    expect(await liveAt()).toBe(all.latest.began);
  });

  it("is not stopped by a last sync that lies in the future", async () => {
    const all = await start("2026-12-23T03:00:00Z");
    await db.admin("update public.map_status set live_at = live_at + interval '1 hour'");
    await all.nextTick();
    expect(all.calls()).toBe(4);
  });

  it("not at all while sync_enabled is off", async () => {
    await link("pc-01", fakeIds.machine(1));
    await db.admin("update public.settings set sync_enabled = false");
    const { tick, nextTick, calls, latest } = setUp();
    expect(await tick()).toMatchObject({ jobs: [{ name: "live", ok: true, calls: 0 }] });
    expect(calls()).toBe(0);
    expect([await stations(), await liveAt()]).toEqual([{}, null]);

    await db.admin("update public.settings set sync_enabled = true");
    await nextTick();
    expect(await stations()).toEqual({ "pc-01": "free" });
    expect(await liveAt()).toBe(latest.began);
  });
});

it("reads the schedule of the days around, whatever dates owners have closed", async () => {
  await db.admin(`insert into public.closures (date)
    values ('infinity'), ('2020-01-01'), ('2026-12-22'), ('2026-12-24'), ('2027-03-01')`);
  const context = await testLiveStore(db).read(
    new Date("2026-12-23T10:00:00Z"),
    new AbortController().signal,
  );
  expect(context.schedule.closures.toSorted()).toEqual(["2026-12-22", "2026-12-24"]);
  expect(context.schedule.hours).toHaveLength(7);
});
