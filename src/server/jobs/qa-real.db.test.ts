// @vitest-environment node
// QA experiment for T-027. Never merged.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { addDays, dayOf, openingPeriod } from "@/lib/time";
import { newPhone } from "@/server/booking/testing/calls";
import { onRealStack, type TestDatabase } from "@/server/db/testing/database";
import { openLocalStack, type Driver } from "@/server/db/testing/drivers";
import { linkEverything, pc } from "./testing/sync-world";

const HOUR = 3_600_000;
const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)] as T;

describe.skipIf(!onRealStack)("QA: everything at once", { timeout: 120_000 }, () => {
  let admin: Driver;
  let servers: Driver[] = [];
  let links: { id: string; device: string | null }[] = [];
  const hours = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opens: "12:00", closes: "02:00", closed: false }));
  const opens = openingPeriod(addDays(dayOf(new Date()), 1), { hours, closures: [], utcOffsetMinutes: null })?.opens;
  const startsAt = new Date((opens?.getTime() ?? 0) + 8 * HOUR).toISOString();
  const endsAt = new Date(Date.parse(startsAt) + 2 * HOUR).toISOString();
  const clean = () =>
    linkEverything({ admin: (sql: string, params?: unknown[]) => admin.query(sql, params) } as TestDatabase);

  beforeAll(async () => {
    admin = await openLocalStack();
    links = (await admin.query<(typeof links)[number]>("select id, ggleap_device_uuid::text as device from public.stations")).rows;
    servers = await Promise.all(Array.from({ length: 40 }, () => openLocalStack()));
    for (const s of servers) { await s.query("set role service_role"); await s.query("set deadlock_timeout = '1s'").catch(() => {}); }
  }, 60_000);
  beforeEach(clean);
  afterAll(async () => {
    await Promise.all(servers.map((s) => s.close()));
    await clean();
    for (const { id, device } of links) await admin.query("update public.stations set ggleap_device_uuid = $2::uuid where id = $1", [id, device]);
    await admin.close();
  });

  async function load(seconds: number, control = false) {
    const errors = new Map<string, number>();
    const done = new Map<string, number>();
    const booked: { id: string; code: string; uuid: string }[] = [];
    const staff = Array.from({ length: 6 }, () => randomUUID());
    const keys = Array.from({ length: 8 }, () => randomUUID());
    const seats = () => [...new Set(Array.from({ length: 1 + Math.floor(Math.random() * 4) }, () => `pc-0${1 + Math.floor(Math.random() * 9)}`))];
    const devices = () => [...new Set(Array.from({ length: 2 }, () => pc(1 + Math.floor(Math.random() * 9))))];
    const acts: Record<string, (s: Driver) => Promise<unknown>> = {
      book: async (s) => {
        const { rows } = await s.query<{ a: { ok: boolean; id: string; code: string } }>(
          "select public.book_stations(gen_random_uuid(), $1::text[], $2::timestamptz, $3::timestamptz, 'Lina', $4, null, null, $5::uuid) as a",
          [seats(), startsAt, endsAt, newPhone(), Math.random() < 0.3 ? pick(keys) : null]);
        const a = rows[0]?.a;
        if (a?.ok) booked.push({ id: a.id, code: a.code, uuid: randomUUID() });
      },
      hold: (s) => s.query("select public.hold_stations($1, $2::text[], $3::timestamptz, $4::timestamptz)", [pick(keys), seats(), startsAt, endsAt]),
      cancel: async (s) => { const b = booked.at(-1 - Math.floor(Math.random() * 6)); if (b) await s.query("select public.cancel_booking($1, 'customer')", [b.id]); },
      send: async (s) => {
        const { rows } = await s.query<{ t: { id: string; claim: string; op: string; code: string }[] }>("select public.claim_outbox(3, null, now() + interval '20 seconds') as t");
        for (const t of rows[0]?.t ?? []) {
          const uuid = booked.find((b) => b.code === t.code)?.uuid ?? randomUUID();
          const r = t.op === "delete_booking" ? pick([{ kind: "deleted" }, { kind: "absent" }, { kind: "retry" }])
            : pick([{ kind: "landed", uuid }, { kind: "landed", uuid }, { kind: "landed", uuid: randomUUID() }, { kind: "refused", clashes: [] }, { kind: "retry" }, { kind: "gone", uuid }]);
          await s.query("select public.settle_outbox($1, $2, $3::jsonb)", [t.id, t.claim, JSON.stringify(r)]);
        }
      },
      sync: (s) => {
        const ours = booked.slice(-8).filter(() => Math.random() < 0.7);
        const row = (uuid: string, codes: string[]) => ({ uuid, starts_at: startsAt, ends_at: endsAt, device_uuids: devices(), state: pick(["live", "live", "live", "deleted"]), metadata: {}, raw: {}, codes });
        const list = [...ours.map((b) => row(b.uuid, [b.code])), ...staff.filter(() => Math.random() < 0.8).map((u) => row(u, []))].sort(() => Math.random() - 0.5);
        return s.query("select public.save_booking_sync(now(), $1::jsonb, $2::uuid[], $3::timestamptz, $4::timestamptz, true, false)",
          [JSON.stringify(list), list.map(({ uuid }) => uuid), new Date(Date.parse(startsAt) - 20 * HOUR), new Date(Date.parse(startsAt) + 20 * HOUR)]);
      },
      missing: (s) => s.query("select public.end_missing_booking($1, now())", [booked.at(-3)?.uuid ?? pick(staff)]),
      holds: (s) => s.query("select public.delete_expired_holds()"),
    };
    if (control) acts.wrong = (s) => s.query(`do $$ begin
      perform 1 from public.stations where id = 'pc-09' for no key update; perform pg_sleep(0.01);
      perform 1 from public.stations where id = 'pc-01' for no key update; end $$`);
    const names = [...Object.keys(acts), "book", "book", "cancel", "send", "send", "sync"];
    const end = Date.now() + seconds * 1000;
    await Promise.all(servers.map(async (s) => {
      while (Date.now() < end) {
        const name = pick(names);
        try { await acts[name]?.(s); done.set(name, (done.get(name) ?? 0) + 1); }
        catch (e) { const k = `${name} ${(e as { code?: string }).code} ${(e as Error).message.slice(0, 120)}`; errors.set(k, (errors.get(k) ?? 0) + 1); }
      }
    }));
    console.log("QA-LOAD", control ? "control" : "real", JSON.stringify(Object.fromEntries(done)), "ERRORS", JSON.stringify(Object.fromEntries(errors)));
    return errors;
  }

  it("40 connections for 40 seconds: no error of any kind", async () => {
    const errors = await load(40);
    const { rows } = await admin.query<{ n: number }>(
      `select count(*)::int as n from public.station_occupancy o join public.bookings b on b.id = o.booking_id
       where b.status not in ('pending_sync', 'confirmed')`);
    const without = await admin.query(
      `select b.status::text, b.source::text, count(*)::int as n from public.bookings b where b.status in ('pending_sync','confirmed') and b.source <> 'ggleap'
         and not exists (select from public.station_occupancy o where o.booking_id = b.id) group by 1, 2`);
    const scratch = await admin.query("select count(*)::int as n from private.booking_targets");
    console.log("QA-AFTER", JSON.stringify([rows, without.rows, scratch.rows]));
    expect([...errors]).toEqual([]);
    expect(rows).toEqual([{ n: 0 }]);
    expect(without.rows).toEqual([]);
  });
  it("control: a wrong lock order is noticed", async () => {
    const errors = await load(10, true);
    expect([...errors.keys()].some((k) => k.includes("40P01"))).toBe(true);
  });
});
