// @vitest-environment node
// 0008_sync.sql and outbox.ts: what we write to ggLeap, against the fake.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setUpTestDatabase } from "@/server/db/testing/database";
import { refuse } from "@/server/ggleap/errors";
import { fakeIds } from "../../../tools/fake-ggleap/seed";
import { newGgleapBooking } from "./outbox-send";
import { outboxTasks } from "./outbox-store";
import {
  createSyncWorld,
  linkEverything,
  MINUTE,
  pc,
  SECOND,
  testOutboxStore,
} from "./testing/sync-world";

const db = setUpTestDatabase();
let logged: ReturnType<typeof vi.spyOn>;
beforeEach(async () => {
  logged = vi.spyOn(console, "error").mockImplementation(() => {});
  await linkEverything(db);
});
afterEach(() => logged.mockRestore());

type World = ReturnType<typeof createSyncWorld>;
const landed = { status: "confirmed" };
const waiting = { status: "pending_sync" };

describe("a new booking", () => {
  it("is ordered together with the yes of the staff, a little later than now", async () => {
    const { request, orders, db: turns } = createSyncWorld(db);
    const { id } = await request({ stations: ["pc-07"] });
    expect(await orders()).toEqual([]);
    const { id: staff } = await turns.createPerson("staff");
    // Not through the world's helper, which moves the order to the test's clock.
    await turns.admin(
      "select private.decide_request($1, $2, 'confirm', null, null, null, '2026-12-23 10:00+00')",
      [staff, id],
    );
    expect(await orders()).toEqual(["create_booking queued 0"]);
    const { rows } = await db.admin<{ wait: number; payload: object }>(
      `select extract(epoch from next_attempt_at - clock_timestamp())::float8 as wait, payload
       from public.ggleap_outbox`,
    );
    expect(rows[0]?.wait).toBeGreaterThan(5);
    expect(rows[0]?.wait).toBeLessThanOrEqual(10);
    expect(rows[0]?.payload).toEqual({});
  });

  it("goes to ggLeap at once, with everything staff need", async () => {
    const { book, outbox, inGgleap, row, orders, evening } = createSyncWorld(db);
    const booking = await book({ stations: ["pc-07", "pc-08"], phone: "+12025550150" });
    expect(await outbox.sendNow(booking.id)).toEqual(landed);
    const [there, ...others] = await inGgleap();
    expect(others).toEqual([]);
    expect(there).toMatchObject({
      name: `${booking.code} Lina`,
      start: evening.startsAt.getTime(),
      minutes: 120,
      machines: [pc(7), pc(8)],
      consoles: [],
      userUuid: null,
      guestName: "Lina",
      shouldLockPc: true,
      metadata: { glitch_id: booking.code },
    });
    expect(await row(booking.id)).toMatchObject({
      status: "confirmed",
      ggleap_booking_uuid: there?.uuid,
    });
    expect(await orders()).toEqual(["create_booking done 1"]);
  });

  it("is sent by the tick when nobody sent it, after its 10 seconds", async () => {
    const { book, tick, nextTick, inGgleap, row, outbox } = createSyncWorld(db);
    const { id } = await book();
    await tick(outbox.job);
    expect(await inGgleap()).toEqual([]);
    await nextTick();
    expect(await inGgleap()).toHaveLength(1);
    expect(await row(id)).toMatchObject({ status: "confirmed" });
  });

  it("of consoles, with controllers, and of the racing seat", async () => {
    const { book, outbox, inGgleap } = createSyncWorld(db);
    const ps5 = await book({ stations: ["ps-2", "ps-1"], controllers: 3 });
    const race = await book({ stations: ["race-1"] });
    expect(await outbox.sendNow(ps5.id)).toEqual(landed);
    expect(await outbox.sendNow(race.id)).toEqual(landed);
    expect(await inGgleap()).toMatchObject([
      {
        machines: [],
        consoles: [fakeIds.console(1), fakeIds.console(2)],
        metadata: { controllers: "3" },
      },
      { machines: [], consoles: [fakeIds.console(8)] },
    ]);
  });

  it("over midnight", async () => {
    const { book, outbox, inGgleap } = createSyncWorld(db);
    const startsAt = new Date("2026-12-23T21:00:00Z");
    const { id } = await book({ startsAt, endsAt: new Date("2026-12-24T00:00:00Z") });
    expect(await outbox.sendNow(id)).toEqual(landed);
    expect(await inGgleap()).toMatchObject([{ start: startsAt.getTime(), minutes: 180 }]);
  });

  it("of a customer whom ggLeap knows goes under that account", async () => {
    const { book, outbox, inGgleap, db: turns } = createSyncWorld(db);
    const lina = await turns.createPerson();
    await turns.admin("update public.profiles set ggleap_user_uuid = $2 where id = $1", [
      lina.id,
      fakeIds.testUser,
    ]);
    const { id } = await book({ profile: lina.id });
    expect(await outbox.sendNow(id)).toEqual(landed);
    expect(await inGgleap()).toMatchObject([{ userUuid: fakeIds.testUser, guestName: null }]);
  });

  it("fits the longest name into ggLeap's fields", async () => {
    const { book, inGgleap, outbox } = createSyncWorld(db);
    const { id, code } = await book({ name: "🎮".repeat(100) });
    expect(await outbox.sendNow(id)).toEqual(landed);
    expect(await inGgleap()).toMatchObject([
      { name: `${code} ${"🎮".repeat(60)}`, guestName: "🎮".repeat(15) },
    ]);
  });

  it("keeps the customer's name and phone out of the outbox", async () => {
    const { book, nextTick, control } = createSyncWorld(db);
    await control("fail", { status: 500, endpoint: "bookings/create" });
    await book({ name: "Unmistakable", phone: "+12025550199" });
    await nextTick();
    const { rows } = await db.admin("select o::text as line from public.ggleap_outbox o");
    expect(JSON.stringify(rows)).not.toMatch(/Unmistakable|2025550199/);
  });
});

