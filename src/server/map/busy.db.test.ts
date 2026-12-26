// @vitest-environment node
// 0005_busy.sql: the lock, its public copy and the snapshot. Who reads what is in access.db.test.ts.
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { stationStates } from "@/features/booking/availability";
import { mapSnapshot } from "@/features/map/snapshot";
import { setUpTestDatabase } from "@/server/db/testing/database";
import { bookingRow } from "@/server/booking/testing/fixtures";
import { prices } from "./prices";

const db = setUpTestDatabase();

/** A range on a day far ahead, from one hour to another. */
const hours = (from: number, to: number) =>
  `[2030-01-01 ${String(from).padStart(2, "0")}:00+00,2030-01-01 ${String(to).padStart(2, "0")}:00+00)`;

async function block(station: string, during: string): Promise<string> {
  const { rows } = await db.admin<{ id: string }>(
    `insert into public.station_occupancy (station_id, during, kind)
     values ($1, $2::tstzrange, 'block') returning id`,
    [station, during],
  );
  return rows[0]?.id ?? "";
}

/** In UTC, as `map_snapshot` counts. */
const dayFromToday = (count: number) =>
  new Date(Date.now() + count * 86_400_000).toISOString().slice(0, 10);

const change = (id: string, set: string) =>
  db.admin(`update public.station_occupancy set ${set} where id = $1`, [id]);

/** The public copy, with the version of each row, which changes whenever it is written. */
async function copies() {
  const { rows } = await db.admin<{ id: string; line: string; version: string }>(
    `select id, concat_ws(' ', station_id, kind, extract(hour from starts_at at time zone 'UTC'),
                          extract(hour from ends_at at time zone 'UTC')) as line,
            ctid::text as version
     from public.station_busy order by station_id, starts_at`,
  );
  return rows;
}
const lines = async () => (await copies()).map(({ line }) => line);

beforeEach(async () => {
  await db.admin("delete from public.station_occupancy");
  await db.admin("delete from public.station_live");
});

describe("the lock", () => {
  // A refused statement ends the transaction of the test, so it comes last.
  it.each([
    ["the same time", hours(20, 22)],
    ["an hour of it", hours(21, 23)],
    ["a time around it", hours(19, 23)],
  ])("refuses %s on one station", async (_case, during) => {
    await block("pc-01", hours(20, 22));
    await expect(block("pc-01", during)).rejects.toMatchObject({
      code: "23P01",
      constraint: "station_no_overlap",
    });
  });

  it("refuses to move a row onto another", async () => {
    await block("pc-01", hours(20, 22));
    const second = await block("pc-01", hours(22, 23));
    await expect(change(second, `during = '${hours(21, 23)}'`)).rejects.toMatchObject({
      code: "23P01",
    });
  });

  it("takes the time right before and after, another station, and a time given back", async () => {
    const first = await block("pc-01", hours(20, 22));
    await block("pc-01", hours(18, 20));
    await block("pc-01", hours(22, 23));
    await block("pc-02", hours(20, 22));
    await db.admin("delete from public.station_occupancy where id = $1", [first]);
    await block("pc-01", hours(21, 22));
    expect(await lines()).toHaveLength(4);
  });

  it.each([
    ["no end", "[2030-01-01 20:00+00,)"],
    ["no start", "(,2030-01-01 20:00+00)"],
    ["an end at infinity", "[2030-01-01 20:00+00,infinity)"],
    ["no length", "empty"],
    ["an end that counts, so that the next booking would clash", "[2030-01-01,2030-01-02]"],
    ["a start that does not count", "(2030-01-01,2030-01-02)"],
  ])("refuses a range with %s", async (_case, during) => {
    await expect(block("pc-01", during)).rejects.toMatchObject({
      code: "23514",
      constraint: "during_has_both_ends",
    });
  });

  it.each([
    ["a start with half a millisecond", "[2030-01-01 20:00:00.0005+00,2030-01-01 21:00+00)"],
    ["an end with half a millisecond", "[2030-01-01 20:00+00,2030-01-01 21:00:00.0005+00)"],
    ["an end with seconds", "[2030-01-01 20:00+00,2030-01-01 21:00:01+00)"],
  ])("refuses %s, which the map would show differently", async (_case, during) => {
    await expect(block("pc-01", during)).rejects.toMatchObject({
      code: "23514",
      constraint: "during_is_whole_minutes",
    });
  });

  it.each([
    ["a booking without its id", "'booking', null, null, null"],
    ["a hold that never expires", "'hold', null, gen_random_uuid(), null"],
    ["a hold of nobody", "'hold', null, null, now()"],
    ["a block that expires", "'block', null, null, now()"],
    ["a block with a booking", "'block', gen_random_uuid(), null, null"],
  ])("refuses %s", async (_case, values) => {
    const sql = `insert into public.station_occupancy
        (station_id, during, kind, booking_id, hold_key, expires_at)
      values ('pc-01', '${hours(20, 22)}', ${values})`;
    await expect(db.admin(sql)).rejects.toMatchObject({
      code: "23514",
      constraint: "kind_has_its_columns",
    });
  });
});

