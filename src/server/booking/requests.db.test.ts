// @vitest-environment node
// 0010_booking_requests.sql: a request, and who decides about it. What ggLeap has to say is in
// src/server/jobs/requests.db.test.ts, two at the same moment in requests-races.db.test.ts.
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { requestRefusals } from "@/features/admin/decision-result";
import { requestsData } from "@/features/admin/requests";
import { setUpTestDatabase, type Actor, type Role } from "@/server/db/testing/database";
import { bookingStatuses } from "./answers";
import { bookingCalls, cleanSlate, hour, morning, refused } from "./testing/calls";

const db = setUpTestDatabase();
const { clock, book, booked, cancel, decide, occupied } = bookingCalls(db);
const minute = 60_000;
const phone = "+970591111111";
let staff: string;

beforeEach(async () => {
  clock.now = morning;
  await db.admin(cleanSlate);
  staff = (await db.createPerson("staff", { full_name: "Rana" })).id;
});

const after = (ms: number) => new Date(morning.getTime() + ms);
const row = async (id: string) =>
  (await db.admin<Record<string, unknown>>("select * from public.bookings where id = $1", [id]))
    .rows[0];
const orders = async () =>
  (await db.admin<{ line: string }>("select op || ' ' || status as line from public.ggleap_outbox"))
    .rows;
const audit = async (id: string) =>
  (
    await db.admin<Record<string, unknown>>(
      `select actor_id, actor_role::text, action, before, after, host(ip) as ip, user_agent
       from public.audit_log where entity = 'booking' and entity_id = $1 order by id`,
      [id],
    )
  ).rows;
const expire = async () =>
  (
    await db.as<{ ended: number }>("server", "select public.end_expired_requests($1) as ended", [
      clock.now.toISOString(),
    ])
  ).rows[0]?.ended;
const syncOff = () => db.admin("update public.settings set sync_enabled = false");

/** Every path works the same with an account and without one. */
const customers = [
  ["with an account", async () => ({ profile: (await db.createPerson()).id, phone })],
  ["of a guest", async () => ({ profile: null, phone, browser: "guest", address: "wifi" })],
] as const;

