// @vitest-environment node
// Check-in, no-shows and bookings that are over: our jobs, the real SQL and the fake ggLeap on one clock.
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BookArguments } from "@/server/booking/testing/calls";
import { setUpTestDatabase } from "@/server/db/testing/database";
import { fakeIds } from "../../../tools/fake-ggleap/seed";
import { createSyncWorld, linkEverything, MINUTE, pc, SECOND } from "./testing/sync-world";
import type { Job } from "./tick";

// Each test is many ticks, and `pnpm check` runs beside other work.
vi.setConfig({ testTimeout: 30_000 });

const db = setUpTestDatabase();
let logged: ReturnType<typeof vi.spyOn>;
beforeEach(async () => {
  logged = vi.spyOn(console, "error").mockImplementation(() => {});
  await linkEverything(db);
});
afterEach(() => logged.mockRestore());

/** 20:00 in Bethlehem, when the booking begins. It ends at 22:00. */
const start = Date.parse("2026-12-23T18:00:00Z");
const end = start + 120 * MINUTE;
const deadline = start + 15 * MINUTE;

function setUp(change?: Parameters<typeof createSyncWorld>[1]) {
  const world = createSyncWorld(db, change);
  const { clock, control } = world;
  /** One tick at exactly this time. Jobs that are named run, whether or not they are due. */
  const tickAt = async (time: number, ...jobs: Job[]) => {
    clock.time = time;
    if (jobs.length > 0) await world.db.admin("delete from public.gg_sync_state");
    return world.tick(...(jobs.length > 0 ? jobs : [world.live, world.sync, world.visits]));
  };
  const statusOf = async (id: string) => (await world.row(id)).status;
  return {
    ...world,
    tickAt,
    statusOf,
    /** Ticks every 30 seconds, both ends included. */
    async run(from: number, to: number) {
      for (let time = from; time <= to; time += 30 * SECOND) await tickAt(time);
    },
    /** A booking that ggLeap has, made hours before. */
    async confirmed(changes: Partial<BookArguments> = {}) {
      const booking = await world.book(changes);
      expect(await world.outbox.sendNow(booking.id)).toEqual({ status: "confirmed" });
      return booking.id;
    },
    logIn: (n: number) =>
      control("machine", {
        name: `PC ${String(n).padStart(2, "0")}`,
        state: "UserLoggedIn",
        hasGuest: true,
      }),
    logOut: (n: number) =>
      control("machine", { name: `PC ${String(n).padStart(2, "0")}`, state: "ReadyForUser" }),
    /** Sends the order of the trigger, whose clock is the real one. */
    async send() {
      await db.admin(
        "update public.ggleap_outbox set next_attempt_at = '2026-12-23' where status = 'queued'",
      );
      await world.tick(world.outbox.job);
    },
    async onMap(station: string) {
      const { rows } = await db.admin<{ state: string; until: number | null }>(
        `select state::text, extract(epoch from busy_until)::float8 * 1000 as until
         from public.station_live where station_id = $1`,
        [station],
      );
      return rows[0];
    },
    async deletions() {
      const lines = await world.orders();
      return lines.filter((line) => line.startsWith("delete"));
    },
  };
}
type World = ReturnType<typeof setUp>;

