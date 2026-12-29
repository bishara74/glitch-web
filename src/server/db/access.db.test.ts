// @vitest-environment node
// Who can read and write what: the access table in docs/BUILD-PLAN.md, section 3.
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { bookingRow } from "@/server/booking/testing/fixtures";
import { setUpTestDatabase, type Actor, type Person, type Role } from "./testing/database";

const db = setUpTestDatabase();
type AccessRole = "anonymous" | Role;
const refused = "refused";

let people: Record<Role, Person>;
let otherCustomer: Person;

beforeEach(async () => {
  people = {
    customer: await db.createPerson("customer"),
    staff: await db.createPerson("staff"),
    owner: await db.createPerson("owner"),
  };
  otherCustomer = await db.createPerson("customer");
  await db.admin("insert into public.closures (date, reason) values ('2030-01-01', 'Test')");
});

const actorFor = (role: AccessRole): Actor => (role === "anonymous" ? role : people[role]);

/** The number of rows a statement reached, or "refused" when Postgres denied it. */
async function reach(actor: Actor, sql: string, params?: unknown[]): Promise<number | string> {
  try {
    return (await db.as(actor, sql, params)).count;
  } catch (error) {
    if ((error as { code?: string }).code === "42501") return refused;
    throw error;
  }
}

async function reachOfEach(sql: string): Promise<Record<AccessRole, number | string>> {
  return {
    anonymous: await reach("anonymous", sql),
    customer: await reach(people.customer, sql),
    staff: await reach(people.staff, sql),
    owner: await reach(people.owner, sql),
  };
}

const everyone = (value: number | string) => ({
  anonymous: value,
  customer: value,
  staff: value,
  owner: value,
});
/** Customers and staff share the owner's grants, so for them the policy hides the rows. */
const ownerOnly = (rows: number) => ({ anonymous: refused, customer: 0, staff: 0, owner: rows });

describe("zones, stations, opening hours and closures", () => {
  it.each([
    ["zones", 7],
    ["stations", 42],
    ["opening_hours", 7],
  ])("everyone reads %s", async (table, rows) => {
    expect(await reachOfEach(`select * from public.${table}`)).toEqual(everyone(rows));
  });

  it("everyone reads closures", async () => {
    const sql = "select * from public.closures where date = '2030-01-01'";
    expect(await reachOfEach(sql)).toEqual(everyone(1));
  });

  it.each([
    ["zones", "update public.zones set name_en = 'New name' where id = 'pc-regular'"],
    ["stations", "update public.stations set label = '99', active = false where id = 'pc-01'"],
    ["opening_hours", "update public.opening_hours set closed = true where weekday = 5"],
    ["closures", "update public.closures set reason = 'Holiday' where date = '2030-01-01'"],
  ])("only an owner edits %s", async (_table, sql) => {
    expect(await reachOfEach(sql)).toEqual(ownerOnly(1));
  });

  it("only an owner adds a closure", async () => {
    const add = (role: AccessRole) =>
      reach(actorFor(role), "insert into public.closures (date) values ('2030-02-01')");
    expect(await add("anonymous")).toBe(refused);
    expect(await add("customer")).toBe(refused);
    expect(await add("staff")).toBe(refused);
    expect(await add("owner")).toBe(1);
  });

  it("only an owner deletes a closure", async () => {
    const sql = "delete from public.closures where date = '2030-01-01'";
    expect(await reachOfEach(sql)).toEqual(ownerOnly(1));
  });

  it.each([
    "delete from public.zones",
    "delete from public.stations",
    "delete from public.opening_hours",
    "update public.zones set id = 'x' where id = 'pc-regular'",
    "update public.stations set id = 'x' where id = 'pc-01'",
    "insert into public.zones (id, device, tier, floor, name_ar, name_en) values ('x', 'pc', 'vip', 0, 'x', 'x')",
    "insert into public.stations (id, label, zone_id, device) values ('x', 'x', 'pc-regular', 'pc')",
    "insert into public.opening_hours (weekday, opens, closes) values (0, '10:00', '11:00')",
  ])("the fixed rows stay, even for an owner: %s", async (sql) => {
    expect(await reachOfEach(sql)).toEqual(everyone(refused));
  });
});