describe.each(customers)("a request %s", (_who, customer) => {
  it("takes its seats for 30 minutes and orders nothing for ggLeap", async () => {
    const request = await booked({ ...(await customer()), stations: ["pc-01", "pc-02"] });
    expect(request).toMatchObject({ status: "requested" });
    expect(await row(request.id)).toMatchObject({
      status: "requested",
      request_expires_at: after(30 * minute),
      decided_at: null,
      decided_by: null,
      refusal_reason: null,
      confirmed_in_ggleap: false,
    });
    expect(await occupied()).toEqual(["pc-01 booking", "pc-02 booking"]);
    expect(await orders()).toEqual([]);
    expect(await book({ stations: ["pc-02"] })).toEqual(refused("station_taken", ["pc-02"]));
  });

  it("confirmed by staff: the order, the decision and the audit row come together", async () => {
    const { id } = await booked(await customer());
    clock.now = after(5 * minute);
    const from = { ip: "203.0.113.9", device: "Tablet" };
    expect(await decide(staff, id, "confirm", null, from)).toBe("approved");
    expect(await row(id)).toMatchObject({
      status: "pending_sync",
      decided_at: clock.now,
      decided_by: staff,
      confirmed_in_ggleap: false,
    });
    expect(await orders()).toEqual([{ line: "create_booking queued" }]);
    expect(await occupied()).toEqual(["pc-01 booking"]);
    const rows = await audit(id);
    expect(rows).toMatchObject([
      {
        actor_id: staff,
        actor_role: "staff",
        action: "booking_confirmed",
        before: { status: "requested", station_ids: ["pc-01"] },
        after: { status: "pending_sync" },
        ip: "203.0.113.9",
        user_agent: "Tablet",
      },
    ]);
    expect(JSON.stringify(rows)).not.toMatch(/Lina|591111111/);
  });

  it("refused by staff: the seats are free at once, with the reason", async () => {
    const { id } = await booked(await customer());
    expect(await decide(staff, id, "refuse", "phone_unreachable")).toBe("refused");
    expect(await row(id)).toMatchObject({
      status: "refused",
      refusal_reason: "phone_unreachable",
      decided_at: morning,
      decided_by: staff,
    });
    expect(await occupied()).toEqual([]);
    expect(await orders()).toEqual([]);
    expect(await audit(id)).toMatchObject([
      {
        actor_id: staff,
        action: "booking_refused",
        after: { status: "refused", refusal_reason: "phone_unreachable" },
      },
    ]);
    await booked();
  });

  it("nobody answered: it runs out by itself, also while the sync is off", async () => {
    await syncOff();
    const { id } = await booked(await customer());
    clock.now = after(30 * minute - 1);
    expect(await expire()).toBe(0);
    clock.now = after(30 * minute);
    expect(await expire()).toBe(1);
    expect(await row(id)).toMatchObject({
      status: "expired",
      refusal_reason: null,
      decided_at: clock.now,
      decided_by: null,
    });
    expect(await occupied()).toEqual([]);
    expect(await orders()).toEqual([]);
    expect(await audit(id)).toMatchObject([
      { actor_id: null, actor_role: null, action: "booking_expired", after: { status: "expired" } },
    ]);
    expect(await decide(staff, id, "confirm")).toBe("expired");
    expect(await expire()).toBe(0);
  });

  it("withdrawn: nothing is left for ggLeap", async () => {
    const { id } = await booked(await customer());
    expect(await cancel(id, "customer")).toMatchObject({ ok: true, status: "cancelled" });
    expect(await occupied()).toEqual([]);
    expect(await orders()).toEqual([]);
    expect(await decide(staff, id, "confirm")).toBe("already_decided");
    expect(await orders()).toEqual([]);
  });

  it("counts as an open booking, and no longer once it ended", async () => {
    const who = await customer();
    await db.admin("update public.settings set max_active_bookings = 1");
    const first = await booked({ ...who, stations: ["pc-01"] });
    const next = { ...who, stations: ["pc-02"] };
    expect(await book(next)).toEqual({ ...refused("request_waiting"), waitingId: first.id });
    await decide(staff, first.id, "confirm");
    expect(await book(next)).toEqual(refused("too_many_bookings"));
    await cancel(first.id, "customer");
    await booked(next);
    await syncOff();
    clock.now = after(30 * minute);
    expect(await expire()).toBe(1);
    expect(await book(next)).toMatchObject({ ok: true });
  });
});

describe("the time a request has", () => {
  it("is what the setting says, and never goes past the start", async () => {
    await db.admin("update public.settings set request_minutes = 60");
    const long = await booked();
    expect(await row(long.id)).toMatchObject({ request_expires_at: after(hour) });
    clock.now = new Date("2026-11-19T17:45:00Z");
    const soon = await booked({ stations: ["pc-02"] });
    expect(await row(soon.id)).toMatchObject({
      request_expires_at: new Date("2026-11-19T18:00:00Z"),
    });
  });

  it.each([4, 1441])("can't be set to %i minutes", async (minutes) => {
    const sql = `update public.settings set request_minutes = ${minutes}`;
    await expect(db.admin(sql)).rejects.toMatchObject({ code: "23514" });
  });

  it("with the sync on, the tick waits 10 more minutes for a last look in ggLeap", async () => {
    const { id } = await booked();
    clock.now = after(30 * minute);
    expect(await expire()).toBe(0);
    // It can't be confirmed any more while it waits.
    for (const decision of ["confirm", "refuse"]) {
      expect(await decide(staff, id, decision)).toBe("expired");
    }
    expect(await row(id)).toMatchObject({ status: "requested" });
    clock.now = after(40 * minute - 1);
    expect(await expire()).toBe(0);
    clock.now = after(40 * minute);
    expect(await expire()).toBe(1);
  });

  it.each(["17:25", "17:45"])("asked at %s, not past 2 minutes after the start", async (asked) => {
    clock.now = new Date(`2026-11-19T${asked}:00Z`);
    const { id } = await booked();
    clock.now = new Date("2026-11-19T18:01:59Z");
    expect(await expire()).toBe(0);
    clock.now = new Date("2026-11-19T18:02:00Z");
    expect(await expire()).toBe(1);
    expect(await row(id)).toMatchObject({ status: "expired" });
  });

  it("with the sync off nobody looks, so it ends at the start", async () => {
    await syncOff();
    clock.now = new Date("2026-11-19T17:45:00Z");
    await booked();
    clock.now = new Date("2026-11-19T18:00:00Z");
    expect(await expire()).toBe(1);
  });
});