describe("checking in", () => {
  it.each([
    ["a second too early", -10 * MINUTE - SECOND, "confirmed"],
    ["10 minutes before the start", -10 * MINUTE, "checked_in"],
    ["at the start", 0, "checked_in"],
    ["at the deadline", 15 * MINUTE, "checked_in"],
  ])("somebody who sits down %s", async (_when, offset, status) => {
    const world = setUp();
    const id = await world.confirmed();
    await world.tickAt(start + offset - 30 * SECOND, world.live);
    await world.logIn(1);
    await world.tickAt(start + offset, world.live);
    expect(await world.row(id)).toMatchObject({
      status,
      checked_in_at: status === "confirmed" ? null : new Date(start + offset),
    });
  });

  it.each([
    ["a PC", {}, "pc-01", "machine", { name: "PC 01", state: "UserLoggedIn", hasGuest: true }],
    [
      "a PS5",
      { stations: ["ps-1"], controllers: 2 },
      "ps-1",
      "console",
      { name: "PS5 1", guests: ["Guest"] },
    ],
    [
      "the racing seat",
      { stations: ["race-1"] },
      "race-1",
      "console",
      { name: "R1", users: [fakeIds.testUser] },
    ],
  ])("on %s shows on the map at once, until the end", async (_kind, ask, station, kind, state) => {
    const world = setUp();
    const id = await world.confirmed(ask);
    await world.tickAt(start, world.live);
    expect(await world.onMap(station)).toEqual({ state: "free", until: null });
    await world.control(kind, state);
    await world.tickAt(start + 30 * SECOND, world.live);
    expect(await world.statusOf(id)).toBe("checked_in");
    expect(await world.onMap(station)).toEqual({ state: "playing", until: end });
    // The next reading says the same, and after the end nobody has the seat.
    await world.tickAt(start + 60 * SECOND, world.live);
    expect(await world.onMap(station)).toEqual({ state: "playing", until: end });
    await world.tickAt(end, world.live);
    expect(await world.onMap(station)).toEqual({ state: "playing", until: null });
  });

  it("one of several seats is enough", async () => {
    const world = setUp();
    const id = await world.confirmed({ stations: ["pc-01", "pc-02", "pc-03"] });
    await world.tickAt(start, world.live);
    await world.logIn(3);
    await world.tickAt(start + 30 * SECOND);
    expect(await world.statusOf(id)).toBe("checked_in");
    await world.run(deadline, deadline + MINUTE);
    expect(await world.occupied()).toHaveLength(3);
    expect(await world.onMap("pc-01")).toEqual({ state: "free", until: null });
  });

  it("somebody who came and went before the deadline is no no-show", async () => {
    const world = setUp();
    const id = await world.confirmed();
    await world.tickAt(start, world.live);
    await world.logIn(1);
    await world.tickAt(start + MINUTE, world.live);
    await world.logOut(1);
    await world.run(start + 2 * MINUTE, deadline + 3 * MINUTE);
    expect(await world.statusOf(id)).toBe("checked_in");
  });

  it("a walk-in has no end on the map", async () => {
    const world = setUp();
    await world.tickAt(start, world.live);
    await world.logIn(9);
    await world.tickAt(start + 30 * SECOND, world.live);
    expect(await world.onMap("pc-09")).toEqual({ state: "playing", until: null });
  });

  it("when it breaks, the live state is saved, and the visits job finds the arrival again", async () => {
    const world = setUp();
    const id = await world.confirmed();
    await world.tickAt(start, world.live);
    await db.admin("alter function public.check_in_arrivals(timestamptz) rename to gone");
    await world.logIn(1);
    await world.tickAt(start + MINUTE, world.live);
    expect(await world.onMap("pc-01")).toEqual({ state: "playing", until: null });
    expect(await world.lastError("live")).toContain("check-in");
    await world.logOut(1);
    await world.run(start + 2 * MINUTE, deadline + 3 * MINUTE);
    expect(await world.row(id)).toMatchObject({
      status: "checked_in",
      checked_in_at: new Date(start + MINUTE),
    });
  });
});

