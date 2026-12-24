// @vitest-environment node
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { addDays, dayOf, openingPeriod } from "@/lib/time";
import { onRealStack } from "@/server/db/testing/database";
import { openLocalStack, type Driver } from "@/server/db/testing/drivers";
import { testEnv } from "../../../tests/e2e/test-env";
import { bookingAnswer, holdAnswer, type BookingAnswer } from "./answers";
import { bookStations, cancelBooking, deleteExpiredHolds, holdStations } from "./store";
import { cleanSlate, hour, newPhone, refused } from "./testing/calls";

type Ask = {
  key?: string;
  stations: string[];
  /** Hours after opening. */
  from?: number;
  to?: number;
  phone?: string;
  profile?: string | null;
  hold?: string | null;
};

// Real stack only: PGlite has one connection, so nothing can happen at the same moment there.
// These tests commit, because other connections must see it, and clean up after themselves.
describe.skipIf(!onRealStack)("many people at the same moment", { timeout: 60_000 }, () => {
  const people = 50;
  let admin: Driver;
  let gate: Driver;
  let customers: { connection: Driver; pid: number }[] = [];
  let links: { id: string; device: string | null; active: boolean }[] = [];

  // Tomorrow with the seeded hours, 12:00 to 02:00, through the public functions and the real clock.
  const hours = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
    weekday,
    opens: "12:00",
    closes: "02:00",
    closed: false,
  }));
  const opening = openingPeriod(addDays(dayOf(new Date()), 1), {
    hours,
    closures: [],
    utcOffsetMinutes: null,
  })?.opens;
  const time = (hoursAfter: number) => new Date((opening?.getTime() ?? 0) + hoursAfter * hour);

  beforeAll(async () => {
    for (const [name, value] of Object.entries(testEnv)) {
      if (!name.includes("SUPABASE")) vi.stubEnv(name, value);
    }
    admin = await openLocalStack();
    gate = await openLocalStack();
    links = (
      await admin.query<(typeof links)[number]>(
        "select id, ggleap_device_uuid::text as device, active from public.stations",
      )
    ).rows;
    customers = await Promise.all(
      Array.from({ length: people }, async () => {
        const connection = await openLocalStack();
        const { rows } = await connection.query<{ pid: number }>("select pg_backend_pid() as pid");
        await connection.query("set role service_role");
        return { connection, pid: rows[0]?.pid ?? 0 };
      }),
    );
  }, 60_000);

  beforeEach(async () => void (await admin.query(cleanSlate)));

  afterAll(async () => {
    vi.unstubAllEnvs();
    await Promise.all(customers.map(({ connection }) => connection.close()));
    await gate?.close();
    if (!admin) return;
    await admin.query(cleanSlate);
    for (const { id, device, active } of links) {
      await admin.query(
        "update public.stations set ggleap_device_uuid = $2::uuid, active = $3 where id = $1",
        [id, device, active],
      );
    }
    await admin.close();
  });

  /**
   * Sends one statement on each connection while every station is locked, and opens the gate only when
   * all of them wait. So they really are there at the same moment. An error of one fails the test.
   */
  async function together<Row>(statements: { sql: string; params: unknown[] }[]): Promise<Row[]> {
    await gate.query("begin");
    await gate.query("select 1 from public.stations order by id for update");
    const used = customers.slice(0, statements.length);
    const answers = Promise.all(
      statements.map(async ({ sql, params }, n) => {
        const result = await used[n]?.connection.query<Row>(sql, params);
        if (!result?.rows[0]) throw new Error("No answer");
        return result.rows[0];
      }),
    );
    // Listened to from the start, or a failure while waiting would be an unhandled one.
    answers.catch(() => {});
    try {
      const waiting = `select count(*)::int as n from pg_stat_activity
        where pid = any($1::int[]) and wait_event_type = 'Lock'`;
      await expect
        .poll(async () => (await admin.query(waiting, [used.map(({ pid }) => pid)])).rows, {
          timeout: 10_000,
        })
        .toEqual([{ n: statements.length }]);
    } finally {
      await gate.query("commit");
    }
    return answers;
  }

  const bookCall = (ask: Ask) => ({
    sql: `select public.book_stations($1::uuid, $2::text[], $3::timestamptz, $4::timestamptz, 'Lina',
            $5::text, $6::uuid, null, $7::uuid) as answer`,
    params: [
      ask.key ?? randomUUID(),
      ask.stations,
      time(ask.from ?? 8).toISOString(),
      time(ask.to ?? 10).toISOString(),
      ask.phone ?? newPhone(),
      ask.profile ?? null,
      ask.hold ?? null,
    ],
  });
  const holdCall = (key: string, stations: string[]) => ({
    sql: `select public.hold_stations($1::uuid, $2::text[], $3::timestamptz, $4::timestamptz)
            as answer`,
    params: [key, stations, time(8).toISOString(), time(10).toISOString()],
  });

  async function book(asks: Ask[]): Promise<BookingAnswer[]> {
    const rows = await together<{ answer: unknown }>(asks.map(bookCall));
    return rows.map(({ answer }) => bookingAnswer.parse(answer));
  }
  const winners = (answers: { ok: boolean }[]) => answers.filter(({ ok }) => ok);
  const reasons = (answers: BookingAnswer[]) =>
    [...new Set(answers.map((answer) => (answer.ok ? "booked" : answer.reason)))].sort();
  const counted = async (table: "bookings" | "station_occupancy") =>
    (await admin.query<{ n: number }>(`select count(*)::int as n from public.${table}`)).rows[0]?.n;
  const each = <T>(make: (n: number) => T) => Array.from({ length: people }, (_, n) => make(n));
  const pc = (n: number) => `pc-${String(n).padStart(2, "0")}`;
  /** Some stations of the first ten, in any order. */
  const someOfTen = (count: number) =>
    each((n) => n % 10)
      .slice(0, 10)
      .map((n) => ({ id: pc(n + 1), rank: Math.random() }))
      .sort((a, b) => a.rank - b.rank)
      .slice(0, count)
      .map(({ id }) => id);

  it("50 for the same seat: one booking and 49 refusals", async () => {
    const answers = await book(each(() => ({ stations: ["pc-07"] })));
    expect(winners(answers)).toHaveLength(1);
    expect(answers.filter(({ ok }) => !ok)).toEqual(
      Array.from({ length: 49 }, () => refused("station_taken", ["pc-07"])),
    );
    expect([await counted("bookings"), await counted("station_occupancy")]).toEqual([1, 1]);
  });

  it("50 for times that overlap in one hour only: one booking and 49 refusals", async () => {
    // From 4 to 8 hours after opening until 9 to 10: the hour from 8 to 9 is in all of them.
    const answers = await book(
      each((n) => ({ stations: ["pc-07"], from: 4 + (n % 5), to: 9 + (n % 2) })),
    );
    expect(winners(answers)).toHaveLength(1);
    expect(reasons(answers)).toEqual(["booked", "station_taken"]);
    expect([await counted("bookings"), await counted("station_occupancy")]).toEqual([1, 1]);
  });

  it("50 groups that share one seat, each in its own order: one booking, whole", async () => {
    const groups = each((n) => {
      const others = someOfTen(4).filter((id) => id !== "pc-05");
      return n % 2 ? [...others, "pc-05"] : ["pc-05", ...others];
    });
    const answers = await book(groups.map((stations) => ({ stations })));
    expect(winners(answers)).toHaveLength(1);
    expect(reasons(answers)).toEqual(["booked", "station_taken"]);
    const winner = groups[answers.findIndex(({ ok }) => ok)] ?? [];
    expect(await counted("station_occupancy")).toBe(winner.length);
    for (const answer of answers) if (!answer.ok) expect(answer.stations).toContain("pc-05");
  });

  it("crossing groups in different orders never end in a deadlock", async () => {
    for (let round = 0; round < 5; round++) {
      await admin.query(cleanSlate);
      const groups = each(() => someOfTen(2 + (round % 3)));
      const answers = await book(groups.map((stations) => ({ stations })));
      expect(reasons(answers)).toEqual(["booked", "station_taken"]);
      const taken = groups.filter((_, n) => answers[n]?.ok).flat();
      expect(new Set(taken).size).toBe(taken.length);
      expect(await counted("station_occupancy")).toBe(taken.length);
    }
  });

  it("holds and bookings that cross, with expired holds and the tick in between", async () => {
    for (let round = 0; round < 5; round++) {
      await admin.query(cleanSlate);
      const keys = each(() => randomUUID());
      // Ten holds of the same people as below, on other seats. Half have expired.
      for (let n = 0; n < 10; n++) {
        const { sql, params } = holdCall(keys[n] ?? "", [pc(n + 1)]);
        await admin.query(sql, params);
      }
      await admin.query(`update public.station_occupancy set expires_at = now() - interval '1 minute'
        where station_id in ('pc-01', 'pc-03', 'pc-05', 'pc-07', 'pc-09')`);
      const statements = each((n) =>
        n % 2
          ? bookCall({ stations: someOfTen(3), hold: keys[n] ?? null })
          : holdCall(keys[n] ?? "", someOfTen(3)),
      );
      const cleaning = Promise.all(
        Array.from({ length: 10 }, () => admin.query("select public.delete_expired_holds()")),
      );
      const rows = await together<{ answer: { ok: boolean; reason?: string } }>(statements);
      await cleaning;
      const refusals = rows.filter(({ answer }) => !answer.ok).map(({ answer }) => answer.reason);
      expect([...new Set(refusals)]).toEqual(["station_taken"]);
    }
  });

  it("the same request 50 times: one booking, and everybody gets it", async () => {
    const ask = { key: randomUUID(), stations: ["pc-07", "pc-08"], phone: newPhone() };
    const answers = await book(each(() => ask));
    expect(winners(answers)).toHaveLength(people);
    expect(new Set(answers.map((answer) => JSON.stringify(answer))).size).toBe(1);
    expect([await counted("bookings"), await counted("station_occupancy")]).toEqual([1, 2]);
  });

  it("different requests with one key: one booking, and nobody hears of another's", async () => {
    const key = randomUUID();
    const answers = await book(each((n) => ({ key, stations: [pc((n % 34) + 1)] })));
    expect(winners(answers)).toHaveLength(1);
    expect(answers.filter(({ ok }) => !ok)).toEqual(
      Array.from({ length: 49 }, () => refused("key_reused")),
    );
  });

  it("one phone books 34 seats at once and gets two", async () => {
    const phone = newPhone();
    const asks = Array.from({ length: 34 }, (_, n) => ({ phone, stations: [pc(n + 1)] }));
    const answers = await book(asks);
    expect(winners(answers)).toHaveLength(2);
    expect(reasons(answers)).toEqual(["booked", "too_many_bookings"]);
    expect(await counted("bookings")).toBe(2);
  });

  it("one account does so with other phones, and half the time signed out", async () => {
    const profile = randomUUID();
    const phone = newPhone();
    await admin.query("insert into auth.users (id) values ($1)", [profile]);
    try {
      await admin.query("update public.profiles set phone_e164 = $2 where id = $1", [
        profile,
        phone,
      ]);
      const asks = Array.from({ length: 34 }, (_, n) => ({
        stations: [pc(n + 1)],
        ...(n % 2 ? { profile, phone: newPhone() } : { phone }),
      }));
      const answers = await book(asks);
      expect(winners(answers)).toHaveLength(2);
      expect(reasons(answers)).toEqual(["booked", "too_many_bookings"]);
    } finally {
      await admin.query("delete from auth.users where id = $1", [profile]);
    }
  });

  it("50 holds of one seat: one holds it", async () => {
    const rows = await together<{ answer: unknown }>(each(() => holdCall(randomUUID(), ["pc-07"])));
    expect(winners(rows.map(({ answer }) => holdAnswer.parse(answer)))).toHaveLength(1);
    expect(await counted("station_occupancy")).toBe(1);
  });

  it("50 holds with one key on different seats: one seat is held", async () => {
    const key = randomUUID();
    const rows = await together<{ answer: unknown }>(
      each((n) => holdCall(key, [pc((n % 34) + 1)])),
    );
    // Each takes the place of the one before, so nobody is refused.
    expect(winners(rows.map(({ answer }) => holdAnswer.parse(answer)))).toHaveLength(people);
    expect(await counted("station_occupancy")).toBe(1);
  });

  describe("the wrapper, over the Data API", () => {
    const choice = { stationIds: ["ps-1", "ps-2"], startsAt: time(8), endsAt: time(10) };
    const customer = { customerName: "لينا", customerPhone: "+970591234567", controllers: 2 };

    it("holds, books, refuses and cancels", async () => {
      const holdKey = randomUUID();
      expect(await holdStations({ holdKey, ...choice })).toEqual({
        ok: true,
        expiresAt: expect.any(Date) as Date,
      });
      const request = { ...choice, ...customer, idempotencyKey: randomUUID() };
      const taken = refused("station_taken", ["ps-1", "ps-2"]);
      expect(await bookStations(request)).toEqual(taken);
      const booking = await bookStations({ ...request, holdKey });
      expect(booking).toMatchObject({
        ok: true,
        status: "pending_sync",
        startsAt: choice.startsAt,
        endsAt: choice.endsAt,
      });
      if (!booking.ok) return;
      expect(await bookStations(request)).toEqual(booking);
      expect(await holdStations({ holdKey, ...choice })).toEqual(taken);
      const cancelled = { ...booking, status: "cancelled" };
      expect(await cancelBooking({ bookingId: booking.id, by: "customer" })).toEqual(cancelled);
      expect(await counted("station_occupancy")).toBe(0);
    });

    it("gives one of 20 requests the seats", async () => {
      const answers = await Promise.all(
        Array.from({ length: 20 }, () =>
          bookStations({
            ...choice,
            ...customer,
            customerPhone: newPhone(),
            idempotencyKey: randomUUID(),
          }),
        ),
      );
      expect(winners(answers)).toHaveLength(1);
      expect(reasons(answers)).toEqual(["booked", "station_taken"]);
    });

    it("removes the expired holds for the tick", async () => {
      await holdStations({ holdKey: randomUUID(), ...choice });
      await admin.query("update public.station_occupancy set expires_at = now()");
      await deleteExpiredHolds(AbortSignal.timeout(5000));
      expect(await counted("station_occupancy")).toBe(0);
    });
  });
});
