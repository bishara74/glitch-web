// @vitest-environment node
// Staff and owner rights need the role and a session that began with the account's own Google sign-in.
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { bookingRow } from "@/server/booking/testing/fixtures";
import {
  googleAmr,
  linkGoogle,
  setUpTestDatabase,
  type Actor,
  type Person,
} from "./testing/database";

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
    // Signed-in people read bookings by column: who of the staff decided is hidden.
    reached[name] = await reach(
      actor,
      `select ${name === "bookings" ? "id, customer_name" : "*"} from public.${name}`,
    );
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

/** A customer's request that waits for staff, as the booking page leaves it. */
async function newRequest(): Promise<string> {
  const { rows } = await db.admin<{ id: string }>(
    `insert into public.bookings (code, customer_name, customer_phone, device, station_ids,
       starts_at, ends_at, idempotency_key, status, request_expires_at)
     values (private.new_booking_code(), 'Lina', '+970591111111', 'pc', '{pc-02}',
       '2030-01-01 18:00+00', '2030-01-01 20:00+00', gen_random_uuid(), 'requested',
       now() + interval '20 minutes') returning id`,
  );
  return rows[0]?.id ?? "";
}
async function decide(actor: Actor, id: string, decision: string, ggleap: string | null = null) {
  const sql = `select public.decide_request($1, $2, 'other', null, null, $3) as answer`;
  return (await db.as<{ answer: string }>(actor, sql, [id, decision, ggleap])).rows[0]?.answer;
}
/** Everything a decision could touch, as the database's admin sees it. */
const traces = async (id: string) =>
  (
    await db.admin(
      `select to_jsonb(b) as booking,
              (select count(*)::int from public.audit_log a where a.entity_id = b.id::text) as audits,
              (select count(*)::int from public.ggleap_outbox o where o.booking_id = b.id) as orders
       from public.bookings b where b.id = $1`,
      [id],
    )
  ).rows;
const readAudit = "select action from public.audit_log where entity_id = $1";
const requestsPage = "select public.requests_page()";
async function expectHiddenColumns(actor: Actor) {
  for (const column of ["decided_by", "cancelled_by_id"]) {
    expect(await reach(actor, `select ${column} from public.bookings`)).toBe(refused);
  }
}
/** Neither staff's page nor their decisions, and the request stays as it is. */
async function expectNoDecisions(person: Person) {
  const id = await newRequest();
  await db.admin(
    "insert into public.audit_log (action, entity, entity_id) values ('test', 'booking', $1)",
    [id],
  );
  const before = await traces(id);
  for (const decision of ["confirm", "refuse", "same", "different"]) {
    expect(await decide(person, id, decision, randomUUID())).toBe("forbidden");
  }
  expect(await traces(id)).toEqual(before);
  expect(await reach(person, requestsPage)).toBe(refused);
  expect(await reach(person, readAudit, [id])).toBe(0);
  await expectHiddenColumns(person);
}

async function expectAllRights() {
  for (const person of [staff, owner]) {
    expect(await reach(person, requestsPage)).toBe(1);
    for (const [decision, answer] of [
      ["confirm", "approved"],
      ["refuse", "refused"],
    ] as const) {
      const id = await newRequest();
      expect(await decide(person, id, decision)).toBe(answer);
      expect(await traces(id)).toMatchObject([{ booking: { decided_by: person.id }, audits: 1 }]);
      // The audit log is for owners.
      expect(await reach(staff, readAudit, [id])).toBe(0);
      expect(await reach(owner, readAudit, [id])).toBe(1);
      await db.admin("delete from public.bookings where id = $1", [id]);
    }
    await expectHiddenColumns(person);
  }
  for (const person of [staff, owner]) {
    expect(await readsOf(person)).toEqual(inEach(1));
    expect(await reach(person, "select id from public.profiles")).toBeGreaterThanOrEqual(3);
  }
  expect(await writesOf(owner)).toEqual(ownerWrites.map(() => 1));
  expect(await reach(owner, changeRole, [customer.id])).toBe(1);
  expect(await roleOf(customer)).toBe("staff");
}

