// @vitest-environment node
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { onRealStack, setUpTestDatabase } from "@/server/db/testing/database";
import { readMigration, withoutSupabaseExtensions } from "@/server/db/testing/drivers";
import { begunTick, intervals } from "./store";
import { runTick, type Job, type TickStore } from "./tick";

const db = setUpTestDatabase();
const NOON = Date.parse("2026-12-23T10:00:00Z");
const SECOND = 1000;

/** The real functions, on a clock the test moves. */
function setUp() {
  const clock = { time: NOON };
  const at = () => new Date(clock.time).toISOString();
  const store: TickStore = {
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
  return { clock, store, tick: (jobs: Job[]) => runTick({ jobs, store, now: Date.now }) };
}

function countedJob(name: string, everySeconds = 30) {
  const run = vi.fn<Job["run"]>(async ({ countCall }) => countCall());
  return { run, job: { name, everySeconds, run } };
}

async function state(job: string) {
  const { rows } = await db.admin(
    `select extract(epoch from last_run_at)::int as run, extract(epoch from last_ok_at)::int as ok,
            last_error as error, calls_today::int as calls
     from public.gg_sync_state where job = $1`,
    [job],
  );
  return rows[0];
}
const seconds = (ms: number) => ms / SECOND;
const signal = new AbortController().signal;

// On the real stack the clock's own rows may be there. Undone after each test, like everything.
beforeEach(async () => {
  await db.admin(`
    delete from public.gg_sync_state;
    update private.tick_lease set tick = null, until = null;`);
});

describe("two ticks", () => {
  it("that overlap run the work once", async () => {
    const { clock, tick } = setUp();
    const { job, run } = countedJob("live");
    let second: unknown;
    run.mockImplementationOnce(async () => {
      // The next post arrives while the first is still working. The job would be due again.
      clock.time += 20 * SECOND;
      second = await tick([job]);
    });
    expect((await tick([job])).status).toBe("done");
    expect(second).toEqual({ status: "busy" });
    expect(run).toHaveBeenCalledOnce();
  });

  it("right after each other run the work once", async () => {
    const { clock, tick } = setUp();
    const { job, run } = countedJob("live");
    await tick([job]);
    clock.time += SECOND;
    expect(await tick([job])).toEqual({ status: "done", jobs: [] });
    expect(run).toHaveBeenCalledOnce();
  });
});

describe("the lease", () => {
  it("of a dead tick ends after 25 seconds, and its late results are not written", async () => {
    const { clock, store, tick } = setUp();
    const { job, run } = countedJob("live");
    const dead = randomUUID();
    await store.begin(dead, [job], signal);
    clock.time = NOON + 25 * SECOND - 1;
    expect(await tick([job])).toEqual({ status: "busy" });
    clock.time = NOON + 25 * SECOND;
    expect((await tick([job])).status).toBe("done");
    expect(run).toHaveBeenCalledOnce();

    const late = [{ name: "live", ok: false, calls: 9, error: "late" }];
    expect(await store.finish(dead, late, true, signal)).toBe(false);
    expect(await state("live")).toMatchObject({ error: null, calls: 1 });
  });

  it("is not written under after it ran out, even when nobody took it", async () => {
    const { clock, store } = setUp();
    const { job } = countedJob("live");
    const tick = randomUUID();
    await store.begin(tick, [job], signal);
    clock.time += 25 * SECOND;
    const result = [{ name: "live", ok: true, calls: 0, error: null }];
    expect(await store.finish(tick, result, true, signal)).toBe(false);
  });

  it("stays when the tick says that a job did not stop", async () => {
    const { store } = setUp();
    const { job } = countedJob("live");
    const tick = randomUUID();
    await store.begin(tick, [job], signal);
    expect(await store.finish(tick, [], false, signal)).toBe(true);
    expect(await store.begin(randomUUID(), [job], signal)).toBeNull();
  });
});

describe("a job whose error is odd", () => {
  const throwing = {
    get message(): string {
      throw new Error("no message for you");
    },
    toString() {
      return this.message;
    },
  };
  it.each<[string, unknown]>([
    ["has no text", Object.create(null)],
    ["throws when it is read", throwing],
    ["holds a NUL", new Error("a\0b")],
    ["holds half an emoji", new Error("a\ud83db")],
    // "Error: " and 492 letters, so the emoji is at characters 500 and 501.
    ["has an emoji on the cut", new Error("x".repeat(492) + "\u{1f3ae} and more")],
  ])("still gets written when it %s, and so does the good job beside it", async (_what, error) => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const { clock, store, tick } = setUp();
    const [bad, good] = [countedJob("bad"), countedJob("good")];
    bad.run.mockRejectedValueOnce(error);
    const summary = await tick([bad.job, good.job]);
    logged.mockRestore();

    expect(summary).toMatchObject({ status: "done", jobs: [{ ok: false }, { ok: true }] });
    expect(await state("good")).toMatchObject({ ok: seconds(NOON), error: null });
    expect(await state("bad")).toMatchObject({ ok: null, error: expect.any(String) as unknown });
    // The lease was given back.
    clock.time += SECOND;
    expect(await store.begin(randomUUID(), [good.job], signal)).not.toBeNull();
  });
});

