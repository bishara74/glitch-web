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
  /** Left out, everybody has their own. */
  browser?: string;
  address?: string;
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
            $5::text, $6::uuid, null, $7::uuid, $8::text, $9::text) as answer`,
    params: [
      ask.key ?? randomUUID(),
      ask.stations,
      time(ask.from ?? 8).toISOString(),
      time(ask.to ?? 10).toISOString(),
      ask.phone ?? newPhone(),
      ask.profile ?? null,
      ask.hold ?? null,
      ask.browser ?? randomUUID(),
      ask.address ?? randomUUID(),
    ],
  });
  const holdCall = (key: string, stations: string[], address: string = randomUUID()) => ({
    sql: `select public.hold_stations($1::uuid, $2::text[], $3::timestamptz, $4::timestamptz,
            $5::text, null, $6::text) as answer`,
    // The key stands for the browser too, as our server makes one from the other.
    params: [key, stations, time(8).toISOString(), time(10).toISOString(), key, address],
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
    const ask = {
      key: randomUUID(),
      stations: ["pc-07", "pc-08"],
      phone: newPhone(),
      browser: "one",
      address: "wifi",
    };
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

  const asksOf = (who: (n: number) => Partial<Ask>) =>
    Array.from({ length: 34 }, (_, n) => ({ stations: [pc(n + 1)], ...who(n) }));

  it("one browser asks for 34 seats at once and gets one request", async () => {
    const answers = await book(asksOf(() => ({ browser: "one" })));
    expect(winners(answers)).toHaveLength(1);
    expect(reasons(answers)).toEqual(["booked", "request_waiting"]);
    expect(await counted("bookings")).toBe(1);
  });

  it("one phone is many customers, because anybody can type it", async () => {
    const phone = newPhone();
    expect(reasons(await book(asksOf(() => ({ phone }))))).toEqual(["booked"]);
    expect(await counted("bookings")).toBe(34);
  });

  it("one account does so from many browsers, and half the time signed out", async () => {
    const profile = randomUUID();
    await admin.query("insert into auth.users (id) values ($1)", [profile]);
    try {
      const many = await book(asksOf(() => ({ profile })));
      expect(winners(many)).toHaveLength(1);
      expect(reasons(many)).toEqual(["booked", "request_waiting"]);

      await admin.query(cleanSlate);
      const half = await book(asksOf((n) => ({ browser: "one", ...(n % 2 && { profile }) })));
      expect(winners(half)).toHaveLength(1);
      expect(reasons(half)).toEqual(["booked", "request_waiting"]);
    } finally {
      await admin.query("delete from auth.users where id = $1", [profile]);
    }
  });

  it("34 new browsers on one address: 12 requests, and the others hear why", async () => {
    const answers = await book(asksOf(() => ({ address: "wifi" })));
    expect(winners(answers)).toHaveLength(12);
    expect(reasons(answers)).toEqual(["address_full", "booked"]);
  });

  it("eight guests on one address ask for four seats each: six get them, 24 in all", async () => {
    const answers = await book(
      Array.from({ length: 8 }, (_, n) => ({
        address: "wifi",
        stations: [1, 2, 3, 4].map((seat) => pc(n * 4 + seat)),
      })),
    );
    expect(winners(answers)).toHaveLength(6);
    expect(reasons(answers)).toEqual(["address_full", "booked"]);
    expect(await counted("station_occupancy")).toBe(24);
  });

  it("holds and requests of new browsers on one address share the 12 places", async () => {
    const statements = asksOf(() => ({ address: "wifi" })).map((ask, n) =>
      n % 2 ? bookCall(ask) : holdCall(randomUUID(), ask.stations, "wifi"),
    );
    const rows = await together<{ answer: { ok: boolean; reason?: string } }>(statements);
    expect(winners(rows.map(({ answer }) => answer))).toHaveLength(12);
    expect([...new Set(rows.flatMap(({ answer }) => answer.reason ?? []))]).toEqual([
      "address_full",
    ]);
  });

  it("two servers never begin with one ggLeap name for two customers", async () => {
    const ids: string[] = [];
    for (const stations of [["pc-01"], ["pc-02"]]) {
      const { sql, params } = bookCall({ stations });
      const { rows } = await admin.query<{ answer: unknown }>(sql, params);
      const answer = bookingAnswer.parse(rows[0]?.answer);
      if (!answer.ok) throw new Error(answer.reason);
      ids.push(answer.id);
    }
    await admin.query(
      "update public.bookings set status = 'confirmed', decided_at = now(), confirmed_at = now() where id = any($1::uuid[])",
      [ids],
    );
    await admin.query("delete from public.ggleap_outbox");
    await admin.query("update private.booking_sync set near_at = null");
    const both: number[] = [];
    for (let round = 0; round < 100; round++) {
      await admin.query("delete from private.pc_logins");
      await admin.query(
        `insert into private.pc_logins (booking_id, username, password, state, next_attempt_at)
         select id, case when n = 1 then 'lina.k' else 'LINA.K' end, 'v1.x', 'preparing', now()
         from unnest($1::uuid[]) with ordinality as t (id, n)`,
        [ids],
      );
      const claims = await Promise.all(
        customers
          .slice(0, 2)
          .map(({ connection }) =>
            connection.query<{ task: unknown }>("select public.claim_login() as task"),
          ),
      );
      both.push(claims.filter(({ rows }) => rows[0]?.task).length);
    }
    expect(new Set(both)).toEqual(new Set([1]));
  });

  it("50 holds of one seat: one holds it", async () => {
    const rows = await together<{ answer: unknown }>(each(() => holdCall(randomUUID(), ["pc-07"])));
    expect(winners(rows.map(({ answer }) => holdAnswer.parse(answer)))).toHaveLength(1);
    expect(await counted("station_occupancy")).toBe(1);
  });

  it("one account that holds from 50 browsers, and leaves, ends with one hold", async () => {
    const profile = randomUUID();
    await admin.query("insert into auth.users (id) values ($1)", [profile]);
    const tab = await openLocalStack();
    try {
      const keys = each(() => randomUUID());
      const hold = (key: string) => ({
        sql: `select public.hold_stations($1::uuid, $2::text[], $3::timestamptz, $4::timestamptz,
                $5::text, $6::uuid) as answer`,
        params: [key, someOfTen(3), time(8).toISOString(), time(10).toISOString(), key, profile],
      });
      for (let round = 0; round < 3; round++) {
        const leaving = Promise.all(
          keys.map((key) => tab.query("select public.release_hold($1)", [key])),
        );
        const rows = await together<{ answer: unknown }>(keys.map(hold));
        await leaving;
        expect(winners(rows.map(({ answer }) => holdAnswer.parse(answer)))).toHaveLength(people);
        const { rows: held } = await admin.query<{ n: number }>(
          "select count(distinct hold_key)::int as n from public.station_occupancy",
        );
        expect(held[0]?.n).toBeLessThanOrEqual(1);
      }
    } finally {
      await tab.close();
      await admin.query("delete from auth.users where id = $1", [profile]);
    }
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
    const sender = () => ({ browser: randomUUID(), address: randomUUID() });
    const customer = {
      customerName: "لينا",
      customerPhone: "+970591234567",
      controllers: 2,
      locale: "ar",
      saveOnProfile: false,
    } as const;

    it("holds, books, refuses and cancels", async () => {
      const holdKey = randomUUID();
      const own = sender();
      expect(await holdStations({ holdKey, ...choice, ...own })).toEqual({
        ok: true,
        expiresAt: expect.any(Date) as Date,
      });
      const request = { ...choice, ...customer, ...own, idempotencyKey: randomUUID() };
      const taken = refused("station_taken", ["ps-1", "ps-2"]);
      expect(await bookStations(request)).toEqual(taken);
      const booking = await bookStations({ ...request, holdKey });
      expect(booking).toMatchObject({
        ok: true,
        status: "requested",
        startsAt: choice.startsAt,
        endsAt: choice.endsAt,
      });
      if (!booking.ok) return;
      expect(await bookStations(request)).toEqual(booking);
      expect(await holdStations({ holdKey, ...choice, ...sender() })).toEqual(taken);
      const cancelled = { ...booking, status: "cancelled" };
      // Only from the browser that booked: without it, or from another, there is no such booking.
      const asked = { bookingId: booking.id, by: "customer" } as const;
      const unknown = { ok: false, reason: "not_found" };
      expect(await cancelBooking(asked)).toMatchObject(unknown);
      expect(await cancelBooking({ ...asked, browser: randomUUID() })).toMatchObject(unknown);
      expect(await cancelBooking({ ...asked, browser: own.browser })).toEqual(cancelled);
      expect(await counted("station_occupancy")).toBe(0);
    });

    it("gives one of 20 requests the seats", async () => {
      const answers = await Promise.all(
        Array.from({ length: 20 }, () =>
          bookStations({
            ...choice,
            ...customer,
            ...sender(),
            customerPhone: newPhone(),
            idempotencyKey: randomUUID(),
          }),
        ),
      );
      expect(winners(answers)).toHaveLength(1);
      expect(reasons(answers)).toEqual(["booked", "station_taken"]);
    });

    it("removes the expired holds for the tick", async () => {
      await holdStations({ holdKey: randomUUID(), ...choice, ...sender() });
      await admin.query("update public.station_occupancy set expires_at = now()");
      await deleteExpiredHolds(AbortSignal.timeout(5000));
      expect(await counted("station_occupancy")).toBe(0);
    });
  });
});