async function expectNoRights() {
  for (const person of [staff, owner]) {
    expect(await readsOf(person)).toEqual(inEach(0));
    // Their own profile, as every signed-in person.
    expect((await db.as(person, "select id from public.profiles")).rows).toEqual([
      { id: person.id },
    ]);
    expect(await writesOf(person)).toEqual([0, 0, 0, 0, 0, refused, 0]);
    expect(await reach(person, changeRole, [customer.id])).toBe(refused);
    await expectNoDecisions(person);
    await db.admin("delete from public.bookings where id <> $1", [ownBooking]);
  }
  expect(await roleOf(customer)).toBe("customer");
}

async function expectCustomerRights() {
  expect(await readsOf(customer)).toEqual({ ...inEach(0), bookings: 1 });
  expect((await db.as(customer, "select id from public.bookings")).rows).toEqual([
    { id: ownBooking },
  ]);
  expect(await reach(customer, "select * from public.profiles")).toBe(1);
  expect(await reach(customer, "update public.profiles set full_name = 'Lina'")).toBe(1);
  expect(await reach(customer, changeRole, [customer.id])).toBe(refused);
  await expectNoDecisions(customer);
}

const everybody = () => [customer, staff, owner];

describe.each(googleSessions)("a Google session, with amr as %s", (_name, amr) => {
  beforeEach(() => everybody().forEach((person) => (person.amr = amr)));

  it("keeps the rights of staff and owners", expectAllRights);
  it("gives a customer no more than before", expectCustomerRights);
});

describe.each(otherSessions)("a session with amr: %s", (_name, amr) => {
  beforeEach(() => everybody().forEach((person) => (person.amr = amr)));

  it("reads and changes nothing that is for staff or owners", expectNoRights);
  it("still shows a customer their own data", expectCustomerRights);
});

/** Every account starts with a confirmed address and one Google identity with that address. */
type Change = (id: string, email: string) => Promise<unknown>;
const unlink: Change = (id) => db.admin("delete from auth.identities where user_id = $1", [id]);
const link: Change = (id, email) => linkGoogle(db.admin, id, email);
const linkForeign: Change = (id) => link(id, `${randomUUID()}@example.test`);

const ownAccounts: [string, Change][] = [
  ["its own", async () => {}],
  ["its own twice", link],
  [
    "upper case in the account's address",
    (id) => db.admin("update auth.users set email = upper(email) where id = $1", [id]),
  ],
  [
    "upper case in Google's address",
    async (id, email) => {
      await unlink(id, email);
      await link(id, email.toUpperCase());
    },
  ],
  [
    "its own, and an email identity with another address",
    async (id) => {
      const sub = randomUUID();
      const identity = JSON.stringify({ sub, email: `${sub}@example.test` });
      await db.admin(
        `insert into auth.identities
           (provider_id, user_id, identity_data, provider, created_at, updated_at)
         values ($1, $2, $3::jsonb, 'email', now(), now())`,
        [sub, id, identity],
      );
    },
  ],
];
const otherAccounts: [string, Change][] = [
  ["none", unlink],
  [
    "none, only an email identity",
    (id) => db.admin("update auth.identities set provider = 'email' where user_id = $1", [id]),
  ],
  ["its own and a foreign one", linkForeign],
  [
    "only a foreign one",
    async (id, email) => {
      await unlink(id, email);
      await linkForeign(id, email);
    },
  ],
  ["its own and one without an address", (id) => linkGoogle(db.admin, id)],
  [
    "its own, but the address is not confirmed",
    (id) => db.admin("update auth.users set email_confirmed_at = null where id = $1", [id]),
  ],
  [
    "one, but the account has no address",
    (id) => db.admin("update auth.users set email = null where id = $1", [id]),
  ],
  [
    "one without an address, and the account has none either",
    async (id, email) => {
      await unlink(id, email);
      await linkGoogle(db.admin, id);
      await db.admin("update auth.users set email = null where id = $1", [id]);
    },
  ],
];
const changeAll = (change: Change) => async () => {
  for (const { id } of everybody()) await change(id, `${id}@example.test`);
};

describe.each(ownAccounts)("an account with this Google identity: %s", (_name, change) => {
  beforeEach(changeAll(change));

  it("keeps the rights of staff and owners", expectAllRights);
  it("gives a customer no more than before", expectCustomerRights);
});

describe.each(otherAccounts)("an account with this Google identity: %s", (_name, change) => {
  beforeEach(changeAll(change));

  it("reads and changes nothing that is for staff or owners", expectNoRights);
  it("still shows a customer their own data", expectCustomerRights);
});

