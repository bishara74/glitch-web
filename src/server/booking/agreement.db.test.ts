// @vitest-environment node
// The browser (slots.ts, time.ts) and the database (book_stations) allow exactly the same times.
import { beforeEach, describe, expect, it } from "vitest";
import { bookableDays, longestFrom, startTimes, type SlotContext } from "@/features/booking/slots";
import { rulesFor } from "@/features/booking/rules";
import { mapSnapshot } from "@/features/map/snapshot";
import { clockTime } from "@/lib/time";
import { onRealStack, setUpTestDatabase } from "@/server/db/testing/database";
import { prices } from "@/server/map/prices";
import { cleanSlate, hour } from "./testing/calls";

const db = setUpTestDatabase();
const minute = 60_000;
type Device = "pc" | "ps5" | "race";
type Case = { start: string; minutes: number };

beforeEach(async () => {
  await db.admin(cleanSlate);
  // Two days are enough to get past the night, and keep the number of cases small.
  await db.admin("update public.settings set booking_horizon_days = 2");
});

/** The schedule and rules as an open map gets them, through the same function and the same Zod. */
async function browserContext(now: Date, device: Device): Promise<SlotContext> {
  const { rows } = await db.as<{ data: object }>("server", "select public.map_snapshot() as data");
  const snapshot = mapSnapshot.parse({ ...rows[0]?.data, prices });
  // The snapshot holds the closures around the real today, and these tests have a day of their own.
  const closures = await db.admin<{ day: string }>("select date::text as day from public.closures");
  return {
    now,
    schedule: {
      ...snapshot.schedule,
      closures: closures.rows.map(({ day }) => day as `${number}-${number}-${number}`),
    },
    rules: rulesFor(snapshot.rules, device),
  };
}

const name = ({ start, minutes }: Case) => `${start} for ${minutes}`;

/** What a customer can pick on the page. */
function pickable(context: SlotContext): Set<string> {
  const { minMinutes, stepMinutes } = context.rules;
  const found = new Set<string>();
  for (const day of bookableDays(context)) {
    for (const { start, open } of startTimes(day, context)) {
      if (!open) continue;
      const longest = longestFrom(start, day, context);
      for (let minutes = minMinutes; minutes <= longest; minutes += stepMinutes) {
        found.add(name({ start: start.toISOString(), minutes }));
      }
    }
  }
  return found;
}

/**
 * From the day before to the day after the last: every half hour with many lengths, and the quarters.
 * PGlite is slow and runs in every `pnpm check`, so there it is a smaller choice. CI asks a real
 * Postgres for all of them.
 */
function everyCase({ now, rules }: SlotContext): Case[] {
  const from = Math.floor(now.getTime() / hour) * hour - (onRealStack ? 24 : 2) * hour;
  const halves = Array.from(
    { length: (rules.horizonDays + (onRealStack ? 3 : 1)) * 24 * 2 },
    (_, n) => from + n * 30 * minute,
  );
  const at = (time: number, minutes: number) => ({ start: new Date(time).toISOString(), minutes });
  if (!onRealStack) return halves.flatMap((time) => [at(time, rules.minMinutes), at(time, 180)]);
  return halves.flatMap((time) => [
    ...[30, 45, 60, 90, 120, 180, 210, 360, 420].map((minutes) => at(time, minutes)),
    at(time + 15 * minute, rules.minMinutes),
  ]);
}

const station = { pc: "pc-01", ps5: "ps-1", race: "race-1" } as const;

/** Asks `book_stations` for each, and undoes each booking before the next one. */
async function bookable(cases: Case[], device: Device, call: string, now?: string) {
  await db.admin(`
    create function private.try_times(p_cases jsonb) returns table (start text, minutes int, reason text)
    language plpgsql as $$
    begin
      for start, minutes in select c.start, c.minutes
        from jsonb_to_recordset(p_cases) as c (start text, minutes int)
      loop
        begin
          reason := ${call}(
            gen_random_uuid(), array['${station[device]}'], start::timestamptz,
            start::timestamptz + minutes * interval '1 minute', 'Lina', '+970591234567', null,
            ${device === "ps5" ? "1" : "null"}, null, ${now ? `'${now}'::timestamptz` : "'browser', 'address'"}
          ) ->> 'reason';
          raise exception 'undo' using errcode = 'UNDO1';
        exception when sqlstate 'UNDO1' then null;
        end;
        return next;
      end loop;
    end $$;`);
  const { rows } = await db.admin<{ start: string; minutes: number; reason: string | null }>(
    "select * from private.try_times($1::jsonb)",
    [JSON.stringify(cases)],
  );
  expect(rows).toHaveLength(cases.length);
  return new Set(rows.filter(({ reason }) => reason === null).map(name));
}

const expectSame = (database: Set<string>, browser: Set<string>) => {
  // Sorted differences, so that a failure names the times.
  expect([...database].filter((each) => !browser.has(each)).sort()).toEqual([]);
  expect([...browser].filter((each) => !database.has(each)).sort()).toEqual([]);
};

