// @vitest-environment node
// 0007_bookings.sql: booking and its rules. The times are in agreement.db.test.ts, requests at the
// same moment in races.db.test.ts, who may do what in src/server/db/access.db.test.ts.
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { setUpTestDatabase } from "@/server/db/testing/database";
import { refusalReasons } from "./answers";
import {
  bookingCalls,
  cleanSlate,
  evening,
  hour,
  morning,
  refused,
  type BookArguments,
} from "./testing/calls";

const db = setUpTestDatabase();
const { clock, book, booked, cancel, approve, occupied } = bookingCalls(db);

beforeEach(async () => {
  clock.now = morning;
  await db.admin(cleanSlate);
});

const range = (count: number, from = 1) =>
  Array.from({ length: count }, (_, n) => `pc-${String(n + from).padStart(2, "0")}`);
const at = (startsAt: string, hours: number) => ({
  startsAt: new Date(startsAt),
  endsAt: new Date(Date.parse(startsAt) + hours * hour),
});
const set = (change: string) => db.admin(`update public.settings set ${change}`);
const live = (station: string, state: string, busyUntil: Date | null = null) =>
  db.admin(
    `insert into public.station_live (station_id, state, busy_until)
     values ($1, $2::public.station_live_state, $3::timestamptz)`,
    [station, state, busyUntil?.toISOString() ?? null],
  );
const row = async (id: string) =>
  (await db.admin("select * from public.bookings where id = $1", [id])).rows[0];
const count = async () =>
  (await db.admin<{ n: number }>("select count(*)::int as n from public.bookings")).rows[0]?.n;

