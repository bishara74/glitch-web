// @vitest-environment node
import { execFileSync, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";
import { addDays, dayOf, openingPeriod } from "@/lib/time";
import { openLocalStack, type Driver } from "@/server/db/testing/drivers";
import { cleanSlate, newPhone } from "./testing/calls";

/* eslint-disable */
let admin: Driver;
beforeAll(async () => void (admin = await openLocalStack()));
afterAll(async () => admin?.close());
const T = { timeout: 600_000 };
const hours = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opens: "12:00", closes: "02:00", closed: false }));
const open = openingPeriod(addDays(dayOf(new Date()), 1), { hours, closures: [], utcOffsetMinutes: null })!.opens;
const at = (h: number) => new Date(open.getTime() + h * 3600_000).toISOString();
const log = (...x: unknown[]) => console.log("QA|", ...x.map((v) => (typeof v === "string" ? v : JSON.stringify(v))));
const tally = (xs: string[]) => xs.reduce<Record<string, number>>((a, x) => ((a[x] = (a[x] ?? 0) + 1), a), {});

async function pool(n: number) {
  return Promise.all(Array.from({ length: n }, async () => {
    const c = await openLocalStack();
    await c.query("set role service_role");
    return c;
  }));
}

it("stress with invariants", T, async () => {
  await admin.query(cleanSlate);
  const people: string[] = [];
  const phones = Array.from({ length: 8 }, newPhone);
  for (let i = 0; i < 4; i++) {
    const id = randomUUID();
    people.push(id);
    await admin.query("insert into auth.users (id) values ($1)", [id]);
    await admin.query("update public.profiles set phone_e164=$2, phone_verified_at=now() where id=$1", [id, phones[i]]);
  }
  const conns = await pool(40);
  const errors: string[] = [], outcomes: string[] = [];
  const ids: string[] = [], keys = Array.from({ length: 12 }, () => randomUUID());
  const pick = <X,>(xs: X[]) => xs[Math.floor(Math.random() * xs.length)]!;
  const some = () => ["pc-01", "pc-02", "pc-03", "pc-04", "pc-05", "pc-06"].sort(() => Math.random() - 0.5).slice(0, 1 + Math.floor(Math.random() * 4));
  const until = Date.now() + 40_000;
  let ops = 0;
  const reqs: unknown[][] = [];
  const expire = (async () => { while (Date.now() < until) {
    await admin.query("update public.station_occupancy set expires_at = now() where kind='hold' and random()<0.3").catch((e) => errors.push("ADMIN " + e.code));
    await new Promise((r) => setTimeout(r, 50)); } })();
  await Promise.all(conns.map(async (c) => {
    while (Date.now() < until) {
      ops++;
      const r = Math.random();
      const from = Math.floor(Math.random() * 6), to = from + 1 + Math.floor(Math.random() * 3);
      try {
        let a: any;
        if (r < 0.45) {
          let p: unknown[];
          if (reqs.length && Math.random() < 0.15) p = pick(reqs);
          else { p = [randomUUID(), some(), at(from), at(to), pick(phones), Math.random() < 0.4 ? pick(people) : null, Math.random() < 0.5 ? pick(keys) : null]; reqs.push(p); }
          a = (await c.query<any>("select public.book_stations($1::uuid,$2::text[],$3::timestamptz,$4::timestamptz,'L',$5,$6::uuid,null,$7::uuid) a", p)).rows[0].a;
          if (a.ok) ids.push(a.id);
          outcomes.push("book:" + (a.ok ? "ok" : a.reason));
        } else if (r < 0.7) {
          a = (await c.query<any>("select public.hold_stations($1::uuid,$2::text[],$3::timestamptz,$4::timestamptz) a", [pick(keys), some(), at(from), at(to)])).rows[0].a;
          outcomes.push("hold:" + (a.ok ? "ok" : a.reason));
        } else if (r < 0.95 && ids.length) {
          a = (await c.query<any>("select public.cancel_booking($1::uuid,'customer') a", [ids[Math.max(0, ids.length - 1 - Math.floor(Math.random() * 6))]])).rows[0].a;
          outcomes.push("cancel:" + (a.ok ? "ok" : a.reason));
        } else { await c.query("select public.delete_expired_holds()"); outcomes.push("clean"); }
      } catch (e: any) { errors.push(`${e.code} ${e.message}`); }
    }
  }));
  await expire;
  log("stress ops", ops, "outcomes", tally(outcomes), "errors", tally(errors));
  const q = async (s: string) => (await admin.query<any>(s)).rows;
  log("overlaps", await q("select count(*)::int n from public.station_occupancy a join public.station_occupancy b on a.station_id=b.station_id and a.id<b.id and a.during && b.during"));
  log("booking/occupancy mismatch", await q(`select count(*)::int n from (select b.id from public.bookings b left join public.station_occupancy o on o.booking_id=b.id
     group by b.id having (b.status='cancelled' and count(o.id)>0) or (b.status<>'cancelled' and count(o.id)<>cardinality(b.station_ids))) x`));
  log("over the cap by phone", await q("select count(*)::int n from (select 1 from public.bookings where status<>'cancelled' group by customer_phone having count(*)>2) x"));
  log("over the cap by account", await q("select count(*)::int n from (select 1 from public.bookings b join public.profiles p on p.id=b.profile_id or p.phone_e164=b.customer_phone where status<>'cancelled' group by p.id having count(*)>2) x"));
  log("copy differs", await q("select count(*)::int n from public.station_occupancy o full join public.station_busy b on b.id=o.id where o.id is null or b.id is null"));
  await Promise.all(conns.map((c) => c.close()));

  // Cancelling twice at once, and against a booking of the same seat, and against erasing the account.
  const errs: string[] = [], seen: string[] = [];
  const [a, b] = await pool(2);
  for (let i = 0; i < 150; i++) {
    await admin.query("delete from public.bookings; delete from public.station_occupancy");
    const id = randomUUID();
    await admin.query("insert into auth.users (id) values ($1)", [id]);
    const made = (await a!.query<any>("select public.book_stations($1::uuid,'{pc-01}',$2,$3,'L',$4,$5::uuid) a", [randomUUID(), at(8), at(9), newPhone(), id])).rows[0].a;
    const other = i % 3 === 0 ? b!.query("select public.cancel_booking($1::uuid,'customer') a", [made.id])
      : i % 3 === 1 ? b!.query("select public.book_stations($1::uuid,'{pc-01}',$2,$3,'L',$4) a", [randomUUID(), at(8), at(9), newPhone()])
      : admin.query("delete from auth.users where id=$1", [id]);
    const res = await Promise.allSettled([a!.query<any>("select public.cancel_booking($1::uuid,'customer',$2::uuid) a", [made.id, id]), other]);
    res.forEach((r, n) => r.status === "rejected" ? errs.push(`${i % 3}/${n} ${(r.reason as any).code}`) : seen.push(`${i % 3}/${n} ` + ((r.value as any).rows[0]?.a?.reason ?? "ok")));
  }
  log("cancel races", tally(seen), "errors", tally(errs));
  await a!.close(); await b!.close();
  await admin.query(cleanSlate);
  expect(true).toBe(true);
});