describe("a device that is taken in ggLeap", () => {
  it("fails the booking, frees the seats and names only the station in the way", async () => {
    const { book, outbox, staffBook, inGgleap, row, occupied, orders } = createSyncWorld(db);
    await staffBook({ Machines: [pc(8)] });
    const { id } = await book({ stations: ["pc-07", "pc-08"] });
    expect(await outbox.sendNow(id)).toEqual({ status: "failed", stations: ["pc-08"] });
    expect(await outbox.sendNow(id)).toEqual({ status: "failed", stations: ["pc-08"] });
    expect(await row(id)).toMatchObject({ status: "failed" });
    expect(await occupied()).toEqual([]);
    expect(await inGgleap()).toHaveLength(1);
    expect(await orders()).toEqual(["create_booking failed 1"]);
  });

  it("names all stations when ggLeap does not say which", async () => {
    const { book, outbox, control } = createSyncWorld(db);
    await control("fail", { status: 409, endpoint: "bookings/create" });
    const { id } = await book({ stations: ["pc-07", "pc-08"] });
    expect(await outbox.sendNow(id)).toEqual({ status: "failed", stations: ["pc-07", "pc-08"] });
  });

  it("is no refusal when a booking that was just cancelled is still there", async () => {
    const { book, cancel, outbox, inGgleap, nextTick, row } = createSyncWorld(db);
    const first = await book();
    await outbox.sendNow(first.id);
    await cancel(first.id);
    const second = await book();
    expect(await outbox.sendNow(second.id)).toEqual(waiting);
    await nextTick();
    await nextTick();
    expect(await row(second.id)).toMatchObject({ status: "confirmed" });
    expect((await inGgleap()).map(({ name }) => name)).toEqual([`${second.code} Lina`]);
  });
});

