// @vitest-environment node
import { describe, expect, it } from "vitest";
import { bookingRow } from "@/server/booking/testing/fixtures";
import { setUpTestDatabase } from "./testing/database";
import { readSeed } from "./testing/drivers";

const db = setUpTestDatabase();

async function rowsOf<Row>(sql: string, params?: unknown[]): Promise<Row[]> {
  return (await db.admin<Row>(sql, params)).rows;
}

// These read the catalog, so they also cover the tables of later migrations.
describe("every table and function", () => {
  it("has Row Level Security on every table", async () => {
    const open = await rowsOf(
      `select relname from pg_class
       where relnamespace in ('public'::regnamespace, 'private'::regnamespace)
         and relkind in ('r', 'p') and not relrowsecurity`,
    );
    expect(open).toEqual([]);
  });

  /** "zones SELECT", or "zones UPDATE (name_ar, tier)" where only some columns are granted. */
  async function rightsOf(role: "anon" | "authenticated"): Promise<string[]> {
    const rows = await rowsOf<{ line: string }>(
      `with rights as (
         select c.relname as name, p.privilege, has_table_privilege($1, c.oid, p.privilege) as whole,
                (select string_agg(a.attname, ', ' order by a.attname collate "C")
                 from pg_attribute a
                 where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
                   and p.privilege in ('SELECT', 'INSERT', 'UPDATE', 'REFERENCES')
                   and has_column_privilege($1, c.oid, a.attnum, p.privilege)) as columns
         from pg_class c
         cross join unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE',
                                 'REFERENCES', 'TRIGGER', 'MAINTAIN']) as p(privilege)
         where c.relnamespace in ('public'::regnamespace, 'private'::regnamespace)
           and c.relkind in ('r', 'p', 'v', 'm', 'f')
       )
       select name || ' ' || privilege || case when whole then '' else ' (' || columns || ')' end as line
       from rights where whole or columns is not null`,
      [role],
    );
    return rows.map(({ line }) => line).sort();
  }

  it("grants visitors nothing but reading", async () => {
    expect(await rightsOf("anon")).toEqual([
      "closures SELECT",
      "map_status SELECT",
      "opening_hours SELECT",
      "settings_public SELECT",
      "station_busy SELECT",
      "station_live SELECT",
      "stations SELECT",
      "zones SELECT",
    ]);
  });

  it("grants signed-in people exactly these tables and columns", async () => {
    expect(await rightsOf("authenticated")).toEqual([
      "audit_log SELECT",
      // All but `decided_by` and `cancelled_by_id`: who of the staff it was.
      `bookings SELECT (${[
        "cancel_reason, cancelled_at, cancelled_by, checked_in_at, code, confirmed_at",
        "confirmed_in_ggleap, controllers, created_at, customer_name, customer_phone, decided_at",
        "device, ends_at, estimated_total_ils, ggleap_booking_uuid, ggleap_misses",
        "ggleap_missing_since, id, idempotency_key, profile_id, refusal_reason, request_expires_at",
        "request_hash, source, starts_at, station_ids, status, updated_at, whole_room_zone_id",
      ].join(", ")})`,
      "closures DELETE",
      "closures INSERT (date, reason)",
      "closures SELECT",
      "closures UPDATE (date, reason)",
      "gg_bookings SELECT",
      "gg_consoles SELECT",
      "gg_machines SELECT",
      "gg_sync_state SELECT",
      "ggleap_outbox SELECT",
      "map_status SELECT",
      "opening_hours SELECT",
      "opening_hours UPDATE (closed, closes, opens)",
      "profiles SELECT",
      "profiles UPDATE (full_name, locale, whatsapp_opt_in)",
      "settings SELECT",
      "settings UPDATE",
      "settings_public SELECT",
      "station_busy SELECT",
      "station_live SELECT",
      "station_occupancy SELECT",
      "stations SELECT",
      "stations UPDATE (active, device, ggleap_device_uuid, label, zone_id)",
      "sync_conflicts SELECT",
      "zones SELECT",
      "zones UPDATE (device, floor, name_ar, name_en, tier, whole_room)",
    ]);
  });

  // A deletion is sent to everybody, past Row Level Security, and every change is paid for.
  it("puts only the two tables of the map on Realtime", async () => {
    const published = await rowsOf(
      `select pubname || ' ' || schemaname || '.' || tablename as line
       from pg_publication_tables where schemaname <> 'realtime' order by line`,
    );
    expect(published).toEqual([
      { line: "supabase_realtime public.station_busy" },
      { line: "supabase_realtime public.station_live" },
    ]);
  });

  // Such a function runs past Row Level Security, so it must ask who is calling. One that serves
  // customers may be added to the list, once it is clear that it gives nothing to staff alone.
  it("checks staff or owner rights in every security definer function open to people", async () => {
    const open = await rowsOf<{ name: string; checked: boolean }>(
      `select pronamespace::regnamespace::text || '.' || proname as name,
              prosrc ~ 'private\\.is_(staff|owner)\\(\\)' as checked
       from pg_proc
       where prosecdef and pronamespace in ('public'::regnamespace, 'private'::regnamespace)
         and (has_function_privilege('anon', oid, 'execute')
              or has_function_privilege('authenticated', oid, 'execute'))`,
    );
    const theChecks = ["private.is_owner", "private.is_staff"];
    const unchecked = open.filter(({ checked }) => !checked).map(({ name }) => name);
    expect(unchecked.sort()).toEqual(theChecks);
    expect(open.length).toBeGreaterThan(theChecks.length);
  });

  it("pins the search path of every security definer function to nothing", async () => {
    const definers = await rowsOf<{ name: string; safe: boolean }>(
      `select pronamespace::regnamespace::text || '.' || proname as name,
              coalesce(proconfig @> array['search_path=""'], false) as safe
       from pg_proc
       where prosecdef and pronamespace in ('public'::regnamespace, 'private'::regnamespace)`,
    );
    expect(definers.length).toBeGreaterThan(0);
    expect(definers.filter(({ safe }) => !safe)).toEqual([]);
  });

  it("lets signed-in people run only these functions, and visitors none", async () => {
    const callable = async (role: string) => {
      const rows = await rowsOf<{ name: string }>(
        `select pronamespace::regnamespace::text || '.' || proname as name from pg_proc
         where pronamespace in ('public'::regnamespace, 'private'::regnamespace)
           and has_function_privilege($1, oid, 'execute')
         order by name`,
        [role],
      );
      return rows.map(({ name }) => name);
    };
    expect(await callable("anon")).toEqual([]);
    expect(await callable("authenticated")).toEqual([
      "private.is_owner",
      "private.is_staff",
      "public.decide_request",
      "public.requests_page",
      "public.set_profile_role",
    ]);
  });

  it("keeps a new table and function closed until they are granted", async () => {
    await db.admin("create table public.brand_new (id int)");
    await db.admin("create function public.brand_new_fn() returns int language sql as 'select 1'");
    const refused = { code: "42501" };
    for (const actor of ["anonymous", "server"] as const) {
      await expect(db.as(actor, "select * from public.brand_new")).rejects.toMatchObject(refused);
      await expect(db.as(actor, "select public.brand_new_fn()")).rejects.toMatchObject(refused);
    }
  });
});

