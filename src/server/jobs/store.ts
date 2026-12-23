import "server-only";
import { z } from "zod";
import { adminClient } from "@/server/db/admin";
import type { Job, TickStore } from "./tick";

/** The row of `begin_tick`. No row means that another tick is running. */
export const begunTick = z
  .object({ started_at: z.coerce.date(), due: z.array(z.string()) })
  .transform(({ started_at, due }) => ({ at: started_at, due }))
  .nullable();

/** What `begin_tick` wants: each job's name and the seconds between its runs. */
export const intervals = (jobs: readonly Job[]): Record<string, number> =>
  Object.fromEntries(jobs.map(({ name, everySeconds }) => [name, everySeconds]));

/** The store over the Data API, through the functions of 0003_cron.sql. */
export function databaseTickStore(): TickStore {
  const db = adminClient();
  return {
    async begin(tick, jobs, signal) {
      const { data } = await db
        .rpc("begin_tick", { p_tick: tick, p_jobs: intervals(jobs) })
        .abortSignal(signal)
        .maybeSingle()
        .throwOnError();
      return begunTick.parse(data);
    },
    async finish(tick, results, release, signal) {
      const { data } = await db
        .rpc("finish_tick", { p_tick: tick, p_results: results, p_release: release })
        .abortSignal(signal)
        .throwOnError();
      return z.boolean().parse(data);
    },
  };
}
