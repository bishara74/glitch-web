import { createHash, timingSafeEqual } from "node:crypto";
import { serverEnv } from "@/lib/env";
import { jobs } from "@/server/jobs/list";
import { databaseTickStore } from "@/server/jobs/store";
import { runTick } from "@/server/jobs/tick";

/** Seconds. The tick itself ends within 10; the host stops a broken one before its lease is over. */
export const maxDuration = 15;

const noStore = { "Cache-Control": "no-store" };

/** Compares hashes, which are equally long, so the time taken says nothing about the secret. */
function hasSecret(request: Request, secret: string): boolean {
  const hash = (text: string) => createHash("sha256").update(text).digest();
  const given = request.headers.get("authorization") ?? "";
  return timingSafeEqual(hash(given), hash(`Bearer ${secret}`));
}

/** The clock in Postgres (0003_cron.sql) posts here every 30 seconds. */
export async function POST(request: Request): Promise<Response> {
  const { JOB_SECRET, SUPABASE_SECRET_KEY, GGLEAP_AUTH_TOKEN } = serverEnv();
  if (!hasSecret(request, JOB_SECRET)) {
    return new Response(null, { status: 401, headers: noStore });
  }

  const summary = await runTick({
    jobs,
    store: databaseTickStore(),
    now: () => performance.now(),
    secrets: [JOB_SECRET, SUPABASE_SECRET_KEY, GGLEAP_AUTH_TOKEN],
  });
  const worked = summary.status === "done" || summary.status === "busy";
  return Response.json(summary, { status: worked ? 200 : 503, headers: noStore });
}