describe("the seed", () => {
  it("has 7 zones with the right stations", async () => {
    const zones = await rowsOf(
      `select concat_ws(' ', z.id, z.device, z.tier, 'floor', z.floor, 'whole', z.whole_room,
                        count(s.id), min(s.label), max(s.label)) as line
       from public.zones z join public.stations s on s.zone_id = z.id
       group by z.id order by z.id`,
    );
    expect(zones).toEqual(
      [
        "pc-regular pc regular floor 0 whole f 14 01 14",
        "pc-vip-1 pc vip floor 0 whole t 10 15 24",
        "pc-vip-2 pc vip floor 0 whole t 10 25 34",
        "ps5-regular ps5 regular floor 0 whole f 5 P1 P5",
        "ps5-vip-1 ps5 vip floor 1 whole f 1 P6 P6",
        "ps5-vip-2 ps5 vip floor 1 whole f 1 P7 P7",
        "racing race regular floor 0 whole f 1 R1 R1",
      ].map((line) => ({ line })),
    );
  });

  it("has 42 stations, pc-01 to pc-34, ps-1 to ps-7 and race-1, with matching labels", async () => {
    const numbers = (count: number) => Array.from({ length: count }, (_, index) => index + 1);
    const pcs = numbers(34).map((n) => String(n).padStart(2, "0"));
    const expected = [
      ...pcs.map((label) => ({ id: `pc-${label}`, label, active: true })),
      ...numbers(7).map((n) => ({ id: `ps-${n}`, label: `P${n}`, active: true })),
      { id: "race-1", label: "R1", active: true },
    ];
    const sql = 'select id, label, active from public.stations order by id collate "C"';
    expect(expected).toHaveLength(42);
    expect(await rowsOf(sql)).toEqual(expected);
  });

  it("has the default rules, with the owner's changes", async () => {
    const [settings] = await rowsOf<{ rules: unknown }>(
      `select to_jsonb(s) - 'created_at' - 'updated_at' as rules from public.settings s`,
    );
    expect(settings?.rules).toEqual({
      id: 1,
      min_booking_minutes: 60,
      max_booking_minutes: 360,
      slot_step_minutes: 60,
      race_min_booking_minutes: 30,
      race_max_booking_minutes: 180,
      race_slot_step_minutes: 30,
      booking_horizon_days: 7,
      lead_time_minutes: 10,
      cancel_cutoff_minutes: 45,
      no_show_minutes: 15,
      reminder_minutes_before: 60,
      push_starting_minutes_before: 10,
      hold_minutes: 10,
      request_minutes: 30,
      max_stations_per_booking: 10,
      max_active_bookings: 2,
      max_guests_per_address: 12,
      max_guest_seats_per_address: 24,
      walkin_buffer_minutes: 60,
      strikes_enabled: false,
      strike_limit: 3,
      strike_window_days: 30,
      strike_pause_days: 7,
      low_balance_threshold_ils: 10,
      show_price_estimate: true,
      booking_enabled: true,
      whatsapp_enabled: true,
      push_enabled: true,
      sync_enabled: true,
      utc_offset_override_minutes: null,
    });
  });

  it("opens 12:00 to 02:00 every day", async () => {
    const hours = await rowsOf(
      `select weekday::int, opens::text, closes::text, closed
       from public.opening_hours order by weekday`,
    );
    const day = { opens: "12:00:00", closes: "02:00:00", closed: false };
    expect(hours).toEqual([0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, ...day })));
  });

  it("can run again without adding rows or undoing an owner's edits", async () => {
    await db.admin("update public.stations set label = 'A1' where id = 'pc-01'");
    await db.admin("update public.settings set hold_minutes = 20, race_max_booking_minutes = 120");
    await db.admin(await readSeed());
    const [after] = await rowsOf(
      `select (select count(*)::int from public.zones) as zones,
              (select count(*)::int from public.stations) as stations,
              (select count(*)::int from public.opening_hours) as weekdays,
              (select label from public.stations where id = 'pc-01') as label,
              (select hold_minutes from public.settings) as hold,
              (select race_max_booking_minutes from public.settings) as race_max`,
    );
    expect(after).toEqual({
      zones: 7,
      stations: 42,
      weekdays: 7,
      label: "A1",
      hold: 20,
      race_max: 120,
    });
  });
});

