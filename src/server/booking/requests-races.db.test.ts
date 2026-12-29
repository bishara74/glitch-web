// @vitest-environment node
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { onRealStack } from "@/server/db/testing/database";
import { openLocalStack, type Driver } from "@/server/db/testing/drivers";
import { cleanSlate } from "./testing/calls";

// Real stack only: PGlite has one connection. These tests commit, and clean up.
describe.skipIf(!onRealStack)("a request, at the same moment", { timeout: 60_000 }, () => {
  const device = randomUUID();
  const browser = randomUUID();
  const staff = [randomUUID(), randomUUID()];
  let admin: Driver;
  let gate: Driver;
  let desks: { connection: Driver; pid: number }[] = [];
  let links: { id: string; device: string | null; active: boolean }[] = [];

  const clean = () =>
    admin.query(`${cleanSlate} delete from public.gg_bookings; delete from public.sync_conflicts;`);

  beforeAll(async () => {
    admin = await openLocalStack();
    gate = await openLocalStack();
    desks = await Promise.all(
      Array.from({ length: 6 }, async () => {
        const connection = await openLocalStack();
        const { rows } = await connection.query<{ pid: number }>("select pg_backend_pid() as pid");
        return { connection, pid: rows[0]?.pid ?? 0 };
      }),
    );
    await admin.query("insert into auth.users (id) values ($1), ($2)", staff);
    await admin.query("update public.profiles set role = 'staff' where id in ($1, $2)", staff);
    links = (
      await admin.query<(typeof links)[number]>(
        "select id, ggleap_device_uuid::text as device, active from public.stations",
      )
    ).rows;
  }, 60_000);

  /** The clean slate gives every station another device, so each round links pc-01 again. */
  async function freshStart() {
    await clean();
    await admin.query(
      "update public.stations set ggleap_device_uuid = $1::uuid where id = 'pc-01'",
      [device],
    );
  }
  beforeEach(freshStart);

  afterAll(async () => {
    await Promise.all(desks.map(({ connection }) => connection.close()));
    await gate?.close();
    if (!admin) return;
    await clean();
    for (const { id, device: before, active } of links) {
      await admin.query(
        "update public.stations set ggleap_device_uuid = $2::uuid, active = $3 where id = $1",
        [id, before, active],
      );
    }
    await admin.query("delete from auth.users where id in ($1, $2)", staff);
    await admin.close();
  });

  const [startsAt, endsAt] = [30, 32].map((hours) =>
    new Date(Math.floor(Date.now() / 3_600_000 + hours) * 3_600_000).toISOString(),
  );
  /** A request whose time ran out, or has not yet. */
  async function request(runsOut = "now() + interval '20 minutes'"): Promise<string> {
    const { rows } = await admin.query<{ id: string }>(
      `insert into public.bookings (code, customer_name, customer_phone, device, station_ids,
         starts_at, ends_at, idempotency_key, status, request_expires_at)
       values (private.new_booking_code(), 'Lina', '+970591111111', 'pc', '{pc-01}', $1, $2,
         gen_random_uuid(), 'requested', ${runsOut}) returning id`,
      [startsAt, endsAt],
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
      [startsAt, endsAt, id],
    );
    return id;
  }
  const decide = (n: number, id: string, decision: string, ggleap: string | null = null) => ({
    sql: "select private.decide_request($1, $2, $3, 'other', null, null, null, $4) as answer",
    params: [staff[n % 2], id, decision, ggleap],
  });
  const codeOf = async (id: string) =>
    (await admin.query<{ code: string }>("select code from public.bookings where id = $1", [id]))
      .rows[0]?.code ?? "";
  const expire = {
    sql: "select public.end_expired_requests(now() + interval '1 hour') as answer",
    params: [],
  };
  /** ggLeap has a booking on the request's seat and times: its own with a code, else a lookalike. */
  const sync = (codes: string[], uuid = randomUUID()) => {
    const found = {
      uuid,
      starts_at: startsAt,
      ends_at: endsAt,
      device_uuids: [device],
      state: "live",
      metadata: {},
      raw: {},
      codes,
    };
    return {
      sql: `select public.save_booking_sync(now(), $1::jsonb, $2::uuid[]) as answer`,
      params: [JSON.stringify([found]), [uuid]],
    };
  };

  /** Sends all while every station is locked, and lets them go only when all of them wait. */
  async function together(statements: { sql: string; params: unknown[] }[]): Promise<unknown[]> {
    await gate.query("begin");
    await gate.query("select 1 from public.stations order by id for update");
    const used = desks.slice(0, statements.length);
    const answers = Promise.all(
      statements.map(async ({ sql, params }, n) => {
        const result = await used[n]?.connection.query<{ answer: unknown }>(sql, params);
        return result?.rows[0]?.answer;
      }),
    );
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

  /** Whatever won: one decision, one audit row, and seats and orders that fit the status. */
  async function result(id: string): Promise<string | undefined> {
    const { rows } = await admin.query<Record<string, unknown>>(
      `select b.status::text, b.confirmed_in_ggleap as there,
         (select count(*)::int from public.audit_log a where a.entity_id = b.id::text) as audits,
         exists (select from public.audit_log a where a.entity_id = b.id::text
            and a.action = 'booking_expired') as ran_out,
         (select count(*)::int from public.ggleap_outbox o where o.booking_id = b.id
            and o.status in ('queued', 'sending')) as to_send,
         (select count(*)::int from public.ggleap_outbox o where o.booking_id = b.id) as orders,
         (select count(*)::int from public.station_occupancy o where o.booking_id = b.id) as seats
       from public.bookings b where b.id = $1`,
      [id],
    );
    const status = String(rows[0]?.status);
    const seats = ["pending_sync", "confirmed"].includes(status) ? 1 : 0;
    const to_send = status === "pending_sync" ? 1 : 0;
    // Confirmed without a yes in ggLeap: approved here first, and then found there by its code. The
    // order is closed, so nothing is sent twice.
    const there = status === "confirmed" && rows[0]?.there === true;
    const orders = to_send === 1 || (status === "confirmed" && !there) ? 1 : 0;
    // It ran out first, and then ggLeap had it: two audit rows, and it is confirmed.
    const cameBack = there && rows[0]?.ran_out === true;
    const audits = cameBack ? 2 : 1;
    expect(rows[0]).toMatchObject({ audits, seats, to_send, orders, there });
    return cameBack ? "came back" : status;
  }

  it("six decisions of two staff: one wins, the others hear that it is decided", async () => {
    for (let round = 0; round < 6; round++) {
      await freshStart();
      const id = await request();
      const answers = await together(
        [0, 1, 2, 3, 4, 5].map((n) =>
          decide(n, id, (n + round) % 2 === 0 || round < 2 ? "confirm" : "refuse"),
        ),
      );
      expect(answers.filter((answer) => answer === "already_decided")).toHaveLength(5);
      expect(["pending_sync", "refused"]).toContain(await result(id));
    }
  });

  it("a decision and the end of its time", async () => {
    for (const decision of ["confirm", "refuse", "confirm", "refuse"]) {
      await freshStart();
      const id = await request();
      const [answer, ended] = await together([decide(0, id, decision), expire]);
      const status = await result(id);
      if (status === "expired") expect([answer, ended]).toEqual(["expired", 1]);
      else {
        expect(ended).toBe(0);
        expect(answer).toBe(decision === "confirm" ? "approved" : "refused");
      }
    }
  });

  it("a decision, the end of its time and ggLeap", async () => {
    for (let round = 0; round < 8; round++) {
      await freshStart();
      const id = await request();
      const decision = round % 2 ? "confirm" : "refuse";
      const [answer] = await together([
        decide(round, id, decision),
        expire,
        sync([await codeOf(id)]),
      ]);
      const status = await result(id);
      const expected = {
        pending_sync: ["approved"],
        refused: ["refused"],
        expired: ["expired"],
        confirmed: decision === "confirm" ? ["confirmed", "approved"] : ["in_ggleap"],
        "came back": ["expired", decision === "confirm" ? "confirmed" : "in_ggleap"],
      }[String(status)];
      expect(expected).toContain(answer);
      // Whoever lost the seat, it belongs to one booking.
      const { rows } = await admin.query("select count(*)::int as n from public.station_occupancy");
      expect(rows).toEqual([{ n: 1 }]);
    }
  });

  it("a Yes and a No of two staff: one wins", async () => {
    for (let round = 0; round < 6; round++) {
      await freshStart();
      const id = await request();
      const uuid = randomUUID();
      const { sql, params } = sync([], uuid);
      await admin.query(sql, params);
      const calls = [decide(0, id, "same", uuid), decide(1, id, "different", uuid)];
      if (round % 2) calls.reverse();
      const answers = (await together(calls)) as string[];
      const { rows } = await admin.query<{ status: string }>(
        `select b.status::text, (select count(*)::int from public.audit_log a
           where a.entity_id = b.id::text) as audits from public.bookings b where b.id = $1`,
        [id],
      );
      if (rows[0]?.status === "confirmed") {
        expect([...answers].sort()).toEqual(["already_decided", "confirmed"]);
      } else expect([...answers].sort()).toEqual(["changed", "noted"]);
      expect(rows).toMatchObject([{ audits: 1 }]);
    }
  });

  it("a Yes and the end of its time", async () => {
    for (let round = 0; round < 6; round++) {
      await freshStart();
      const id = await request();
      const uuid = randomUUID();
      const { sql, params } = sync([], uuid);
      await admin.query(sql, params);
      const yes = decide(0, id, "same", uuid);
      const answers = await together(round % 2 ? [expire, yes] : [yes, expire]);
      const [ended, answer] = round % 2 ? answers : [...answers].reverse();
      const status = await result(id);
      expect([status, answer, ended]).toEqual(
        status === "confirmed" ? ["confirmed", "confirmed", 0] : ["expired", "expired", 1],
      );
      // Whoever lost: the seat belongs to the booking that ggLeap has.
      const { rows } = await admin.query(
        `select b.ggleap_booking_uuid as uuid from public.station_occupancy o
         join public.bookings b on b.id = o.booking_id`,
      );
      expect(rows).toEqual([{ uuid }]);
    }
  });

  it("withdrawing while ggLeap's refusal brings it back to staff: the seat goes to ggLeap's", async () => {
    const id = await request();
    const uuid = randomUUID();
    await admin.query("select private.decide_request($1, $2, 'confirm', null, null, null)", [
      staff[0],
      id,
    ]);
    const claimed = await admin.query<{ tasks: { id: string; claim: string }[] }>(
      "select public.claim_outbox(1, $1::uuid) as tasks",
      [id],
    );
    const task = claimed.rows[0]?.tasks[0];
    const { sql, params } = sync([], uuid);
    await admin.query(sql, params);

    // The refusal is written, and not committed yet.
    await gate.query("begin");
    await gate.query("select public.settle_outbox($1, $2, $3::jsonb)", [
      task?.id,
      task?.claim,
      JSON.stringify({ kind: "refused", clashes: [] }),
    ]);
    const desk = desks[0];
    const cancelled = desk?.connection.query(
      "select public.cancel_booking($1, 'customer', p_browser => $2) as answer",
      [id, browser],
    );
    cancelled?.catch(() => {});
    try {
      await expect
        .poll(
          async () =>
            (
              await admin.query("select cardinality(pg_blocking_pids($1)) > 0 as blocked", [
                desk?.pid,
              ])
            ).rows,
        )
        .toEqual([{ blocked: true }]);
      // It waits for the booking with the stations already in hand.
      await expect(
        admin.query("select from public.stations where id = 'pc-01' for no key update nowait"),
      ).rejects.toMatchObject({ code: "55P03" });
    } finally {
      await gate.query("commit");
    }
    await cancelled;
    const { rows } = await admin.query(
      `select b.status::text, (select k.ggleap_booking_uuid from public.station_occupancy o
         join public.bookings k on k.id = o.booking_id) as seat
       from public.bookings b where b.id = $1`,
      [id],
    );
    expect(rows).toEqual([{ status: "cancelled", seat: uuid }]);
  });

  it("a Yes and the customer's cancel: it is cancelled, and nothing goes to ggLeap", async () => {
    const cancel = (id: string) => ({
      sql: "select public.cancel_booking($1, 'customer', p_browser => $2) ->> 'status' as answer",
      params: [id, browser],
    });
    for (let round = 0; round < 6; round++) {
      await freshStart();
      const id = await request();
      const yes = decide(0, id, "confirm");
      const answers = await together(round % 2 ? [cancel(id), yes] : [yes, cancel(id)]);
      const [cancelled, answer] = round % 2 ? answers : [...answers].reverse();
      expect(cancelled).toBe("cancelled");
      expect(["approved", "already_decided"]).toContain(answer);
      const { rows } = await admin.query(
        `select b.status::text,
           (select count(*)::int from public.station_occupancy o where o.booking_id = b.id) as seats,
           (select count(*)::int from public.ggleap_outbox o where o.booking_id = b.id
              and o.status in ('queued', 'sending')) as to_send
         from public.bookings b where b.id = $1`,
        [id],
      );
      expect(rows).toEqual([{ status: "cancelled", seats: 0, to_send: 0 }]);
    }
  });

  it("a cancel and the outbox taking the booking: never sent, or deleted after it", async () => {
    for (let round = 0; round < 6; round++) {
      await freshStart();
      const id = await request();
      const yes = decide(0, id, "confirm");
      await admin.query(yes.sql, yes.params);
      const [cancelled, claimed] = await Promise.all([
        desks[0]?.connection.query<{ answer: string }>(
          "select public.cancel_booking($1, 'customer', p_browser => $2) ->> 'status' as answer",
          [id, browser],
        ),
        desks[1]?.connection.query<{ tasks: unknown[] }>(
          "select public.claim_outbox(1, $1::uuid) as tasks",
          [id],
        ),
      ]);
      expect(cancelled?.rows).toEqual([{ answer: "cancelled" }]);
      const wasTaken = claimed?.rows[0]?.tasks.length === 1;
      const { rows } = await admin.query<{ line: string }>(
        `select op || ' ' || status as line from public.ggleap_outbox where booking_id = $1
         order by op`,
        [id],
      );
      expect(rows.map(({ line }) => line)).toEqual(
        wasTaken ? ["create_booking sending", "delete_booking queued"] : ["create_booking done"],
      );
    }
  });

  it("a role that is taken away while the decision waits counts", async () => {
    const id = await request();
    const [person = ""] = staff;
    await gate.query("begin");
    await gate.query("select 1 from public.stations order by id for update");
    const answer = desks[0]?.connection.query<{ answer: string }>(
      decide(0, id, "confirm").sql,
      decide(0, id, "confirm").params,
    );
    await expect
      .poll(
        async () =>
          (
            await admin.query("select cardinality(pg_blocking_pids($1)) > 0 as blocked", [
              desks[0]?.pid,
            ])
          ).rows,
      )
      .toEqual([{ blocked: true }]);
    await admin.query("update public.profiles set role = 'customer' where id = $1", [person]);
    await gate.query("commit");
    try {
      expect((await answer)?.rows).toEqual([{ answer: "forbidden" }]);
    } finally {
      await admin.query("update public.profiles set role = 'staff' where id = $1", [person]);
    }
  });
});