describe("trouble on the way", () => {
  it("a 5xx is tried again, and then it is there once", async () => {
    const { book, outbox, control, nextTick, inGgleap, row, orders } = createSyncWorld(db);
    await control("fail", { status: 503, endpoint: "bookings/create" });
    const { id } = await book();
    expect(await outbox.sendNow(id)).toEqual(waiting);
    expect(await inGgleap()).toEqual([]);
    await nextTick();
    expect(await row(id)).toMatchObject({ status: "confirmed" });
    expect(await inGgleap()).toHaveLength(1);
    expect(await orders()).toEqual(["create_booking done 2"]);
  });

  // "drop" and "fail after the write" land too, but each looks different to the client.
  it.each([
    ["the answer comes too late", "latency", { ms: 9000, count: 1 }],
    ["the connection breaks", "drop-response", {}],
    ["ggLeap says 500 although it worked", "fail", { status: 500, afterWrite: true }],
  ])("adopts a booking that landed when %s", async (_name, route, body) => {
    const { book, outbox, control, nextTick, inGgleap, row, count } = createSyncWorld(db);
    await control(route, { endpoint: "bookings/create", ...body });
    // Consoles, because ggLeap would book them twice.
    const { id } = await book({ stations: ["ps-1"], controllers: 2 });
    expect(await outbox.sendNow(id)).toEqual(waiting);
    await nextTick();
    const there = await inGgleap();
    expect(there).toHaveLength(1);
    expect(await row(id)).toMatchObject({
      status: "confirmed",
      ggleap_booking_uuid: there[0]?.uuid,
    });
    expect(count("bookings/create")).toBe(1);
  });

  it("sends it again when the call timed out before it landed", async () => {
    const { book, outbox, control, nextTick, inGgleap, row, count } = createSyncWorld(db);
    await control("latency", { ms: 9000, count: 1, endpoint: "bookings/create", lost: true });
    const { id } = await book({ stations: ["ps-1"], controllers: 2 });
    expect(await outbox.sendNow(id)).toEqual(waiting);
    expect(await inGgleap()).toEqual([]);
    await nextTick();
    expect(await inGgleap()).toHaveLength(1);
    expect(await row(id)).toMatchObject({ status: "confirmed" });
    expect(count("bookings/create")).toBe(2);
  });

  it("does not send again while it can't look", async () => {
    const { book, outbox, control, nextTick, row, count } = createSyncWorld(db);
    await control("drop-response", { endpoint: "bookings/create" });
    const { id } = await book({ stations: ["ps-1"], controllers: 2 });
    await outbox.sendNow(id);
    await control("fail", { status: 500, count: 100, endpoint: "bookings/get-bookings" });
    await nextTick();
    expect(await row(id)).toMatchObject({ status: "pending_sync" });
    expect(count("bookings/create")).toBe(1);
  });

  it("a full minute costs no try, and the booking goes when there is room", async () => {
    const { book, outbox, use, nextTick, inGgleap, orders, count } = createSyncWorld(db);
    await use(20);
    const { id } = await book();
    expect(await outbox.sendNow(id)).toEqual(waiting);
    expect(await orders()).toEqual(["create_booking queued 0"]);
    expect(count("bookings/create")).toBe(0);
    await nextTick(63 * SECOND);
    expect(await inGgleap()).toHaveLength(1);
  });

  it("leaves the calls of people alone: the background has its own ten", async () => {
    const { book, use, tick, clock, outbox, orders, count } = createSyncWorld(db);
    await book();
    clock.time += 20 * SECOND;
    await use(10, "background");
    await tick(outbox.job);
    expect(count("bookings/create")).toBe(0);
    expect(await orders()).toEqual(["create_booking queued 0"]);
  });

  it("ggLeap's own 429 costs no try either", async () => {
    const { book, outbox, control, nextTick, inGgleap, orders } = createSyncWorld(db);
    await control("fail", { status: 429, endpoint: "bookings/create" });
    const { id } = await book();
    expect(await outbox.sendNow(id)).toEqual(waiting);
    expect(await orders()).toEqual(["create_booking queued 0"]);
    await nextTick(65 * SECOND);
    expect(await inGgleap()).toHaveLength(1);
  });

  it("still goes when the background's share of the day is used up", async () => {
    const { book, setCallsToday, nextTick, inGgleap } = createSyncWorld(db);
    await book();
    await setCallsToday(9600);
    await nextTick();
    expect(await inGgleap()).toHaveLength(1);
  });

  it("gives up after half an hour when no call can be made", async () => {
    const { book, setCallsToday, nextTick, row, occupied } = createSyncWorld(db);
    const { id } = await book();
    await setCallsToday(10_000);
    await nextTick();
    await nextTick(29 * MINUTE);
    expect(await row(id)).toMatchObject({ status: "pending_sync" });
    await nextTick(2 * MINUTE);
    expect(await row(id)).toMatchObject({ status: "failed" });
    expect(await occupied()).toEqual([]);
  });

  it("a request that ggLeap will never take is dead at once", async () => {
    const { book, outbox, control, row, orders, occupied } = createSyncWorld(db);
    await control("fail", { status: 400, endpoint: "bookings/create" });
    const { id } = await book();
    expect(await outbox.sendNow(id)).toEqual({ status: "failed", stations: [] });
    expect(await row(id)).toMatchObject({ status: "failed" });
    expect(await orders()).toEqual(["create_booking dead 1"]);
    expect(await occupied()).toEqual([]);
  });

  it("a station that lost its device is named, and nothing is sent", async () => {
    const { book, outbox, count, db: turns } = createSyncWorld(db);
    const { id } = await book({ stations: ["pc-07", "pc-08"] });
    await turns.admin("update public.stations set ggleap_device_uuid = null where id = 'pc-08'");
    expect(await outbox.sendNow(id)).toEqual({ status: "failed", stations: ["pc-08"] });
    expect(count("bookings/create")).toBe(0);
  });

  it("nothing is sent while the sync is off", async () => {
    const { book, outbox, nextTick, sent, db: turns } = createSyncWorld(db);
    await turns.admin("update public.settings set sync_enabled = false");
    const { id } = await book();
    expect(await outbox.sendNow(id)).toEqual(waiting);
    await nextTick();
    expect(sent).toEqual([]);
    await turns.admin("update public.settings set sync_enabled = true");
    await nextTick(3 * 60 * MINUTE);
    expect(await outbox.sendNow(id)).toEqual(landed);
  });
});