describe("settings", () => {
  it("only staff and owners read the full row", async () => {
    expect(await reachOfEach("select * from public.settings")).toEqual({
      anonymous: refused,
      customer: 0,
      staff: 1,
      owner: 1,
    });
  });

  it("everyone reads the public view, and nobody writes through it", async () => {
    expect(await reachOfEach("select * from public.settings_public")).toEqual(everyone(1));
    const writes = [
      "update public.settings_public set booking_enabled = false",
      "delete from public.settings_public",
      "insert into public.settings_public (hold_minutes) values (5)",
    ];
    for (const sql of writes) expect(await reachOfEach(sql)).toEqual(everyone(refused));
  });

  it("the public view leaves out the internal rules", async () => {
    const { rows } = await db.as<object>("anonymous", "select * from public.settings_public");
    expect(Object.keys(rows[0] ?? {}).sort()).toEqual([
      "booking_enabled",
      "booking_horizon_days",
      "cancel_cutoff_minutes",
      "hold_minutes",
      "lead_time_minutes",
      "max_active_bookings",
      "max_booking_minutes",
      "max_stations_per_booking",
      "min_booking_minutes",
      "no_show_minutes",
      "race_max_booking_minutes",
      "race_min_booking_minutes",
      "race_slot_step_minutes",
      "request_minutes",
      "show_price_estimate",
      "slot_step_minutes",
      "utc_offset_override_minutes",
      "walkin_buffer_minutes",
    ]);
  });

  it("only an owner changes a rule, and nobody removes the row", async () => {
    const sql = "update public.settings set cancel_cutoff_minutes = 30";
    expect(await reachOfEach(sql)).toEqual(ownerOnly(1));
    expect(await reachOfEach("delete from public.settings")).toEqual(everyone(refused));
  });

  it("only an owner changes the racing rules, and everyone sees the public values", async () => {
    const sql = "update public.settings set race_max_booking_minutes = 120";
    expect(await reachOfEach(sql)).toEqual(ownerOnly(1));
    expect(
      (await db.as("anonymous", "select race_max_booking_minutes from public.settings_public"))
        .rows,
    ).toEqual([{ race_max_booking_minutes: 120 }]);
  });
});

describe("the live tables", () => {
  const tables = ["gg_machines", "gg_consoles", "station_live", "map_status"];
  beforeEach(() =>
    db.admin(`
      delete from public.gg_machines;
      delete from public.gg_consoles;
      delete from public.station_live;
      insert into public.gg_machines (uuid, name, state, raw, synced_at)
        values (gen_random_uuid(), 'PC 01', 'Off', '{}', now());
      insert into public.gg_consoles (uuid, name, in_use, users, guests, raw, synced_at)
        values (gen_random_uuid(), 'PS5 1', false, '{}', 0, '{}', now());
      insert into public.station_live (station_id, state) values ('pc-01', 'free');`),
  );

  it.each(["gg_machines", "gg_consoles"])("only staff and owners read %s", async (table) => {
    expect(await reachOfEach(`select * from public.${table}`)).toEqual({
      anonymous: refused,
      customer: 0,
      staff: 1,
      owner: 1,
    });
  });

  it("everyone reads station_live and map_status, which hold nothing else", async () => {
    const columns = {
      station_live: ["busy_until", "state", "station_id", "updated_at"],
      map_status: ["id", "live_at"],
    };
    for (const [table, names] of Object.entries(columns)) {
      const sql = `select * from public.${table}`;
      expect(await reachOfEach(sql)).toEqual(everyone(1));
      const { rows } = await db.as<object>("anonymous", sql);
      expect(Object.keys(rows[0] ?? {}).sort()).toEqual(names);
    }
  });

  it.each(tables)("nobody writes %s, not even an owner or our own server", async (table) => {
    const column = table === "map_status" ? "live_at" : table === "station_live" ? "state" : "raw";
    const writes = [
      `update public.${table} set ${column} = ${column}`,
      `delete from public.${table}`,
      `insert into public.${table} select * from public.${table}`,
    ];
    for (const sql of writes) {
      expect(await reachOfEach(sql)).toEqual(everyone(refused));
      expect(await reach("server", sql)).toBe(refused);
    }
  });

  it("only our server runs the two steps of the sync", async () => {
    const steps = [
      "select * from public.live_sync_context(now())",
      "select public.save_live_sync(now(), null, null)",
    ];
    for (const sql of steps) {
      expect(await reachOfEach(sql)).toEqual(everyone(refused));
      expect(await reach("server", sql)).toBe(1);
    }
  });
});

