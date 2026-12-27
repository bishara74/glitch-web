import { expect, test } from "@playwright/test";
import { createFakeServer } from "../../tools/fake-ggleap/node-server";
import { queryStack, siteAddress } from "./helpers/sign-in";
import { testEnv } from "./test-env";

const tick = "/api/jobs/tick";

const refused: Record<string, string>[] = [{}, { authorization: "Bearer wrong" }];
for (const headers of refused) {
  test(`the tick refuses ${JSON.stringify(headers)} without a word`, async ({ request }) => {
    const response = await request.post(tick, { headers });
    expect(response.status()).toBe(401);
    expect(await response.text()).toBe("");
    expect(response.headers()["cache-control"]).toContain("no-store");
  });
}

test("the tick takes no GET, not even with the secret", async ({ request }) => {
  const headers = { authorization: `Bearer ${testEnv.JOB_SECRET}` };
  expect((await request.get(tick, { headers })).status()).toBe(405);
});

type Answer = { status_code: number; content: string; at: number };
type JobAnswer = { name: string; ok: boolean; calls: number };

// Sending goes first, so our own limiter may hold the bookings read back for a minute. That is by
// design (DECISIONS.md, T-027). The job stores it in these words, and nothing was sent to ggLeap.
const heldBack = "Error: rate_limited, Not sent: our own limiter is full";

test.describe("the real clock", { tag: "@supabase" }, () => {
  test.skip(process.env.SUPABASE_LOCAL !== "1", "Needs a local Supabase stack");
  test.skip(({ isMobile }) => isMobile, "One run is enough: there is no page to see");

  const removeSecrets = () =>
    queryStack("delete from vault.secrets where name in ('app_url', 'job_secret')", []);
  // The app looks for ggLeap here (test-env.ts), and the live job asks it for every PC and console.
  const ggleap = createFakeServer();
  test.beforeEach(async () => {
    await removeSecrets();
    const { hostname, port } = new URL(testEnv.GGLEAP_BASE_URL);
    await new Promise<void>((resolve) => ggleap.listen(Number(port), hostname, resolve));
  });
  test.afterEach(async () => {
    // A skipped test still runs this, and would remove what the watching run has set up.
    if (test.info().project.use.isMobile) return;
    ggleap.close();
    await removeSecrets();
  });

  test("Postgres posts every 30 seconds and the app answers 200", async () => {
    test.setTimeout(150_000);
    const [before] = await queryStack<{ id: number }>(
      "select coalesce(max(id), 0)::int as id from net._http_response",
      [],
    );
    await queryStack("delete from public.gg_sync_state where job = 'clock'", []);

    // From inside the database's container, this computer has another name.
    const app = new URL(siteAddress());
    app.hostname = "host.docker.internal";
    await queryStack("select vault.create_secret($1, 'app_url')", [app.origin]);
    await queryStack("select vault.create_secret($1, 'job_secret')", [testEnv.JOB_SECRET]);

    const answers = () =>
      queryStack<Answer>(
        `select status_code, coalesce(content, error_msg) as content,
                extract(epoch from created)::float8 as at
         from net._http_response where id > $1 order by id`,
        [before?.id ?? 0],
      );
    // The next bookings run writes over the error, so keep what was there when each answer came.
    const bookingsErrors: (string | null | undefined)[] = [];
    const countAnswers = async () => {
      const { length } = await answers();
      const [job] = await queryStack<{ last_error: string | null }>(
        "select last_error from public.gg_sync_state where job = 'bookings'",
        [],
      );
      if (length > 0) bookingsErrors[length - 1] ??= job?.last_error;
      return length;
    };
    await expect
      .poll(countAnswers, { timeout: 120_000, intervals: [1000] })
      .toBeGreaterThanOrEqual(3);

    const seen = await answers();
    console.log("Answers to Postgres:", JSON.stringify(seen));
    let outboxCalls = 0;
    for (const [i, { status_code, content }] of seen.entries()) {
      expect(status_code).toBe(200);
      const ms = expect.any(Number) as unknown;
      const clock = { name: "clock", ok: true, ms, calls: 0 };
      // It asks ggLeap at every tick while the center is open, and less often at night.
      const live = { name: "live", ok: true, ms, calls: expect.any(Number) as unknown };
      const holds = { name: "holds", ok: true, ms, calls: 0 };
      // Tests running beside this one book, so there may be something to send to ggLeap.
      const outbox = { name: "outbox", ok: true, ms, calls: expect.any(Number) as unknown };
      const logins = { name: "logins", ok: true, ms, calls: expect.any(Number) as unknown };
      const answer = JSON.parse(content) as { status: string; jobs: JobAnswer[] };
      expect(answer.status).toBe("done");
      // The bookings are due at every second tick.
      const others = answer.jobs.filter(({ name }) => name !== "bookings");
      expect(others).toEqual([clock, live, holds, outbox, logins]);
      outboxCalls += answer.jobs.find(({ name }) => name === "outbox")?.calls ?? 0;
      const bookings = answer.jobs.filter(({ name }) => name === "bookings");
      // Only a read that the sending left no call for may fail.
      const crowded =
        outboxCalls > 0 && bookings[0]?.ok === false && bookingsErrors[i] === heldBack;
      const read = { name: "bookings", ok: true, ms, calls: expect.any(Number) as unknown };
      expect(bookings).toEqual(
        answer.jobs.length > 5 ? [crowded ? { ...read, ok: false, calls: 0 } : read] : [],
      );
    }
    const gaps = seen.slice(1).map(({ at }, i) => at - (seen[i]?.at ?? 0));
    for (const gap of gaps) {
      expect(gap).toBeGreaterThan(25);
      expect(gap).toBeLessThan(35);
    }

    const state = await queryStack(
      `select now() - last_ok_at < interval '35 seconds' as moving, last_error
       from public.gg_sync_state where job = 'clock'`,
      [],
    );
    expect(state).toEqual([{ moving: true, last_error: null }]);
    const failed = await queryStack(
      "select return_message from cron.job_run_details where status = 'failed'",
      [],
    );
    expect(failed).toEqual([]);
  });
});