describe("a database clock that jumped an hour ahead and back", () => {
  it("neither the lease nor the last run from the future stops the jobs", async () => {
    const { clock, store, tick } = setUp();
    const { job, run } = countedJob("live");
    clock.time = NOON + 3600 * SECOND;
    await store.begin(randomUUID(), [job], signal);
    clock.time = NOON;
    expect(await tick([job])).toMatchObject({ status: "done", jobs: [{ ok: true }] });
    expect(await state("live")).toMatchObject({ run: seconds(NOON), ok: seconds(NOON) });
    expect(run).toHaveBeenCalledOnce();
  });

  it("a step back of a few milliseconds still lets no second tick in", async () => {
    const { clock, store, tick } = setUp();
    const { job } = countedJob("live");
    const first = randomUUID();
    await store.begin(first, [job], signal);
    clock.time -= 5;
    expect(await tick([job])).toEqual({ status: "busy" });
    await store.finish(first, [], true, signal);
    expect(await tick([job])).toEqual({ status: "done", jobs: [] });
  });
});

describe("what is due", () => {
  it("allows for ticks that come a little early or late", async () => {
    const { clock, tick } = setUp();
    const [live, bookings] = [countedJob("live", 30), countedJob("bookings", 60)];
    for (const after of [0, 29.2, 60.4, 89.5, 120.1]) {
      clock.time = NOON + after * SECOND;
      await tick([live.job, bookings.job]);
    }
    expect(live.run).toHaveBeenCalledTimes(5);
    expect(bookings.run).toHaveBeenCalledTimes(3);
    expect(live.run.mock.calls.at(-1)?.[0].at).toEqual(new Date(clock.time));
  });
});

describe("gg_sync_state", () => {
  it("moves after a success, keeps the last success after a failure, and clears the error", async () => {
    const { clock, tick } = setUp();
    const { job, run } = countedJob("live");
    await tick([job]);
    const first = seconds(NOON);
    expect(await state("live")).toEqual({ run: first, ok: first, error: null, calls: 1 });

    run.mockRejectedValueOnce(new Error("ggLeap said no to lina@example.test"));
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    clock.time += 30 * SECOND;
    await tick([job]);
    logged.mockRestore();
    const failed = { run: first + 30, ok: first, calls: 1 };
    expect(await state("live")).toEqual({ ...failed, error: "Error: ggLeap said no to [hidden]" });

    clock.time += 30 * SECOND;
    await tick([job]);
    expect(await state("live")).toEqual({ run: first + 60, ok: first + 60, error: null, calls: 2 });
  });

  it("counts calls from midnight UTC", async () => {
    const { clock, tick } = setUp();
    const { job } = countedJob("live");
    clock.time = Date.parse("2026-12-23T23:59:20Z");
    await tick([job]);
    clock.time += 30 * SECOND;
    await tick([job]);
    expect(await state("live")).toMatchObject({ calls: 2 });
    clock.time += 30 * SECOND;
    await tick([job]);
    expect(await state("live")).toMatchObject({ calls: 1 });
  });
});