describe("after the tick was down", () => {
  it("booking ends what is overdue first: its seats and its place in the count are free", async () => {
    const first = await booked({ phone });
    const second = await booked({ phone, stations: ["pc-02"] });
    clock.now = after(40 * minute - 1);
    expect(await book({ stations: ["pc-01"] })).toMatchObject(refused("station_taken", ["pc-01"]));
    clock.now = after(40 * minute);
    const again = await booked({ phone });
    expect(await row(first.id)).toMatchObject({ status: "expired" });
    expect(await row(second.id)).toMatchObject({ status: "expired" });
    expect(await audit(first.id)).toMatchObject([{ action: "booking_expired", actor_id: null }]);
    expect(await row(again.id)).toMatchObject({ status: "requested" });
    expect(await occupied()).toEqual(["pc-01 booking"]);
  });

  it("so does deciding, about this request and every other", async () => {
    const { id } = await booked();
    const other = await booked({ stations: ["pc-02"] });
    clock.now = after(40 * minute);
    const waiting = await booked({ stations: ["pc-03"] });
    clock.now = after(75 * minute);
    expect(await decide(staff, id, "confirm")).toBe("expired");
    expect(await row(id)).toMatchObject({ status: "expired" });
    expect(await row(other.id)).toMatchObject({ status: "expired" });
    expect(await decide(staff, waiting.id, "confirm")).toBe("expired");
    expect(await row(waiting.id)).toMatchObject({ status: "requested" });
  });

  it("somebody who may not decide ends nothing", async () => {
    const { id } = await booked();
    clock.now = after(40 * minute);
    expect(await decide((await db.createPerson()).id, id, "confirm")).toBe("forbidden");
    expect(await row(id)).toMatchObject({ status: "requested" });
  });
});

describe("a name that starts with the code of a booking", () => {
  const no = refused("invalid_customer");
  it("is refused, because staff type that name in ggLeap", async () => {
    const { code } = await booked();
    for (const name of [
      `${code} Lina`,
      code,
      `${code}، لينا`,
      `  ${code}-Lina`,
      `\u200f${code} L`,
    ]) {
      expect(await book({ stations: ["pc-02"], name }), name).toEqual(no);
    }
  });

  it("anywhere else, or as part of a word, it is a name", async () => {
    const { code } = await booked();
    const names = [`Lina ${code}`, `${code}X Lina`, "ABC234 Lina", "لينا"];
    for (const [n, name] of names.entries()) {
      expect(await book({ stations: [`pc-0${n + 2}`], name }), name).toMatchObject({ ok: true });
    }
  });
});

describe("withdrawing a request", () => {
  it("has no cutoff, and an approved one has it again", async () => {
    clock.now = new Date("2026-11-19T17:40:00Z");
    const [waiting, approved] = [await booked(), await booked({ stations: ["pc-02"] })];
    await decide(staff, approved.id, "confirm");
    expect(await cancel(waiting.id, "customer")).toMatchObject({ status: "cancelled" });
    expect(await cancel(approved.id, "customer")).toEqual(refused("too_late"));
  });

  it("is for whom it belongs to", async () => {
    const [lina, sami] = [await db.createPerson(), await db.createPerson()];
    const { id } = await booked({ profile: lina.id });
    expect(await cancel(id, "customer", sami.id)).toEqual(refused("not_found"));
    expect(await cancel(id, "customer", lina.id)).toMatchObject({ status: "cancelled" });
  });

  it("is not how staff refuse one, because that would leave no trace", async () => {
    const { id } = await booked();
    expect(await cancel(id, "staff", staff)).toEqual(refused("not_cancellable"));
    expect(await occupied()).toEqual(["pc-01 booking"]);
  });

  it.each(["refused", "expired"])("a %s one can't be cancelled", async (how) => {
    const { id } = await booked();
    if (how === "refused") await decide(staff, id, "refuse");
    else {
      await syncOff();
      clock.now = after(hour);
      await expire();
    }
    for (const by of ["customer", "staff"]) {
      expect(await cancel(id, by)).toEqual(refused("not_cancellable"));
    }
    expect(await orders()).toEqual([]);
  });
});

