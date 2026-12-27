// @vitest-environment node
// All jobs together on the ten calls a minute that the background has, against the fake.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setUpTestDatabase } from "@/server/db/testing/database";
import { fakeIds } from "../../../tools/fake-ggleap/seed";
import { createSyncWorld, linkEverything, MINUTE, pc, SECOND } from "./testing/sync-world";

const db = setUpTestDatabase();
let logged: ReturnType<typeof vi.spyOn>;
beforeEach(async () => {
  logged = vi.spyOn(console, "error").mockImplementation(() => {});
  await linkEverything(db);
});
afterEach(() => logged.mockRestore());

type World = ReturnType<typeof createSyncWorld>;
const start = (days: number, time = "18:00") =>
  new Date(Date.parse(`2026-12-23T${time}:00Z`) + days * 24 * 60 * MINUTE).toISOString();
const console1 = { ConsoleUuids: [fakeIds.console(1)] };

/** Every job at every tick. Notes what failed, and when a booking of staff showed up here. */
async function simulate(
  world: World,
  minutes: number,
  { at = {}, jobs = [world.live, world.outbox.job, world.sync] } = {} as {
    at?: Record<number, () => Promise<unknown>>;
    jobs?: World["sync"][];
  },
) {
  const began = world.clock.time;
  const errors: string[] = [];
  const made = new Map<string, number>();
  const seen = new Map<string, number>();
  for (let n = 0; n < minutes * 2; n++) {
    world.clock.time = Math.max(world.clock.time, began + n * 30 * SECOND);
    const uuid = n % 2 === 0 && at[n / 2] ? await at[n / 2]?.() : undefined;
    if (typeof uuid === "string") made.set(uuid, n / 2);
    await world.tick(...jobs);
    for (const { name } of jobs) {
      const error = await world.lastError(name);
      if (error) errors.push(`${n / 2} ${name}: ${error}`);
    }
    for (const id of made.keys()) {
      if (!seen.has(id) && (await world.imported(id))) seen.set(id, n / 2);
    }
  }
  const delays = [...made].map(([id, from]) => (seen.get(id) ?? Infinity) - from);
  return { errors, delays };
}

describe("ten calls a minute", () => {
  it("45 minutes with nothing to send: no job fails, and every later day is read", async () => {
    const world = createSyncWorld(db);
    const { errors, delays } = await simulate(world, 45, {
      at: {
        11: () => world.staffBook({ ...console1, Start: start(6) }),
        12: () => world.staffBook({ ...console1, Start: start(2) }),
        13: () => world.staffBook({ ...console1, Start: start(4) }),
        // The night of the last day that can be booked ends on the next one.
        14: () => world.staffBook({ ...console1, Start: start(6, "22:30") }),
        20: () => world.staffBook({ ...console1, Start: start(1) }),
      },
    });
    expect(errors).toEqual([]);
    expect(Math.max(...delays.slice(0, 4))).toBeLessThanOrEqual(6);
    expect(delays[4]).toBeLessThanOrEqual(1);
    const [taken] = [
      await world.tryToBook({
        stations: ["ps-1"],
        controllers: 1,
        startsAt: new Date(start(6)),
        endsAt: new Date(start(6, "20:00")),
      }),
    ];
    expect(taken).toMatchObject({ ok: false, reason: "station_taken" });
  }, 60_000);

  it("requests that run out on every later day: all get their last look, and no job fails", async () => {
    const world = createSyncWorld(db);
    await db.admin("update public.settings set request_minutes = 5");
    const ids: string[] = [];
    for (let day = 1; day <= 6; day++) {
      const answer = await world.request({
        stations: [`pc-0${day}`],
        startsAt: new Date(start(day)),
        endsAt: new Date(start(day, "20:00")),
      });
      ids.push(answer.id);
    }
    const { errors } = await simulate(world, 15);
    expect(errors).toEqual([]);
    for (const id of ids) {
      expect(await world.row(id)).toMatchObject({ status: "expired" });
      expect(await world.audit(id)).toEqual(["booking_expired nobody"]);
    }
    // Every one was looked up: the tick had none to end by itself.
    expect(await world.expire()).toBe(0);
  }, 60_000);

  it("with a busy outbox: everything is sent, and later days are still read", async () => {
    const world = createSyncWorld(db);
    const ids: string[] = [];
    // Nobody sends them at once, as when the customer's server died. Some have to be tried again.
    const at: Record<number, () => Promise<unknown>> = {};
    for (let n = 0; n < 14; n++) {
      at[n * 2 + 2] = async () => {
        const seat = n % 3 === 0 ? { stations: ["ps-2"], controllers: 1 } : { stations: ["pc-01"] };
        const day = n % 7;
        const [startsAt, endsAt] =
          n < 7
            ? [new Date(start(day, "14:00")), new Date(start(day, "16:00"))]
            : [new Date(start(day, "17:00")), new Date(start(day, "19:00"))];
        if (n % 4 === 0) await world.control("fail", { status: 503, endpoint: "bookings/create" });
        ids.push((await world.book({ ...seat, startsAt, endsAt })).id);
      };
    }
    at[11] = () => world.staffBook({ ...console1, Start: start(6) });
    at[21] = () => world.staffBook({ ...console1, Start: start(4) });
    const { delays } = await simulate(world, 45, { at });
    for (const id of ids) expect(await world.row(id)).toMatchObject({ status: "confirmed" });
    expect(await world.inGgleap()).toHaveLength(ids.length + 2);
    expect(Math.max(...delays)).toBeLessThanOrEqual(12);
  }, 60_000);

  it("ten orders at once after an outage are all sent within half an hour", async () => {
    const world = createSyncWorld(db);
    await world.control("drop-response", { count: 5, endpoint: "bookings/create" });
    const ids: string[] = [];
    for (let n = 1; n <= 10; n++) {
      const seat =
        n <= 5 ? { stations: [`ps-${n}`], controllers: 1 } : { stations: [`pc-0${n - 1}`] };
      const { id } = await world.book(seat);
      ids.push(id);
      if (n <= 5) await world.outbox.sendNow(id);
      world.clock.time += 5 * SECOND;
    }
    await simulate(world, 29);
    for (const id of ids) expect(await world.row(id)).toMatchObject({ status: "confirmed" });
    expect(await world.inGgleap()).toHaveLength(10);
  }, 60_000);

  it("with 1.4 seconds to each answer every day is still read", async () => {
    const world = createSyncWorld(db);
    await world.control("latency", { ms: 1400 });
    const { errors, delays } = await simulate(world, 25, {
      at: { 11: () => world.staffBook({ ...console1, Start: start(6) }) },
      jobs: [world.sync],
    });
    expect(errors).toEqual([]);
    expect(delays[0]).toBeLessThanOrEqual(6);
  }, 60_000);

  it("a day that ggLeap can't answer for does not hold up the others", async () => {
    const world = createSyncWorld(db);
    await world.staffBook({ ...console1, Start: start(6) });
    const uuid = (await world.inGgleap())[0]?.uuid ?? "";
    const getBookings = world.api.getBookings;
    vi.spyOn(world.api, "getBookings");
    const odd = createSyncWorld(db, (api) => ({
      getBookings: async (input, options) =>
        input.Date === "2026-12-25"
          ? { ok: false, error: { kind: "server", message: "never" } }
          : api.getBookings(input, options),
    }));
    expect(getBookings).toBeDefined();
    const copy = await odd.staffBook({ ...console1, Start: start(6) });
    for (let n = 0; n < 9; n++) {
      await odd.tick(odd.sync);
      odd.clock.time += MINUTE;
    }
    expect(await odd.imported(copy)).toMatchObject({ status: "confirmed" });
    expect(uuid).not.toBe(copy);
  });
});

