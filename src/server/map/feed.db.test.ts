// @vitest-environment node
import { createClient, type RealtimePostgresChangesPayload } from "@supabase/supabase-js";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/map/state/route";
import { mapChange, mapTables, type MapChange } from "@/features/map/changes";
import { mapSnapshot, stationId } from "@/features/map/snapshot";
import type { StationId } from "@/features/map/geometry";
import { bookingRow } from "@/server/booking/testing/fixtures";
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
// Each fixture has its own identity. Existing rows must survive even if a test fails halfway.
describe.skipIf(!onRealStack)("the live feed of the map", () => {
  let admin: Driver;
  const theirs = crypto.randomUUID();
  const id = crypto.randomUUID();
  const secret = crypto.randomUUID();
  const closureMarker = `Feed test ${secret}`;
  const otherClosure = `Another closure ${theirs}`;
  const liveFixtures = new Map<StationId, string>();
  let first: StationId;
  let second: StationId;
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

  const ownRow = `id = '${id}'`;
  async function empty() {
    await admin.query(`
      delete from public.station_occupancy where ${ownRow};
      delete from public.bookings where id = '${secret}';
      delete from public.gg_machines where uuid = '${secret}';
      delete from public.closures where reason = '${closureMarker}';`);
    for (const station of liveFixtures.keys()) await deleteLive(station);
  }

  async function insertLive(station: StationId, state: "free" | "playing") {
    const { rows } = await admin.query<{ stamp: string }>(
      "insert into public.station_live (station_id, state) values ($1, $2) returning updated_at::text as stamp",
      [station, state],
    );
    const stamp = rows[0]?.stamp;
    if (!stamp) throw new Error("Live fixture was not inserted");
    liveFixtures.set(station, stamp);
  }

  async function updateLive(station: StationId) {
    const { rows } = await admin.query<{ stamp: string }>(
      `update public.station_live set state = 'playing', busy_until = '2099-01-01 20:00+00'
       where station_id = $1 and updated_at = $2::timestamptz returning updated_at::text as stamp`,
      [station, liveFixtures.get(station)],
    );
    const stamp = rows[0]?.stamp;
    if (!stamp) throw new Error("Live fixture was replaced before update");
    liveFixtures.set(station, stamp);
  }

  async function deleteLive(station: StationId) {
    await admin.query(
      "delete from public.station_live where station_id = $1 and updated_at = $2::timestamptz",
      [station, liveFixtures.get(station)],
    );
    liveFixtures.delete(station);
  }

  /** The rows these tests must leave alone. */
  async function others(): Promise<unknown> {
    const { rows } = await admin.query(`
      select (select jsonb_agg(o order by o.id) from public.station_occupancy o) as occupancy,
             (select jsonb_agg(l order by l.station_id) from public.station_live l) as live,
             (select jsonb_agg(c order by c.date) from public.closures c) as closures,
             (select jsonb_agg(m order by m.uuid) from public.gg_machines m) as machines,
             (select live_at from public.map_status) as live_at`);
    return rows;
  }

  beforeAll(async () => {
    for (const [name, value] of Object.entries(testEnv)) {
      if (!name.includes("SUPABASE")) vi.stubEnv(name, value);
    }
    admin = await openLocalStack();
    // Test live-row insertion/deletion only on stations that have no live row of their own.
    const { rows } = await admin.query<{ id: string }>(`
      select s.id from public.stations s
      where s.ggleap_device_uuid is null
        and not exists (select from public.station_live l where l.station_id = s.id)
      order by s.id limit 2`);
    if (rows.length !== 2)
      throw new Error("Feed test needs two unlinked stations without live rows");
    first = stationId.parse(rows[0]?.id);
    second = stationId.parse(rows[1]?.id);
    // A separate block in 2099 must survive every test's cleanup.
    await admin.query(`insert into public.station_occupancy (id, station_id, during, kind)
      values ('${theirs}', '${first}', '[2099-02-01 20:00+00,2099-02-01 22:00+00)', 'block')`);
    const { count } = await admin.query(`insert into public.closures (date, reason)
      select day::date, '${otherClosure}' from generate_series('2099-01-01'::date, '2099-12-31'::date, '1 day') day
      where not exists (select from public.closures where date = day::date) order by day limit 1`);
    expect(count).toBe(1);
    found = await others();
  });
  beforeEach(async () => void (await empty()));
  afterAll(async () => {
    await Promise.all(open.map((client) => client.removeAllChannels()));
    if (admin) {
      await empty();
      await admin.query("delete from public.station_occupancy where id = $1", [theirs]);
      await admin.query("delete from public.closures where reason = $1", [otherClosure]);
      await admin.close();
    }
    vi.unstubAllEnvs();
  });

  it("brings a visitor each change of the two tables within 2 seconds", async () => {
    const { status, payloads } = await listen(mapTables);
    expect(status).toBe("SUBSCRIBED");

    async function change(sql: string | (() => Promise<unknown>)): Promise<MapChange> {
      const count = payloads.length;
      const startedAt = performance.now();
      await (typeof sql === "string" ? admin.query(sql) : sql());
      await expect.poll(() => payloads.length, { timeout: 5000, interval: 20 }).toBe(count + 1);
      const { payload, seenAt } = payloads[count] ?? { payload: {}, seenAt: Infinity };
      const took = Math.round(seenAt - startedAt);
      console.info(`Change arrived after ${took} ms`);
      expect(took).toBeLessThan(2000);
      return mapChange.parse(payload);
    }

    const live = { table: "station_live", at: expect.any(String) as string, stationId: first };
    expect(await change(() => insertLive(first, "free"))).toEqual({
      ...live,
      live: { state: "free", busyUntil: null },
    });
    expect(await change(() => updateLive(first))).toEqual({
      ...live,
      live: { state: "playing", busyUntil: "2099-01-01T20:00:00.000Z" },
    });
    expect(await change(() => deleteLive(first))).toEqual({
      ...live,
      live: null,
    });

    const made = await change(
      `insert into public.station_occupancy (id, station_id, during, kind)
       values ('${id}', 'ps-1', '[2099-01-01 20:00+00,2099-01-01 22:00+00)', 'block')`,
    );
    const busy = { table: "station_busy", at: expect.any(String) as string, id };
    const range = { id, stationId: "ps-1", from: "2099-01-01T20:00:00.000Z" };
    expect(made).toEqual({ ...busy, busy: { ...range, to: "2099-01-01T22:00:00.000Z" } });
    expect(
      await change(
        `update public.station_occupancy set during = '[2099-01-01 20:00+00,2099-01-01 21:00+00)' where ${ownRow}`,
      ),
    ).toEqual({ ...busy, busy: { ...range, to: "2099-01-01T21:00:00.000Z" } });
    expect(await change(`delete from public.station_occupancy where ${ownRow}`)).toEqual({
      ...busy,
      busy: null,
    });
  }, 60_000);

  it("brings a visitor nothing from any other table, however they ask", async () => {
    const tables = [
      "bookings",
      "station_occupancy",
      "gg_machines",
      "profiles",
      "settings",
      "map_status",
    ];
    const everything = await listen("all");
    expect(everything.status).toBe("SUBSCRIBED");
    const direct = await Promise.all(tables.map((table) => listen([table])));
    expect(direct.map(({ status }) => status)).toEqual(tables.map(() => "CHANNEL_ERROR"));

    await admin.query(`
      ${bookingRow(secret)};
      insert into public.station_occupancy (id, station_id, during, kind, booking_id, created_by)
        values ('${id}', '${second}', '[2099-01-01 00:00+00,2099-01-02 00:00+00)', 'booking', '${secret}', '${secret}');
      update public.station_occupancy set created_by = gen_random_uuid() where ${ownRow};
      insert into public.gg_machines (uuid, name, state, user_uuid, raw, synced_at)
        values ('${secret}', 'Feed test', 'Off', '${secret}', '{}', now());
      insert into public.closures (date, reason)
        select day::date, '${closureMarker}' from generate_series('2099-01-01'::date, '2099-12-31'::date, '1 day') day
        where not exists (select from public.closures where date = day::date) limit 1;
      -- The same value, which is still a change for Realtime.
      update public.map_status set live_at = live_at;
      delete from public.gg_machines where uuid = '${secret}';`);
    expect(
      (await admin.query("select date from public.closures where reason = $1", [closureMarker]))
        .count,
    ).toBe(1);
    const seen = () =>
      everything.payloads.map(({ payload }) => `${payload.table} ${payload.eventType}`);
    const arrives = (last: string) => expect.poll(seen, { timeout: 5000 }).toContain(last);

    // Not in one go with the rest: an insertion is not sent once its row is gone.
    await arrives("station_busy INSERT");
    await admin.query(`delete from public.station_occupancy where ${ownRow}`);
    // Changes arrive in order, so once this one is here, all that would come has come.
    await insertLive(second, "free");
    await arrives("station_live INSERT");
    expect(seen()).toEqual(["station_busy INSERT", "station_busy DELETE", "station_live INSERT"]);
    expect(JSON.stringify(everything.payloads)).not.toContain(secret);
    expect(direct.flatMap(({ payloads }) => payloads)).toEqual([]);
  }, 60_000);

  it("the address gives the same through the real Data API", async () => {
    await insertLive(first, "playing");
    await admin.query(`
      insert into public.station_occupancy (id, station_id, during, kind)
        values ('${id}', 'ps-1', '[2099-01-01 20:00+00,2099-01-01 22:00+00)', 'block');`);
    const answers = await Promise.all(Array.from({ length: 50 }, () => GET()));
    expect(answers.map(({ status }) => status)).toEqual(answers.map(() => 200));
    const snapshot = mapSnapshot.parse(await answers[0]?.json());
    expect(snapshot.live[first]).toEqual({ state: "playing", busyUntil: null });
    const [from, to] = ["2099-01-01T20:00:00.000Z", "2099-01-01T22:00:00.000Z"];
    expect(snapshot.busy.filter((range) => range.id === id)).toMatchObject([
      { id, stationId: "ps-1", from, to },
    ]);
    expect(Math.abs(Date.now() - Date.parse(snapshot.readAt))).toBeLessThan(10_000);
  });

  it("all this left the stack as it was found", async () => {
    await empty();
    expect(await others()).toEqual(found);
  });
});