describe("the whole schedule", () => {
  /** Calls the outbox every second and notes when it made a call to create. */
  async function timesOfTries(world: ReturnType<typeof createSyncWorld>, seconds: number) {
    const { clock, outbox, count } = world;
    const start = clock.time;
    const tries: number[] = [];
    const signal = new AbortController().signal;
    while (clock.time < start + seconds * SECOND) {
      const [before, at] = [count("bookings/create"), clock.time];
      const context = { at: new Date(at), signal, countCall: () => {} };
      await outbox.job.run(context).catch(() => {});
      if (count("bookings/create") > before) tries.push((at - start) / SECOND);
      clock.time = Math.max(clock.time, at + SECOND);
    }
    return tries;
  }

  it("tries at 5 s, 15 s, 45 s, 2 min and 5 min, looks once more, and then it failed", async () => {
    const world = createSyncWorld(db);
    await world.control("fail", { status: 503, count: 100, endpoint: "bookings/create" });
    const { id } = await world.book({ stations: ["pc-07", "pc-08"] });
    expect(await world.outbox.sendNow(id)).toEqual(waiting);
    const tries = await timesOfTries(world, 8 * 60 + 6);
    expect(tries).toEqual([5, 20, 65, 185, 485]);
    expect(await world.row(id)).toMatchObject({ status: "pending_sync" });
    expect(await world.occupied()).toEqual(["pc-07 booking", "pc-08 booking"]);

    const looks = world.count("bookings/get-bookings");
    expect(await timesOfTries(world, 70)).toEqual([]);
    expect(world.count("bookings/get-bookings")).toBe(looks + 1);
    expect(await world.row(id)).toMatchObject({ status: "failed" });
    expect(await world.occupied()).toEqual([]);
    expect(await world.inGgleap()).toEqual([]);
    // And a check that nothing landed after all.
    await timesOfTries(world, 65);
    expect(await world.orders()).toEqual(["create_booking failed 7", "delete_booking done 1"]);
  }, 30_000);

  it("the last look finds what the last try made", async () => {
    const world = createSyncWorld(db);
    await world.control("fail", { status: 503, count: 5, endpoint: "bookings/create" });
    const { id } = await world.book({ stations: ["ps-1"], controllers: 1 });
    await world.outbox.sendNow(id);
    await timesOfTries(world, 400);
    await world.control("drop-response", { endpoint: "bookings/create" });
    await timesOfTries(world, 200);
    expect(await world.inGgleap()).toHaveLength(1);
    expect(await world.row(id)).toMatchObject({ status: "confirmed" });
  }, 30_000);

  it("is not sent any more once it has begun", async () => {
    const { book, nextTick, row, count, clock, evening, db: turns } = createSyncWorld(db);
    const { id } = await book();
    await turns.admin("update public.settings set sync_enabled = false");
    clock.time = evening.startsAt.getTime();
    await turns.admin("update public.settings set sync_enabled = true");
    await nextTick();
    expect(count("bookings/create")).toBe(0);
    expect(await row(id)).toMatchObject({ status: "failed" });
  });
});

describe("a console, which ggLeap itself does not protect", () => {
  it.each(["at once", "by the tick"])("staff took it seconds ago: refused %s", async (how) => {
    const world = createSyncWorld(db);
    const { id } = await world.book({ stations: ["ps-1", "ps-2"], controllers: 2 });
    await world.staffBook({ ConsoleUuids: [fakeIds.console(2)] });
    if (how === "at once") {
      expect(await world.outbox.sendNow(id)).toEqual({ status: "failed", stations: ["ps-2"] });
    } else {
      world.clock.time += 30 * SECOND;
      await world.tick(world.outbox.job);
      expect(await world.outbox.sendNow(id)).toEqual({ status: "failed", stations: ["ps-2"] });
    }
    expect(world.count("bookings/create")).toBe(0);
    expect(await world.occupied()).toEqual([]);
    expect(await world.inGgleap()).toHaveLength(1);
  });

  it("also on a later try, and for the racing seat", async () => {
    const world = createSyncWorld(db);
    await world.control("fail", { status: 503, endpoint: "bookings/create" });
    const { id } = await world.book({ stations: ["race-1"] });
    expect(await world.outbox.sendNow(id)).toEqual(waiting);
    await world.staffBook({ ConsoleUuids: [fakeIds.console(8)], Duration: 90 });
    await world.nextTick();
    expect(await world.outbox.sendNow(id)).toEqual({ status: "failed", stations: ["race-1"] });
  });

  it("one that began before midnight is in the way at 01:00", async () => {
    const world = createSyncWorld(db);
    const on = { ConsoleUuids: [fakeIds.console(1)] };
    await world.staffBook({ ...on, Start: "2026-12-23T21:00:00Z", Duration: 150 });
    const startsAt = new Date("2026-12-23T23:00:00Z");
    const endsAt = new Date("2026-12-24T00:00:00Z");
    const { id } = await world.book({ stations: ["ps-1"], controllers: 1, startsAt, endsAt });
    expect(await world.outbox.sendNow(id)).toEqual({ status: "failed", stations: ["ps-1"] });
    // The fake lists what touches the day. ggLeap may list by the start, so the day before is asked for.
    const look = world.sent.find(({ endpoint }) => endpoint === "bookings/get-bookings");
    expect(look?.url.searchParams.get("Date")).toBe("2026-12-23");
  });

  it("another time, another console, a deleted or a finished booking is not in the way", async () => {
    const world = createSyncWorld(db);
    const on = { ConsoleUuids: [fakeIds.console(1)] };
    await world.staffBook({ ...on, Start: "2026-12-23T16:00:00Z" });
    await world.staffBook({ ...on, Start: "2026-12-23T20:00:00Z" });
    await world.staffBook({ ConsoleUuids: [fakeIds.console(2)] });
    await world.staffChange(await world.staffBook(on), { deleted: true });
    const { id } = await world.book({ stations: ["ps-1"], controllers: 1 });
    expect(await world.outbox.sendNow(id)).toEqual(landed);
  });

  it("nothing is created while we can't look", async () => {
    const world = createSyncWorld(db);
    await world.control("fail", { status: 500, count: 100, endpoint: "bookings/get-bookings" });
    const { id } = await world.book({ stations: ["ps-1"], controllers: 1 });
    expect(await world.outbox.sendNow(id)).toEqual(waiting);
    expect(world.count("bookings/create")).toBe(0);
    await world.control("fail", { status: 500, count: 1, endpoint: "coins/all-balances" });
    await world.nextTick();
    expect(await world.row(id)).toMatchObject({ status: "confirmed" });
  });

  const ps5 = fakeIds.console(1);
  const oddly = (world: World, change: object) =>
    world.edit("bookings/get-bookings", ({ Bookings }: { Bookings: object[] }) => ({
      Bookings: Bookings.map((booking) => ({ ...booking, ...change })),
    }));
  describe.each([
    ["a device id in braces", { Consoles: [`{${ps5}}`] }],
    ["a device id without dashes", { Consoles: [ps5.replaceAll("-", "")] }],
    ["an id that is no UUID", { BookingUuid: "booking-77" }],
    ["no duration", { Duration: 0 }],
  ])("a booking of staff with %s may be in the way", (_what, change) => {
    it.each(["at once", "by the tick"])("nothing is created %s", async (how) => {
      const world = createSyncWorld(db);
      await world.staffBook({ ConsoleUuids: [ps5] });
      oddly(world, change);
      const { id } = await world.book({ stations: ["ps-1"], controllers: 1 });
      if (how === "at once") expect(await world.outbox.sendNow(id)).toEqual(waiting);
      else {
        world.clock.time += 30 * SECOND;
        await world.tick(world.outbox.job);
        expect(await world.row(id)).toMatchObject({ status: "pending_sync" });
      }
      expect(world.count("bookings/get-bookings")).toBe(1);
      expect(world.count("bookings/create")).toBe(0);
      expect(await world.inGgleap()).toHaveLength(1);
    });

    it("but not when it is deleted", async () => {
      const world = createSyncWorld(db);
      await world.staffChange(await world.staffBook({ ConsoleUuids: [ps5] }), { deleted: true });
      oddly(world, change);
      const { id } = await world.book({ stations: ["ps-1"], controllers: 1 });
      expect(await world.outbox.sendNow(id)).toEqual(landed);
    });
  });

  it("a PC needs no look: ggLeap refuses it by itself", async () => {
    const world = createSyncWorld(db);
    const { id } = await world.book();
    await world.outbox.sendNow(id);
    expect(world.count("bookings/get-bookings")).toBe(0);
  });
});

