// @vitest-environment node
// Staff and owner rights need the role and a session that began with Google.
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { bookingRow } from "@/server/booking/testing/fixtures";
import { googleAmr, setUpTestDatabase, type Actor, type Person } from "./testing/database";

const db = setUpTestDatabase();
const refused = "refused";

const googleSessions: [string, unknown][] = [
  ["an object", googleAmr],
  ["a plain string", ["oauth"]],
  ["one of several methods", [{ method: "totp", timestamp: 2 }, ...googleAmr]],
];
const otherSessions: [string, unknown][] = [
  ["otp", [{ method: "otp", timestamp: 1 }]],
  ["otp as a string", ["otp"]],
  ["password", [{ method: "password", timestamp: 1 }]],
  ["another method with oauth in its name", [{ method: "oauth_provider/authorization_code" }]],
  ["no amr", undefined],
  ["null", null],
  ["an empty list", []],
  ["text", "oauth"],
  ["a number", 1],
  ["true", true],
  ["an object instead of a list", { method: "oauth" }],
  ["a list in the list", [["oauth"]]],
  ["a list as the method", [{ method: ["oauth"] }]],
  ["oauth in another field", [{ provider: "oauth" }]],
  ["a list of odd values", [null, 1, {}, { method: null }]],
];

let customer: Person;
let staff: Person;
let owner: Person;
const ownBooking = randomUUID();

beforeEach(async () => {
  customer = await db.createPerson("customer");
  staff = await db.createPerson("staff");
  owner = await db.createPerson("owner");
  await db.admin(`
    delete from public.bookings;
    delete from public.gg_bookings;
    delete from public.sync_conflicts;
    delete from public.station_occupancy;
    delete from public.gg_machines;
    delete from public.gg_consoles;
    delete from public.gg_sync_state;
    ${bookingRow(ownBooking, customer.id)};
    insert into public.station_occupancy (station_id, during, kind, booking_id, created_by)
      values ('pc-01', '[2030-01-01,2030-01-02)', 'booking', '${ownBooking}', gen_random_uuid());
    insert into public.gg_bookings
        (uuid, starts_at, ends_at, device_uuids, state, raw, booking_id, synced_at)
      values (gen_random_uuid(), now(), now(), '{}', 'live', '{}', '${ownBooking}', now());
    insert into public.sync_conflicts (kind, booking_id, gg_booking_uuid)
      values ('made_onto_taken', '${ownBooking}', gen_random_uuid());
    insert into public.gg_machines (uuid, name, state, raw, synced_at)
      values (gen_random_uuid(), 'PC 01', 'Off', '{}', now());
    insert into public.gg_consoles (uuid, name, in_use, users, guests, raw, synced_at)
      values (gen_random_uuid(), 'PS5 1', false, '{}', 0, '{}', now());
    insert into public.gg_sync_state (job) values ('test');
    insert into public.closures (date, reason) values ('2030-01-01', 'Test');`);
});

/** The number of rows a statement reached, or "refused". Any other error fails the test. */
async function reach(actor: Actor, sql: string, params?: unknown[]): Promise<number | string> {
  try {
    return (await db.as(actor, sql, params)).count;
  } catch (error) {
    if ((error as { code?: string }).code === "42501") return refused;
    throw error;
  }
}

/** One row in each is for staff only. */
const staffTables = [
  "settings",
  "gg_sync_state",
  "gg_machines",
  "gg_consoles",
  "station_occupancy",
  "bookings",
  "ggleap_outbox",
  "gg_bookings",
  "sync_conflicts",
];
async function readsOf(actor: Actor) {
  const reached: Record<string, number | string> = {};
  for (const name of staffTables)
    reached[name] = await reach(actor, `select * from public.${name}`);
  return reached;
}
const inEach = (rows: number) => Object.fromEntries(staffTables.map((name) => [name, rows]));

const ownerWrites = [
  "update public.settings set booking_enabled = false",
  "update public.zones set name_en = 'New name' where id = 'pc-regular'",
  "update public.stations set active = false where id = 'pc-01'",
  "update public.opening_hours set closed = true where weekday = 5",
  "update public.closures set reason = 'Holiday' where date = '2030-01-01'",
  "insert into public.closures (date) values ('2030-02-01')",
  "delete from public.closures where date = '2030-01-01'",
];
async function writesOf(actor: Actor) {
  const reached = [];
  for (const sql of ownerWrites) reached.push(await reach(actor, sql));
  return reached;
}

const changeRole = "select public.set_profile_role($1, 'staff')";
async function roleOf({ id }: Person): Promise<string | undefined> {
  const sql = "select role::text from public.profiles where id = $1";
  return (await db.admin<{ role: string }>(sql, [id])).rows[0]?.role;
}

describe.each(googleSessions)("a Google session, with amr as %s", (_name, amr) => {
  it("keeps the rights of staff and owners", async () => {
    for (const { id } of [staff, owner]) {
      expect(await readsOf({ id, amr })).toEqual(inEach(1));
      expect(await reach({ id, amr }, "select id from public.profiles")).toBeGreaterThanOrEqual(3);
    }
    expect(await writesOf({ id: owner.id, amr })).toEqual(ownerWrites.map(() => 1));
    expect(await reach({ id: owner.id, amr }, changeRole, [customer.id])).toBe(1);
    expect(await roleOf(customer)).toBe("staff");
  });

  it("gives a customer no more than before", async () => {
    expect(await readsOf({ id: customer.id, amr })).toEqual({ ...inEach(0), bookings: 1 });
    expect(await reach({ id: customer.id, amr }, changeRole, [customer.id])).toBe(refused);
  });
});

describe.each(otherSessions)("a session with amr: %s", (_name, amr) => {
  it("reads and changes nothing that is for staff or owners", async () => {
    for (const { id } of [staff, owner]) {
      const person = { id, amr };
      expect(await readsOf(person)).toEqual(inEach(0));
      // Their own profile, as every signed-in person.
      expect((await db.as(person, "select id from public.profiles")).rows).toEqual([{ id }]);
      expect(await writesOf(person)).toEqual([0, 0, 0, 0, 0, refused, 0]);
      expect(await reach(person, changeRole, [customer.id])).toBe(refused);
    }
    expect(await roleOf(customer)).toBe("customer");
  });

  it("still shows a customer their own data", async () => {
    const person = { id: customer.id, amr };
    expect((await db.as(person, "select id from public.bookings")).rows).toEqual([
      { id: ownBooking },
    ]);
    expect(await reach(person, "select * from public.profiles")).toBe(1);
    expect(await reach(person, "update public.profiles set full_name = 'Lina'")).toBe(1);
  });
});

it("our own server needs no such session", async () => {
  expect(await readsOf("server")).toEqual(inEach(1));
  expect(await reach("server", "update public.settings set booking_enabled = false")).toBe(1);
});

it("the part that reads the token is closed to everybody", async () => {
  for (const actor of ["anonymous", "server", owner] as const) {
    expect(await reach(actor, "select private.is_google_session()")).toBe(refused);
  }
});
