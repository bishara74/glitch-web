import { requestsData } from "@/features/admin/requests";
import { createRequestLook, requestTime } from "@/server/booking/look";
import { bookingCalls, cleanSlate, type BookArguments } from "@/server/booking/testing/calls";
import type { TestDatabase } from "@/server/db/testing/database";
import { createWorld } from "@/server/ggleap/testing/world";
import type { Booking } from "../../../../tools/fake-ggleap/state";
import { fakeIds } from "../../../../tools/fake-ggleap/seed";
import { bookingsContext, missingIds, type BookingsStore } from "../bookings-store";
import { createOutbox } from "../outbox";
import type { OutboxApi } from "../outbox-send";
import { outboxOutcome, outboxTasks, type OutboxStore } from "../outbox-store";
import { createBookingSync, type BookingsApi } from "../syncBookings";
import { runTick, type Job } from "../tick";
import { createVisits } from "../noShow";
import { createLiveSync, type LiveApi } from "../syncLive";
import { testLiveStore, testTickStore, testVisitsStore } from "./store";

export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const pc = (n: number) => fakeIds.machine(n);

/** One connection has one role and one savepoint at a time, so its users take turns. */
export function inTurns(db: TestDatabase): TestDatabase {
  let turn: Promise<unknown> = Promise.resolve();
  const queued = <T>(work: () => Promise<T>): Promise<T> => {
    const result = turn.then(work);
    turn = result.catch(() => undefined);
    return result;
  };
  return {
    admin: (sql, params) => queued(() => db.admin(sql, params)),
    as: (actor, sql, params) => queued(() => db.as(actor, sql, params)),
    createPerson: (role, data) => queued(() => db.createPerson(role, data)),
  };
}

async function one(db: TestDatabase, sql: string, params: unknown[]): Promise<unknown> {
  return (await db.as<{ answer: unknown }>("server", sql, params)).rows[0]?.answer;
}

/** The functions of 0008_sync.sql and 0010_booking_requests.sql on the test database, on the test's clock. */
export function testOutboxStore(db: TestDatabase, clock: { time: number }): OutboxStore {
  const at = () => new Date(clock.time).toISOString();
  return {
    claim: async (limit, bookingId) =>
      outboxTasks.parse(
        await one(db, "select public.claim_outbox($1, $2, $3) as answer", [limit, bookingId, at()]),
      ),
    settle: async ({ id, claim }, result) =>
      outboxOutcome.parse(
        await one(db, "select public.settle_outbox($1, $2, $3::jsonb, $4) as answer", [
          id,
          claim,
          JSON.stringify(result),
          at(),
        ]),
      ),
    outcome: async (bookingId) =>
      outboxOutcome.parse(
        await one(db, "select public.booking_outcome($1) as answer", [bookingId]),
      ),
  };
}

export function testBookingsStore(db: TestDatabase): BookingsStore {
  return {
    async read(at) {
      const sql = "select * from public.booking_sync_context($1)";
      return bookingsContext.parse((await db.as("server", sql, [at.toISOString()])).rows[0]);
    },
    async save(at, { rows, seen, complete, near, farNext }) {
      const sql = `select to_jsonb(public.save_booking_sync(
        $1, $2::jsonb, $3::uuid[], $4, $5, $6, $7)) as answer`;
      const [from, to] = [complete?.from.toISOString(), complete?.to.toISOString()];
      return missingIds.parse(
        await one(db, sql, [
          at.toISOString(),
          JSON.stringify(rows),
          seen,
          from ?? null,
          to ?? null,
          near,
          farNext,
        ]),
      );
    },
    async endMissing(uuid, at) {
      await db.as("server", "select public.end_missing_booking($1, $2)", [uuid, at.toISOString()]);
    },
  };
}