describe("ggLeap refuses it and has one like it", () => {
  const asked = { status: "requested" };
  let staff: string;
  beforeEach(async () => void (staff = (await db.createPerson("staff")).id));

  const seats = [
    ["a PC", { stations: ["pc-01"] }, { Machines: [pc(1)] }],
    [
      "consoles",
      { stations: ["ps-1", "ps-2"], controllers: 2 },
      { ConsoleUuids: [fakeIds.console(1), fakeIds.console(2)] },
    ],
  ] as const;
  it.each(seats)("%s: back to staff with the question, seats kept", async (_what, ask, there) => {
    const world = createSyncWorld(db);
    const { id } = await world.book({ ...ask, stations: [...ask.stations] });
    const uuid = await world.staffBook(there);
    world.clock.time += 5 * MINUTE;
    expect(await world.outbox.sendNow(id)).toEqual(asked);
    expect(await world.row(id)).toMatchObject({
      status: "requested",
      decided_at: null,
      decided_by: null,
      request_expires_at: new Date(world.clock.time + 30 * MINUTE),
    });
    expect(await world.occupied()).toHaveLength(ask.stations.length);
    expect(await world.waiting()).toMatchObject([{ id, lookalike: uuid, clash: false }]);
    expect(await world.audit(id)).toEqual([
      "booking_confirmed staff",
      "booking_back_to_request nobody",
    ]);

    expect(await world.decide(staff, id, "same", undefined, uuid)).toBe("confirmed");
    for (let n = 0; n < 3; n++) await world.nextTick();
    expect((await world.inGgleap()).map((each) => each.uuid)).toEqual([uuid]);
    expect(await world.row(id)).toMatchObject({ status: "confirmed", ggleap_booking_uuid: uuid });
    // And it is ours from now on.
    await world.cancel(id);
    await world.nextTick();
    expect(await world.inGgleap()).toEqual([]);
  });

  it("after a No it can't be confirmed, and staff refuse it", async () => {
    const world = createSyncWorld(db);
    const { id } = await world.book();
    const uuid = await world.staffBook({ Machines: [pc(1)] });
    await world.outbox.sendNow(id);
    expect(await world.decide(staff, id, "different", undefined, uuid)).toBe("noted");
    expect(await world.decide(staff, id, "confirm")).toBe("clash");
    expect(await world.decide(staff, id, "refuse")).toBe("refused");
    for (let n = 0; n < 4; n++) await world.nextTick();
    expect((await world.inGgleap()).map((each) => each.uuid)).toEqual([uuid]);
  });

  it("after a No, and when staff took the other one away, a second yes sends it", async () => {
    const world = createSyncWorld(db);
    const { id } = await world.book();
    const uuid = await world.staffBook({ Machines: [pc(1)] });
    await world.outbox.sendNow(id);
    await world.decide(staff, id, "different", undefined, uuid);
    await world.staffChange(uuid, { deleted: true });
    await world.look(id);
    expect(await world.decide(staff, id, "confirm")).toBe("approved");
    expect(await world.outbox.sendNow(id)).toEqual(landed);
    expect(await world.inGgleap()).toHaveLength(1);
  });

  it("the fresh time never goes past the start", async () => {
    const world = createSyncWorld(db);
    const { id } = await world.book();
    await world.staffBook({ Machines: [pc(1)] });
    world.clock.time = world.evening.startsAt.getTime() - 10 * MINUTE;
    expect(await world.outbox.sendNow(id)).toEqual(asked);
    expect(await world.row(id)).toMatchObject({ request_expires_at: world.evening.startsAt });
  });

  it("also when ggLeap can't be read at the moment it refuses", async () => {
    let silent = true;
    const world = createSyncWorld(db, (api) => ({
      readBookings: async (...input) =>
        silent ? refuse("server", "down") : api.readBookings(...input),
    }));
    const { id } = await world.book();
    await world.staffBook({ Machines: [pc(1)] });
    expect(await world.outbox.sendNow(id)).toEqual(waiting);
    silent = false;
    for (let n = 0; n < 6; n++) await world.nextTick();
    expect(await world.row(id)).toMatchObject({ status: "requested" });
  });

  it("also when only the last look finds it", async () => {
    const world = createSyncWorld(db);
    const { id } = await world.book();
    await world.staffBook({ Machines: [pc(1)] });
    await world.db.admin("update public.ggleap_outbox set attempts = 6");
    await world.nextTick();
    expect(world.count("bookings/create")).toBe(0);
    expect(await world.row(id)).toMatchObject({ status: "requested" });
  });

  it("one with another end is no question: it failed", async () => {
    const world = createSyncWorld(db);
    const { id } = await world.book();
    await world.staffBook({ Machines: [pc(1)], Duration: 90 });
    expect(await world.outbox.sendNow(id)).toEqual({ status: "failed", stations: ["pc-01"] });
  });

  it.each(["waits", "was refused"])(
    "a slow try that lands while it %s leaves no ghost",
    async (when) => {
      const world = createSyncWorld(db);
      const { id } = await world.book();
      const uuid = await world.staffBook({ Machines: [pc(1)] });
      const store = testOutboxStore(world.db, world.clock);
      const [slow] = await store.claim(1, id, AbortSignal.timeout(5000));
      if (!slow) throw new Error("Nothing to send");
      // Taken for dead after 45 seconds. The next sender hears the refusal.
      world.clock.time += MINUTE;
      await world.tick(world.outbox.job);
      expect(await world.row(id)).toMatchObject({ status: "requested" });
      if (when === "was refused") {
        await world.decide(staff, id, "different", undefined, uuid);
        await world.decide(staff, id, "refuse");
      }
      const late = await world.staffBook({ Machines: [pc(1)], Name: "Late" }, true);
      await store.settle(slow, { kind: "landed", uuid: late }, AbortSignal.timeout(5000));
      if (when === "waits") {
        expect(await world.row(id)).toMatchObject({
          status: "confirmed",
          ggleap_booking_uuid: late,
        });
      } else {
        for (let n = 0; n < 4; n++) await world.nextTick();
        expect((await world.inGgleap()).map((each) => each.uuid)).toEqual([uuid]);
        expect(await world.row(id)).toMatchObject({ status: "refused" });
      }
    },
  );
});