describe("a second decision", () => {
  it.each([
    ["confirm", "confirm"],
    ["confirm", "refuse"],
    ["refuse", "confirm"],
    ["refuse", "refuse"],
  ])("%s, then %s by a colleague: already decided", async (first, second) => {
    const { id } = await booked();
    await decide(staff, id, first);
    const before = await row(id);
    const colleague = (await db.createPerson("owner")).id;
    expect(await decide(colleague, id, second)).toBe("already_decided");
    expect(await row(id)).toEqual(before);
    expect(await audit(id)).toHaveLength(1);
    expect(await orders()).toHaveLength(first === "confirm" ? 1 : 0);
  });
});

describe("what makes no sense is invalid, and changes nothing", () => {
  it.each([
    ["an unknown decision", "approve", null],
    ["a refusal without a reason", "refuse", null],
  ])("%s", async (_what, decision, reason) => {
    const { id } = await booked();
    expect(await decide(staff, id, decision, reason)).toBe("invalid");
    expect(await row(id)).toMatchObject({ status: "requested" });
  });

  it("a booking that is not there, or that was made in ggLeap", async () => {
    expect(await decide(staff, randomUUID(), "confirm")).toBe("invalid");
    const { id } = await booked();
    await db.admin(`update public.bookings set source = 'ggleap', status = 'confirmed',
      request_expires_at = null`);
    expect(await decide(staff, id, "refuse")).toBe("invalid");
  });
});

/** Through the real door: signed in, on the database's own clock. */
describe("who decides", () => {
  const call = "select public.decide_request($1, $2, 'other') as answer";
  const tomorrow = new Date(Date.now() + 24 * hour);
  tomorrow.setUTCHours(18, 0, 0, 0);

  async function request(profile: string | null = null) {
    clock.now = new Date();
    return booked({
      profile,
      startsAt: tomorrow,
      endsAt: new Date(tomorrow.getTime() + 2 * hour),
    });
  }
  async function answer(actor: Actor, id: string, decision = "confirm") {
    try {
      return (await db.as<{ answer: string }>(actor, call, [id, decision])).rows[0]?.answer;
    } catch (error) {
      return (error as { code: string }).code;
    }
  }

  it.each<[Role, string]>([
    ["customer", "forbidden"],
    ["staff", "approved"],
    ["owner", "approved"],
  ])("a %s: %s", async (role, expected) => {
    const person = await db.createPerson(role);
    const { id } = await request();
    expect(await answer(person, id)).toBe(expected);
    const status = expected === "approved" ? "pending_sync" : "requested";
    expect(await row(id)).toMatchObject({ status });
    expect(await audit(id)).toHaveLength(expected === "approved" ? 1 : 0);
  });

  it("a visitor and our own server have no right to it at all", async () => {
    const { id } = await request();
    for (const actor of ["anonymous", "server"] as const) {
      expect(await answer(actor, id)).toBe("42501");
    }
    expect(await row(id)).toMatchObject({ status: "requested" });
  });

  it("follows the database's own rule for who is staff", async () => {
    const person = await db.createPerson("staff");
    const { id } = await request();
    await db.admin(`create or replace function private.is_staff() returns boolean language sql stable
      security definer set search_path = '' as $$ select false $$`);
    expect(await answer(person, id)).toBe("forbidden");
    expect(await row(id)).toMatchObject({ status: "requested" });
  });

  it("nobody approves their own request by being its customer", async () => {
    const lina = await db.createPerson();
    const { id } = await request(lina.id);
    for (const decision of ["confirm", "refuse"]) {
      expect(await answer(lina, id, decision)).toBe("forbidden");
    }
    expect(await orders()).toEqual([]);
  });

  it("a customer hears the same about a request that exists and one that does not", async () => {
    const lina = await db.createPerson();
    expect(await answer(lina, (await request()).id)).toBe("forbidden");
    expect(await answer(lina, randomUUID())).toBe("forbidden");
  });

  it("a deleted member of staff, and one who is a customer again, count at once", async () => {
    const { id } = await request();
    const former = await db.createPerson("staff");
    await db.admin("update public.profiles set deleted_at = now() where id = $1", [former.id]);
    expect(await answer(former, id)).toBe("forbidden");
    const demoted = await db.createPerson("staff");
    await db.admin("update public.profiles set role = 'customer' where id = $1", [demoted.id]);
    expect(await answer(demoted, id)).toBe("forbidden");
    await db.admin("update public.profiles set role = 'staff' where id = $1", [demoted.id]);
    expect(await answer(demoted, id)).toBe("approved");
  });

  it("an erased account signs nobody's name, and the audit log keeps who it was", async () => {
    const { id } = await request();
    const rana = await db.createPerson("staff");
    expect(await answer(rana, id, "refuse")).toBe("refused");
    await db.admin("delete from auth.users where id = $1", [rana.id]);
    expect(await row(id)).toMatchObject({ status: "refused", decided_by: null });
    expect(await audit(id)).toMatchObject([{ actor_id: rana.id, actor_role: "staff" }]);
  });

  it("the parts behind it, and the server's functions, are closed to people", async () => {
    const owner = await db.createPerson("owner");
    const { id } = await request();
    const closed = [
      `select private.decide_request('${owner.id}', '${id}', 'confirm', null, null, null)`,
      `select private.end_request('${id}', 'expired', null, now())`,
      `select private.confirm_by_ggleap('${id}', gen_random_uuid(), now())`,
      "select private.requests_page(now())",
    ];
    for (const sql of closed) {
      for (const actor of [owner, "server", "anonymous"] as const) {
        await expect(db.as(actor, sql)).rejects.toMatchObject({ code: "42501" });
      }
    }
    const servers = [
      "select public.end_expired_requests()",
      `select * from public.request_look('${id}')`,
    ];
    for (const sql of servers) {
      for (const actor of [owner, "anonymous"] as const) {
        await expect(db.as(actor, sql)).rejects.toMatchObject({ code: "42501" });
      }
      expect((await db.as("server", sql)).count).toBe(1);
    }
  });
});

