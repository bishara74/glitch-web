// @vitest-environment node
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/jobs/tick/route";
import { onRealStack } from "@/server/db/testing/database";
import { openLocalStack, type Driver } from "@/server/db/testing/drivers";
import { fakeIds } from "../../../tools/fake-ggleap/seed";
import { createFakeGgleap } from "../../../tools/fake-ggleap/handler";
import { createFakeServer } from "../../../tools/fake-ggleap/node-server";
import { parseLocalApiUrl } from "@/server/db/testing/local-address";
import { jobs } from "./list";
import { databaseTickStore } from "./store";

// Real stack only: PGlite has no Data API and only one connection, so nothing can race there.
// These calls commit, so the rows are removed before each test and after the last.
describe.skipIf(!onRealStack)("the tick over the Data API", () => {
  const secret = "test-only".repeat(4);
  const signal = AbortSignal.timeout(60_000);
  let admin: Driver;
  const fake = createFakeGgleap();
  const ggleap = createFakeServer(fake);
  const control = (path: string, body: object) =>
    fake.fetch(
      new Request(`http://fake.test/__control/${path}`, {
        method: "POST",
        body: JSON.stringify(body),
      }),
    );

  const empty = () =>
    admin.query(`
      delete from public.gg_sync_state;
      delete from public.station_live;
      delete from public.gg_machines;
      delete from public.gg_consoles;
      update public.map_status set live_at = null;
      update public.stations set ggleap_device_uuid = null where ggleap_device_uuid is not null;
      update private.tick_lease set tick = null, until = null;
      update private.gg_auth set jwt = null, fetched_at = null, failure = null,
        lease_id = null, lease_started = null, lease_until = null;
      delete from private.gg_calls;
      update private.gg_limiter set day = '2000-01-01', calls_today = 0,
        paused_until = null, pause_reason = null;`);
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
    await new Promise<void>((resolve) => ggleap.listen(0, "127.0.0.1", resolve));
    const { port } = ggleap.address() as AddressInfo;
    vi.stubEnv("GGLEAP_BASE_URL", `http://127.0.0.1:${port}`);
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
    ggleap.close();
    vi.unstubAllEnvs();
  });

  it("gives exactly one of 10 ticks at the same moment the lease", async () => {
    const store = databaseTickStore();
    const ticks = Array.from({ length: 10 }, () => randomUUID());
    const answers = await Promise.all(ticks.map((tick) => store.begin(tick, jobs, signal)));
    const winner = answers.findIndex((answer) => answer !== null);
    expect(answers.filter(Boolean)).toEqual([
      {
        at: expect.any(Date) as Date,
        due: ["bookings", "clock", "holds", "live", "logins", "outbox", "visits"],
      },
    ]);

    const result = jobs.map(({ name }) => ({ name, ok: true, calls: 0, error: null }));
    expect(await store.finish(randomUUID(), result, true, signal)).toBe(false);
    expect(await store.finish(ticks[winner] ?? "", result, true, signal)).toBe(true);
    expect(await store.begin(randomUUID(), jobs, signal)).toMatchObject({ due: [] });
  });

  it("the route runs each job once for 5 posts at the same moment, by the database's time", async () => {
    const answers = await Promise.all(Array.from({ length: 5 }, post));
    expect(answers.map(({ status }) => status)).toEqual([200, 200, 200, 200, 200]);
    const bodies = (await Promise.all(answers.map((answer) => answer.json()))) as {
      jobs?: unknown[];
    }[];
    expect(bodies.flatMap((body) => body.jobs ?? [])).toEqual([
      { name: "clock", ok: true, ms: expect.any(Number) as number, calls: 0 },
      { name: "live", ok: true, ms: expect.any(Number) as number, calls: 2 },
      { name: "holds", ok: true, ms: expect.any(Number) as number, calls: 0 },
      { name: "outbox", ok: true, ms: expect.any(Number) as number, calls: 0 },
      // One call for two days; how many days are due depends on the hour.
      { name: "bookings", ok: true, ms: expect.any(Number) as number, calls: expect.any(Number) },
      { name: "logins", ok: true, ms: expect.any(Number) as number, calls: 0 },
      { name: "visits", ok: true, ms: expect.any(Number) as number, calls: 0 },
    ]);
    const { rows } = await admin.query(
      `select last_ok_at >= last_run_at and now() - last_run_at < interval '1 minute' as recent,
              last_error from public.gg_sync_state`,
    );
    expect(rows).toEqual(jobs.map(() => ({ recent: true, last_error: null })));
  });

  it("a login at PC 07 reaches a visitor within one tick, and a dead ggLeap leaves the rest", async () => {
    await admin.query("update public.stations set ggleap_device_uuid = $1 where id = 'pc-07'", [
      fakeIds.machine(7),
    ]);
    await admin.query("update public.stations set ggleap_device_uuid = $1 where id = 'ps-1'", [
      fakeIds.console(1),
    ]);
    const visit = async (path: string) => {
      const url = `${parseLocalApiUrl(process.env.NEXT_PUBLIC_SUPABASE_URL)}/rest/v1/${path}`;
      const headers = { apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "" };
      return (await fetch(url, { headers })).json() as Promise<unknown>;
    };
    const seen = () => visit("station_live?select=station_id,state,busy_until&order=station_id");
    /** As if the time to the next one had passed. */
    const nextTick = async () => {
      await admin.query(
        "update public.gg_sync_state set last_run_at = now() - interval '1 minute'",
      );
      await admin.query("delete from private.gg_calls");
      // Due also while the center is closed, whatever time it is now.
      await admin.query("update public.map_status set live_at = now() - interval '1 hour'");
      return (await post()).json() as Promise<unknown>;
    };
    const both = (pc: string, ps5: string) => [
      { station_id: "pc-07", state: pc, busy_until: null },
      { station_id: "ps-1", state: ps5, busy_until: null },
    ];

    await post();
    expect(await seen()).toEqual(both("free", "free"));
    await control("machine", { name: "PC 07", state: "UserLoggedIn", hasGuest: true });
    await nextTick();
    expect(await seen()).toEqual(both("playing", "free"));
    const [status] = (await visit("map_status?select=live_at")) as { live_at: string }[];
    expect(Date.now() - Date.parse(status?.live_at ?? "")).toBeLessThan(60_000);

    // Only the PCs answer, so nothing is said about the console.
    await control("machine", { name: "PC 07", state: "ReadyForUser" });
    await control("console", { name: "PS5 1", guests: ["Guest 1"] });
    await control("fail", { endpoint: "consoles/get-all", status: 400, count: 1 });
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await nextTick()).toMatchObject({
      jobs: [
        { name: "clock", ok: true },
        { name: "live", ok: false },
        { name: "holds", ok: true },
        { name: "outbox", ok: true },
        { name: "bookings", ok: true },
        { name: "logins", ok: true },
        { name: "visits", ok: true },
      ],
    });
    logged.mockRestore();
    expect(await seen()).toEqual(both("free", "free"));
    await nextTick();
    expect(await seen()).toEqual(both("free", "playing"));
  });

  // The secret passes through Vault and pg_net, whose tables some API roles may read (see
  // tick.db.test.ts). Only the list of schemas the Data API serves stands in between.
  describe.each(["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SECRET_KEY"])(
    "the Data API with %s",
    (key) => {
      const ask = (path: string, schema: string, method = "GET") =>
        fetch(`${parseLocalApiUrl(process.env.NEXT_PUBLIC_SUPABASE_URL)}/rest/v1/${path}`, {
          method,
          headers: {
            apikey: process.env[key] ?? "",
            [method === "GET" ? "Accept-Profile" : "Content-Profile"]: schema,
            "Content-Type": "application/json",
          },
          ...(method === "POST" && { body: "{}" }),
        });

      it("serves public", async () => {
        expect((await ask("zones?select=id&limit=1", "public")).status).toBe(200);
      });

      it.each([
        ["vault", "decrypted_secrets", "GET"],
        ["vault", "secrets", "GET"],
        ["net", "http_request_queue", "GET"],
        ["net", "_http_response", "GET"],
        ["net", "rpc/http_post", "POST"],
        ["cron", "job", "GET"],
        ["cron", "job_run_details", "GET"],
        ["private", "tick_lease", "GET"],
      ])("does not serve %s.%s", async (schema, path, method) => {
        const answer = await ask(path, schema, method);
        expect(answer.status).toBe(406);
        expect(await answer.json()).toMatchObject({ code: "PGRST106" });
      });
    },
  );
});