describe("what must not go wrong for ever", () => {
  it("a customer whose name is another booking's code gets a booking of their own", async () => {
    const world = createSyncWorld(db);
    // Booking refuses such a name, but a new code can be the name of somebody who booked before.
    const rename = (id: string, name: string) =>
      world.db.admin("update public.bookings set customer_name = $1 where id = $2", [name, id]);
    const first = await world.book({ stations: ["pc-01"] });
    await world.outbox.sendNow(first.id);
    await world.control("drop-response", { endpoint: "bookings/create" });
    const second = await world.book({ stations: ["pc-02"] });
    await rename(second.id, first.code);
    // The other way round too: the look for the first must not find the second.
    await world.outbox.sendNow(second.id);
    await world.nextTick();
    expect(await world.row(second.id)).toMatchObject({ status: "confirmed" });
    const third = await world.book({ stations: ["pc-03"] });
    await rename(third.id, second.code);
    await world.outbox.sendNow(third.id);
    await world.control("fail", { status: 503, endpoint: "bookings/create" });
    const fourth = await world.book({ stations: ["pc-04"] });
    await rename(third.id, fourth.code);
    const { ggleap_booking_uuid: uuid } = await world.row(third.id);
    await world.control("drop-response", { endpoint: "bookings/delete" });
    await world.staffChange(String(uuid), { dropped: true });
    await world.staffBook({ Name: `${third.code} ${fourth.code}`, Machines: [pc(3)] });
    await world.outbox.sendNow(fourth.id);
    await world.nextTick();
    const row = await world.row(fourth.id);
    expect(row).toMatchObject({ status: "confirmed" });
    const mine = (await world.inGgleap()).find((item) => item.uuid === row.ggleap_booking_uuid);
    expect(mine?.name).toBe(`${fourth.code} Lina`);
  });

  it("a result that can't be written ends as failed, and leaves nothing in ggLeap", async () => {
    const world = createSyncWorld(db);
    const { id } = await world.book({ stations: ["ps-1"], controllers: 1 });
    await world.db.admin(`
      create function private.refuse_it() returns trigger language plpgsql as $$
      begin raise exception 'no'; end $$;
      create trigger refuse_it before update on public.bookings for each row
        when (new.status = 'confirmed') execute function private.refuse_it();`);
    expect(await world.outbox.sendNow(id)).toEqual(waiting);
    for (let n = 0; n < 40; n++) await world.nextTick(MINUTE);
    expect(await world.row(id)).toMatchObject({ status: "failed" });
    expect(await world.occupied()).toEqual([]);
    expect(await world.inGgleap()).toEqual([]);
  }, 30_000);

  it("after half an hour without ticks it looks before it gives up, also when a limit is hit", async () => {
    const world = createSyncWorld(db);
    await world.control("drop-response", { endpoint: "bookings/create" });
    const { id } = await world.book({ stations: ["ps-1"], controllers: 1 });
    await world.outbox.sendNow(id);
    world.clock.time += 31 * MINUTE;
    await world.use(10, "background");
    await world.tick(world.outbox.job);
    expect(await world.row(id)).toMatchObject({ status: "pending_sync" });
    world.clock.time += 65 * SECOND;
    await world.tick(world.outbox.job);
    expect(await world.row(id)).toMatchObject({ status: "confirmed" });
    expect(await world.inGgleap()).toHaveLength(1);
  });
});