describe("the lock and its public copy", () => {
  const bookingId = randomUUID();
  beforeEach(() =>
    db.admin(`
      delete from public.station_occupancy;
      ${bookingRow(bookingId)};
      insert into public.station_occupancy (station_id, during, kind, booking_id, created_by)
        values ('pc-01', '[2030-01-01,2030-01-02)', 'booking', '${bookingId}', gen_random_uuid());`),
  );

  it("only staff and owners read station_occupancy", async () => {
    const sql = "select * from public.station_occupancy";
    expect(await reachOfEach(sql)).toEqual({ anonymous: refused, customer: 0, staff: 1, owner: 1 });
  });

  it("everyone reads station_busy, which names no booking and no person", async () => {
    const sql = "select * from public.station_busy";
    expect(await reachOfEach(sql)).toEqual(everyone(1));
    const { rows } = await db.as<object>("anonymous", sql);
    const columns = ["ends_at", "id", "kind", "starts_at", "station_id"];
    expect(Object.keys(rows[0] ?? {}).sort()).toEqual(columns);
  });

  it.each(["station_occupancy", "station_busy"])("nobody writes %s directly", async (table) => {
    const writes = [
      `update public.${table} set station_id = station_id`,
      `delete from public.${table}`,
      `insert into public.${table} select * from public.${table}`,
    ];
    for (const sql of writes) {
      expect(await reachOfEach(sql)).toEqual(everyone(refused));
      expect(await reach("server", sql)).toBe(refused);
    }
  });

  it("only our server reads the snapshot of the map", async () => {
    const sql = "select public.map_snapshot()";
    expect(await reachOfEach(sql)).toEqual(everyone(refused));
    expect(await reach("server", sql)).toBe(1);
  });
});

describe("bookings", () => {
  const ids = { own: randomUUID(), theirs: randomUUID(), nobodys: randomUUID() };
  beforeEach(() =>
    db.admin(`
      delete from public.bookings;
      ${bookingRow(ids.own, people.customer.id)};
      ${bookingRow(ids.theirs, otherCustomer.id)};
      ${bookingRow(ids.nobodys)};`),
  );
  const read = "select id from public.bookings";

  it("a customer reads only their own, staff and owners read all", async () => {
    expect(await reachOfEach(read)).toEqual({
      anonymous: refused,
      customer: 1,
      staff: 3,
      owner: 3,
    });
    expect((await db.as(people.customer, read)).rows).toEqual([{ id: ids.own }]);
    expect((await db.as(otherCustomer, read)).rows).toEqual([{ id: ids.theirs }]);
  });

  it.each(["decided_by", "cancelled_by_id"])(
    "nobody reads %s, who of the staff it was",
    async (it) => {
      const sql = `select ${it} from public.bookings`;
      expect(await reachOfEach(sql)).toEqual(everyone(refused));
      expect(await reach("server", sql)).toBe(3);
    },
  );

  it("a deleted member of staff is a customer again", async () => {
    await db.admin("update public.profiles set deleted_at = now() where id = $1", [
      people.staff.id,
    ]);
    expect(await reach(people.staff, read)).toBe(0);
  });

  it("nobody writes them directly, not even an owner or our own server", async () => {
    const writes = [
      "update public.bookings set status = 'confirmed'",
      "delete from public.bookings",
      "insert into public.bookings select * from public.bookings",
    ];
    for (const sql of writes) {
      expect(await reachOfEach(sql)).toEqual(everyone(refused));
      expect(await reach("server", sql)).toBe(refused);
    }
    expect(await reach("server", read)).toBe(3);
  });

  it("only our server books, holds, cancels and cleans up", async () => {
    const window = "now() + interval '1 day', now() + interval '25 hours'";
    const calls = [
      `select public.book_stations(gen_random_uuid(), '{pc-01}', ${window}, 'Lina', '+970591234567', p_browser => 'b', p_address => 'a')`,
      `select public.hold_stations(gen_random_uuid(), '{pc-01}', ${window}, 'c', null, 'a')`,
      "select public.release_hold(gen_random_uuid())",
      `select public.own_booking('${people.customer.id}', null, '${ids.own}')`,
      "select public.sent_signed_in('b', gen_random_uuid())",
      `select public.own_bookings('${people.customer.id}', null)`,
      `select public.cancel_booking('${ids.own}', 'customer', '${people.customer.id}')`,
      "select public.delete_expired_holds()",
    ];
    for (const sql of calls) {
      expect(await reachOfEach(sql)).toEqual(everyone(refused));
      expect(await reach("server", sql)).toBe(1);
    }
  });

  it("the parts behind those functions are closed to everybody", async () => {
    const sql = `select private.cancel_booking('${ids.own}', 'customer', null, 'b', null, now())`;
    expect(await reachOfEach(sql)).toEqual(everyone(refused));
    expect(await reach("server", sql)).toBe(refused);
  });
});