describe("an answer speaks only for the days it was asked for", () => {
  it("a booking on a later day is not missing from today's list", async () => {
    const world = createSyncWorld(db);
    const [startsAt, endsAt] = [new Date(start(4)), new Date(start(4, "20:00"))];
    const { id } = await world.book({ startsAt, endsAt });
    await world.outbox.sendNow(id);
    for (let n = 0; n < 12; n++) {
      await world.nextTick(MINUTE);
      expect(await world.row(id)).toMatchObject({ ggleap_missing_since: null });
      expect(await world.lastError("bookings")).toBeNull();
    }
    expect(world.count("bookings/get-booking")).toBe(0);
  });

  it.each(["21:00", "22:00"])(
    "one at %s UTC, where two answers meet, is missed too",
    async (time) => {
      const world = createSyncWorld(db);
      const startsAt = new Date(start(1, time));
      const endsAt = new Date(startsAt.getTime() + 60 * MINUTE);
      const { id } = await world.book({ startsAt, endsAt });
      await world.outbox.sendNow(id);
      const { ggleap_booking_uuid: uuid } = await world.row(id);
      await world.nextTick(MINUTE);
      await world.staffChange(String(uuid), { dropped: true });
      for (let n = 0; n < 15; n++) await world.nextTick(MINUTE);
      expect(await world.row(id)).toMatchObject({ status: "cancelled", cancelled_by: "ggleap" });
    },
  );

  it("ggLeap's day may begin an hour later than ours: nothing is cancelled", async () => {
    const world = createSyncWorld(db);
    const startsAt = new Date(start(1, "21:00"));
    const { id } = await world.book({ startsAt, endsAt: new Date(start(1, "22:00")) });
    await world.outbox.sendNow(id);
    // It lists this one with the next day.
    world.edit("bookings/get-bookings", ({ Bookings }: { Bookings: { Start: string }[] }) => {
      const last = world.sent.at(-1)?.url.searchParams.get("Date");
      return { Bookings: last === "2026-12-25" ? Bookings : Bookings.filter(() => false) };
    });
    for (let n = 0; n < 15; n++) await world.nextTick(MINUTE);
    expect(await world.row(id)).toMatchObject({ status: "confirmed" });
    expect(await world.occupied()).toEqual(["pc-01 booking"]);
  });
});

it("a PC of staff is there within a minute, whatever else is read", async () => {
  const world = createSyncWorld(db);
  await simulate(world, 3);
  const uuid = await world.staffBook({ Machines: [pc(9)] });
  await world.nextTick(MINUTE);
  expect(await world.imported(uuid)).toMatchObject({ status: "confirmed" });
});