describe("cancelling", () => {
  it("before it was sent: ggLeap never hears of it", async () => {
    const { book, cancel, nextTick, outbox, orders, sent, tick } = createSyncWorld(db);
    const { id } = await book();
    await cancel(id);
    expect(await outbox.sendNow(id)).toEqual({ status: "failed", stations: [] });
    await tick(outbox.job);
    expect(sent).toEqual([]);
    await nextTick();
    expect(await orders()).toEqual(["create_booking done 0"]);
  });

  it("after it: the seats are free at once and ggLeap follows", async () => {
    const { book, cancel, outbox, tick, inGgleap, occupied, orders } = createSyncWorld(db);
    const { id } = await book();
    await outbox.sendNow(id);
    await cancel(id);
    expect(await occupied()).toEqual([]);
    await tick();
    expect(await inGgleap()).toEqual([]);
    expect(await inGgleap({ all: true })).toMatchObject([{ deleteReason: "Canceled" }]);
    expect(await orders()).toEqual(["create_booking done 1", "delete_booking done 1"]);
  });

  it("while it is on its way: it lands and is deleted", async () => {
    let meanwhile = async () => {};
    const world = createSyncWorld(db, (api) => ({
      createBooking: async (input, options) => {
        await meanwhile();
        return api.createBooking(input, options);
      },
    }));
    const { id } = await world.book();
    meanwhile = async () => {
      await world.cancel(id);
      // The deletion waits for the creation.
      await world.tick(world.outbox.job);
      expect(await world.orders()).toEqual(["create_booking sending 1", "delete_booking queued 0"]);
    };
    expect(await world.outbox.sendNow(id)).toEqual({ status: "failed", stations: [] });
    expect(await world.inGgleap()).toHaveLength(1);
    await world.nextTick();
    expect(await world.inGgleap()).toEqual([]);
    expect(await world.row(id)).toMatchObject({ status: "cancelled" });
  });

  it("after a try whose answer was lost: found by its code and deleted", async () => {
    const { book, cancel, outbox, control, nextTick, inGgleap, count } = createSyncWorld(db);
    await control("drop-response", { endpoint: "bookings/create" });
    const { id } = await book({ stations: ["ps-1"], controllers: 1 });
    await outbox.sendNow(id);
    await cancel(id);
    await nextTick();
    expect(await inGgleap()).toEqual([]);
    expect(count("bookings/create")).toBe(1);
  });

  it("looks again a minute later, because a slow try can land after the first look", async () => {
    const world = createSyncWorld(db);
    const { book, cancel, outbox, control, tick, nextTick, staffBook, inGgleap, orders } = world;
    await control("latency", { ms: 9000, count: 1, endpoint: "bookings/create", lost: true });
    const { id, code } = await book({ stations: ["ps-1"], controllers: 1 });
    await outbox.sendNow(id);
    await cancel(id);
    await tick(outbox.job);
    expect(await orders()).toEqual(["create_booking done 1", "delete_booking queued 1"]);
    await staffBook({ Name: `${code} Lina`, ConsoleUuids: [fakeIds.console(1)] });
    world.clock.time += 65 * SECOND;
    await tick(outbox.job);
    expect(await inGgleap()).toEqual([]);
    await nextTick();
    expect(await orders()).toEqual(["create_booking done 1", "delete_booking done 2"]);
  });

  it('goes on until ggLeap takes it, and "not found" is fine', async () => {
    const { book, cancel, outbox, control, nextTick, inGgleap, orders, staffChange } =
      createSyncWorld(db);
    const [one, two] = [await book(), await book({ stations: ["pc-02"] })];
    await outbox.sendNow(one.id);
    await outbox.sendNow(two.id);
    await control("fail", { status: 500, count: 4, endpoint: "bookings/delete" });
    await cancel(one.id);
    await cancel(two.id);
    for (let n = 0; n < 2; n++) await nextTick();
    expect(await inGgleap()).toHaveLength(2);
    const gone = (await inGgleap()).find(({ name }) => name.startsWith(two.code));
    await staffChange(gone?.uuid ?? "", { dropped: true });
    for (let n = 0; n < 6; n++) await nextTick(MINUTE);
    expect(await inGgleap()).toEqual([]);
    expect((await orders()).filter((line) => line.startsWith("delete"))).toEqual([
      "delete_booking done 3",
      "delete_booking done 3",
    ]);
  });

  it("a no-show leaves ggLeap too, with its own reason", async () => {
    const { book, outbox, nextTick, inGgleap, db: turns } = createSyncWorld(db);
    const { id } = await book();
    await outbox.sendNow(id);
    await turns.admin("update public.bookings set status = 'no_show' where id = $1", [id]);
    await turns.admin("update public.ggleap_outbox set next_attempt_at = '2026-12-23'");
    await nextTick();
    expect(await inGgleap({ all: true })).toMatchObject([
      { deleted: true, deleteReason: "NoShow" },
    ]);
  });
});