describe("the sync with ggLeap", () => {
  const tables = ["ggleap_outbox", "gg_bookings", "sync_conflicts"];
  const id = randomUUID();
  beforeEach(() =>
    // The booking brings its own order in the outbox.
    db.admin(`
      delete from public.bookings;
      delete from public.gg_bookings;
      delete from public.sync_conflicts;
      ${bookingRow(id, people.customer.id)};
      insert into public.gg_bookings
          (uuid, starts_at, ends_at, device_uuids, state, raw, booking_id, synced_at)
        values (gen_random_uuid(), now(), now(), '{}', 'live', '{}', '${id}', now());
      insert into public.sync_conflicts (kind, booking_id, gg_booking_uuid)
        values ('made_onto_taken', '${id}', gen_random_uuid());`),
  );

  it.each(tables)("only staff and owners read %s, not even its own customer", async (table) => {
    const sql = `select * from public.${table}`;
    expect(await reachOfEach(sql)).toEqual({ anonymous: refused, customer: 0, staff: 1, owner: 1 });
    expect(await reach("server", sql)).toBe(1);
  });

  it.each(tables)("nobody writes %s, not even an owner or our own server", async (table) => {
    const writes = [
      `update public.${table} set created_at = created_at`,
      `delete from public.${table}`,
      `insert into public.${table} select * from public.${table}`,
    ];
    for (const sql of writes) {
      expect(await reachOfEach(sql)).toEqual(everyone(refused));
      expect(await reach("server", sql)).toBe(refused);
    }
  });

  it("only our server sends and takes over", async () => {
    const calls = [
      "select public.claim_outbox(1)",
      `select public.settle_outbox(gen_random_uuid(), gen_random_uuid(), '{"kind": "absent"}')`,
      `select public.booking_outcome('${id}')`,
      "select * from public.booking_sync_context(now())",
      "select public.save_booking_sync(now(), '[]', '{}')",
      "select public.end_missing_booking(gen_random_uuid(), now())",
      "select public.claim_login()",
      "select public.login_goes_out(gen_random_uuid(), gen_random_uuid())",
      `select public.settle_login(gen_random_uuid(), gen_random_uuid(), '{"kind": "taken"}')`,
    ];
    for (const sql of calls) {
      expect(await reachOfEach(sql)).toEqual(everyone(refused));
      expect(await reach("server", sql)).toBe(1);
    }
  });

  it("the parts behind those functions are closed to everybody", async () => {
    const calls = [
      `select private.adopt_booking('${id}', gen_random_uuid(), now())`,
      `select private.end_by_ggleap('${id}', false, now())`,
      `select private.place_bookings('{${id}}', now())`,
      "select * from private.booking_targets",
      "select * from private.booking_sync",
      "select * from private.booking_senders",
      "select * from private.hold_senders",
      "select * from private.pc_logins",
      "select private.forget_passwords(now())",
    ];
    for (const sql of calls) {
      expect(await reachOfEach(sql)).toEqual(everyone(refused));
      expect(await reach("server", sql)).toBe(refused);
    }
  });
});

describe("profiles: reading", () => {
  it("a visitor reads none", async () => {
    expect(await reach("anonymous", "select id from public.profiles")).toBe(refused);
  });

  it("a customer reads only their own", async () => {
    const { rows } = await db.as<Person>(people.customer, "select id from public.profiles");
    expect(rows).toEqual([{ id: people.customer.id }]);
    const readOne = "select * from public.profiles where id = $1";
    expect(await reach(people.customer, readOne, [otherCustomer.id])).toBe(0);
  });

  it.each(["staff", "owner"] as const)("%s read all", async (role) => {
    const { rows } = await db.as<Person>(people[role], "select id from public.profiles");
    const everybody = [...Object.values(people), otherCustomer].map(({ id }) => id);
    expect(rows.map(({ id }) => id)).toEqual(expect.arrayContaining(everybody));
  });
});