const autumn = "2026-10-23T07:00:00Z"; // The clocks go back at 02:00 on Saturday the 24th.
const spring = "2026-03-27T07:00:00Z"; // They go forward at 02:00 on Saturday the 28th.
const winter = "2026-11-19T07:00:00Z";

describe("the same times in the browser and in the database", () => {
  it.each<[string, string, string, Device]>([
    ["an ordinary week", winter, "update public.settings set booking_horizon_days = 7", "pc"],
    ["a PS5", winter, "", "ps5"],
    ["the racing seat", winter, "", "race"],
    ["after midnight, still the evening before", "2026-11-18T22:30:20.5Z", "", "race"],
    ["one minute before the lead time ends", "2026-11-19T17:51:00Z", "", "pc"],
    ["exactly at the lead time", "2026-11-19T17:50:00Z", "", "pc"],
    ["the autumn night", autumn, "", "pc"],
    ["the racing seat on the autumn night", autumn, "", "race"],
    ["in the first 01:30 of autumn", "2026-10-23T22:30:00Z", "", "race"],
    ["in the second 01:30 of autumn", "2026-10-23T23:30:00Z", "", "race"],
    ["the spring night", spring, "", "pc"],
    ["the racing seat on the spring night", spring, "", "race"],
    [
      "opening at 01:30 and closing at 02:30 on the autumn night",
      autumn,
      "update public.opening_hours set opens = '01:30', closes = '02:30'",
      "race",
    ],
    [
      "opening and closing in the hour that spring skips",
      spring,
      `update public.settings set booking_horizon_days = 3;
       update public.opening_hours set opens = '02:30', closes = '03:00'`,
      "race",
    ],
    [
      "closing at 02:30 on the spring night",
      spring,
      "update public.opening_hours set closes = '02:30'",
      "race",
    ],
    [
      "never closing on the autumn night",
      autumn,
      "update public.opening_hours set opens = '00:00', closes = '24:00'",
      "pc",
    ],
    [
      "a forced offset of 3 hours on the autumn night",
      autumn,
      "update public.settings set utc_offset_override_minutes = 180",
      "pc",
    ],
    [
      "a forced offset of 2 hours on the spring night",
      spring,
      "update public.settings set utc_offset_override_minutes = 120",
      "race",
    ],
    [
      "a forced offset west of Greenwich",
      winter,
      "update public.settings set utc_offset_override_minutes = -210",
      "pc",
    ],
    [
      "a closed weekday, a closed date and a period that starts before the last one ends",
      winter,
      `update public.settings set booking_horizon_days = 5;
       update public.opening_hours set closed = true where weekday = 5;
       update public.opening_hours set opens = '01:00' where weekday = 1;
       insert into public.closures (date) values ('2026-11-22')`,
      "pc",
    ],
    [
      "odd steps, lengths and horizon",
      autumn,
      `update public.settings set min_booking_minutes = 45, max_booking_minutes = 200,
         slot_step_minutes = 45, booking_horizon_days = 3, lead_time_minutes = 0`,
      "pc",
    ],
  ])("%s", { timeout: 30_000 }, async (_case, now, change, device) => {
    if (change) await db.admin(change);
    const context = await browserContext(new Date(now), device);
    const browser = pickable(context);
    const cases = everyCase(context);
    const asked = new Set(cases.map(name));
    const allowed = await bookable(cases, device, "private.book_stations", now);
    expectSame(allowed, new Set([...browser].filter((each) => asked.has(each))));
    // Two empty answers would agree as well.
    expect(allowed.size).toBeGreaterThan(0);
  });

  it(
    "holds for the public function too, which reads the real clock",
    { timeout: 30_000 },
    async () => {
      // From the full hour, so that no start becomes too soon while the test runs.
      await db.admin("update public.settings set lead_time_minutes = 0");
      const context = await browserContext(new Date(), "pc");
      const soon = Date.now() + 5 * minute;
      const cases = everyCase(context).filter(
        ({ start }) => Math.abs(Date.parse(start) - soon) > 10 * minute,
      );
      const asked = new Set(cases.map(name));
      const allowed = await bookable(cases, "pc", "public.book_stations");
      expectSame(allowed, new Set([...pickable(context)].filter((each) => asked.has(each))));
      expect(allowed.size).toBeGreaterThan(10);
    },
  );

  it("the nights in these tests are the ones on which the clocks change", async () => {
    const wall = (time: string) => clockTime(new Date(time));
    expect([wall("2026-10-23T22:30:00Z"), wall("2026-10-23T23:30:00Z")]).toEqual([
      "01:30",
      "01:30",
    ]);
    expect([wall("2026-03-27T23:30:00Z"), wall("2026-03-28T00:00:00Z")]).toEqual([
      "01:30",
      "03:00",
    ]);
  });
});