it("only the server begins or finishes a tick, and nobody reads the lease", async () => {
  const owner = await db.createPerson("owner");
  const calls = [
    `select * from public.begin_tick(gen_random_uuid(), '{"live": 30}')`,
    "select public.finish_tick(gen_random_uuid(), '[]', true)",
  ];
  for (const actor of ["anonymous", owner] as const) {
    for (const sql of calls) {
      await expect(db.as(actor, sql)).rejects.toMatchObject({ code: "42501" });
    }
  }
  for (const actor of ["anonymous", "server", owner] as const) {
    for (const sql of ["select * from private.tick_lease", "select private.send_tick()"]) {
      await expect(db.as(actor, sql)).rejects.toMatchObject({ code: "42501" });
    }
  }
});

describe("the post from Postgres", () => {
  const setVault = (values: Record<string, string>) =>
    Promise.all(
      Object.entries(values).map(([name, value]) =>
        db.admin("select vault.create_secret($1, $2)", [value, name]),
      ),
    );
  async function send() {
    const { rows } = await db.admin<{ id: string | null }>(
      "select private.send_tick()::text as id",
    );
    const id = rows[0]?.id;
    if (!id) return undefined;
    const sent = await db.admin(
      `select method::text, url, headers ->> 'Authorization' as auth, timeout_milliseconds::int as timeout
       from net.http_request_queue where id = $1::bigint`,
      [id],
    );
    return sent.rows[0];
  }

  it.each<Record<string, string>>([
    {},
    { app_url: "https://glitch.test" },
    { job_secret: "s" },
    { app_url: " ", job_secret: "s" },
  ])("is not sent, without an error, while Vault holds only %o", async (values) => {
    await setVault(values);
    expect(await send()).toBeUndefined();
  });

  it.each(["https://glitch.test", "https://glitch.test/", " https://glitch.test\n"])(
    "goes to the app with the secret: %j",
    async (address) => {
      await setVault({ app_url: address, job_secret: "the-secret" });
      expect(await send()).toEqual({
        method: "POST",
        url: "https://glitch.test/api/jobs/tick",
        auth: "Bearer the-secret",
        timeout: 20_000,
      });
    },
  );

  it("is not sent while an earlier one still waits, so the secret does not pile up", async () => {
    await setVault({ app_url: "https://glitch.test", job_secret: "the-secret" });
    expect(await send()).toBeDefined();
    expect(await send()).toBeUndefined();
    await db.admin("delete from net.http_request_queue");
    // Somebody else's request is no reason to wait.
    await db.admin("select net.http_post(url := 'https://other.test/hook')");
    expect(await send()).toBeDefined();
  });

  it.each([
    "http://glitch.test",
    "https://glitch.test/ar",
    "https://localhost@evil.test",
    "http://localhost.evil.test",
    "glitch.test",
  ])("never sends the secret to %s, and says why without repeating it", async (address) => {
    await setVault({ app_url: address, job_secret: "the-secret" });
    const refused = await db.admin("select private.send_tick()").catch((error: unknown) => error);
    expect(refused).toMatchObject({ message: expect.stringContaining("must be https") as string });
    expect(String(refused)).not.toContain(address);
  });
});

