// @vitest-environment node
// 0007_bookings.sql: holding seats, and what an expired hold means.
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { setUpTestDatabase } from "@/server/db/testing/database";
import { bookingCalls, cleanSlate, evening, hour, morning, refused } from "./testing/calls";

const db = setUpTestDatabase();
const { clock, book, booked, hold, occupied } = bookingCalls(db);
const minute = hour / 60;

beforeEach(async () => {
  clock.now = morning;
  await db.admin(cleanSlate);
});

const later = (milliseconds: number) => new Date(morning.getTime() + milliseconds);
const cleanUp = () => db.as("server", "select public.delete_expired_holds() as deleted");

describe("a hold", () => {
  it("lasts `hold_minutes` and shows as held", async () => {
    await db.admin("update public.settings set hold_minutes = 7");
    expect(await hold(randomUUID(), ["pc-01", "pc-02"])).toEqual({
      ok: true,
      expiresAt: later(7 * minute),
    });
    expect(await occupied()).toEqual(["pc-01 hold", "pc-02 hold"]);
    const { rows } = await db.as(
      "anonymous",
      "select distinct kind::text from public.station_busy",
    );
    expect(rows).toEqual([{ kind: "held" }]);
  });

  it("keeps everybody else out, for holding and for booking", async () => {
    await hold(randomUUID(), ["pc-01"]);
    const taken = refused("station_taken", ["pc-01"]);
    expect(await hold(randomUUID(), ["pc-01", "pc-02"])).toEqual(taken);
    expect(await book({ stations: ["pc-01"] })).toEqual(taken);
    expect(await book({ stations: ["pc-01"], hold: randomUUID() })).toEqual(taken);
  });

  it("becomes the booking of whoever has its key, also for other seats", async () => {
    const key = randomUUID();
    await hold(key, ["pc-01", "pc-02"]);
    await booked({ stations: ["pc-02", "pc-03"], hold: key });
    expect(await occupied()).toEqual(["pc-02 booking", "pc-03 booking"]);
  });

  it("stays when that booking is refused", async () => {
    const key = randomUUID();
    await hold(key, ["pc-01"]);
    expect(await book({ stations: ["pc-01"], hold: key, controllers: 2 })).toMatchObject({
      reason: "controllers_not_allowed",
    });
    expect(await occupied()).toEqual(["pc-01 hold"]);
  });

  it("is replaced by the next one with its key", async () => {
    const key = randomUUID();
    await hold(key, ["pc-01", "pc-02"]);
    clock.now = later(3 * minute);
    // The same seat an hour longer: it must not clash with itself.
    const longer = { ...evening, endsAt: new Date(evening.endsAt.getTime() + hour) };
    expect(await hold(key, ["pc-02", "pc-03"], longer)).toEqual({
      ok: true,
      expiresAt: later(13 * minute),
    });
    expect(await occupied()).toEqual(["pc-02 hold", "pc-03 hold"]);
  });

  it("stays as it was when the next one is refused", async () => {
    const key = randomUUID();
    await booked({ stations: ["pc-05"] });
    await hold(key, ["pc-01"]);
    expect(await hold(key, ["pc-02", "pc-05"])).toEqual(refused("station_taken", ["pc-05"]));
    expect(await hold(key, [])).toEqual(refused("no_stations"));
    expect(await occupied()).toEqual(["pc-01 hold", "pc-05 booking"]);
  });

  it("follows the same rules as a booking", async () => {
    const key = randomUUID();
    await db.admin("update public.stations set active = false where id = 'pc-04'");
    const eleven = Array.from({ length: 11 }, (_, n) => `pc-${n + 10}`);
    const half = { startsAt: evening.startsAt, endsAt: later(11.5 * hour) };
    expect(await hold(key, eleven)).toEqual(refused("too_many_stations"));
    expect(await hold(key, ["pc-01", "ps-1"])).toEqual(refused("mixed_devices"));
    expect(await hold(key, ["pc-03", "pc-04"])).toEqual(refused("station_unavailable", ["pc-04"]));
    expect(await hold(key, ["pc-01"], half)).toEqual(refused("length_not_allowed"));
    await db.admin("update public.settings set booking_enabled = false");
    expect(await hold(key, ["pc-01"])).toEqual(refused("booking_off"));
    await expect(hold(null as unknown as string, ["pc-01"])).rejects.toMatchObject({
      code: "22004",
    });
  });
});

describe("an expired hold", () => {
  it("blocks nobody, although no tick has removed it", async () => {
    await hold(randomUUID(), ["pc-01", "pc-02"]);
    clock.now = later(10 * minute - 1);
    expect(await book({ stations: ["pc-01"] })).toEqual(refused("station_taken", ["pc-01"]));
    clock.now = later(10 * minute);
    expect(await occupied()).toEqual(["pc-01 hold", "pc-02 hold"]);
    await booked({ stations: ["pc-01"] });
    expect(await hold(randomUUID(), ["pc-02"])).toMatchObject({ ok: true });
    expect(await occupied()).toEqual(["pc-01 booking", "pc-02 hold"]);
  });

  it("is still good for its own booking, if nobody was faster", async () => {
    const key = randomUUID();
    await hold(key, ["pc-01"]);
    clock.now = later(hour);
    await booked({ stations: ["pc-01"], hold: key });
    expect(await occupied()).toEqual(["pc-01 booking"]);
  });

  it("is removed by the tick, and a live one, a booking and a block are not", async () => {
    await booked({ stations: ["pc-01"] });
    await hold(randomUUID(), ["pc-02", "pc-03"]);
    await hold(randomUUID(), ["pc-04"]);
    // The tick reads the real clock.
    await db.admin(`
      update public.station_occupancy set expires_at = now() + interval '1 minute'
        where station_id = 'pc-04';
      update public.station_occupancy set expires_at = now() - interval '1 second'
        where station_id in ('pc-02', 'pc-03');
      insert into public.station_occupancy (station_id, during, kind)
        values ('pc-05', '[2026-11-19 18:00+00,2026-11-19 19:00+00)', 'block');`);
    expect((await cleanUp()).rows).toEqual([{ deleted: 2 }]);
    expect(await occupied()).toEqual(["pc-01 booking", "pc-04 hold", "pc-05 block"]);
    expect((await cleanUp()).rows).toEqual([{ deleted: 0 }]);
    const { rows } = await db.as("anonymous", "select count(*)::int as n from public.station_busy");
    expect(rows).toEqual([{ n: 3 }]);
  });
});