describe("the public copy", () => {
  it("gets a row for a booking, a hold and a block, under the same id", async () => {
    const booking = randomUUID();
    await db.admin(bookingRow(booking));
    const { rows } = await db.admin<{ id: string }>(
      `insert into public.station_occupancy
         (station_id, during, kind, booking_id, hold_key, expires_at)
       values ('pc-01', '${hours(20, 21)}', 'booking', '${booking}', null, null),
              ('pc-02', '${hours(20, 21)}', 'hold', null, gen_random_uuid(), now()),
              ('pc-03', '${hours(20, 21)}', 'block', null, null, null)
       returning id`,
    );
    expect(await lines()).toEqual([
      "pc-01 booked 20 21",
      "pc-02 held 20 21",
      "pc-03 blocked 20 21",
    ]);
    expect((await copies()).map(({ id }) => id)).toEqual(rows.map(({ id }) => id));
  });

  it("follows a new time, a new station and a hold that becomes a booking", async () => {
    const id = await block("pc-01", hours(20, 21));
    await change(id, `during = '${hours(20, 22)}'`);
    expect(await lines()).toEqual(["pc-01 blocked 20 22"]);
    await change(id, "station_id = 'pc-05'");
    expect(await lines()).toEqual(["pc-05 blocked 20 22"]);
    await change(id, "kind = 'hold', hold_key = gen_random_uuid(), expires_at = now()");
    expect(await lines()).toEqual(["pc-05 held 20 22"]);
    const booking = randomUUID();
    await db.admin(bookingRow(booking));
    await change(
      id,
      `kind = 'booking', booking_id = '${booking}', hold_key = null, expires_at = null`,
    );
    expect(await lines()).toEqual(["pc-05 booked 20 22"]);
  });

  it("is not written when a visitor would see no difference", async () => {
    const id = await block("pc-01", hours(20, 21));
    const before = await copies();
    await change(id, "created_by = gen_random_uuid()");
    expect(await copies()).toEqual(before);
  });

  it("loses the row when the time is given back, and only that one", async () => {
    const id = await block("pc-01", hours(20, 21));
    await block("pc-01", hours(21, 22));
    await db.admin("delete from public.station_occupancy where id = $1", [id]);
    expect(await lines()).toEqual(["pc-01 blocked 21 22"]);
  });
});