// Real stack only: the stand-in's tables are ours, so their access rules prove nothing.
describe.skipIf(!onRealStack)("the API roles", () => {
  it("DIAGNOSIS, temporary", async () => {
    const look = `select c.oid::regclass::text as t, c.relacl::text as acl, pg_get_userbyid(c.relowner) as owner,
      (select string_agg(r || ':' || has_schema_privilege(r, n.oid, 'usage') || '/' || has_table_privilege(r, c.oid, 'select'), ' ')
       from unnest(array['anon','authenticated','service_role','postgres']) r) as can
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where c.oid in ('vault.secrets'::regclass, 'vault.decrypted_secrets'::regclass, 'net.http_request_queue'::regclass, 'net._http_response'::regclass)`;
    console.log("BEFORE", JSON.stringify((await db.admin(look)).rows));
    for (const sql of [
      "revoke all on vault.secrets, vault.decrypted_secrets from service_role",
      "revoke usage on schema vault from service_role",
      "revoke all on net.http_request_queue, net._http_response from public, anon, authenticated, service_role",
      "revoke usage on schema net from public, anon, authenticated, service_role",
    ]) {
      await db.admin("savepoint d");
      await db.admin(sql).then(
        () => console.log("OK", sql),
        (e: unknown) => console.log("REFUSED", sql, String(e)),
      );
      await db.admin("rollback to savepoint d").catch(() => undefined);
    }
    for (const sql of [
      "revoke all on vault.secrets, vault.decrypted_secrets from service_role",
      "revoke all on net.http_request_queue, net._http_response from public",
    ]) {
      await db.admin("savepoint d");
      await db.admin(sql).catch(() => undefined);
      await db.admin("rollback to savepoint d").catch(() => undefined);
      await db.admin("savepoint e");
      try {
        await db.admin(sql);
        console.log("AFTER", sql, JSON.stringify((await db.admin(look)).rows));
      } catch {
        /* reported above */
      }
      await db.admin("rollback to savepoint e");
    }
  });
  it.each([
    "vault.decrypted_secrets",
    "vault.secrets",
    "cron.job",
    "cron.job_run_details",
    "net.http_request_queue",
    "net._http_response",
  ])("cannot read %s", async (table) => {
    const person = await db.createPerson("owner");
    for (const actor of ["anonymous", "server", person] as const) {
      const read = db.as(actor, `select * from ${table}`);
      await expect(read, JSON.stringify(actor)).rejects.toMatchObject({ code: "42501" });
    }
  });
});

describe("the schedule", () => {
  const scheduled = async () =>
    (
      await db.admin(
        `select jobname::text as name, schedule, command from cron.job
         where jobname in ('tick', 'clean-tick-history') order by jobname desc`,
      )
    ).rows;
  const expected = [
    { name: "tick", schedule: "30 seconds", command: "select private.send_tick()" },
    {
      name: "clean-tick-history",
      schedule: "17 * * * *",
      command: "select private.clean_tick_history()",
    },
  ];

  it("has each job once, also after the migration ran again", async () => {
    expect(await scheduled()).toEqual(expected);
    const migration = await readMigration("0003_cron.sql");
    await db.admin(onRealStack ? migration : withoutSupabaseExtensions(migration));
    expect(await scheduled()).toEqual(expected);
  });

  it("the clean-up removes old records and keeps new ones", async () => {
    await db.admin(`
      insert into cron.job_run_details (runid, jobid, status, start_time, end_time)
        values (-1, -1, 'succeeded', now() - interval '25 hours', now() - interval '25 hours'),
               (-2, -1, 'running', now() - interval '25 hours', null),
               (-3, -1, 'succeeded', now() - interval '23 hours', now() - interval '23 hours');
      insert into net._http_response (id, status_code, created)
        values (-1, 200, now() - interval '7 hours'), (-2, 200, now() - interval '5 hours');
      select private.clean_tick_history();`);
    const left = `select
      (select count(*)::int from cron.job_run_details where jobid = -1) as runs,
      (select array_agg(id::int) from net._http_response where id < 0) as answers`;
    expect((await db.admin(left)).rows).toEqual([{ runs: 1, answers: [-2] }]);
  });
});