describe("nothing goes out without a yes", () => {
  const insert = (status: string, more = "null") => `insert into public.bookings
    (code, customer_name, customer_phone, device, station_ids, starts_at, ends_at, idempotency_key,
     status, decided_at)
    values (private.new_booking_code(), 'Lina', '${phone}', 'pc', '{pc-01}', '2030-01-01 18:00+00',
      '2030-01-01 20:00+00', gen_random_uuid(), '${status}', ${more})`;

  it.each(["pending_sync", "confirmed", "checked_in", "failed"])(
    "no insert makes a %s booking that nobody approved",
    async (status) => {
      await expect(db.admin(insert(status))).rejects.toMatchObject({ code: "23514" });
    },
  );

  it.each(["pending_sync", "confirmed"])("no update makes a request %s", async (status) => {
    const { id } = await booked();
    await expect(
      db.admin(`update public.bookings set status = '${status}' where id = $1`, [id]),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("an order for a request that got into the outbox all the same is never claimed", async () => {
    const { id } = await booked();
    await db.admin(
      `insert into public.ggleap_outbox (op, idempotency_key, booking_id, next_attempt_at)
       values ('create_booking', $1, $1, '2020-01-01')`,
      [id],
    );
    const claim = async (booking: string | null) =>
      (
        await db.as<{ tasks: unknown[] }>("server", "select public.claim_outbox(9, $1) as tasks", [
          booking,
        ])
      ).rows[0]?.tasks;
    expect(await claim(null)).toEqual([]);
    expect(await claim(id)).toEqual([]);
    await cancel(id, "customer");
    expect(await claim(null)).toEqual([]);
  });
});

describe("the audit log", () => {
  const add = `insert into public.audit_log (action, entity, entity_id)
    values ('test', 'test', '1')`;
  const changes = [
    "update public.audit_log set action = 'x'",
    "delete from public.audit_log",
    "truncate public.audit_log",
    // Also when it reaches no row.
    "delete from public.audit_log where false",
  ];

  it.each(changes)("refuses every role: %s", async (sql) => {
    await db.admin(add);
    const owner = await db.createPerson("owner");
    await db.admin("savepoint refused");
    await expect(db.admin(sql)).rejects.toMatchObject({ code: "42501" });
    await db.admin("rollback to savepoint refused");
    // Even with every right, it is the trigger that refuses.
    await db.admin("grant all on public.audit_log to service_role, authenticated");
    for (const actor of ["server", owner] as const) {
      await expect(db.as(actor, sql)).rejects.toThrow("append-only");
    }
  });

  it("is read by owners only", async () => {
    await db.admin(add);
    const read = "select * from public.audit_log";
    const seen = async (role: Role) => (await db.as(await db.createPerson(role), read)).count;
    expect(await seen("customer")).toBe(0);
    expect(await seen("staff")).toBe(0);
    expect(await seen("owner")).toBeGreaterThan(0);
    for (const actor of ["anonymous", "server"] as const) {
      await expect(db.as(actor, read)).rejects.toMatchObject({ code: "42501" });
    }
  });

  it("is written by nobody directly", async () => {
    const owner = await db.createPerson("owner");
    for (const actor of ["anonymous", "server", owner] as const) {
      await expect(db.as(actor, add)).rejects.toMatchObject({ code: "42501" });
    }
  });
});

describe("the page of the requests", () => {
  const page = async () =>
    requestsData.parse(
      (
        await db.admin<{ answer: unknown }>("select private.requests_page($1) as answer", [
          clock.now.toISOString(),
        ])
      ).rows[0]?.answer,
    );

  it("lists who waits, the one that runs out first at the top", async () => {
    clock.now = new Date("2026-11-19T17:00:00Z");
    await booked({ stations: ["ps-1", "ps-2"], controllers: 3, phone });
    clock.now = new Date("2026-11-19T17:20:00Z");
    // It runs out at its start, 18:00, and the first at 17:30.
    const second = await booked({ stations: ["pc-01"] });
    await db.admin("update public.bookings set created_at = $1", ["2026-11-19T17:00:00Z"]);
    const { waiting, recent, asOf, utcOffsetMinutes } = await page();
    expect([asOf, utcOffsetMinutes, recent]).toEqual(["2026-11-19T17:20:00.000Z", null, []]);
    expect(waiting.map(({ id }) => id)[1]).toBe(second.id);
    expect(waiting[0]).toEqual({
      id: expect.any(String) as string,
      code: expect.any(String) as string,
      customerName: "Lina",
      customerPhone: phone,
      phoneVerified: false,
      pausedUntil: null,
      customerLocale: "ar",
      whatsappOptIn: null,
      device: "ps5",
      stations: [
        { id: "ps-1", label: "P1" },
        { id: "ps-2", label: "P2" },
      ],
      zone: { ar: expect.any(String) as string, en: expect.any(String) as string },
      startsAt: "2026-11-19T18:00:00.000Z",
      endsAt: "2026-11-19T20:00:00.000Z",
      controllers: 3,
      requestedAt: "2026-11-19T17:00:00.000Z",
      expiresAt: "2026-11-19T17:30:00.000Z",
      lookalike: null,
      clash: false,
    });
  });

  it("a phone is verified only for the account that booked, with that very number", async () => {
    const [lina, sami] = [await db.createPerson(), await db.createPerson()];
    const verified = async () => (await page()).waiting.map(({ phoneVerified }) => phoneVerified);
    const setPhone = (id: string, number: string, at: string | null) =>
      db.admin("update public.profiles set phone_e164 = $2, phone_verified_at = $3 where id = $1", [
        id,
        number,
        at,
      ]);
    await booked({ profile: lina.id, phone });
    expect(await verified()).toEqual([false]);
    await setPhone(lina.id, phone, null);
    expect(await verified()).toEqual([false]);
    await setPhone(lina.id, phone, "2026-11-01");
    expect(await verified()).toEqual([true]);
    await setPhone(lina.id, "+970592222222", "2026-11-01");
    await setPhone(sami.id, phone, "2026-11-01");
    expect(await verified()).toEqual([false]);
  });

  it("a guest gets no link to the account of the number they type", async () => {
    const lina = await db.createPerson();
    const plain = await booked({ phone: "+970593333333", stations: ["pc-02"] });
    for (const verifiedAt of [null, "2026-11-01"]) {
      await db.admin(
        "update public.profiles set phone_e164 = $2, phone_verified_at = $3 where id = $1",
        [lina.id, phone, verifiedAt],
      );
      const guest = await booked({ phone });
      expect(Object.keys(guest)).toEqual(Object.keys(plain));
      expect(await row(guest.id)).toMatchObject({ profile_id: null });
      const found = (await page()).waiting.find(({ id }) => id === guest.id);
      expect(found).toMatchObject({ phoneVerified: false });
      expect(await decide(staff, guest.id, "refuse")).toBe("refused");
      expect(await row(guest.id)).toMatchObject({ profile_id: null });
    }
  });

  it("lists what was decided in the last 24 hours, the latest first", async () => {
    await syncOff();
    await db.admin("update public.settings set max_active_bookings = 30");
    const ask = async (n: number) => (await booked({ stations: [`pc-0${n}`] })).id;
    const [sending, declined, withdrawn, late] = [
      await ask(1),
      await ask(2),
      await ask(3),
      await ask(4),
    ];
    clock.now = after(minute);
    await decide(staff, sending, "confirm");
    clock.now = after(2 * minute);
    await decide(staff, declined, "refuse", "center_closed");
    clock.now = after(3 * minute);
    await cancel(withdrawn, "customer");
    clock.now = after(30 * minute);
    await expire();
    const { recent, waiting } = await page();
    expect(waiting).toEqual([]);
    expect(
      recent.map(({ id, outcome, refusalReason, decidedBy, inGgleap }) => [
        id,
        outcome,
        refusalReason,
        decidedBy,
        inGgleap,
      ]),
    ).toEqual([
      [late, "expired", null, null, false],
      [withdrawn, "cancelled", null, null, false],
      [declined, "refused", "center_closed", "Rana", false],
      [sending, "sending", null, "Rana", false],
    ]);
    expect(recent[3]).toMatchObject({
      stationLabels: ["01"],
      decidedAt: after(minute).toISOString(),
    });

    await db.admin("update public.bookings set status = 'failed' where id = $1", [sending]);
    expect((await page()).recent[3]).toMatchObject({ outcome: "failed" });
    clock.now = after(2 * minute + 24 * hour);
    expect((await page()).recent.map(({ id }) => id)).toEqual([late, withdrawn]);
  });

  it("shows 20 at most", async () => {
    for (let n = 1; n <= 22; n++) {
      const { id } = await booked({ stations: ["pc-01"] });
      clock.now = after(n * 1000);
      await decide(staff, id, "refuse");
    }
    const { recent } = await page();
    expect(recent).toHaveLength(20);
    expect(recent[0]?.decidedAt).toBe(after(22_000).toISOString());
  });

  it.each<[Role | "anonymous" | "server", boolean]>([
    ["anonymous", false],
    ["server", false],
    ["customer", false],
    ["staff", true],
    ["owner", true],
  ])("%s: %s", async (role, may) => {
    const isPerson = role !== "anonymous" && role !== "server";
    const actor = isPerson ? await db.createPerson(role) : role;
    const read = db.as<{ page: unknown }>(actor, "select public.requests_page() as page");
    if (may) expect(requestsData.parse((await read).rows[0]?.page)).toMatchObject({ waiting: [] });
    else await expect(read).rejects.toMatchObject({ code: "42501" });
  });

  it("a deleted member of staff reads nothing", async () => {
    await db.admin("update public.profiles set deleted_at = now() where id = $1", [staff]);
    await expect(db.as({ id: staff }, "select public.requests_page()")).rejects.toMatchObject({
      code: "42501",
    });
  });
});

it("the words in TypeScript are those of the database", async () => {
  const words = async (type: string) =>
    (
      await db.admin<{ word: string }>(
        `select unnest(enum_range(null::public.${type}))::text as word`,
      )
    ).rows.map(({ word }) => word);
  expect(await words("booking_status")).toEqual(bookingStatuses);
  expect(await words("request_refusal")).toEqual(requestRefusals);
});
