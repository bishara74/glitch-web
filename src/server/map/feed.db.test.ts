// @vitest-environment node
import { createClient, type RealtimePostgresChangesPayload } from "@supabase/supabase-js";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/map/state/route";
import { mapChange, mapTables, type MapChange } from "@/features/map/changes";
import { mapSnapshot } from "@/features/map/snapshot";
import { onRealStack } from "@/server/db/testing/database";
import { openLocalStack, type Driver } from "@/server/db/testing/drivers";
import { parseLocalApiUrl } from "@/server/db/testing/local-address";
import { testEnv } from "../../../tests/e2e/test-env";

vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: async () => {},
}));

type Payload = RealtimePostgresChangesPayload<Record<string, unknown>>;

// Real stack only: PGlite has no Realtime. These tests commit, because other connections must see it.
// They write only what `empty` removes: rows in the year 2099, and the live state of two stations,
// which is put back as it was found. The last test checks that nothing else changed.
describe.skipIf(!onRealStack)("the live feed of the map", () => {
  let admin: Driver;
  const theirs = "0de20000-0000-4000-8000-000000000000";
  let found: unknown;
  const open: { removeAllChannels(): Promise<unknown> }[] = [];

  /** A visitor's browser: the publishable key and nobody signed in. */
  function visitor() {
    const client = createClient(
      parseLocalApiUrl(process.env.NEXT_PUBLIC_SUPABASE_URL),
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "",
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
    open.push(client);
    return client;
  }

  /** Listens to these tables, or to all there are, and resolves when the feed runs or is refused. */
  async function listen(tables: readonly string[] | "all") {
    const payloads: { payload: Payload; seenAt: number }[] = [];
    // `wait`: without it "SUBSCRIBED" comes before the first change would.
    const channel = visitor().channel("map", {
      config: { postgres_changes_options: { wait: true } },
    });
    for (const table of tables === "all" ? [undefined] : tables) {
      channel.on(
        "postgres_changes",
        { event: "*", schema: "public", ...(table && { table }) },
        (payload: Payload) => void payloads.push({ payload, seenAt: performance.now() }),
      );
    }
    const status = await new Promise<string>((resolve) => {
      channel.subscribe((answer) => resolve(answer));
    });
    return { status, payloads };
  }

  const ownTime = "during <@ '[2099-01-01 00:00+00,2100-01-01 00:00+00)'::tstzrange";
  const secret = "5ec2e700-0000-4000-8000-000000000000";
  const empty = () =>
    admin.query(`
      delete from public.station_occupancy where ${ownTime};
      delete from public.station_live where station_id in ('pc-07', 'pc-08');
      delete from public.gg_machines where uuid = '${secret}';
      delete from public.closures where date = '2099-01-01';`);
  /** Puts back the two live states. */
  const restore = () =>
    admin.query("insert into public.station_live select * from pg_temp.found_live");

  /** The rows these tests must leave alone. */
  async function others(): Promise<unknown> {
    const { rows } = await admin.query(`
      select (select jsonb_agg(o order by o.id) from public.station_occupancy o) as occupancy,
             (select jsonb_agg(l order by l.station_id) from public.station_live l) as live,
             (select live_at from public.map_status) as live_at`);
    return rows;
  }

  beforeAll(async () => {
    for (const [name, value] of Object.entries(testEnv)) {
      if (!name.includes("SUPABASE")) vi.stubEnv(name, value);
    }
    admin = await openLocalStack();
    // What somebody working on this stack may have: a block, a live state and a time of last sync.
    await admin.query(`
      create temp table found_live as
        select * from public.station_live where station_id in ('pc-07', 'pc-08');
      insert into public.station_occupancy (id, station_id, during, kind)
        values ('${theirs}', 'pc-02', '[2098-01-01 20:00+00,2098-01-01 22:00+00)', 'block')
        on conflict do nothing;`);
    found = await others();
  });
  beforeEach(async () => void (await empty()));
  afterAll(async () => {
    await Promise.all(open.map((client) => client.removeAllChannels()));
    if (admin) {
      await empty();
      await restore();
      await admin.query("delete from public.station_occupancy where id = $1", [theirs]);
      await admin.close();
    }
    vi.unstubAllEnvs();
  });

  it("brings a visitor each change of the two tables within 2 seconds", async () => {
    const { status, payloads } = await listen(mapTables);
    expect(status).toBe("SUBSCRIBED");

    async function change(sql: string): Promise<MapChange> {
      const count = payloads.length;
      const startedAt = performance.now();
      await admin.query(sql);
      await expect.poll(() => payloads.length, { timeout: 5000, interval: 20 }).toBe(count + 1);
      const { payload, seenAt } = payloads[count] ?? { payload: {}, seenAt: Infinity };
      const took = Math.round(seenAt - startedAt);
      console.info(`${sql.trim().slice(0, 40)}... arrived after ${took} ms`);
      expect(took).toBeLessThan(2000);
      return mapChange.parse(payload);
    }

    const live = { table: "station_live", at: expect.any(String) as string, stationId: "pc-07" };
    expect(
      await change("insert into public.station_live (station_id, state) values ('pc-07', 'free')"),
    ).toEqual({ ...live, live: { state: "free", busyUntil: null } });
    expect(
      await change(
        "update public.station_live set state = 'playing', busy_until = '2099-01-01 20:00+00' where station_id = 'pc-07'",
      ),
    ).toEqual({ ...live, live: { state: "playing", busyUntil: "2099-01-01T20:00:00.000Z" } });
    expect(await change("delete from public.station_live where station_id = 'pc-07'")).toEqual({
      ...live,
      live: null,
    });

    const made = await change(
      `insert into public.station_occupancy (station_id, during, kind)
       values ('ps-1', '[2099-01-01 20:00+00,2099-01-01 22:00+00)', 'block')`,
    );
    const id = "id" in made ? made.id : "";
    const busy = { table: "station_busy", at: expect.any(String) as string, id };
    const range = { id, stationId: "ps-1", from: "2099-01-01T20:00:00.000Z" };
    expect(made).toEqual({ ...busy, busy: { ...range, to: "2099-01-01T22:00:00.000Z" } });
    expect(
      await change(
        `update public.station_occupancy set during = '[2099-01-01 20:00+00,2099-01-01 21:00+00)' where ${ownTime}`,
      ),
    ).toEqual({ ...busy, busy: { ...range, to: "2099-01-01T21:00:00.000Z" } });
    expect(await change(`delete from public.station_occupancy where ${ownTime}`)).toEqual({
      ...busy,
      busy: null,
    });
  }, 60_000);

  it("brings a visitor nothing from any other table, however they ask", async () => {
    const tables = ["station_occupancy", "gg_machines", "profiles", "settings", "map_status"];
    const everything = await listen("all");
    expect(everything.status).toBe("SUBSCRIBED");
    const direct = await Promise.all(tables.map((table) => listen([table])));
    expect(direct.map(({ status }) => status)).toEqual(tables.map(() => "CHANNEL_ERROR"));

    await admin.query(`
      insert into public.station_occupancy (station_id, during, kind, booking_id, created_by)
        values ('pc-08', '[2099-01-01 00:00+00,2099-01-02 00:00+00)', 'booking', '${secret}', '${secret}');
      update public.station_occupancy set created_by = gen_random_uuid() where ${ownTime};
      insert into public.gg_machines (uuid, name, state, user_uuid, raw, synced_at)
        values ('${secret}', 'Feed test', 'Off', '${secret}', '{}', now());
      insert into public.closures (date, reason) values ('2099-01-01', 'Feed test');
      -- The same value, which is still a change for Realtime.
      update public.map_status set live_at = live_at;
      delete from public.gg_machines where uuid = '${secret}';`);
    const seen = () =>
      everything.payloads.map(({ payload }) => `${payload.table} ${payload.eventType}`);
    const arrives = (last: string) => expect.poll(seen, { timeout: 5000 }).toContain(last);

    // Not in one go with the rest: an insertion is not sent once its row is gone.
    await arrives("station_busy INSERT");
    await admin.query(`delete from public.station_occupancy where ${ownTime}`);
    // Changes arrive in order, so once this one is here, all that would come has come.
    await admin.query(
      "insert into public.station_live (station_id, state) values ('pc-08', 'free')",
    );
    await arrives("station_live INSERT");
    expect(seen()).toEqual(["station_busy INSERT", "station_busy DELETE", "station_live INSERT"]);
    expect(JSON.stringify(everything.payloads)).not.toContain(secret);
    expect(direct.flatMap(({ payloads }) => payloads)).toEqual([]);
  }, 60_000);

  it("the address gives the same through the real Data API", async () => {
    await admin.query(`
      insert into public.station_live (station_id, state) values ('pc-07', 'playing');
      insert into public.station_occupancy (station_id, during, kind)
        values ('ps-1', '[2099-01-01 20:00+00,2099-01-01 22:00+00)', 'block');`);
    const answers = await Promise.all(Array.from({ length: 50 }, () => GET()));
    expect(answers.map(({ status }) => status)).toEqual(answers.map(() => 200));
    const snapshot = mapSnapshot.parse(await answers[0]?.json());
    expect(snapshot.live["pc-07"]).toEqual({ state: "playing", busyUntil: null });
    const [from, to] = ["2099-01-01T20:00:00.000Z", "2099-01-01T22:00:00.000Z"];
    expect(snapshot.busy.filter((range) => range.from === from)).toMatchObject([
      { stationId: "ps-1", from, to },
    ]);
    expect(Math.abs(Date.now() - Date.parse(snapshot.readAt))).toBeLessThan(10_000);
  });

  it("all this left the stack as it was found", async () => {
    await empty();
    await restore();
    expect(await others()).toEqual(found);
  });
});