describe("at the same moment", () => {
  it("two ticks and the server of the customer send it once", async () => {
    const world = createSyncWorld(db);
    const { id } = await world.book({ stations: ["ps-1"], controllers: 1 });
    world.clock.time += 20 * SECOND;
    const signal = new AbortController().signal;
    const context = { at: new Date(world.clock.time), signal, countCall: () => {} };
    const [now] = await Promise.all([
      world.outbox.sendNow(id),
      world.outbox.job.run(context),
      world.outbox.job.run(context),
      world.outbox.sendNow(id),
    ]);
    expect(["confirmed", "pending_sync"]).toContain(now.status);
    expect(world.count("bookings/create")).toBe(1);
    expect(await world.inGgleap()).toHaveLength(1);
    expect(await world.row(id)).toMatchObject({ status: "confirmed" });
  });

  it("a sender that died is replaced after 45 seconds, and the next one looks first", async () => {
    const world = createSyncWorld(db);
    const { id } = await world.book({ stations: ["ps-1"], controllers: 1 });
    const claim = () =>
      world.db.as<{ tasks: unknown }>("server", "select public.claim_outbox(1, $1, $2) as tasks", [
        id,
        new Date(world.clock.time).toISOString(),
      ]);
    const [task] = outboxTasks.parse((await claim()).rows[0]?.tasks);
    if (!task) throw new Error("Not claimed");
    // It sent the booking and died.
    const Booking = newGgleapBooking(task);
    if (!Booking) throw new Error("No booking");
    await world.api.createBooking({ Booking }, { priority: "interactive" });
    world.clock.time += 44 * SECOND;
    await world.tick(world.outbox.job);
    expect(await world.orders()).toEqual(["create_booking sending 1"]);
    world.clock.time += 30 * SECOND;
    await world.tick(world.outbox.job);
    expect(await world.row(id)).toMatchObject({ status: "confirmed" });
    expect(await world.inGgleap()).toHaveLength(1);
  });

  it("a sender that comes back too late still says that it landed; the second copy goes", async () => {
    const world = createSyncWorld(db);
    const { id, code } = await world.book({ stations: ["ps-1"], controllers: 1 });
    const late = await world.staffBook({
      Name: `${code} Lina`,
      ConsoleUuids: [fakeIds.console(1)],
    });
    const task = (await world.db.admin<{ id: string }>("select id from public.ggleap_outbox"))
      .rows[0];
    expect(await world.outbox.sendNow(id)).toEqual(landed);
    await world.db.as("server", "select public.settle_outbox($1, gen_random_uuid(), $2, $3)", [
      task?.id,
      JSON.stringify({ kind: "landed", uuid: late }),
      new Date(world.clock.time).toISOString(),
    ]);
    await world.nextTick();
    const there = await world.inGgleap();
    expect(there).toHaveLength(1);
    expect(await world.row(id)).toMatchObject({ ggleap_booking_uuid: there[0]?.uuid });
  });
});

it('a customer hears "not known yet" when our own database or client breaks', async () => {
  const world = createSyncWorld(db, () => ({
    createBooking: async () => {
      throw new Error("broken");
    },
    readBookings: async () => refuse("network", "down"),
  }));
  const { id } = await world.book();
  expect(await world.outbox.sendNow(id)).toEqual(waiting);
  expect(await world.outbox.sendNow("not-an-id")).toEqual(waiting);
});