describe("a new sign-in account", () => {
  const profile = (id: string) =>
    rowsOf(
      `select full_name, phone_e164, role::text, locale::text, whatsapp_opt_in
       from public.profiles where id = $1`,
      [id],
    );
  const fresh = { phone_e164: null, role: "customer", locale: "ar", whatsapp_opt_in: false };

  it("gets a customer profile, named as at Google", async () => {
    const { id } = await db.createPerson("customer", { full_name: "  لينا خوري " });
    expect(await profile(id)).toEqual([{ ...fresh, full_name: "لينا خوري" }]);
  });

  it.each([
    ["no name", {}, null],
    ["a blank name", { full_name: "   " }, null],
    ["a blank first name field", { full_name: "  ", name: "Lina" }, "Lina"],
    ["a name that is too long", { name: "x".repeat(500) }, "x".repeat(100)],
  ])("is not blocked by %s", async (_case, metadata, full_name) => {
    const { id } = await db.createPerson("customer", metadata);
    expect(await profile(id)).toEqual([{ ...fresh, full_name }]);
  });

  it("takes its profile with it when it is deleted", async () => {
    const { id } = await db.createPerson();
    await db.admin("delete from auth.users where id = $1", [id]);
    expect(await profile(id)).toEqual([]);
  });
});

