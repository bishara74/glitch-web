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


async function sameKey() {
  const conns = await pool(20); const per: string[] = []; const errs: string[] = [];
  for (let i = 0; i < 40; i++) {
    await admin.query(cleanSlate);
    const key = randomUUID();
    const r = await Promise.allSettled(conns.map((c, n) => c.query("select public.hold_stations($1::uuid,$2::text[],$3,$4) a", [key, ["pc-" + String(n + 1).padStart(2, "0")], at(8), at(9)])));
    r.forEach((x) => x.status === "rejected" && errs.push((x.reason as any).code));
    per.push(String((await admin.query<any>("select count(*)::int n from public.station_occupancy")).rows[0].n));
  }
  await Promise.all(conns.map((c) => c.close()));
  return ["seats held with one key", tally(per), "errors", tally(errs)];
}
it("two", { timeout: 900_000 }, async () => {
  log("with the hold lock", ...(await sameKey()));
  const before = await def("hold_stations");
  await admin.query(before.replace("perform private.lock_key('hold', p_hold_key::text);", ""));
  log("without the hold lock", ...(await sameKey()));
  await admin.query(before);
  // A request that waits past the lead time and past a hold's end reads the clock after the wait.
  await admin.query(cleanSlate);
  const [c] = await pool(1); const gate = await openLocalStack();
  await gate.query("select public.hold_stations(gen_random_uuid(),'{pc-01}',$1,$2)", [at(8), at(9)]);
  await gate.query("update public.station_occupancy set expires_at = clock_timestamp() + interval '1 second'");
  await gate.query("begin"); await gate.query("select 1 from public.stations for update");
  const p = c!.query<any>("select public.book_stations(gen_random_uuid(),'{pc-01}',$1,$2,'L',$3) a", [at(8), at(9), newPhone()]);
  await new Promise((r) => setTimeout(r, 2000)); await gate.query("commit");
  log("hold expired while waiting", (await p).rows[0].a);
  await c!.close(); await gate.close();
  await admin.query("alter table public.station_occupancy drop constraint station_no_overlap");
  for (const f of ["src/server/map/busy.db.test.ts", "src/server/booking/book.db.test.ts", "src/server/db/schema.db.test.ts"]) log("no constraint", f, races(1, [f]));
  expect(true).toBe(true);
});