/** Every station is linked to its device in the fake, and nothing is booked. */
export async function linkEverything(db: TestDatabase): Promise<void> {
  await db.admin(`${cleanSlate}
    delete from public.gg_sync_state;
    delete from public.gg_bookings;
    delete from private.station_sessions;
    delete from public.sync_conflicts;
    delete from private.gg_calls;
    update private.gg_limiter set paused_until = null, calls_today = 0;
    update private.booking_sync set near_at = null, far_at = null, far_next = null;
    update private.tick_lease set tick = null, until = null;`);
  await db.admin(
    `update public.stations set ggleap_device_uuid = (
       case device when 'pc' then '00000000-0000-4000-8001-' when 'ps5' then '00000000-0000-4000-8002-'
       else '00000000-0000-4000-8002-' end
       || lpad(case device when 'race' then '8' else (regexp_replace(id, '\\D', '', 'g'))::int::text end, 12, '0')
     )::uuid`,
  );
}

type Trouble = Partial<OutboxApi & BookingsApi & LiveApi>;

/**
 * Our jobs, the real client and the real SQL against the fake ggLeap, on one clock. It is Wednesday
 * 23 December 2026, 12:00 in Bethlehem, and a booking is for 20:00 to 22:00 unless it says otherwise.
 */
export function createSyncWorld(
  bare: TestDatabase,
  change: (api: ReturnType<typeof createWorld>["api"]) => Trouble = () => ({}),
) {
  const db = inTurns(bare);
  const world = createWorld(db);
  const { clock } = world;
  const calls = bookingCalls(db);
  const api = { ...world.api, ...change(world.api) };
  const outbox = createOutbox({
    api,
    store: testOutboxStore(db, clock),
    startTimer: clock.startTimer,
  });
  const sync = createBookingSync({
    api,
    store: testBookingsStore(db),
    startTimer: clock.startTimer,
  });
  const look = createRequestLook({
    api: { ...world.api, ...change(world.api) },
    store: testBookingsStore(db),
    startTimer: clock.startTimer,
    async readRequest(id) {
      const sql = "select * from public.request_look($1, $2)";
      const { rows } = await db.as("server", sql, [id, new Date(clock.time).toISOString()]);
      return requestTime.parse(rows[0] ?? null);
    },
  });
  const live = createLiveSync({ api, store: testLiveStore(db), startTimer: clock.startTimer });
  const visits = createVisits(testVisitsStore(db));
  const store = testTickStore(db, clock);
  const evening = {
    startsAt: new Date("2026-12-23T18:00:00Z"),
    endsAt: new Date("2026-12-23T20:00:00Z"),
  };

  /** Puts the database's own clock, which the trigger reads, on the test's. */
  const onTheClock = (op: string, wait: number) =>
    db.admin(
      `update public.ggleap_outbox set next_attempt_at = $2
       where op = $1::public.outbox_op and status = 'queued' and attempts = 0`,
      [op, new Date(clock.time + wait).toISOString()],
    );

  const tick = (...jobs: Job[]) =>
    runTick({ jobs: jobs.length > 0 ? jobs : [outbox.job, sync], store, now: Date.now });

  return {
    ...world,
    db,
    outbox,
    sync,
    live,
    visits,
    evening,
    tick,
    async nextTick(after = 30 * SECOND) {
      clock.time += after;
      return tick();
    },
    /** A customer asks for seats. Staff have not answered. */
    async request(changes: Partial<BookArguments> = {}) {
      calls.clock.now = new Date(clock.time);
      return calls.booked({ ...evening, ...changes });
    },
    /** What staff answer to a request on our page, without the look in ggLeap before it. */
    async decide(
      actor: string | null,
      id: string,
      decision: string,
      reason?: string,
      ggleap?: string,
    ) {
      calls.clock.now = new Date(clock.time);
      const answer = await calls.decide(actor, id, decision, reason, { ggleap });
      await onTheClock("create_booking", 10 * SECOND);
      return answer;
    },
    /** The waiting requests, as the page gets them. */
    async waiting() {
      const sql = "select private.requests_page($1) as answer";
      const { rows } = await db.admin<{ answer: unknown }>(sql, [
        new Date(clock.time).toISOString(),
      ]);
      return requestsData.parse(rows[0]?.answer).waiting;
    },
    /** The look in ggLeap that our page takes before `decide`. */
    look,
    /** The tick ends what ran out and could not be looked up. */
    async expire() {
      const at = new Date(clock.time).toISOString();
      const sql = "select public.end_expired_requests($1) as answer";
      return one(db, sql, [at]);
    },
    async audit(id: string): Promise<string[]> {
      const { rows } = await db.admin<{ line: string }>(
        `select concat_ws(' ', action, coalesce(actor_role::text, 'nobody')) as line
         from public.audit_log where entity_id = $1 order by id`,
        [id],
      );
      return rows.map(({ line }) => line);
    },
    /** A booking that staff approved, on its way to ggLeap. */
    async book(changes: Partial<BookArguments> = {}) {
      calls.clock.now = new Date(clock.time);
      const booking = await calls.booked({ ...evening, ...changes });
      await calls.approve(booking.id);
      await onTheClock("create_booking", 10 * SECOND);
      return booking;
    },
    async tryToBook(changes: Partial<BookArguments> = {}) {
      calls.clock.now = new Date(clock.time);
      return calls.book({ ...evening, ...changes });
    },
    async cancel(id: string) {
      calls.clock.now = new Date(clock.time);
      const answer = await calls.cancel(id, "customer");
      await onTheClock("delete_booking", 0);
      return answer;
    },
    occupied: calls.occupied,
    async row(id: string) {
      const { rows } = await db.admin<Record<string, unknown>>(
        "select * from public.bookings where id = $1",
        [id],
      );
      return rows[0] ?? {};
    },
    /** The booking that this ggLeap id became. */
    async imported(uuid: string) {
      const { rows } = await db.admin<Record<string, unknown>>(
        "select * from public.bookings where ggleap_booking_uuid = $1",
        [uuid],
      );
      return rows[0];
    },
    /** "create_booking queued 1", in order. */
    async orders(): Promise<string[]> {
      const { rows } = await db.admin<{ line: string }>(
        `select concat_ws(' ', op, status, attempts) as line from public.ggleap_outbox
         order by op, created_at, id`,
      );
      return rows.map(({ line }) => line);
    },
    async conflicts() {
      const { rows } = await db.admin<{ kind: string; station: string | null; open: boolean }>(
        `select kind::text, station_id as station, booking_id as booking, resolved_at is null as open
         from public.sync_conflicts order by created_at, station_id`,
      );
      return rows;
    },
    async lastError(job: string) {
      const { rows } = await db.admin<{ last_error: string | null }>(
        "select last_error from public.gg_sync_state where job = $1",
        [job],
      );
      return rows[0]?.last_error ?? null;
    },
    /** What ggLeap holds, without a call to its API. */
    async inGgleap({ all = false } = {}): Promise<Booking[]> {
      const { bookings } = (await world.control("list-bookings")) as { bookings: Booking[] };
      return bookings.filter(({ deleted, finishedAt }) => all || (!deleted && finishedAt === null));
    },
    /** Staff book in the ggLeap admin. */
    async staffBook(change: object, allowOverlap = false): Promise<string> {
      await world.control("clock", { now: new Date(clock.time).toISOString() });
      const booking = {
        Name: "Walk-in",
        Start: evening.startsAt.toISOString(),
        Duration: 120,
        Machines: [],
        ...change,
      };
      const answer = await world.control("booking", { booking, allowOverlap });
      return (answer as { BookingUuid: string }).BookingUuid;
    },
    async staffChange(uuid: string, change: object) {
      await world.control("clock", { now: new Date(clock.time).toISOString() });
      await world.control("change-booking", { uuid, ...change });
    },
  };
}