describe("profiles: writing", () => {
  it.each(["customer", "staff", "owner"] as const)(
    "%s update their own name, language and WhatsApp consent, and nobody else's",
    async (role) => {
      const sql = `update public.profiles
        set full_name = 'Lina', locale = 'en', whatsapp_opt_in = true where id = $1`;
      expect(await reach(people[role], sql, [people[role].id])).toBe(1);
      expect(await reach(people[role], sql, [otherCustomer.id])).toBe(0);
    },
  );

  it("a visitor updates nothing", async () => {
    expect(await reach("anonymous", "update public.profiles set full_name = 'x'")).toBe(refused);
  });

  it.each([
    "role = 'owner'",
    "phone_e164 = '+970590000000'",
    "phone_verified_at = now()",
    "whatsapp_e164 = '+970590000000'",
    "whatsapp_opt_in_at = '2020-01-01'",
    "ggleap_user_uuid = gen_random_uuid()",
    "ggleap_username = 'someone_else'",
    "ggleap_employee_uuid = gen_random_uuid()",
    "level_id = 5",
    "lifetime_coins = 50000",
    "booking_paused_until = null",
    "deleted_at = null",
    "id = gen_random_uuid()",
    "full_name = 'Lina', role = 'owner'",
  ])("nobody sets %s on their own profile", async (change) => {
    for (const person of Object.values(people)) {
      const sql = `update public.profiles set ${change} where id = $1`;
      expect(await reach(person, sql, [person.id])).toBe(refused);
    }
  });

  it("nobody adds or deletes a profile", async () => {
    const add = "insert into public.profiles (id, role) values (gen_random_uuid(), 'owner')";
    expect(await reachOfEach(add)).toEqual(everyone(refused));
    expect(await reachOfEach("delete from public.profiles")).toEqual(everyone(refused));
  });

  it("a deleted customer can no longer edit their profile", async () => {
    const { id } = people.customer;
    await db.admin("update public.profiles set deleted_at = now() where id = $1", [id]);
    expect(await reach(people.customer, "update public.profiles set full_name = 'x'")).toBe(0);
  });
});

describe("roles", () => {
  const change = "select public.set_profile_role($1, 'staff')";

  async function roleOf({ id }: Person): Promise<string | undefined> {
    const sql = "select role::text from public.profiles where id = $1";
    return (await db.admin<{ role: string }>(sql, [id])).rows[0]?.role;
  }

  it("an owner changes a role, and it counts at once", async () => {
    await db.as(people.owner, change, [otherCustomer.id]);
    expect(await roleOf(otherCustomer)).toBe("staff");
    expect(await reach(otherCustomer, "select * from public.settings")).toBe(1);
  });

  it.each(["anonymous", "customer", "staff"] as const)("%s cannot", async (role) => {
    expect(await reach(actorFor(role), change, [otherCustomer.id])).toBe(refused);
    expect(await roleOf(otherCustomer)).toBe("customer");
  });

  it("an owner hears about a profile that does not exist", async () => {
    const unknown = "00000000-0000-4000-8000-000000000000";
    await expect(db.as(people.owner, change, [unknown])).rejects.toMatchObject({ code: "P0002" });
  });

  it("the last active owner stays an owner", async () => {
    const { owner } = people;
    // A deleted owner does not count as another one.
    await db.admin("update public.profiles set role = 'customer' where id <> $1", [owner.id]);
    const deleted = await db.createPerson("owner");
    await db.admin("update public.profiles set deleted_at = now() where id = $1", [deleted.id]);

    await expect(db.as(owner, change, [owner.id])).rejects.toMatchObject({ code: "23001" });
    expect(await roleOf(owner)).toBe("owner");

    const second = await db.createPerson("owner");
    await db.as(owner, change, [owner.id]);
    expect(await roleOf(owner)).toBe("staff");
    await expect(db.as(second, change, [second.id])).rejects.toMatchObject({ code: "23001" });
  });

  it("a role in the editable sign-up data counts for nothing", async () => {
    const pretender = await db.createPerson("customer", { role: "owner", full_name: "Sami" });
    expect(await roleOf(pretender)).toBe("customer");
    const sql = "update public.settings set booking_enabled = false";
    expect(await reach(pretender, sql)).toBe(0);
  });

  it.each(["staff", "owner"] as const)("a deleted %s loses the role's rights", async (role) => {
    const { id } = people[role];
    await db.admin("update public.profiles set deleted_at = now() where id = $1", [id]);
    expect(await reach(people[role], "select * from public.settings")).toBe(0);
  });

  it("a deleted owner changes no settings and no roles", async () => {
    const { owner } = people;
    await db.admin("update public.profiles set deleted_at = now() where id = $1", [owner.id]);
    expect(await reach(owner, "update public.settings set booking_enabled = false")).toBe(0);
    expect(await reach(owner, change, [otherCustomer.id])).toBe(refused);
    expect(await roleOf(otherCustomer)).toBe("customer");
  });
});

describe("server code", () => {
  it.each(["profiles", "zones", "stations", "settings", "opening_hours", "closures"])(
    "reads and writes %s",
    async (table) => {
      const sql = `update public.${table} set created_at = created_at`;
      expect(await reach("server", sql)).toBeGreaterThan(0);
    },
  );
});