describe("two bookings back to back on one seat", () => {
  /** Until 20:00 somebody else has PC 01, and is there. */
  async function busySeat(world: World) {
    const before = await world.confirmed({
      startsAt: new Date(start - 60 * MINUTE),
      endsAt: new Date(start),
    });
    const after = await world.confirmed();
    await world.tickAt(start - 60 * MINUTE, world.live);
    await world.logIn(1);
    await world.tickAt(start - 59 * MINUTE, world.live);
    expect(await world.statusOf(before)).toBe("checked_in");
    return { before, after };
  }
  async function logInAgain(world: World, at: number) {
    await world.logOut(1);
    await world.tickAt(at - 30 * SECOND, world.live);
    await world.logIn(1);
    await world.tickAt(at, world.live);
  }

  it("logging in again before the end does not check in the next one", async () => {
    const world = setUp();
    const { after } = await busySeat(world);
    await logInAgain(world, start - 5 * MINUTE);
    expect(await world.statusOf(after)).toBe("confirmed");
    // Also not later, when the first one was ended in ggLeap and has no seat any more.
    const uuid = String(
      (
        await world.db.admin<{ uuid: string }>(
          "select ggleap_booking_uuid as uuid from public.bookings where status = 'checked_in'",
        )
      ).rows[0]?.uuid,
    );
    await world.staffChange(uuid, { deleted: true });
    await world.tickAt(start - 4 * MINUTE);
    await world.tickAt(start - 3 * MINUTE);
    expect(await world.occupied()).toEqual(["pc-01 booking"]);
    expect(await world.statusOf(after)).toBe("confirmed");
  });

  it("from the start on it does", async () => {
    const world = setUp();
    const { before, after } = await busySeat(world);
    await logInAgain(world, start);
    await world.tickAt(start, world.visits);
    expect(await world.statusOf(before)).toBe("completed");
    expect(await world.statusOf(after)).toBe("checked_in");
  });

  it("one long session is of both, from 5 minutes after the second start", async () => {
    const world = setUp();
    const { after } = await busySeat(world);
    await world.run(start, start + 5 * MINUTE - 30 * SECOND);
    expect(await world.statusOf(after)).toBe("confirmed");
    await world.tickAt(start + 5 * MINUTE, world.live);
    expect(await world.statusOf(after)).toBe("checked_in");
    await world.logOut(1);
    await world.run(deadline - 30 * SECOND, deadline + MINUTE);
    expect(await world.statusOf(after)).toBe("checked_in");
    expect(await world.deletions()).toEqual([]);
  });

  it.each([
    ["a second before the 5 minutes, checks nobody in", 5 * MINUTE - SECOND, "no_show"],
    ["at the 5 minutes, has come", 5 * MINUTE, "checked_in"],
  ])("a session that is over %s", async (_when, offset, status) => {
    const world = setUp();
    const { after } = await busySeat(world);
    await world.tickAt(start + 4 * MINUTE);
    await world.logOut(1);
    await world.tickAt(start + offset);
    await world.run(deadline, deadline + MINUTE);
    expect(await world.statusOf(after)).toBe(status);
  });

  it("the second customer sits down while the first still has the seat, and the PC restarts", async () => {
    const world = setUp();
    const { after } = await busySeat(world);
    await world.logOut(1);
    await world.tickAt(start - 20 * MINUTE);
    await world.logIn(1);
    await world.tickAt(start - 8 * MINUTE);
    expect(await world.statusOf(after)).toBe("confirmed");
    await world.run(start + 4 * MINUTE, start + 6 * MINUTE);
    await world.logOut(1);
    await world.run(deadline, deadline + MINUTE);
    expect(await world.statusOf(after)).toBe("checked_in");
    expect(await world.occupied()).toContain("pc-01 booking");
    expect(await world.deletions()).toEqual([]);
  });

  it("a deadline before the 5 minutes: who is there at that moment has come", async () => {
    await db.admin("update public.settings set no_show_minutes = 3");
    const world = setUp();
    const { after } = await busySeat(world);
    await world.run(start, start + 3 * MINUTE - 30 * SECOND);
    expect(await world.statusOf(after)).toBe("confirmed");
    await world.tickAt(start + 3 * MINUTE, world.live);
    await world.logOut(1);
    await world.run(start + 3 * MINUTE + 30 * SECOND, start + 5 * MINUTE);
    expect(await world.statusOf(after)).toBe("checked_in");
  });

  it.each([
    ["4 minutes after the start, nobody came", 4 * MINUTE, "no_show"],
    ["6 minutes after it, the session counts as still running", 6 * MINUTE, "checked_in"],
  ])("ggLeap is silent over the start and the seat is free %s", async (_when, offset, status) => {
    const none = { ok: false as const, error: { kind: "timeout" as const, message: "no answer" } };
    const ggleap = { down: false };
    const world = setUp((api) => ({
      getMachines: async (options) => (ggleap.down ? none : api.getMachines(options)),
    }));
    const { after } = await busySeat(world);
    ggleap.down = true;
    await world.run(start - MINUTE, start + MINUTE);
    await world.logOut(1);
    ggleap.down = false;
    await world.tickAt(start + offset);
    await world.run(deadline, deadline + MINUTE);
    expect(await world.statusOf(after)).toBe(status);
  });

  it("the next one can come early when the first did not come at all", async () => {
    const world = setUp();
    await world.confirmed({ startsAt: new Date(start - 60 * MINUTE), endsAt: new Date(start) });
    const after = await world.confirmed();
    await world.run(start - 46 * MINUTE, start - 40 * MINUTE);
    await world.logIn(1);
    await world.tickAt(start - 5 * MINUTE - 30 * SECOND, world.live);
    // A walk-in until now.
    await logInAgain(world, start - 5 * MINUTE);
    expect(await world.statusOf(after)).toBe("checked_in");
  });
});

