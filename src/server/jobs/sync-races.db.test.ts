// @vitest-environment node
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { addDays, businessDay, openingPeriod } from "@/lib/time";
import { sendBookingNow } from "@/server/booking/send";
import { bookStations, cancelBooking } from "@/server/booking/store";
import { newPhone } from "@/server/booking/testing/calls";
import { onRealStack, type TestDatabase } from "@/server/db/testing/database";
import { openLocalStack, type Driver } from "@/server/db/testing/drivers";
import { getBooking, getBookings } from "@/server/ggleap";
import { realTime } from "@/server/ggleap/deps";
import { createFakeGgleap } from "../../../tools/fake-ggleap/handler";
import { createFakeServer } from "../../../tools/fake-ggleap/node-server";
import type { Booking } from "../../../tools/fake-ggleap/state";
import { testEnv } from "../../../tests/e2e/test-env";
import { databaseBookingsStore } from "./bookings-store";
import { jobs } from "./list";
import { databaseOutboxStore } from "./outbox-store";
import { createBookingSync } from "./syncBookings";
import { linkEverything, pc } from "./testing/sync-world";

const HOUR = 3_600_000;

// Real stack only: PGlite has no Data API and one connection. These tests commit, and clean up.
describe.skipIf(!onRealStack)("the sync over the Data API", { timeout: 60_000 }, () => {
  let admin: Driver;
  let servers: Driver[] = [];
  const staff = randomUUID();
  let links: { id: string; device: string | null; active: boolean }[] = [];
  const fake = createFakeGgleap();
  const ggleap = createFakeServer(fake);

  // Open all day, in the database too: a closed center is read rarely, and then in many calls. So these
  // tests do the same at any hour, and tomorrow is one of the two days that every run reads.
  const [opens, closes] = ["00:00", "23:59"];
  const hours = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opens, closes, closed: false }));
  let hoursBefore: { weekday: number; opens: string; closes: string; closed: boolean }[] = [];
  const schedule = { hours, closures: [], utcOffsetMinutes: null };
  const opening = openingPeriod(addDays(businessDay(new Date(), schedule), 1), schedule)?.opens;
  const startsAt = new Date((opening?.getTime() ?? 0) + 8 * HOUR);
  const endsAt = new Date(startsAt.getTime() + 2 * HOUR);

  const clean = () =>
    linkEverything({
      admin: (sql: string, params?: unknown[]) => admin.query(sql, params),
    } as TestDatabase);

  beforeAll(async () => {
    for (const [name, value] of Object.entries(testEnv)) {
      if (!name.includes("SUPABASE")) vi.stubEnv(name, value);
    }
    const { hostname, port } = new URL(testEnv.GGLEAP_BASE_URL);
    await new Promise<void>((resolve) => ggleap.listen(Number(port), hostname, resolve));
    admin = await openLocalStack();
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
    servers = await Promise.all(Array.from({ length: 20 }, () => openLocalStack()));
    for (const server of servers) await server.query("set role service_role");
    await admin.query("insert into auth.users (id) values ($1)", [staff]);
    await admin.query("update public.profiles set role = 'staff' where id = $1", [staff]);
  }, 60_000);

  beforeEach(async () => {
    fake.reset();
    await clean();
    // A token of an earlier run is unknown to this fake.
    await admin.query("update private.gg_auth set jwt = null, fetched_at = null where id = 1");
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    ggleap.close();
    await Promise.all(servers.map((server) => server.close()));
    if (!admin) return;
    await clean();
    for (const each of hoursBefore) {
      await admin.query(
        "update public.opening_hours set opens = $2, closes = $3, closed = $4 where weekday = $1",
        [each.weekday, each.opens, each.closes, each.closed],
      );
    }
    await admin.query("delete from auth.users where id = $1", [staff]);
    for (const { id, device, active } of links) {
      await admin.query(
        "update public.stations set ggleap_device_uuid = $2::uuid, active = $3 where id = $1",
        [id, device, active],
      );
    }
    await admin.close();
  });

  async function book(stationIds: string[]) {
    const browser = randomUUID();
    const answer = await bookStations({
      idempotencyKey: randomUUID(),
      stationIds,
      startsAt,
      endsAt,
      customerName: "Lina",
      customerPhone: newPhone(),
      browser,
      address: randomUUID(),
      locale: "ar",
      saveOnProfile: false,
      ...(stationIds[0]?.startsWith("ps") && { controllers: 2 }),
    });
    if (!answer.ok) throw new Error(`Not booked: ${answer.reason}`);
    await approve(answer.id);
    return { ...answer, browser };
  }
  async function approve(id: string) {
    const { rows } = await admin.query(
      "select private.decide_request($1, $2, 'confirm', null, null, null) as answer",
      [staff, id],
    );
    expect(rows).toEqual([{ answer: "approved" }]);
  }
  async function control(path: string, body: object = {}): Promise<unknown> {
    const init = { method: "POST", body: JSON.stringify(body) };
    return (await fake.fetch(new Request(`http://fake.test/__control/${path}`, init))).json();
  }
  const inGgleap = async () => {
    const { bookings } = (await control("list-bookings")) as { bookings: Booking[] };
    return bookings.filter(({ deleted }) => !deleted);
  };
  const status = async (id: string) =>
    (
      await admin.query<{ status: string }>(
        "select status::text from public.bookings where id = $1",
        [id],
      )
    ).rows[0]?.status;
  const context = () => ({
    at: new Date(),
    signal: AbortSignal.timeout(20_000),
    countCall: () => {},
  });
  const run = (name: string) => jobs.find((job) => job.name === name)?.run(context());
  const sync = createBookingSync({
    api: { getBookings, getBooking },
    store: databaseBookingsStore,
    startTimer: realTime.startTimer,
  });

  it("sends, takes over and cancels, with the functions the app really uses", async () => {
    const booking = await book(["ps-1", "ps-2"]);
    expect(await sendBookingNow(booking.id)).toEqual({ status: "confirmed" });
    const [there] = await inGgleap();
    await run("bookings");
    await control("change-booking", { uuid: there?.uuid, consoles: [], machines: [pc(3)] });
    const { BookingUuid } = (await control("booking", {
      booking: { Name: "Walk-in", Start: startsAt, Duration: 60, Machines: [pc(5)] },
    })) as { BookingUuid: string };
    await sync.run(context());
    const { rows } = await admin.query(
      `select station_ids, source::text from public.bookings order by station_ids`,
    );
    expect(rows).toEqual([
      { station_ids: ["pc-03"], source: "web" },
      { station_ids: ["pc-05"], source: "ggleap" },
    ]);

    const { id: bookingId, browser } = booking;
    expect(await cancelBooking({ bookingId, by: "customer", browser })).toMatchObject({ ok: true });
    await run("outbox");
    expect((await inGgleap()).map(({ uuid }) => uuid)).toEqual([BookingUuid]);

    // Gone without a trace: two runs, and a question about it.
    await control("change-booking", { uuid: BookingUuid, dropped: true });
    await sync.run(context());
    await sync.run(context());
    const gone = await admin.query(
      "select status::text from public.bookings where source = 'ggleap'",
    );
    expect(gone.rows).toEqual([{ status: "cancelled" }]);
  });

  it("two ticks and two requests of the customer at once: one booking in ggLeap", async () => {
    for (const seat of ["ps-1", "ps-2", "ps-3"]) {
      const { id } = await book([seat]);
      await admin.query("update public.ggleap_outbox set next_attempt_at = now()");
      await Promise.all([sendBookingNow(id), run("outbox"), sendBookingNow(id), run("outbox")]);
      expect(await status(id)).toBe("confirmed");
    }
    expect(await inGgleap()).toHaveLength(3);
  });

  it("20 senders on 20 connections: each order has one", async () => {
    const ids: string[] = [];
    for (let n = 1; n <= 7; n++) ids.push((await book([`pc-0${n}`])).id);
    await admin.query("update public.ggleap_outbox set next_attempt_at = now()");
    const answers = await Promise.all(
      servers.map((server) =>
        server.query<{ tasks: { id: string }[] }>("select public.claim_outbox(3) as tasks"),
      ),
    );
    const claimed = answers.flatMap(({ rows }) => rows[0]?.tasks ?? []).map(({ id }) => id);
    expect(new Set(claimed).size).toBe(claimed.length);
    // One that was locked at that moment is left for the next.
    const rest = await databaseOutboxStore.claim(20, null, AbortSignal.timeout(5000));
    expect(new Set([...claimed, ...rest.map(({ id }) => id)]).size).toBe(ids.length);
  });

  it("booking, cancelling, sending and syncing at once never end in a deadlock", async () => {
    const uuids = Array.from({ length: 6 }, () => randomUUID());
    /** What staff did in ggLeap: six bookings that jump between ten PCs. */
    const answer = (round: number) =>
      JSON.stringify(
        uuids.map((uuid, n) => ({
          uuid,
          starts_at: startsAt,
          ends_at: endsAt,
          device_uuids: [pc(((n + round) % 10) + 1), pc(((n * 3 + round) % 10) + 1)],
          state: "live",
          metadata: {},
          raw: {},
          codes: [],
        })),
      );
    for (let round = 0; round < 8; round++) {
      await Promise.all(
        servers.map(async (server, n) => {
          if (n % 5 === 0) {
            const sql = "select public.save_booking_sync(now(), $1::jsonb, $2::uuid[])";
            return server.query(sql, [answer(round + n), uuids]);
          }
          const browser = randomUUID();
          const { rows } = await server.query<{ answer: { ok: boolean; id: string } }>(
            `select public.book_stations(gen_random_uuid(), $1::text[], $2::timestamptz,
               $3::timestamptz, 'Lina', $4, p_browser => $5, p_address => $6) as answer`,
            [
              [`pc-0${((n + round) % 9) + 1}`, `pc-0${((n * 2 + round) % 9) + 1}`],
              startsAt.toISOString(),
              endsAt.toISOString(),
              newPhone(),
              browser,
              randomUUID(),
            ],
          );
          const made = rows[0]?.answer;
          if (!made?.ok) return;
          // Staff say yes to most. The sync may have been faster with a clash or with a yes.
          if (n % 4 !== 3) {
            await admin.query(
              "select private.decide_request($1, $2, 'confirm', null, null, null)",
              [staff, made.id],
            );
          }
          const claimed = await server.query<{ tasks: { id: string; claim: string }[] }>(
            "select public.claim_outbox(1, $1::uuid) as tasks",
            [made.id],
          );
          const task = claimed.rows[0]?.tasks[0];
          const other = servers[(n + 1) % servers.length];
          await Promise.all([
            task &&
              server.query("select public.settle_outbox($1, $2, $3::jsonb)", [
                task.id,
                task.claim,
                JSON.stringify({ kind: "landed", uuid: randomUUID() }),
              ]),
            other?.query("select public.cancel_booking($1, 'customer', p_browser => $2)", [
              made.id,
              browser,
            ]),
          ]);
        }),
      );
    }
    // Every seat that is taken belongs to a booking that is alive.
    const { rows } = await admin.query(
      `select count(*)::int as n from public.station_occupancy o join public.bookings b
         on b.id = o.booking_id where b.status not in ('requested', 'pending_sync', 'confirmed')`,
    );
    expect(rows).toEqual([{ n: 0 }]);
  });
});