describe("map_snapshot", () => {
  async function read() {
    const { rows } = await db.as<{ data: object }>(
      "server",
      "select public.map_snapshot() as data",
    );
    return mapSnapshot.parse({ ...rows[0]?.data, prices });
  }

  it("holds everything the map needs, under the names of MapSnapshot", async () => {
    await db.admin(`
      update public.stations set ggleap_device_uuid = gen_random_uuid(), active = id <> 'pc-03';
      update public.stations set ggleap_device_uuid = null where id = 'ps-7';
      insert into public.station_live (station_id, state, busy_until)
        values ('pc-01', 'playing', '2030-01-01 20:00+00'), ('pc-02', 'free', null);
      update public.map_status set live_at = '2026-11-19 18:00:00.123456+00';
      delete from public.closures;
      insert into public.closures (date, reason)
        values ('${dayFromToday(2)}', 'Holiday'), ('${dayFromToday(-1)}', null),
          ('${dayFromToday(-5)}', null);
      -- Distinct values, so that the normal and racing rules cannot be mixed up.
      update public.settings set min_booking_minutes = 61, max_booking_minutes = 362,
        slot_step_minutes = 63, booking_horizon_days = 4, lead_time_minutes = 15,
        walkin_buffer_minutes = 66, max_stations_per_booking = 7, booking_enabled = false,
        utc_offset_override_minutes = 120, race_min_booking_minutes = 31,
        race_max_booking_minutes = 181, race_slot_step_minutes = 32;`);
    const id = await block("pc-05", hours(20, 22));

    const snapshot = await read();
    expect(snapshot).toEqual({
      readAt: expect.any(String) as string,
      liveAt: "2026-11-19T18:00:00.123Z",
      live: {
        "pc-01": { state: "playing", busyUntil: "2030-01-01T20:00:00.000Z" },
        "pc-02": { state: "free", busyUntil: null },
      },
      busy: [
        {
          id,
          stationId: "pc-05",
          from: "2030-01-01T20:00:00.000Z",
          to: "2030-01-01T22:00:00.000Z",
        },
      ],
      closedStations: ["pc-03", "ps-7"],
      prices,
      rules: {
        minMinutes: 61,
        maxMinutes: 362,
        stepMinutes: 63,
        raceMinMinutes: 31,
        raceMaxMinutes: 181,
        raceStepMinutes: 32,
        horizonDays: 4,
        leadMinutes: 15,
        walkinBufferMinutes: 66,
        maxStations: 7,
        bookingEnabled: false,
      },
      schedule: {
        hours: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
          weekday,
          opens: "12:00:00",
          closes: "02:00:00",
          closed: false,
        })),
        closures: [dayFromToday(-1), dayFromToday(2)],
        utcOffsetMinutes: 120,
      },
    });

    const window = { start: new Date("2030-01-01T21:00Z"), end: new Date("2030-01-01T22:00Z") };
    const states = stationStates(snapshot, window, new Date("2030-01-01T18:00Z"));
    expect(states["pc-05"]).toMatchObject({ kind: "booked" });
    expect(states["pc-06"]).toEqual({ kind: "free" });
  });

  it("holds the closures of the days that can be booked, whatever dates owners have closed", async () => {
    // Of four days the last is the third from today, or the fourth where it is tomorrow already.
    await db.admin(`
      update public.settings set booking_horizon_days = 4;
      delete from public.closures;
      insert into public.closures (date) values
        ('infinity'), ('-infinity'), ('12000-01-01'), ('${dayFromToday(30)}'),
        ('${dayFromToday(0)}'), ('${dayFromToday(4)}');`);
    expect((await read()).schedule.closures).toEqual([dayFromToday(0), dayFromToday(4)]);
  });

  it("leaves out what has ended and puts the earliest first", async () => {
    const minute = "date_trunc('minute', now())";
    const around = (from: string, to: string) =>
      `tstzrange(${minute} + interval '${from}', ${minute} + interval '${to}')`;
    await db.admin(
      `insert into public.station_occupancy (station_id, during, kind)
       values ('pc-01', ${around("2 hours", "3 hours")}, 'block'),
              ('pc-01', ${around("-1 hour", "1 minute")}, 'block'),
              ('pc-01', ${around("-3 hours", "-2 hours")}, 'block'),
              ('pc-02', ${around("-1 hour", "0")}, 'block'),
              ('pc-03', ${around("1 hour", "2 hours")}, 'block')`,
    );
    const { busy } = await read();
    expect(busy.map(({ stationId }) => stationId)).toEqual(["pc-01", "pc-03", "pc-01"]);
  });

  it("works on a database where nothing happened yet: every station is closed", async () => {
    await db.admin("update public.stations set ggleap_device_uuid = null");
    await db.admin("update public.map_status set live_at = null");
    const snapshot = await read();
    expect(snapshot).toMatchObject({ liveAt: null, live: {}, busy: [] });
    expect(snapshot.closedStations).toHaveLength(42);
    expect(snapshot.closedStations).toContain("race-1");
  });

  it("reads R1's live state, busy range, rules and price with the same snapshot", async () => {
    await db.admin(`
      update public.stations set ggleap_device_uuid = gen_random_uuid() where id = 'race-1';
      insert into public.station_live (station_id, state) values ('race-1', 'playing');`);
    const id = await block("race-1", hours(20, 22));
    const snapshot = await read();
    expect(snapshot.closedStations).not.toContain("race-1");
    expect(snapshot.live["race-1"]).toEqual({ state: "playing", busyUntil: null });
    expect(snapshot.busy).toEqual([
      { id, stationId: "race-1", from: "2030-01-01T20:00:00.000Z", to: "2030-01-01T22:00:00.000Z" },
    ]);
    expect(snapshot.rules).toMatchObject({
      raceMinMinutes: 30,
      raceMaxMinutes: 180,
      raceStepMinutes: 30,
    });
    expect(snapshot.prices.racing).toEqual({ ils: 10, unit: "seat-half-hour" });
  });
});