describe("somebody who sat down long before the start", () => {
  /** PC 01 is in use from this moment on. */
  async function sitsDown(world: World, time: number) {
    await world.tickAt(time - 30 * SECOND, world.live);
    await world.logIn(1);
    await world.tickAt(time, world.live);
  }
  const early = start - 20 * MINUTE;

  it("has come once the booking starts, and may be logged out at the deadline", async () => {
    const world = setUp();
    const id = await world.confirmed({ stations: ["pc-01", "pc-02"] });
    await sitsDown(world, early);
    await world.tickAt(start - 30 * SECOND);
    expect(await world.statusOf(id)).toBe("confirmed");
    await world.tickAt(start);
    expect(await world.row(id)).toMatchObject({
      status: "checked_in",
      checked_in_at: new Date(early),
    });
    expect(await world.onMap("pc-01")).toEqual({ state: "playing", until: end });
    await world.logOut(1);
    await world.run(deadline - MINUTE, deadline + 2 * MINUTE);
    expect(await world.statusOf(id)).toBe("checked_in");
    expect(await world.deletions()).toEqual([]);
  });

  it("and left before the start has not come", async () => {
    const world = setUp();
    const id = await world.confirmed();
    await sitsDown(world, early);
    await world.logOut(1);
    await world.tickAt(start - 30 * SECOND);
    await world.run(deadline - 30 * SECOND, deadline + MINUTE);
    expect(await world.statusOf(id)).toBe("no_show");
  });

  it("is found when the booking is confirmed only after they left", async () => {
    const world = setUp();
    await sitsDown(world, early);
    await world.tickAt(start + 5 * MINUTE);
    await world.logOut(1);
    await world.tickAt(start + 6 * MINUTE);
    const uuid = await world.staffBook({ Machines: [pc(1)] });
    await world.run(start + 7 * MINUTE, start + 8 * MINUTE);
    expect(await world.imported(uuid)).toMatchObject({ status: "checked_in" });
  });

  it.each([
    ["on time", start - 60 * MINUTE + 30 * SECOND, false],
    ["on time, and staff ended that booking", start - 60 * MINUTE + 30 * SECOND, true],
    ["early for it", start - 80 * MINUTE, false],
    ["early for it, and staff ended that booking", start - 80 * MINUTE, true],
  ])("for the booking before, %s, leaves 2 minutes late", async (_when, sat, isEnded) => {
    const world = setUp();
    const before = await world.confirmed({
      startsAt: new Date(start - 60 * MINUTE),
      endsAt: new Date(start),
    });
    const id = await world.confirmed();
    await sitsDown(world, sat);
    await world.run(start - 59 * MINUTE, start - 58 * MINUTE);
    expect(await world.statusOf(before)).toBe("checked_in");
    if (isEnded) {
      const uuid = String((await world.row(before)).ggleap_booking_uuid);
      await world.staffChange(uuid, { deleted: true });
      await world.run(start - 2 * MINUTE, start - MINUTE);
      expect(await world.occupied()).toEqual(["pc-01 booking"]);
    }
    await world.run(start, start + 90 * SECOND);
    await world.logOut(1);
    await world.tickAt(start + 2 * MINUTE);
    expect(await world.statusOf(id)).toBe("confirmed");
    await world.run(deadline, deadline + MINUTE);
    expect(await world.statusOf(id)).toBe("no_show");
  });

  it.each([
    ["is still there", false, "checked_in"],
    ["left in between, nobody knows when", true, "checked_in"],
  ])("while ggLeap is down over the start, and %s", async (_what, leaves, status) => {
    const none = { ok: false as const, error: { kind: "timeout" as const, message: "no answer" } };
    const ggleap = { down: false };
    const world = setUp((api) => ({
      getMachines: async (options) => (ggleap.down ? none : api.getMachines(options)),
    }));
    const id = await world.confirmed();
    await sitsDown(world, early);
    ggleap.down = true;
    await world.run(start - MINUTE, start + MINUTE);
    // Nothing was read since, so nothing is decided.
    expect(await world.statusOf(id)).toBe("confirmed");
    if (leaves) await world.logOut(1);
    ggleap.down = false;
    await world.tickAt(start + 5 * MINUTE);
    expect(await world.statusOf(id)).toBe(status);
  });
});