describe("a booking", () => {
  it("answers with its id, code, status and times, and takes its stations", async () => {
    const answer = await booked({ stations: ["pc-03", "pc-01"] });
    expect(answer).toMatchObject({ ok: true, status: "requested", ...evening });
    expect(await occupied()).toEqual(["pc-01 booking", "pc-03 booking"]);
    expect(await row(answer.id)).toMatchObject({
      code: answer.code,
      device: "pc",
      station_ids: ["pc-01", "pc-03"],
      source: "web",
      controllers: null,
      whole_room_zone_id: null,
      profile_id: null,
    });
  });

  it("counts a station that is named twice once, and trims the name", async () => {
    const { id } = await booked({ stations: ["pc-01", "pc-01"], name: "  لينا " });
    expect(await row(id)).toMatchObject({ station_ids: ["pc-01"], customer_name: "لينا" });
  });

  it("belongs to the account that is signed in", async () => {
    const lina = await db.createPerson();
    const { id } = await booked({ profile: lina.id });
    expect(await row(id)).toMatchObject({ profile_id: lina.id });
  });

  it("has a code of its own, without look-alikes", async () => {
    const { rows } = await db.admin<{ code: string }>(
      "select private.new_booking_code() as code from generate_series(1, 2000)",
    );
    expect(new Set(rows.map(({ code }) => code)).size).toBe(2000);
    for (const { code } of rows) expect(code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    // Every one of the 32 characters turns up.
    expect(new Set(rows.flatMap(({ code }) => [...code])).size).toBe(32);
  });

  it("is tried again with another code when somebody has it", async () => {
    // Only two codes are left in the world, and the first is taken.
    await db.admin(`create or replace function private.new_booking_code() returns text
      language sql volatile as $$ select case when random() < 0.9 then 'AAAAAA' else 'BBBBBB' end $$`);
    const first = await booked({ stations: ["pc-01"] });
    const second = await booked({ stations: ["pc-02"] });
    expect([first.code, second.code].sort()).toEqual(["AAAAAA", "BBBBBB"]);
  });
});

describe("the whole room", () => {
  it.each([
    ["all ten seats of VIP room 1", range(10, 15), "pc-vip-1"],
    ["all ten of VIP room 2, in any order", range(10, 25).reverse(), "pc-vip-2"],
    ["nine of the ten", range(9, 15), null],
    ["ten seats across both rooms", range(10, 20), null],
    ["ten regular seats", range(10), null],
  ])("%s", async (_case, stations, zone) => {
    const { id } = await booked({ stations });
    expect(await row(id)).toMatchObject({ whole_room_zone_id: zone });
  });

  it("is not a VIP PS5 room, which has one console", async () => {
    const { id } = await booked({ stations: ["ps-6"], controllers: 2 });
    expect(await row(id)).toMatchObject({ whole_room_zone_id: null });
  });
});

describe("the rules", () => {
  it.each<[string, Partial<BookArguments>, ReturnType<typeof refused>]>([
    ["no station", { stations: [] }, refused("no_stations")],
    ["a list that is missing", { stations: null }, refused("no_stations")],
    ["eleven stations", { stations: range(11) }, refused("too_many_stations")],
    ["a PC with a PS5", { stations: ["pc-01", "ps-1"], controllers: 1 }, refused("mixed_devices")],
    ["a PS5 with the racing seat", { stations: ["ps-1", "race-1"] }, refused("mixed_devices")],
    ["30 minutes on a PC", at("2026-11-19T18:00:00Z", 0.5), refused("length_not_allowed")],
    ["90 minutes on a PC", at("2026-11-19T18:00:00Z", 1.5), refused("length_not_allowed")],
    ["7 hours", at("2026-11-19T12:00:00Z", 7), refused("length_not_allowed")],
    ["no length", at("2026-11-19T18:00:00Z", 0), refused("length_not_allowed")],
    ["an end before the start", at("2026-11-19T18:00:00Z", -2), refused("length_not_allowed")],
    ["an end at infinity", { endsAt: "infinity" }, refused("length_not_allowed")],
    ["a start at infinity", { startsAt: "infinity" }, refused("length_not_allowed")],
    ["half past", at("2026-11-19T18:30:00Z", 1), refused("start_not_offered")],
    [
      "half a second past",
      { startsAt: "2026-11-19T18:00:00.5Z", endsAt: "2026-11-19T19:00:00.5Z" },
      refused("start_not_offered"),
    ],
    ["before opening", at("2026-11-19T09:00:00Z", 1), refused("outside_hours")],
    ["past closing", at("2026-11-19T23:00:00Z", 2), refused("outside_hours")],
    ["yesterday", at("2026-11-18T18:00:00Z", 1), refused("too_soon")],
    ["a time 2000 years ago", at("0001-01-02T18:00:00Z", 1), refused("too_soon")],
    ["the eighth day", at("2026-11-26T18:00:00Z", 1), refused("too_far")],
    ["a time in 3000 years", at("5026-11-26T18:00:00Z", 1), refused("too_far")],
    ["no name", { name: null }, refused("invalid_customer")],
    ["a blank name", { name: "   " }, refused("invalid_customer")],
    ["a name of 101 letters", { name: "x".repeat(101) }, refused("invalid_customer")],
    ["no phone", { phone: null }, refused("invalid_customer")],
    ["a phone without its country", { phone: "0591234567" }, refused("invalid_customer")],
    ["a phone and more", { phone: "+970591234567\n1" }, refused("invalid_customer")],
    ["an unknown account", { profile: randomUUID() }, refused("unknown_profile")],
    ["a PS5 without controllers", { stations: ["ps-1"] }, refused("controllers_not_allowed")],
    [
      "a PS5 with no controller",
      { stations: ["ps-1"], controllers: 0 },
      refused("controllers_not_allowed"),
    ],
    ["a PS5 with five", { stations: ["ps-1"], controllers: 5 }, refused("controllers_not_allowed")],
    ["a PC with a controller", { controllers: 1 }, refused("controllers_not_allowed")],
    [
      "the racing seat with a controller",
      { stations: ["race-1"], controllers: 1 },
      refused("controllers_not_allowed"),
    ],
    [
      "stations that do not exist",
      { stations: ["pc-99", "'; drop table"] },
      refused("station_unavailable", ["'; drop table", "pc-99"]),
    ],
  ])("refuse %s", async (_case, changes, answer) => {
    expect(await book(changes)).toEqual(answer);
    expect(await occupied()).toEqual([]);
    expect(await count()).toBe(0);
  });

  it.each<[string, Partial<BookArguments>]>([
    ["ten stations", { stations: range(10) }],
    ["two PS5s with four controllers", { stations: ["ps-1", "ps-7"], controllers: 4 }],
    [
      "the racing seat for 30 minutes at half past",
      {
        stations: ["race-1"],
        ...at("2026-11-19T18:30:00Z", 0.5),
      },
    ],
    ["six hours", at("2026-11-19T12:00:00Z", 6)],
    ["the last hour before closing", at("2026-11-19T23:00:00Z", 1)],
    ["across midnight", at("2026-11-19T21:00:00Z", 3)],
    ["the seventh day", at("2026-11-25T23:00:00Z", 1)],
  ])("allow %s", async (_case, changes) => {
    expect(await book(changes)).toMatchObject({ ok: true });
  });

  it("come from the settings, and the racing seat has its own", async () => {
    await set(`min_booking_minutes = 120, race_max_booking_minutes = 60, max_stations_per_booking = 1,
               lead_time_minutes = 0`);
    expect(await book({ stations: range(2) })).toEqual(refused("too_many_stations"));
    expect(await book(at("2026-11-19T18:00:00Z", 1))).toEqual(refused("length_not_allowed"));
    const race = { stations: ["race-1"] };
    expect(await book({ ...race, ...evening })).toEqual(refused("length_not_allowed"));
    expect(await book({ ...race, ...at("2026-11-19T18:00:00Z", 1) })).toMatchObject({ ok: true });
  });

  it("refuse on a closed date and a closed weekday", async () => {
    await db.admin("insert into public.closures (date) values ('2026-11-19')");
    await db.admin("update public.opening_hours set closed = true where weekday = 5");
    expect(await book()).toEqual(refused("outside_hours"));
    expect(await book(at("2026-11-20T18:00:00Z", 1))).toEqual(refused("outside_hours"));
    expect(await book(at("2026-11-21T18:00:00Z", 1))).toMatchObject({ ok: true });
  });

  it("refuse a start within the lead time", async () => {
    clock.now = new Date("2026-11-19T17:50:00.001Z");
    expect(await book()).toEqual(refused("too_soon"));
    clock.now = new Date("2026-11-19T17:50:00Z");
    expect(await book()).toMatchObject({ ok: true });
  });

  it("refuse everything while online booking is off", async () => {
    await set("booking_enabled = false");
    expect(await book()).toEqual(refused("booking_off"));
  });
});

describe("the stations", () => {
  it("must be active, linked and not offline, and each one is named", async () => {
    await db.admin("update public.stations set active = false where id = 'pc-01'");
    await db.admin("update public.stations set ggleap_device_uuid = null where id = 'pc-02'");
    await live("pc-03", "offline");
    await live("pc-04", "free");
    expect(await book({ stations: range(5) })).toEqual(
      refused("station_unavailable", ["pc-01", "pc-02", "pc-03"]),
    );
  });

  it("must be free for the whole time, and may touch another booking", async () => {
    await booked({ stations: ["pc-01", "pc-02"] });
    await db.admin(`insert into public.station_occupancy (station_id, during, kind)
      values ('pc-03', '[2026-11-19 19:00+00,2026-11-19 23:00+00)', 'block')`);
    expect(await book({ stations: range(4) })).toEqual(
      refused("station_taken", ["pc-01", "pc-02", "pc-03"]),
    );
    expect(await book(at("2026-11-19T17:00:00Z", 1))).toMatchObject({ ok: true });
    expect(await book(at("2026-11-19T20:00:00Z", 1))).toMatchObject({ ok: true });
  });

  it("with a walk-in on them are not free for a start within the hour", async () => {
    await live("pc-01", "playing");
    await live("pc-02", "playing", new Date("2026-11-19T18:00:00Z"));
    await live("pc-03", "playing", new Date("2026-11-19T18:01:00Z"));
    clock.now = new Date("2026-11-19T17:00:00Z");
    expect(await book({ stations: range(4) })).toEqual(
      refused("station_in_use", ["pc-01", "pc-03"]),
    );
    clock.now = new Date("2026-11-19T16:59:59Z");
    expect(await book({ stations: range(4) })).toMatchObject({ ok: true });
  });

  it("are all named when they have different problems, under the first reason", async () => {
    clock.now = new Date("2026-11-19T17:30:00Z");
    await booked({ stations: ["pc-02"] });
    await live("pc-01", "playing");
    await live("pc-03", "offline");
    expect(await book({ stations: range(4) })).toEqual(
      refused("station_unavailable", ["pc-01", "pc-02", "pc-03"]),
    );
  });
});

describe("the number of bookings a customer still has", () => {
  const phone = "+970591111111";
  const later = (n: number) => ({ stations: [`pc-0${n}`] });
  const full = refused("too_many_bookings");
  /** A booking that staff said yes to, so that it is no longer a request. */
  const approved = async (changes: Partial<BookArguments>) => {
    const booking = await booked(changes);
    await approve(booking.id);
    return booking;
  };

  it("counts by browser, without signing in, whatever phone is typed", async () => {
    await approved({ browser: "one", ...later(1) });
    await approved({ browser: "one", ...later(2) });
    expect(await book({ browser: "one", ...later(3) })).toEqual(full);
    expect(await book({ browser: "two", ...later(3) })).toMatchObject({ ok: true });
  });

  it("counts by account, whatever phone is typed and from whichever browser", async () => {
    const { id: profile } = await db.createPerson();
    await approved({ profile, browser: "one", ...later(1) });
    await approved({ profile, browser: "two", ...later(2) });
    expect(await book({ profile, browser: "three", ...later(3) })).toEqual(full);
  });

  it("never counts by phone: a typed number takes nothing from its owner", async () => {
    const { id: profile } = await db.createPerson();
    await db.admin("update public.profiles set phone_e164 = $2 where id = $1", [profile, phone]);
    for (const n of [1, 2, 3]) await approved({ phone, browser: `guest-${n}`, ...later(n) });
    await approved({ profile, phone, browser: "own", ...later(4) });
    await approved({ profile, phone, browser: "own", ...later(5) });
    expect(await book({ profile, phone, browser: "own", ...later(6) })).toEqual(full);
    // And the owner's bookings take nothing from a guest.
    expect(await book({ phone, browser: "guest-4", ...later(6) })).toMatchObject({ ok: true });
  });

  it("leaving out the sign-in, or signing in, is no way round it in one browser", async () => {
    const { id: profile } = await db.createPerson();
    await approved({ profile, browser: "one", ...later(1) });
    await approved({ browser: "one", ...later(2) });
    expect(await book({ browser: "one", ...later(3) })).toEqual(full);
    expect(await book({ profile, browser: "one", ...later(3) })).toEqual(full);
    // Somebody else at the same browser pays only for what was made without an account.
    const { id: brother } = await db.createPerson();
    await approved({ profile: brother, browser: "one", ...later(3) });
    expect(await book({ profile: brother, browser: "one", ...later(4) })).toEqual(full);
  });

  it("leaves out what is cancelled, over or ended", async () => {
    const browser = "one";
    const first = await approved({ browser, ...later(1) });
    await approved({ browser, ...later(2) });
    await cancel(first.id, "customer");
    await approved({ browser, ...later(3) });
    expect(await book({ browser, ...later(4) })).toEqual(full);
    await db.admin("update public.bookings set status = 'no_show' where station_ids = '{pc-03}'");
    await approved({ browser, ...later(4) });
    // When the others have ended, whatever their status still says.
    clock.now = new Date("2026-11-19T20:00:00Z");
    const night = at("2026-11-19T21:00:00Z", 1);
    expect(await book({ browser, ...later(5), ...night })).toMatchObject({ ok: true });
  });

  it("follows the setting", async () => {
    await set("max_active_bookings = 1");
    await approved({ browser: "one", ...later(1) });
    expect(await book({ browser: "one", ...later(2) })).toEqual(full);
  });
});

describe("an account", () => {
  const pause = (id: string, until: string) =>
    db.admin(
      "update public.profiles set booking_paused_until = $2, phone_e164 = $3 where id = $1",
      [id, until, "+970593333333"],
    );

  it("that is paused can't book until then, and nobody hears it by typing its number", async () => {
    const { id: profile } = await db.createPerson();
    await pause(profile, "2026-11-19T07:00:01Z");
    expect(await book({ profile })).toEqual(refused("customer_paused"));
    expect(await book({ phone: "+970593333333", browser: "one" })).toMatchObject({ ok: true });
    await pause(profile, "2026-11-19T07:00:00Z");
    expect(await book({ profile, stations: ["pc-02"] })).toMatchObject({ ok: true });
  });

  it("that is deleted can't book", async () => {
    const { id: profile } = await db.createPerson();
    await db.admin("update public.profiles set deleted_at = now() where id = $1", [profile]);
    expect(await book({ profile })).toEqual(refused("unknown_profile"));
  });

  it("leaves its bookings behind when it is erased", async () => {
    const { id: profile } = await db.createPerson();
    const { id } = await booked({ profile });
    await db.admin("delete from auth.users where id = $1", [profile]);
    expect(await row(id)).toMatchObject({ profile_id: null, status: "requested" });
  });
});

describe("the idempotency key", () => {
  const request = { key: randomUUID(), stations: ["pc-01", "pc-02"], phone: "+970594444444" };

  it("gives the first booking again for the same request, in any order of stations", async () => {
    const first = await booked(request);
    expect(await book({ ...request, stations: ["pc-02", "pc-01", "pc-02"] })).toEqual(first);
    expect(await count()).toBe(1);
  });

  it("does so when booking is off by then, and tells the status of now", async () => {
    const first = await booked(request);
    await cancel(first.id, "customer");
    await set("booking_enabled = false");
    clock.now = new Date("2026-12-24T07:00:00Z");
    expect(await book(request)).toEqual({ ...first, status: "cancelled" });
  });

  it("does so whatever time zone the connection has", async () => {
    const first = await booked(request);
    await db.admin("set local time zone 'Asia/Tokyo'");
    expect(await book(request)).toEqual(first);
  });

  it.each<[string, Partial<BookArguments>]>([
    ["other stations", { stations: ["pc-01"] }],
    ["another start", { startsAt: new Date("2026-11-19T17:00:00Z") }],
    ["another end", { endsAt: new Date("2026-11-19T21:00:00Z") }],
    ["another phone", { phone: "+970595555555" }],
    ["another name", { name: "Sami" }],
    ["controllers", { controllers: 1 }],
    ["an account", { profile: randomUUID() }],
  ])("is refused with %s, and says nothing about the booking", async (_case, changes) => {
    await booked(request);
    expect(await book({ ...request, ...changes })).toEqual(refused("key_reused"));
    expect(await count()).toBe(1);
  });

  it("can be tried again after a refusal", async () => {
    await set("booking_enabled = false");
    expect(await book(request)).toEqual(refused("booking_off"));
    await set("booking_enabled = true");
    expect(await book(request)).toMatchObject({ ok: true });
  });
});

describe("a mistake of the caller is an error, not an answer", () => {
  it.each<[string, Partial<BookArguments>]>([
    ["no idempotency key", { key: null as unknown as string }],
    ["a missing station id", { stations: ["pc-01", null] }],
  ])("%s", async (_case, changes) => {
    await expect(book(changes)).rejects.toMatchObject({ code: "22004" });
  });
});

describe("when the lock itself refuses", () => {
  // Only code that writes without the locks of 0007_bookings.sql can cause it: the check before says
  // that the station is free, so the check is made blind here.
  const blind = () =>
    db.admin(`create or replace function private.choice_refusal(
        p_at timestamptz, p_station_ids text[], p_starts_at timestamptz, p_ends_at timestamptz,
        p_hold_key uuid) returns jsonb language sql as 'select null::jsonb'`);

  it("the answer is still a refusal, and nothing of the booking is left", async () => {
    await booked({ stations: ["pc-02"] });
    await blind();
    expect(await book({ stations: ["pc-01", "pc-02"] })).toEqual(
      refused("station_taken", ["pc-02"]),
    );
    expect(await occupied()).toEqual(["pc-02 booking"]);
    expect(await count()).toBe(1);
  });
});

it("the reasons in answers.ts are those of the database", async () => {
  const { rows } = await db.admin<{ reason: string }>(
    "select unnest(enum_range(null::private.booking_refusal))::text as reason",
  );
  expect(rows.map(({ reason }) => reason)).toEqual(refusalReasons);
});
