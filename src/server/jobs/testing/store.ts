import type { TestDatabase } from "@/server/db/testing/database";
import { liveContext, problemList, type LiveStore } from "../live-store";
import type { VisitsStore } from "../noShow-store";
import { begunTick, intervals } from "../store";
import type { TickStore } from "../tick";

/** The functions of 0003_cron.sql on the test database, on a clock the test moves. */
export function testTickStore(db: TestDatabase, clock: { time: number }): TickStore {
  const at = () => new Date(clock.time).toISOString();
  return {
    async begin(tick, jobs) {
      const sql = "select * from public.begin_tick($1, $2::jsonb, $3)";
      const params = [tick, JSON.stringify(intervals(jobs)), at()];
      return begunTick.parse((await db.as("server", sql, params)).rows[0] ?? null);
    },
    async finish(tick, results, release) {
      const sql = "select public.finish_tick($1, $2::jsonb, $3, $4) as kept";
      const params = [tick, JSON.stringify(results), release, at()];
      return (await db.as<{ kept: boolean }>("server", sql, params)).rows[0]?.kept ?? false;
    },
  };
}

async function problemsOf(db: TestDatabase, name: string, at: Date): Promise<string[]> {
  const sql = `select public.${name}($1) as answer`;
  const { rows } = await db.as<{ answer: unknown }>("server", sql, [at.toISOString()]);
  return problemList.parse(rows[0]?.answer);
}

/** The functions of 0015_visits.sql on the test database. */
export function testVisitsStore(db: TestDatabase): VisitsStore {
  return {
    endNoShows: (at) => problemsOf(db, "end_no_shows", at),
    completeBookings: (at) => problemsOf(db, "complete_bookings", at),
  };
}

/** The functions of 0004_live.sql and 0015_visits.sql on the test database. */
export function testLiveStore(db: TestDatabase): LiveStore {
  return {
    async read(at) {
      const sql = "select * from public.live_sync_context($1)";
      return liveContext.parse((await db.as("server", sql, [at.toISOString()])).rows[0]);
    },
    async save(at, { machines, consoles }) {
      await db.as("server", "select public.save_live_sync($1, $2::jsonb, $3::jsonb)", [
        at.toISOString(),
        machines && JSON.stringify(machines),
        consoles && JSON.stringify(consoles),
      ]);
    },
    checkIn: (at) => problemsOf(db, "check_in_arrivals", at),
  };
}