describe("a no-show", () => {
  const cases = [
    ["a PC", { stations: ["pc-01"] }],
    ["a PS5", { stations: ["ps-1"], controllers: 2 }],
    ["the racing seat", { stations: ["race-1"] }],
    ["three PCs", { stations: ["pc-01", "pc-02", "pc-03"] }],
  ] as const;
  it.each(cases)("on %s gives the seats back, and ggLeap loses it once", async (_kind, ask) => {
    const world = setUp();
    const id = await world.confirmed({ ...ask, stations: [...ask.stations] });
    await world.run(deadline - 2 * MINUTE, deadline - 30 * SECOND);
    expect(await world.statusOf(id)).toBe("confirmed");
    expect(await world.occupied()).toHaveLength(ask.stations.length);

    await world.run(deadline, deadline + MINUTE);
    expect(await world.row(id)).toMatchObject({ status: "no_show", checked_in_at: null });
    expect(await world.occupied()).toEqual([]);
    expect(await world.deletions()).toEqual(["delete_booking queued 0"]);
    await world.send();
    for (let n = 1; n <= 6; n++) {
      await world.tickAt(deadline + MINUTE + n * 30 * SECOND);
      await world.send();
    }
    expect(await world.inGgleap({ all: true })).toMatchObject([
      { deleted: true, deleteReason: "NoShow" },
    ]);
    expect(world.count("bookings/delete")).toBe(1);
    expect(await world.deletions()).toEqual(["delete_booking done 1"]);
  });

  it("happens at the deadline and not a second before it", async () => {
    const world = setUp();
    const id = await world.confirmed();
    await world.tickAt(deadline - SECOND);
    await world.tickAt(deadline - SECOND, world.visits);
    expect(await world.statusOf(id)).toBe("confirmed");
    // The readings of before the deadline don't count.
    await world.tickAt(deadline, world.visits);
    expect(await world.statusOf(id)).toBe("confirmed");
    await world.tickAt(deadline, world.live, world.sync);
    await world.tickAt(deadline, world.visits);
    expect(await world.statusOf(id)).toBe("no_show");
  });

  it("a tick that runs twice changes nothing more", async () => {
    const world = setUp();
    const id = await world.confirmed();
    await world.tickAt(deadline, world.live, world.sync);
    const context = {
      at: new Date(deadline),
      signal: AbortSignal.timeout(5000),
      countCall: () => {},
    };
    await Promise.all([world.visits.run(context), world.visits.run(context)]);
    expect(await world.statusOf(id)).toBe("no_show");
    expect(await world.deletions()).toHaveLength(1);
  });

  it("follows the setting", async () => {
    await db.admin("update public.settings set no_show_minutes = 20");
    const world = setUp();
    const id = await world.confirmed();
    await world.run(deadline - MINUTE, start + 20 * MINUTE - 30 * SECOND);
    expect(await world.statusOf(id)).toBe("confirmed");
    await world.run(start + 20 * MINUTE, start + 21 * MINUTE);
    expect(await world.statusOf(id)).toBe("no_show");
  });

  it("one booking the database refuses does not keep the others", async () => {
    const world = setUp();
    const odd = await world.confirmed();
    const code = String((await world.row(odd)).code);
    const other = await world.confirmed({ stations: ["pc-02"] });
    await db.admin(`
      create function private.refuse_one() returns trigger language plpgsql as
        $$ begin raise exception 'odd Lina'; end $$;
      create trigger refuse_one before update of status on public.bookings
        for each row when (old.id = '${odd}') execute function private.refuse_one();`);
    await world.run(deadline, deadline + MINUTE);
    expect([await world.statusOf(odd), await world.statusOf(other)]).toEqual([
      "confirmed",
      "no_show",
    ]);
    expect(await world.occupied()).toEqual(["pc-01 booking"]);
    expect(await world.lastError("visits")).toBe(`Error: booking ${code}: P0001`);
    await world.tickAt(end, world.visits);
    expect(await world.lastError("visits")).toContain(code);
  });
});

describe("without proof we wait", () => {
  const none = { ok: false as const, error: { kind: "timeout" as const, message: "no answer" } };

  it("ggLeap is down over the deadline, and decides when it is back", async () => {
    const ggleap = { down: false };
    const world = setUp((api) => ({
      getMachines: async (...input) => (ggleap.down ? none : api.getMachines(...input)),
      getConsoles: async (...input) => (ggleap.down ? none : api.getConsoles(...input)),
      getBookings: async (...input) => (ggleap.down ? none : api.getBookings(...input)),
    }));
    const here = await world.confirmed();
    const away = await world.confirmed({ stations: ["pc-02"] });
    await world.tickAt(start);
    ggleap.down = true;
    await world.run(start + 30 * SECOND, start + 40 * MINUTE);
    expect([await world.statusOf(here), await world.statusOf(away)]).toEqual([
      "confirmed",
      "confirmed",
    ]);
    await world.logIn(1);
    ggleap.down = false;
    await world.run(start + 41 * MINUTE, start + 42 * MINUTE);
    expect([await world.statusOf(here), await world.statusOf(away)]).toEqual([
      "checked_in",
      "no_show",
    ]);
  });

  it("the consoles have no answer: PS5s wait, PCs don't", async () => {
    const world = setUp(() => ({ getConsoles: async () => none }));
    const ps5 = await world.confirmed({ stations: ["ps-1"], controllers: 1 });
    const computer = await world.confirmed();
    await world.run(deadline, deadline + 5 * MINUTE);
    expect([await world.statusOf(ps5), await world.statusOf(computer)]).toEqual([
      "confirmed",
      "no_show",
    ]);
  });

  it("the tick was down: what it read before says nothing", async () => {
    const world = setUp();
    const id = await world.confirmed();
    await world.tickAt(deadline, world.live, world.sync);
    await world.logIn(1);
    await world.tickAt(deadline + 30 * MINUTE, world.visits);
    expect(await world.statusOf(id)).toBe("confirmed");
    await world.tickAt(deadline + 30 * MINUTE, world.live);
    await world.tickAt(deadline + 30 * MINUTE, world.visits);
    expect(await world.statusOf(id)).toBe("checked_in");
  });

  it.each([
    [
      "one of two seats is offline",
      (world: World) => world.control("machine", { name: "PC 02", state: "AdminMode" }),
    ],
    [
      "one of two seats is not linked",
      () => db.admin("update public.stations set ggleap_device_uuid = null where id = 'pc-02'"),
    ],
    ["the sync is off", () => db.admin("update public.settings set sync_enabled = false")],
  ])("%s", async (_what, change) => {
    const world = setUp();
    const id = await world.confirmed({ stations: ["pc-01", "pc-02"] });
    await world.tickAt(start);
    await change(world);
    await world.run(deadline, deadline + 3 * MINUTE);
    expect(await world.statusOf(id)).toBe("confirmed");
    expect(await world.deletions()).toEqual([]);
    await world.tickAt(end, world.visits);
    expect(await world.statusOf(id)).toBe("completed");
  });
});

