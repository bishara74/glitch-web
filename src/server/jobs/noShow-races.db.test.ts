// @vitest-environment node
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, businessDay, openingPeriod } from "@/lib/time";
import { cleanSlate, newPhone } from "@/server/booking/testing/calls";
import { onRealStack } from "@/server/db/testing/database";
import { openLocalStack, type Driver } from "@/server/db/testing/drivers";

type Statement = { sql: string; params: unknown[] };
const MINUTE = 60_000;
const ROUNDS = 8;

// Real stack only: PGlite has one connection. These tests commit, and clean up.
describe.skipIf(!onRealStack)("a no-show, at the same moment as", { timeout: 60_000 }, () => {
  const [device, staff, browser] = [randomUUID(), randomUUID(), randomUUID()];
  let admin: Driver;
  let gate: Driver;
  let desks: { connection: Driver; pid: number }[] = [];
  let links: { id: string; device: string | null; active: boolean }[] = [];
  let hoursBefore: { weekday: number; opens: string; closes: string; closed: boolean }[] = [];

  // Tomorrow at 08:00, open all day, so that by the real clock it can be booked and cancelled at any
  // hour. The jobs are told that it is the deadline already.
  const [opens, closes] = ["00:00", "23:59"];
  const hours = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opens, closes, closed: false }));
  const schedule = { hours, closures: [], utcOffsetMinutes: null };
  const opening = openingPeriod(addDays(businessDay(new Date(), schedule), 1), schedule)?.opens;
  const start = (opening?.getTime() ?? 0) + 8 * 60 * MINUTE;
  const at = (minutes: number) => new Date(start + minutes * MINUTE).toISOString();
  const deadline = at(15);

  const clean = () =>
    admin.query(`${cleanSlate}
      delete from public.gg_bookings;
      delete from public.gg_machines;
      delete from public.sync_conflicts;
      delete from private.station_sessions;`);

  beforeAll(async () => {
    admin = await openLocalStack();
    gate = await openLocalStack();
    desks = await Promise.all(
      Array.from({ length: 2 }, async () => {
        const connection = await openLocalStack();
        const { rows } = await connection.query<{ pid: number }>("select pg_backend_pid() as pid");
        return { connection, pid: rows[0]?.pid ?? 0 };
      }),
    );
    await admin.query("insert into auth.users (id) values ($1)", [staff]);
    await admin.query("update public.profiles set role = 'staff' where id = $1", [staff]);
    links = (
      await admin.query<(typeof links)[number]>(
        "select id, ggleap_device_uuid::text as device, active from public.stations",
      )
    ).rows;
    hoursBefore = (
      await admin.query<(typeof hoursBefore)[number]>(
        "select weekday, opens::text, closes::text, closed from public.opening_hours",
      )
    ).rows;
    await admin.query("update public.opening_hours set opens = $1, closes = $2, closed = false", [
      opens,
      closes,
    ]);
  }, 60_000);

  afterAll(async () => {
    await Promise.all(desks.map(({ connection }) => connection.close()));
    await gate?.close();
    if (!admin) return;
    await clean();
    for (const each of hoursBefore) {
      await admin.query(
        "update public.opening_hours set opens = $2, closes = $3, closed = $4 where weekday = $1",
        [each.weekday, each.opens, each.closes, each.closed],
      );
    }
    for (const { id, device: before, active } of links) {
      await admin.query(
        "update public.stations set ggleap_device_uuid = $2::uuid, active = $3 where id = $1",
        [id, before, active],
      );
    }
    await admin.query("delete from auth.users where id = $1", [staff]);
    await admin.close();
  });

  /** What ggLeap says of PC 01 at the deadline. */
  const reading = (live: "free" | "playing"): Statement => ({
    sql: "select public.save_live_sync($1, $2::jsonb, null) as answer",
    params: [
      deadline,
      JSON.stringify([
        { uuid: device, name: "PC 01", state: "Unknown", user_uuid: null, raw: {}, live },
      ]),
    ],
  });
  /** What ggLeap says of the booking at the deadline. */
  const bookingSync = (uuid: string, from: number, to: number): Statement => ({
    sql: "select public.save_booking_sync($1, $2::jsonb, $3::uuid[]) as answer",
    params: [
      deadline,
      JSON.stringify([
        {
          uuid,
          starts_at: at(from),
          ends_at: at(to),
          device_uuids: [device],
          user_uuid: null,
          state: "live",
          metadata: {},
          raw: {},
          codes: [],
        },
      ]),
      [uuid],
    ],
  });
  const noShow: Statement = {
    sql: "select public.end_no_shows($1) as answer",
    params: [deadline],
  };

  /** A confirmed booking of PC 01 that nobody came for, with all the proof there is. */
  async function dueBooking() {
    await clean();
    await admin.query(
      "update public.stations set ggleap_device_uuid = $1::uuid where id = 'pc-01'",
      [device],
    );
    const uuid = randomUUID();
    const { rows } = await admin.query<{ id: string }>(
      `insert into public.bookings (code, customer_name, customer_phone, device, station_ids,
         starts_at, ends_at, idempotency_key, status, request_expires_at, decided_at, confirmed_at,
         ggleap_booking_uuid)
       values (private.new_booking_code(), 'Lina', '+970591111111', 'pc', '{pc-01}', $1, $2,
         gen_random_uuid(), 'confirmed', now(), now(), now(), $3) returning id`,
      [at(0), at(120), uuid],
    );
    const id = rows[0]?.id ?? "";
    await admin.query(
      `insert into private.booking_senders (booking_id, guest, browser, locale)
       values ($1, true, $2, 'ar')`,
      [id, browser],
    );
    await admin.query(
      `insert into public.station_occupancy (station_id, during, kind, booking_id)
       values ('pc-01', tstzrange($1, $2), 'booking', $3)`,
      [at(0), at(120), id],
    );
    for (const { sql, params } of [reading("free"), bookingSync(uuid, 0, 120)]) {
      await admin.query(sql, params);
    }
    return { id, uuid };
  }

  /** Sends both while the stations and bookings are locked, and lets them go when both wait. */
  async function together(statements: Statement[]): Promise<unknown[]> {
    await gate.query("begin");
    await gate.query("select 1 from public.stations order by id for update");
    await gate.query("select 1 from public.bookings order by id for update");
    const answers = Promise.all(
      statements.map(async ({ sql, params }, n) => {
        const result = await desks[n]?.connection.query<{ answer: unknown }>(sql, params);
        return result?.rows[0]?.answer;
      }),
    );
    answers.catch(() => {});
    try {
      const waiting = `select count(*)::int as n from pg_stat_activity
        where pid = any($1::int[]) and wait_event_type = 'Lock'`;
      await expect
        .poll(async () => (await admin.query(waiting, [desks.map(({ pid }) => pid)])).rows, {
          timeout: 10_000,
        })
        .toEqual([{ n: statements.length }]);
    } finally {
      await gate.query("commit");
    }
    return answers;
  }
  /** Both at once, each of them first in half of the rounds. The other one's answer. */
  async function race(round: number, other: Statement): Promise<unknown> {
    const isFirst = round % 2 === 0;
    const answers = await together(isFirst ? [other, noShow] : [noShow, other]);
    expect(answers[isFirst ? 1 : 0]).toEqual([]);
    return answers[isFirst ? 0 : 1];
  }

  /** The booking, its seats, and the reasons of the deletions it ordered. */
  async function result(id: string) {
    const { rows } = await admin.query<{ status: string; seats: number; deletions: string[] }>(
      `select b.status::text,
         (select count(*)::int from public.station_occupancy o where o.booking_id = b.id) as seats,
         array(select o.payload ->> 'reason' from public.ggleap_outbox o
               where o.booking_id = b.id and o.op = 'delete_booking') as deletions
       from public.bookings b where b.id = $1`,
      [id],
    );
    return rows[0];
  }
  const ended = { status: "no_show", seats: 0, deletions: ["NoShow"] };

  it("a check-in: one of the two, and never a deletion of somebody who is there", async () => {
    for (let round = 0; round < 3 * ROUNDS; round++) {
      const { id } = await dueBooking();
      const [arrival, sweep] = desks;
      // A check-in waits for nobody, so there is nothing to hold it at.
      const arrives = async () => {
        const { sql, params } = reading("playing");
        await arrival?.connection.query(sql, params);
        await arrival?.connection.query("select public.check_in_arrivals($1)", [deadline]);
      };
      await Promise.all([arrives(), sweep?.connection.query(noShow.sql, noShow.params)]);
      // One that was locked at that moment is found by the next tick.
      await admin.query(noShow.sql, noShow.params);
      const booking = await result(id);
      if (booking?.status !== "no_show") {
        expect(booking).toEqual({ status: "checked_in", seats: 1, deletions: [] });
      } else expect(booking).toEqual(ended);
    }
  });

  it.each([
    ["the customer's cancel", { by: "customer", actor: null, mark: browser }],
    ["a cancel by staff", { by: "staff", actor: staff, mark: null }],
  ])("%s: one ends it, and one deletion is ordered", async (_who, { by, actor, mark }) => {
    for (let round = 0; round < ROUNDS; round++) {
      const { id } = await dueBooking();
      const answer = await race(round, {
        sql: "select public.cancel_booking($1, $2, $3, $4) as answer",
        params: [id, by, actor, mark],
      });
      const booking = await result(id);
      if (booking?.status === "cancelled") {
        expect(answer).toMatchObject({ ok: true, status: "cancelled" });
        expect(booking).toEqual({ status: "cancelled", seats: 0, deletions: ["Canceled"] });
      } else {
        expect(answer).toMatchObject({ ok: false, reason: "not_cancellable" });
        expect(booking).toEqual(ended);
      }
    }
  });

  it("a move in ggLeap: a booking that moved in time is left alone", async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const { id, uuid } = await dueBooking();
      await race(round, bookingSync(uuid, 180, 300));
      const booking = await result(id);
      if (booking?.status === "confirmed") {
        expect(booking).toEqual({ status: "confirmed", seats: 1, deletions: [] });
      } else expect(booking).toEqual(ended);
    }
  });

  it("a new booking of the seat: it is refused, or has the seat alone", async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const { id } = await dueBooking();
      const answer = (await race(round, {
        sql: `select public.book_stations(gen_random_uuid(), '{pc-01}', $1::timestamptz,
                $2::timestamptz, 'Rami', $3, p_browser => $4, p_address => $5) as answer`,
        params: [at(0), at(120), newPhone(), randomUUID(), randomUUID()],
      })) as { ok: boolean; reason?: string; id?: string };
      expect(await result(id)).toEqual(ended);
      const { rows } = await admin.query("select booking_id as id from public.station_occupancy");
      if (answer.ok) expect(rows).toEqual([{ id: answer.id }]);
      else {
        expect(answer.reason).toBe("station_taken");
        expect(rows).toEqual([]);
      }
    }
  });
});