describe("triggers and checks", () => {
  it.each(["zones", "stations", "settings", "opening_hours", "profiles", "closures"])(
    "%s keeps updated_at current",
    async (table) => {
      await db.createPerson();
      await db.admin("insert into public.closures (date) values ('2030-01-01')");
      const [row] = await rowsOf(
        `with changed as (
           update public.${table} set updated_at = '2020-01-01' returning updated_at
         ) select bool_and(updated_at = now()) as current from changed`,
      );
      expect(row).toEqual({ current: true });
    },
  );

  it("stamps WhatsApp consent when given and clears it when withdrawn", async () => {
    const person = await db.createPerson();
    const set = (value: boolean) =>
      db.as(person, `update public.profiles set whatsapp_opt_in = ${value}`);
    const stamped = () =>
      rowsOf("select whatsapp_opt_in_at = now() as now from public.profiles where id = $1", [
        person.id,
      ]);
    await set(true);
    expect(await stamped()).toEqual([{ now: true }]);
    await set(false);
    expect(await stamped()).toEqual([{ now: null }]);
  });

  it.each([
    [
      "a name made only of spaces",
      "insert into public.profiles (id, full_name) values (gen_random_uuid(), '   ')",
      "23514",
    ],
    ["a second settings row", "insert into public.settings (id) values (2)", "23514"],
    [
      "a PC in a PS5 zone",
      "update public.stations set zone_id = 'ps5-regular' where id = 'pc-01'",
      "23503",
    ],
    [
      "an opening time that is not a whole minute",
      "update public.opening_hours set opens = '12:00:00.5' where weekday = 5",
      "23514",
    ],
    [
      "a closing time that is not a whole minute",
      "update public.opening_hours set closes = '02:00:30' where weekday = 5",
      "23514",
    ],
    [
      "a longest booking under the shortest",
      "update public.settings set max_booking_minutes = 30",
      "23514",
    ],
    ["a zero racing minimum", "update public.settings set race_min_booking_minutes = 0", "23514"],
    ["a zero racing step", "update public.settings set race_slot_step_minutes = 0", "23514"],
    [
      "a longest race booking under the shortest",
      "update public.settings set race_max_booking_minutes = 15",
      "23514",
    ],
    [
      "two stations with one label",
      "update public.stations set label = '02' where id = 'pc-01'",
      "23505",
    ],
  ])("refuses %s", async (_case, sql, code) => {
    await expect(db.as("server", sql)).rejects.toMatchObject({ code });
  });
});

describe("the checks on a booking", () => {
  const id = "00000000-0000-4000-8000-00000000b00c";

  it.each([
    ["without a name", "customer_name = null"],
    ["without a phone", "customer_phone = null"],
    ["without an idempotency key", "idempotency_key = null"],
    ["with a phone that is not E.164", "customer_phone = '0591234567'"],
    ["with a code that has a look-alike", "code = 'ABCDE0'"],
    ["that ends before it starts", "ends_at = starts_at - interval '1 hour'"],
    ["of a PC with controllers", "controllers = 2"],
    ["of a PS5 without controllers", "device = 'ps5'"],
    ["without a station", "station_ids = '{}'"],
    ["that is cancelled by nobody", "status = 'cancelled'"],
  ])("refuses one %s", async (_case, change) => {
    await db.admin(bookingRow(id));
    await expect(
      db.admin(`update public.bookings set ${change} where id = '${id}'`),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("takes one from ggLeap that has no name, phone or controllers", async () => {
    await db.admin(bookingRow(id));
    const { count } = await db.admin(`update public.bookings set source = 'ggleap', device = 'ps5',
      customer_name = null, customer_phone = null, idempotency_key = null where id = '${id}'`);
    expect(count).toBe(1);
  });

  it("gives the stations back when it is deleted", async () => {
    await db.admin(bookingRow(id));
    await db.admin(`insert into public.station_occupancy (station_id, during, kind, booking_id)
      values ('pc-01', '[2030-01-01,2030-01-02)', 'booking', '${id}')`);
    await db.admin(`delete from public.bookings where id = '${id}'`);
    const sql = `select id from public.station_occupancy where booking_id = '${id}'`;
    expect(await rowsOf(sql)).toEqual([]);
  });
});