describe("a booking that staff change in ggLeap", () => {
  const uuidOf = async (world: World, id: string) =>
    String((await world.row(id)).ggleap_booking_uuid);

  it("moved to a later start has its deadline there", async () => {
    const world = setUp();
    const id = await world.confirmed();
    await world.tickAt(start);
    await world.staffChange(await uuidOf(world, id), {
      start: new Date(start + 60 * MINUTE).toISOString(),
    });
    await world.run(deadline, deadline + 2 * MINUTE);
    await world.run(start + 73 * MINUTE, start + 74 * MINUTE + 30 * SECOND);
    expect(await world.statusOf(id)).toBe("confirmed");
    await world.run(start + 75 * MINUTE, start + 76 * MINUTE);
    expect(await world.statusOf(id)).toBe("no_show");
  });

  it("moved a moment before the deadline is not ended by what we knew before", async () => {
    const world = setUp();
    const id = await world.confirmed();
    await world.tickAt(deadline - 60 * SECOND);
    await world.staffChange(await uuidOf(world, id), {
      start: new Date(start + 60 * MINUTE).toISOString(),
    });
    // The PCs are read again, the bookings not yet.
    await world.tickAt(deadline, world.live);
    await world.tickAt(deadline + 30 * SECOND, world.live, world.visits);
    expect(await world.statusOf(id)).toBe("confirmed");
    await world.run(deadline + MINUTE, deadline + 3 * MINUTE);
    expect(await world.row(id)).toMatchObject({
      status: "confirmed",
      starts_at: new Date(start + 60 * MINUTE),
    });
  });

  it("moved to another PC at the last minute gets its minutes there", async () => {
    const world = setUp();
    const id = await world.confirmed();
    await world.tickAt(deadline - 2 * MINUTE);
    await world.staffChange(await uuidOf(world, id), { machines: [pc(5)] });
    const moved = deadline - MINUTE;
    await world.run(moved, moved + 14 * MINUTE + 30 * SECOND);
    expect(await world.row(id)).toMatchObject({ status: "confirmed", station_ids: ["pc-05"] });
    await world.run(moved + 15 * MINUTE, moved + 16 * MINUTE);
    expect(await world.statusOf(id)).toBe("no_show");
  });

  it("onto a taken seat waits for a person, because the customer may sit there", async () => {
    const world = setUp();
    const id = await world.confirmed();
    await world.confirmed({ stations: ["pc-02"] });
    await world.tickAt(start);
    await world.logIn(2);
    await world.staffChange(await uuidOf(world, id), { machines: [pc(2)] });
    await world.run(deadline, deadline + 3 * MINUTE);
    expect(await world.conflicts()).toMatchObject([{ kind: "moved_onto_taken", open: true }]);
    expect(await world.statusOf(id)).toBe("confirmed");
  });

  it("made for a start in the past gets its minutes from when we heard of it", async () => {
    const world = setUp();
    await world.tickAt(start + 30 * MINUTE);
    const uuid = await world.staffBook({ Machines: [pc(7)] });
    const heard = start + 31 * MINUTE;
    await world.run(heard, heard + 14 * MINUTE + 30 * SECOND);
    expect(await world.imported(uuid)).toMatchObject({ status: "confirmed", source: "ggleap" });
    await world.run(heard + 15 * MINUTE, heard + 16 * MINUTE);
    expect(await world.imported(uuid)).toMatchObject({ status: "no_show" });
    await world.send();
    expect(await world.inGgleap()).toEqual([]);
  });
});