it("our own server needs no such session", async () => {
  expect(await readsOf("server")).toEqual(inEach(1));
  expect(await reach("server", "update public.settings set booking_enabled = false")).toBe(1);
});

it("the part that reads the token is closed to everybody", async () => {
  for (const actor of ["anonymous", "server", owner] as const) {
    expect(await reach(actor, "select private.is_own_google_session()")).toBe(refused);
  }
});

it("the part that reads the account is closed to everybody", async () => {
  for (const actor of ["anonymous", "server", customer, staff, owner] as const) {
    const sql = "select private.has_own_google_account($1)";
    expect(await reach(actor, sql, [customer.id])).toBe(refused);
  }
});

// Staff and owner are given only to an account that `is_staff()` and `is_owner()` would accept.
describe("giving a role", () => {
  const setRole = "select public.set_profile_role($1, $2::public.user_role)";
  const roles = ["staff", "owner"] as const;

  /** The error a statement ends with, or undefined. */
  async function errorOf(actor: Actor, params: unknown[]) {
    try {
      await db.as(actor, setRole, params);
    } catch (error) {
      const { code, message } = error as { code?: string; message: string };
      return { code, message };
    }
  }
  const hold = (id: string, role: string) =>
    db.admin("update public.profiles set role = $2::public.user_role where id = $1", [id, role]);

  const notReady: [string, Change][] = [
    ...otherAccounts,
    [
      "none, and only a phone number",
      async (id, email) => {
        await unlink(id, email);
        const sql = `update auth.users set email = null, email_confirmed_at = null,
                       phone = '970591111111', phone_confirmed_at = now() where id = $1`;
        await db.admin(sql, [id]);
      },
    ],
  ];

  describe.each(ownAccounts)("to an account with this Google identity: %s", (_name, change) => {
    beforeEach(() => change(customer.id, `${customer.id}@example.test`));

    it.each(roles)("makes it %s, and a customer again", async (role) => {
      expect(await errorOf(owner, [customer.id, role])).toBeUndefined();
      expect(await roleOf(customer)).toBe(role);
      expect(await errorOf(owner, [customer.id, "customer"])).toBeUndefined();
      expect(await roleOf(customer)).toBe("customer");
    });
  });

  describe.each(notReady)("to an account with this Google identity: %s", (_name, change) => {
    beforeEach(() => change(customer.id, `${customer.id}@example.test`));

    it.each(roles)("refuses %s, and changes nothing", async (role) => {
      expect(await errorOf(owner, [customer.id, role])).toEqual({
        code: "55000",
        message: "the account needs its own Google sign-in before it can have this role",
      });
      expect(await roleOf(customer)).toBe("customer");
    });

    it.each(["customer", ...roles])("makes it a customer when it was %s", async (role) => {
      await hold(customer.id, role);
      expect(await errorOf(owner, [customer.id, "customer"])).toBeUndefined();
      expect(await roleOf(customer)).toBe("customer");
    });
  });

  it("tells somebody who is not an owner the same about every account", async () => {
    const [ready, bare] = [await db.createPerson(), await db.createPerson()];
    await unlink(bare.id, "");
    const byCode: Person = { id: owner.id, amr: [{ method: "otp", timestamp: 1 }] };
    for (const actor of ["anonymous", "server", customer, staff, byCode] as const) {
      for (const role of ["customer", ...roles]) {
        const answer = await errorOf(actor, [ready.id, role]);
        expect(answer?.code).toBe("42501");
        expect(await errorOf(actor, [bare.id, role])).toEqual(answer);
        expect(await errorOf(actor, [randomUUID(), role])).toEqual(answer);
      }
    }
    expect([await roleOf(ready), await roleOf(bare)]).toEqual(["customer", "customer"]);
  });

  it.each(["customer", ...roles])("says that a profile does not exist, for %s", async (role) => {
    expect(await errorOf(owner, [randomUUID(), role])).toMatchObject({ code: "P0002" });
  });

  it("keeps the last owner an owner", async () => {
    await db.admin("update public.profiles set role = 'staff' where role = 'owner' and id <> $1", [
      owner.id,
    ]);
    for (const role of ["customer", "staff"]) {
      expect(await errorOf(owner, [owner.id, role])).toMatchObject({ code: "23001" });
    }
    expect(await errorOf(owner, [owner.id, "owner"])).toBeUndefined();
    expect(await roleOf(owner)).toBe("owner");
  });
});
