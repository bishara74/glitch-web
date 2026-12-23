// @vitest-environment node
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/jobs/tick/route";
import { onRealStack } from "@/server/db/testing/database";
import { openLocalStack, type Driver } from "@/server/db/testing/drivers";
import { parseLocalApiUrl } from "@/server/db/testing/local-address";
import { jobs } from "./list";
import { databaseTickStore } from "./store";

// Real stack only: PGlite has no Data API and only one connection, so nothing can race there.
// These calls commit, so the rows are removed before each test and after the last.
describe.skipIf(!onRealStack)("the tick over the Data API", () => {
  const secret = "test-only".repeat(4);
  const signal = AbortSignal.timeout(60_000);
  let admin: Driver;

  const empty = () =>
    admin.query(`
      delete from public.gg_sync_state;
      update private.tick_lease set tick = null, until = null;`);
  const post = () =>
    POST(
      new Request("http://localhost/api/jobs/tick", {
        method: "POST",
        headers: { authorization: `Bearer ${secret}` },
      }),
    );

  beforeAll(async () => {
    parseLocalApiUrl(process.env.NEXT_PUBLIC_SUPABASE_URL);
    // The environment is checked as a whole.
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost:3000");
    vi.stubEnv("GGLEAP_BASE_URL", "http://localhost:4010");
    vi.stubEnv("GGLEAP_AUTH_TOKEN", "not-used");
    vi.stubEnv("JOB_SECRET", secret);
    admin = await openLocalStack();
  });
  beforeEach(async () => void (await empty()));
  afterAll(async () => {
    if (admin) {
      await empty();
      await admin.close();
    }
    vi.unstubAllEnvs();
  });

  it("gives exactly one of 10 ticks at the same moment the lease", async () => {
    const store = databaseTickStore();
    const ticks = Array.from({ length: 10 }, () => randomUUID());
    const answers = await Promise.all(ticks.map((tick) => store.begin(tick, jobs, signal)));
    const winner = answers.findIndex((answer) => answer !== null);
    expect(answers.filter(Boolean)).toEqual([{ at: expect.any(Date) as Date, due: ["clock"] }]);

    const result = [{ name: "clock", ok: true, calls: 0, error: null }];
    expect(await store.finish(randomUUID(), result, true, signal)).toBe(false);
    expect(await store.finish(ticks[winner] ?? "", result, true, signal)).toBe(true);
    expect(await store.begin(randomUUID(), jobs, signal)).toMatchObject({ due: [] });
  });

  it("the route runs the clock job once for 5 posts at the same moment, by the database's time", async () => {
    const answers = await Promise.all(Array.from({ length: 5 }, post));
    expect(answers.map(({ status }) => status)).toEqual([200, 200, 200, 200, 200]);
    const bodies = (await Promise.all(answers.map((answer) => answer.json()))) as {
      jobs?: unknown[];
    }[];
    expect(bodies.flatMap((body) => body.jobs ?? [])).toEqual([
      { name: "clock", ok: true, ms: expect.any(Number) as number, calls: 0 },
    ]);
    const { rows } = await admin.query(
      `select last_ok_at >= last_run_at and now() - last_run_at < interval '1 minute' as recent,
              last_error from public.gg_sync_state`,
    );
    expect(rows).toEqual([{ recent: true, last_error: null }]);
  });
});