describe("a clock that jumped ahead for one tick and went back", () => {
  const AHEAD = 15 * MINUTE;
  const none = { ok: false as const, error: { kind: "timeout" as const, message: "no answer" } };
  const uuidOf = async (world: World, id: string) =>
    String((await world.row(id)).ggleap_booking_uuid);

  it.each([
    ["one tick, and the booking was moved", 0],
    ["until the clock gets there", 14 * MINUTE + 30 * SECOND],
  ])("a reading from the future is no proof: %s", async (_what, quiet) => {
    const ggleap = { down: false };
    const world = setUp((api) => ({
      getBookings: async (...input) => (ggleap.down ? none : api.getBookings(...input)),
    }));
    const id = await world.confirmed();
    // Just before the deadline, so that the reading seems to be from after it.
    const real = deadline - MINUTE;
    await world.tickAt(real + AHEAD, world.live, world.sync);
    await world.staffChange(await uuidOf(world, id), { machines: [pc(5)] });
    await world.logIn(5);
    ggleap.down = quiet > 0;
    await world.run(real + 30 * SECOND, real + 30 * SECOND + quiet + 2 * MINUTE);
    if (quiet > 0) expect(await world.statusOf(id)).toBe("confirmed");
    ggleap.down = false;
    await world.run(real + quiet + 3 * MINUTE, real + quiet + 6 * MINUTE);
    expect(await world.row(id)).toMatchObject({ status: "checked_in", station_ids: ["pc-05"] });
    expect(await world.deletions()).toEqual([]);
  });

  it("ggLeap is silent since: when the clock gets there, the old look is not a new one", async () => {
    const ggleap = { down: false };
    const world = setUp((api) => ({
      getMachines: async (...input) => (ggleap.down ? none : api.getMachines(...input)),
      getConsoles: async (...input) => (ggleap.down ? none : api.getConsoles(...input)),
      getBookings: async (...input) => (ggleap.down ? none : api.getBookings(...input)),
    }));
    const id = await world.confirmed();
    const ps5 = await world.confirmed({ stations: ["ps-1"], controllers: 1 });
    await world.tickAt(deadline + 30 * SECOND, world.live, world.sync);
    ggleap.down = true;
    await world.logIn(1);
    await world.run(start, deadline + 3 * MINUTE);
    expect([await world.statusOf(id), await world.statusOf(ps5)]).toEqual([
      "confirmed",
      "confirmed",
    ]);
  });

  it("a session that ended ahead ended before the start, and nobody came", async () => {
    const world = setUp();
    const id = await world.confirmed();
    const real = start - 14 * MINUTE;
    await world.tickAt(real - 10 * MINUTE, world.live);
    await world.logIn(1);
    await world.tickAt(real - 9 * MINUTE, world.live);
    await world.logOut(1);
    // Only the reading: check-ins of that moment would look at the wrong bookings.
    await db.admin("alter function public.check_in_arrivals(timestamptz) rename to away");
    await world.tickAt(real + AHEAD, world.live);
    await db.admin("alter function public.away(timestamptz) rename to check_in_arrivals");
    await world.run(real + 30 * SECOND, real + MINUTE);
    await world.run(start, start + MINUTE);
    expect(await world.statusOf(id)).toBe("confirmed");
    await world.run(deadline, deadline + MINUTE);
    expect(await world.statusOf(id)).toBe("no_show");
  });

  it("somebody who sat down in it and left before the deadline has come", async () => {
    const world = setUp();
    const id = await world.confirmed();
    await world.tickAt(start, world.live);
    await world.logIn(1);
    // Later than the deadline, so that the jump itself does not check them in.
    await world.tickAt(start + MINUTE + AHEAD, world.live);
    await world.run(start + 2 * MINUTE, start + 3 * MINUTE);
    await world.logOut(1);
    await world.run(deadline - 30 * SECOND, deadline + 3 * MINUTE);
    expect(await world.statusOf(id)).toBe("checked_in");
    expect(await world.deletions()).toEqual([]);
  });

  it("a booking that it closed goes on, and one staff took off our seats does not", async () => {
    const world = setUp();
    const id = await world.confirmed();
    await world.tickAt(start, world.live);
    await world.logIn(1);
    await world.tickAt(start + MINUTE);
    const real = end - 10 * MINUTE;
    await world.tickAt(real + AHEAD, world.visits);
    expect(await world.statusOf(id)).toBe("completed");
    await world.tickAt(real + 30 * SECOND, world.visits);
    expect(await world.statusOf(id)).toBe("checked_in");
    await db.admin("update public.bookings set status = 'completed' where id = $1", [id]);
    await db.admin("delete from public.station_occupancy where booking_id = $1", [id]);
    await world.tickAt(real + MINUTE, world.visits);
    expect(await world.statusOf(id)).toBe("completed");
  });
});

