import { expect, test } from "@playwright/test";
import { createFakeServer } from "../../tools/fake-ggleap/node-server";
import { listenAsGgleap } from "./helpers/ggleap";
import { queryStack, siteAddress } from "./helpers/sign-in";
import { expectTickAnswer, type JobAnswer, type JobErrors } from "./helpers/tick-answer";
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
test.describe("the real clock", { tag: "@supabase" }, () => {
  test.skip(process.env.SUPABASE_LOCAL !== "1", "Needs a local Supabase stack");
  test.skip(({ isMobile }) => isMobile, "One run is enough: there is no page to see");

  const removeSecrets = () =>
    queryStack("delete from vault.secrets where name in ('app_url', 'job_secret')", []);
  // The app looks for ggLeap here (test-env.ts), and the live job asks it for every PC and console.
  const ggleap = createFakeServer();
  test.beforeEach(async () => {
    // The clock needs two and a half minutes, and another spec may have the fake's port first.
    test.setTimeout(450_000);
    await removeSecrets();
    await listenAsGgleap(ggleap);
    // A spec that had the port before may just have turned the clock, with ggLeap cut: its calls
    // fill the minute's limit, and a job that has just run is not due. Start as on a new stack.
    await queryStack("delete from private.gg_calls", []);
    await queryStack("delete from public.gg_sync_state", []);
  });
  test.afterEach(async () => {
    // A skipped test still runs this, and would remove what the watching run has set up.
    if (test.info().project.use.isMobile) return;
    ggleap.close();
    await removeSecrets();
  });

  test("Postgres posts every 30 seconds and the app answers 200", async () => {
    const [before] = await queryStack<{ id: number }>(
      "select coalesce(max(id), 0)::int as id from net._http_response",
      [],
    );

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
    // The next run of a job writes over its error, so keep what was there when each answer came.
    const errors: JobErrors[] = [];
    const countAnswers = async () => {
      const { length } = await answers();
      const rows = await queryStack<{ job: string; last_error: string | null }>(
        "select job, last_error from public.gg_sync_state where job in ('live', 'bookings')",
        [],
      );
      if (length > 0) {
        errors[length - 1] ??= Object.fromEntries(rows.map((row) => [row.job, row.last_error]));
      }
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
      const answer = JSON.parse(content) as { status: string; jobs: JobAnswer[] };
      expect(answer.status).toBe("done");
      outboxCalls += answer.jobs.find(({ name }) => name === "outbox")?.calls ?? 0;
      expectTickAnswer(answer.jobs, errors[i] ?? {}, outboxCalls > 0);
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