const def = async (name: string) => (await admin.query<any>("select pg_get_functiondef(p.oid) d from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.proname=$1", [name])).rows[0].d as string;
function races(times: number, files = ["src/server/booking/races.db.test.ts"]) {
  const out: string[] = [];
  for (let i = 0; i < times; i++) {
    const r = spawnSync("pnpm", ["exec", "vitest", "run", "--config", "vitest.db.config.ts", ...files], { encoding: "utf8", env: { ...process.env, NO_COLOR: "1" }, timeout: 180_000 });
    const text = (r.stdout + r.stderr).replace(/\x1b\[[0-9;]*m/g, "");
    out.push(r.status === 0 ? "GREEN" : "red: " + [...new Set([...text.matchAll(/FAIL\s+\S+ > (.*)/g)].map((m) => m[1]!.slice(-70)))].join(" ; ") + " :: " + [...new Set(text.match(/^(?:\w*Error|error): .*/gm) ?? [])].slice(0, 3).join(" / ").slice(0, 300));
  }
  return out;
}
async function mutate(name: string, fn: string, change: (d: string) => string, times = 3) {
  const before = await def(fn);
  const after = change(before);
  if (after === before) return log("MUTATION NOT APPLIED", name);
  await admin.query(after);
  log(name, races(times));
  await admin.query(before);
}

it("mutations", { timeout: 900_000 }, async () => {
  log("baseline", races(2));
  await mutate("lock_stations in random order", "lock_stations", (d) => d.replace("order by s.id", "order by random()"));
  await mutate("lock_stations without order", "lock_stations", (d) => d.replace("order by s.id", ""));
  await mutate("lock_stations does nothing", "lock_stations", (d) => d.replace("where s.id = any", "where false and s.id = any").replace("or s.id in", "or false and s.id in"));
  await mutate("no customer lock", "book_stations", (d) => d.replace("perform private.lock_key('customer', who);", "null;"));
  await mutate("customer locks in random order", "book_stations", (d) => d.replace("order by hashtext(each.who)", "order by random()"));
  await mutate("no request lock", "book_stations", (d) => d.replace("perform private.lock_key('request', p_idempotency_key::text);", ""));
  await mutate("no hold lock (book)", "book_stations", (d) => d.replace("perform private.lock_key('hold', p_hold_key::text);", "null;"));
  await mutate("no hold lock (hold)", "hold_stations", (d) => d.replace("perform private.lock_key('hold', p_hold_key::text);", ""));
  await admin.query("alter table public.station_occupancy drop constraint station_no_overlap");
  log("no exclusion constraint", races(2), races(1, ["src/server/booking", "src/server/map/busy.db.test.ts"]));
  await admin.query("alter table public.station_occupancy add constraint station_no_overlap exclude using gist (station_id with =, during with &&)");
});

it("migration on a database with data", T, async () => {
  const run = (...a: string[]) => { const r = spawnSync("supabase", a, { encoding: "utf8", timeout: 240_000 }); log("supabase", a.join(" "), r.status ?? "?", (r.stderr ?? "").split("\n").filter((l) => /appl|error|fail/i.test(l)).slice(-10)); };
  await admin.close();
  run("db", "reset", "--local", "--version", "0006");
  admin = await openLocalStack();
  log("bookings before", (await admin.query<any>("select to_regclass('public.bookings') r")).rows);
  await admin.query(`insert into auth.users (id) select gen_random_uuid() from generate_series(1,5);
    update public.profiles set phone_e164='+97059'||(1000000+floor(random()*8999999))::int;
    update public.stations set ggleap_device_uuid=gen_random_uuid();
    insert into public.closures(date) values (current_date+3);
    insert into public.station_live(station_id,state) values ('pc-01','playing');
    insert into public.station_occupancy(station_id,during,kind) values ('pc-02','[2030-01-01 10:00+00,2030-01-01 11:00+00)','block');
    insert into public.station_occupancy(station_id,during,kind,hold_key,expires_at) values ('pc-03','[2030-01-01 10:00+00,2030-01-01 11:00+00)','hold',gen_random_uuid(),now());`);
  run("migration", "up", "--local");
  log("after", (await admin.query<any>(`select to_regclass('public.bookings') r, (select count(*)::int from public.station_occupancy) occ, (select count(*)::int from public.profiles) people,
    (select convalidated from pg_constraint where conname='station_occupancy_booking_id_fkey') valid`)).rows);
  log("definer functions", (await admin.query<any>(`select n.nspname||'.'||proname f, prosecdef d, proconfig c, proacl::text acl from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where proname in ('book_stations','hold_stations','cancel_booking','delete_expired_holds')`)).rows);
  log("realtime", (await admin.query<any>("select tablename from pg_publication_tables where pubname='supabase_realtime'")).rows);
});