describe("the end", () => {
  it.each([
    ["checked in", true],
    ["never seen", false],
  ])("of a booking that is %s: completed, and ggLeap keeps it", async (_what, came) => {
    const world = setUp();
    const id = await world.confirmed();
    if (came) {
      await world.tickAt(start, world.live);
      await world.logIn(1);
      await world.tickAt(start + MINUTE, world.live);
    }
    const before = came ? "checked_in" : "confirmed";
    await world.tickAt(end - SECOND, world.visits);
    expect(await world.statusOf(id)).toBe(before);
    await world.tickAt(end, world.visits);
    expect(await world.statusOf(id)).toBe("completed");
    await world.run(end + 30 * SECOND, end + 3 * MINUTE);
    expect(await world.statusOf(id)).toBe("completed");
    expect(await world.deletions()).toEqual([]);
    expect(await world.inGgleap()).toHaveLength(1);
  });

  it("closes what is weeks old on the first tick, whatever its source", async () => {
    const world = setUp();
    await db.admin(`
      insert into public.bookings (code, device, station_ids, status, starts_at, ends_at, source,
        ggleap_booking_uuid, confirmed_at)
      select private.new_booking_code(), 'pc', '{pc-01}', 'confirmed', at, at + interval '1 hour',
        'ggleap', gen_random_uuid(), at
      from unnest(array['2026-11-01 18:00+00', '2026-12-22 18:00+00']::timestamptz[]) as at`);
    await world.tick(world.visits);
    const { rows } = await db.admin("select distinct status::text from public.bookings");
    expect(rows).toEqual([{ status: "completed" }]);
    expect(await world.deletions()).toEqual([]);
  });

  it("staff make it longer after it was over: it goes on, and has its seat", async () => {
    const world = setUp();
    const id = await world.confirmed();
    await world.tickAt(start, world.live);
    await world.logIn(1);
    await world.run(start + 30 * SECOND, start + MINUTE);
    await world.tickAt(end);
    expect(await world.statusOf(id)).toBe("completed");
    await world.staffChange(String((await world.row(id)).ggleap_booking_uuid), { minutes: 180 });
    await world.run(end + MINUTE, end + 4 * MINUTE);
    expect(await world.row(id)).toMatchObject({
      status: "checked_in",
      ends_at: new Date(end + 60 * MINUTE),
    });
    expect(await world.onMap("pc-01")).toEqual({ state: "playing", until: end + 60 * MINUTE });
    await world.tickAt(end + 60 * MINUTE, world.visits);
    expect(await world.statusOf(id)).toBe("completed");
  });
});

describe("what the customer reads", () => {
  const lateMinutes = async (world: World, id: string, at: number) => {
    const { rows } = await world.db.admin<{ late: number | null }>(
      `select (private.shown_booking(b, $2) ->> 'late_minutes')::int as late
       from public.bookings b where b.id = $1`,
      [id, new Date(at).toISOString()],
    );
    return rows[0]?.late;
  };

  it("how late they may be, until the deadline", async () => {
    await db.admin("update public.settings set no_show_minutes = 20");
    const world = setUp();
    const waiting = await world.request({ stations: ["pc-02"] });
    expect(await lateMinutes(world, waiting.id, start)).toBeNull();
    const id = await world.confirmed();
    expect(await lateMinutes(world, id, start - 60 * MINUTE)).toBe(20);
    expect(await lateMinutes(world, id, start + 20 * MINUTE - SECOND)).toBe(20);
    expect(await lateMinutes(world, id, start + 20 * MINUTE)).toBeNull();
  });

  it("nothing of it once they are there", async () => {
    const world = setUp();
    const id = await world.confirmed();
    await world.tickAt(start - 6 * MINUTE, world.live);
    await world.logIn(1);
    await world.tickAt(start - 5 * MINUTE, world.live);
    expect(await lateMinutes(world, id, start)).toBeNull();
  });
});

it("only our server may run the steps", async () => {
  const person = { id: randomUUID() };
  for (const step of ["check_in_arrivals", "end_no_shows", "complete_bookings"]) {
    for (const actor of ["anonymous", person] as const) {
      await expect(db.as(actor, `select public.${step}(now())`)).rejects.toMatchObject({
        code: "42501",
      });
    }
  }
});
