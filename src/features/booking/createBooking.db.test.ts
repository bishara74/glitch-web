// @vitest-environment node
// The action and the reader, whole, on the test database. Calls at the same moment on a real stack
// are in createBookingRaces.db.test.ts.
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { customerRequest } from "@/server/booking/customer-request";
import { bookingCalls, cleanSlate, hour, newPhone } from "@/server/booking/testing/calls";
import { dataApi } from "@/server/db/testing/data-api";
import { setUpTestDatabase } from "@/server/db/testing/database";
import { cookieValue, sessionCookieName, sessionEnding } from "@/server/db/testing/fake-session";
import { inTurns } from "@/server/jobs/testing/sync-world";
import { testEnv } from "../../../tests/e2e/test-env";
import { createBooking, findRequest } from "./actions";
import type { CreateBookingInput } from "./createBookingTypes";

const { jar, visitor } = vi.hoisted(() => ({
  jar: new Map<string, string>(),
  visitor: { headers: new Headers() },
}));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: async () => {},
}));
vi.mock("next/headers", () => ({
  headers: async () => visitor.headers,
  cookies: async () => ({
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    // Another browser each time, so that these tests are about accounts.
    get: () => undefined,
    set: () => {},
  }),
}));

// Staff sign in with Google. Whether they did is tested with `currentUser`.
vi.mock("@/server/db/google-session", () => ({ isGoogleSession: async () => true }));

const db = inTurns(setUpTestDatabase());
const { clock, decide, occupied } = bookingCalls(db);
let broken = "";
/** Runs before `book_stations` reaches the database. */
let beforeBooking = async () => {};
const calls: string[] = [];
const logged = vi.fn();

/** Tomorrow at 18:00 in the center. */
let start: Date;

beforeEach(async () => {
  broken = "";
  beforeBooking = async () => {};
  calls.length = 0;
  jar.clear();
  visitor.headers = new Headers({ "x-vercel-forwarded-for": "198.51.100.7" });
  for (const [name, value] of Object.entries(testEnv)) vi.stubEnv(name, value);
  vi.stubEnv("VERCEL", "1");
  const api = dataApi(db, {
    secretKey: testEnv.SUPABASE_SECRET_KEY,
    unreachable: (path) => broken !== "" && path.endsWith(broken),
  });
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    calls.push(new URL(input).pathname);
    if (input.endsWith("/book_stations")) await beforeBooking();
    return api(input, init);
  });
  vi.spyOn(console, "error").mockImplementation(logged);
  logged.mockReset();
  clock.now = new Date();
  await db.admin(`${cleanSlate} delete from private.rate_limits;`);
  const { rows } = await db.admin<{ start: string }>(
    "select to_json(private.center_moment(private.business_day(now(), null) + 1, 18 * 60, null)) as start",
  );
  start = new Date(rows[0]?.start ?? "");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function customer(name: string | null = "Lina", phone: string | null = newPhone()) {
  const { id } = await db.createPerson();
  await db.admin("update public.profiles set full_name = $2, phone_e164 = $3 where id = $1", [
    id,
    name,
    phone,
  ]);
  return { id, name, phone };
}
const signIn = ({ id }: { id: string }) =>
  jar.set(sessionCookieName, cookieValue(sessionEnding(3600, "token", id)));
async function signedIn(...details: Parameters<typeof customer>) {
  const person = await customer(...details);
  signIn(person);
  return person;
}

const choice = (changes: Partial<CreateBookingInput> = {}): CreateBookingInput => ({
  idempotencyKey: randomUUID(),
  stationIds: ["pc-01"],
  startsAt: start.toISOString(),
  endsAt: new Date(start.getTime() + 2 * hour).toISOString(),
  controllers: null,
  ...changes,
});
const refused = (reason: string, stations: string[] = []) => ({ ok: false, reason, stations });
async function made(input = choice()) {
  const answer = await createBooking(input);
  if (!answer.ok) throw new Error(`Not made: ${answer.reason}`);
  return answer.id;
}
const bookings = async () =>
  (await db.admin<Record<string, unknown>>("select * from public.bookings order by created_at"))
    .rows;
/** Never one that the database refuses with something else: too long, so it only counts. */
const tooLong = () => choice({ endsAt: new Date(start.getTime() + 23 * hour).toISOString() });

describe("a request", () => {
  it("is the signed-in customer's, waits for staff, and gives ggLeap nothing to do", async () => {
    const lina = await signedIn();
    const answer = await createBooking(choice({ stationIds: ["pc-02", "pc-01"] }));
    const [row, ...others] = await bookings();
    expect(others).toEqual([]);
    expect(answer).toEqual({ ok: true, id: row?.id });
    expect(row).toMatchObject({
      status: "requested",
      profile_id: lina.id,
      customer_name: lina.name,
      customer_phone: lina.phone,
      station_ids: ["pc-01", "pc-02"],
      controllers: null,
    });
    expect(await occupied()).toEqual(["pc-01 booking", "pc-02 booking"]);
    const { rows } = await db.admin("select id from public.ggleap_outbox");
    expect(rows).toEqual([]);
    expect(calls.filter((path) => path.includes("outbox"))).toEqual([]);
  });

  it("takes the controllers of a PS5", async () => {
    await signedIn();
    await made(choice({ stationIds: ["ps-1"], controllers: 3 }));
    expect(await bookings()).toMatchObject([{ device: "ps5", controllers: 3 }]);
  });

  it.each<[string, Partial<CreateBookingInput>, ReturnType<typeof refused>]>([
    ["no seat", { stationIds: [] }, refused("no_stations")],
    [
      "a seat that does not exist",
      { stationIds: ["pc-99"] },
      refused("station_unavailable", ["pc-99"]),
    ],
    ["two kinds", { stationIds: ["pc-01", "ps-1"] }, refused("mixed_devices")],
    ["a PS5 without controllers", { stationIds: ["ps-1"] }, refused("controllers_not_allowed")],
    [
      "five controllers",
      { stationIds: ["ps-1"], controllers: 5 },
      refused("controllers_not_allowed"),
    ],
    [
      "years ahead",
      { startsAt: "2098-01-01T18:00:00Z", endsAt: "2098-01-01T20:00:00Z" },
      refused("too_far"),
    ],
  ])("%s: the database says why not", async (_case, changes, answer) => {
    await signedIn();
    expect(await createBooking(choice(changes))).toEqual(answer);
    expect(await bookings()).toEqual([]);
  });

  it("names the seats that somebody else has", async () => {
    await signedIn();
    await made(choice({ stationIds: ["pc-02"] }));
    await signedIn();
    expect(await createBooking(choice({ stationIds: ["pc-01", "pc-02"] }))).toEqual(
      refused("station_taken", ["pc-02"]),
    );
  });
});

describe("who may not", () => {
  it("nobody signed in", async () => {
    expect(await createBooking(choice())).toEqual(refused("sign_in_needed"));
    expect(await bookings()).toEqual([]);
  });

  it.each([
    ["name", null, "+970591234567"],
    ["phone", "Lina", null],
  ])("a profile without a %s", async (_case, name, phone) => {
    await signedIn(name, phone);
    expect(await createBooking(choice())).toEqual(refused("details_needed"));
    expect(await bookings()).toEqual([]);
  });

  it("a removed account, and one that is marked as removed", async () => {
    const lina = await signedIn();
    await db.admin("update public.profiles set deleted_at = now() where id = $1", [lina.id]);
    expect(await createBooking(choice())).toEqual(refused("sign_in_needed"));
    await db.admin("delete from auth.users where id = $1", [lina.id]);
    expect(await createBooking(choice())).toEqual(refused("sign_in_needed"));
    expect(await bookings()).toEqual([]);
  });

  it("a paused customer", async () => {
    const lina = await signedIn();
    await db.admin(
      "update public.profiles set booking_paused_until = now() + interval '1 day' where id = $1",
      [lina.id],
    );
    expect(await createBooking(choice())).toEqual(refused("customer_paused"));
  });

  it("anybody while online booking is off", async () => {
    await signedIn();
    await db.admin("update public.settings set booking_enabled = false");
    expect(await createBooking(choice())).toEqual(refused("booking_off"));
  });
});

describe("what is sent", () => {
  it.each<[string, () => unknown]>([
    ["somebody else's account", () => ({ ...choice(), profileId: randomUUID() })],
    ["another name", () => ({ ...choice(), customerName: "Omar" })],
    ["another phone", () => ({ ...choice(), customerPhone: "+970599999999" })],
    ["a hold", () => ({ ...choice(), holdKey: randomUUID() })],
    ["a status", () => ({ ...choice(), status: "confirmed" })],
    ["nothing", () => undefined],
    ["a form", () => new FormData()],
    ["a key that is no uuid", () => choice({ idempotencyKey: "1" })],
    ["51 seats", () => choice({ stationIds: Array<string>(51).fill("pc-01") })],
    ["a long seat id", () => choice({ stationIds: ["p".repeat(33)] })],
    ["a seat id Postgres can't hold", () => choice({ stationIds: ["pc-01\0"] })],
    ["a time in words", () => choice({ startsAt: "infinity" })],
    ["the year 0", () => choice({ startsAt: "0000-01-01T00:00:00Z" })],
    [
      "a time as long as a book",
      () => choice({ startsAt: `2030-01-01T00:00:00.${"0".repeat(99)}Z` }),
    ],
    ["half a controller", () => choice({ controllers: 1.5 })],
    ["more controllers than a number holds", () => choice({ controllers: 1e10 })],
  ])("%s is refused before the database is asked", async (_case, input) => {
    await signedIn();
    calls.length = 0;
    expect(await createBooking(input() as CreateBookingInput)).toEqual(refused("invalid"));
    expect(calls).toEqual([]);
  });
});

describe("the same key", () => {
  it("gives the same request, one after the other and together", async () => {
    await signedIn();
    const input = choice();
    const [first, second] = await Promise.all([createBooking(input), createBooking(input)]);
    expect(first).toMatchObject({ ok: true });
    expect(second).toEqual(first);
    expect(await createBooking(input)).toEqual(first);
    expect(await bookings()).toHaveLength(1);
  });

  it("finds the request whose answer was lost, whatever changed since", async () => {
    const lina = await signedIn();
    const input = choice({ stationIds: ["pc-02", "pc-01"] });
    const id = await made(input);
    await db.admin("update public.profiles set full_name = 'Lina K' where id = $1", [lina.id]);
    await db.admin("update public.settings set booking_enabled = false");
    expect(await createBooking(input)).toEqual({ ok: true, id });
  });

  it("does not count again, and is found by one who is over the limit", async () => {
    await signedIn();
    const input = choice();
    const id = await made(input);
    const waiting = { ...refused("request_waiting"), waitingId: id };
    for (let n = 0; n < 4; n++) {
      expect(await createBooking(input)).toEqual({ ok: true, id });
      expect(await createBooking(tooLong())).toEqual(waiting);
    }
    expect(await createBooking(tooLong())).toEqual(refused("too_many_requests"));
    expect(await createBooking(input)).toEqual({ ok: true, id });
  });

  it("gives both taps the request when only one was left in the limit", async () => {
    await signedIn();
    for (let n = 0; n < 4; n++) await createBooking(tooLong());
    const input = choice();
    const [first, second] = await Promise.all([createBooking(input), createBooking(input)]);
    expect(first).toMatchObject({ ok: true });
    expect(second).toEqual(first);
  });

  it("can't be used for another choice", async () => {
    await signedIn();
    const input = choice();
    await made(input);
    expect(await createBooking({ ...input, stationIds: ["pc-02"] })).toEqual(refused("key_reused"));
    expect(await bookings()).toHaveLength(1);
  });

  it("can be used again after a refusal", async () => {
    await signedIn();
    const input = tooLong();
    expect(await createBooking(input)).toEqual(refused("length_not_allowed"));
    await made(choice({ idempotencyKey: input.idempotencyKey }));
  });

  it("of another customer gives nothing away, not even to staff", async () => {
    await signedIn();
    const input = choice();
    await made(input);
    const omar = await signedIn("Omar");
    expect(await createBooking(input)).toEqual(refused("key_reused"));
    // Staff may read every booking.
    await db.admin("update public.profiles set role = 'staff' where id = $1", [omar.id]);
    expect(await createBooking(input)).toEqual(refused("key_reused"));
    expect(await bookings()).toHaveLength(1);
  });
});

describe("a request that may be on its way", () => {
  const useUp = async (count: number) => {
    for (let n = 0; n < count; n++) await createBooking(tooLong());
  };
  const bookingCallsMade = () => calls.filter((path) => path.endsWith("/book_stations")).length;

  it("is never called too many, and is made by a retry that does not count", async () => {
    await signedIn();
    await useUp(4);
    const input = choice();
    broken = "/book_stations";
    expect(await createBooking(input)).toEqual(refused("unavailable"));
    expect(await createBooking(input)).toEqual(refused("unavailable"));
    // The same sheet with another seat is a new try, but the first may still land.
    expect(await createBooking({ ...input, stationIds: ["pc-02"] })).toEqual(
      refused("unavailable"),
    );
    expect(await createBooking(choice())).toEqual(refused("too_many_requests"));
    broken = "";
    expect(await createBooking(input)).toMatchObject({ ok: true });
    expect(await bookings()).toMatchObject([{ station_ids: ["pc-01"] }]);
  });

  it("is waited for by the second tap", async () => {
    await signedIn();
    await useUp(4);
    beforeBooking = () => new Promise((done) => setTimeout(done, 1000));
    const input = choice();
    const [first, second] = await Promise.all([createBooking(input), createBooking(input)]);
    expect(first).toMatchObject({ ok: true });
    expect(second).toEqual(first);
  });

  it("is `unavailable` for the second tap when it takes too long", async () => {
    await signedIn();
    await useUp(4);
    let land = () => {};
    beforeBooking = () => new Promise((done) => (land = done));
    const input = choice();
    const first = createBooking(input);
    expect(await createBooking(input)).toEqual(refused("unavailable"));
    land();
    const answer = await first;
    expect(answer).toMatchObject({ ok: true });
    expect(await createBooking(input)).toEqual(answer);
  }, 15_000);

  it("can be retried ten times with one key, and then costs no more booking calls", async () => {
    await signedIn();
    const input = choice();
    broken = "/book_stations";
    for (let n = 0; n < 12; n++) {
      expect(await createBooking(input)).toEqual(refused("unavailable"));
    }
    expect(bookingCallsMade()).toBe(10);
  });

  it("is not suspected after a clear no: then too many is said", async () => {
    await signedIn();
    const { idempotencyKey } = choice();
    for (let n = 1; n <= 5; n++) {
      const other = { ...tooLong(), idempotencyKey, stationIds: [`pc-0${n}`] };
      expect(await createBooking(other)).toEqual(refused("length_not_allowed"));
    }
    const input = choice({ idempotencyKey });
    expect(await createBooking(input)).toEqual(refused("too_many_requests"));
    // Refused by the limit, so it was not counted and gets no free retry.
    expect(await createBooking(input)).toEqual(refused("too_many_requests"));
    expect(await bookings()).toEqual([]);
  });
});

describe("whether a request arrived", () => {
  const none = { status: "none" };
  const unavailable = { status: "unavailable" };

  it("finds the customer's own, whatever became of it, and nobody else's", async () => {
    await signedIn();
    const input = choice();
    const id = await made(input);
    expect(await findRequest(input.idempotencyKey)).toEqual({ status: "found", id });
    await db.admin("update public.bookings set status = 'expired', decided_at = now()");
    expect(await findRequest(input.idempotencyKey)).toEqual({ status: "found", id });

    const omar = await signedIn("Omar");
    expect(await findRequest(input.idempotencyKey)).toEqual(none);
    await db.admin("update public.profiles set role = 'staff' where id = $1", [omar.id]);
    expect(await findRequest(input.idempotencyKey)).toEqual(none);
  });

  it("asks without making or counting anything", async () => {
    await signedIn();
    const input = choice();
    for (let n = 0; n < 12; n++) expect(await findRequest(input.idempotencyKey)).toEqual(none);
    expect(await bookings()).toEqual([]);
    const { rows } = await db.admin(
      "select key from private.rate_limits where cardinality(hits) > 0",
    );
    expect(rows).toEqual([]);
    await made(input);
  });

  it("is none after a clear no", async () => {
    await signedIn();
    const input = tooLong();
    expect(await createBooking(input)).toEqual(refused("length_not_allowed"));
    expect(await findRequest(input.idempotencyKey)).toEqual(none);
  });

  it("is not known while a call runs, or when a try may still land", async () => {
    await signedIn();
    const input = choice();
    let arrived = () => {};
    let land = () => {};
    const underWay = new Promise<void>((done) => (arrived = done));
    beforeBooking = () => {
      arrived();
      return new Promise((done) => (land = done));
    };
    const first = createBooking(input);
    await underWay;
    expect(await findRequest(input.idempotencyKey)).toEqual(unavailable);
    land();
    const answer = await first;
    expect(await findRequest(input.idempotencyKey)).toMatchObject({
      status: "found",
      id: answer.ok && answer.id,
    });

    beforeBooking = async () => {};
    await signedIn("Omar");
    broken = "/book_stations";
    const lost = choice({ stationIds: ["pc-02"] });
    expect(await createBooking(lost)).toEqual(refused("unavailable"));
    for (let n = 0; n < 2; n++) {
      expect(await findRequest(lost.idempotencyKey)).toEqual(unavailable);
    }
    broken = "";
    await made(lost);
    expect(await findRequest(lost.idempotencyKey)).toMatchObject({ status: "found" });
  });

  /** As if this many seconds had passed since every try. */
  const later = (seconds: number) =>
    db.admin(`update private.rate_limits
      set hits = array(select h - interval '${seconds} seconds' from unnest(hits) as h)
      where key like 'booking:open:%'`);

  it("is none once a lost try can't land any more", async () => {
    await signedIn();
    for (let n = 0; n < 4; n++) await createBooking(tooLong());
    const lost = choice();
    broken = "/book_stations";
    expect(await createBooking(lost)).toEqual(refused("unavailable"));
    await later(25);
    expect(await findRequest(lost.idempotencyKey)).toEqual(unavailable);
    const other = { ...lost, stationIds: ["pc-02"] };
    expect(await createBooking(other)).toEqual(refused("unavailable"));
    await later(6);
    expect(await findRequest(lost.idempotencyKey)).toEqual(none);
    expect(await createBooking(other)).toEqual(refused("too_many_requests"));
  });

  it("waits from the last try, not from the first", async () => {
    await signedIn();
    const lost = choice();
    broken = "/book_stations";
    await createBooking(lost);
    await later(20);
    await createBooking(lost);
    await later(20);
    expect(await findRequest(lost.idempotencyKey)).toEqual(unavailable);
    await later(11);
    expect(await findRequest(lost.idempotencyKey)).toEqual(none);
  });

  it("finds one that landed after its answer was lost, at any age", async () => {
    const lina = await signedIn();
    const lost = choice();
    broken = "/book_stations";
    expect(await createBooking(lost)).toEqual(refused("unavailable"));
    await db.as("server", "select public.book_stations($1, '{pc-01}', $2, $3, $4, $5, $6)", [
      lost.idempotencyKey,
      lost.startsAt,
      lost.endsAt,
      lina.name,
      lina.phone,
      lina.id,
    ]);
    for (const seconds of [0, 25, 3600]) {
      await later(seconds);
      expect(await findRequest(lost.idempotencyKey)).toMatchObject({ status: "found" });
    }
  });

  it("is not known without a session or a database, and bad input is none", async () => {
    expect(await findRequest(randomUUID())).toEqual(unavailable);
    jar.clear();
    await signedIn();
    for (const path of ["/own_booking", "/hit_rate_limit", "/user"]) {
      broken = path;
      expect(await findRequest(randomUUID())).toEqual(unavailable);
    }
    for (const input of ["1", "", undefined, { key: 1 }]) {
      expect(await findRequest(input as string)).toEqual(none);
    }
  });
});

describe("the limits", () => {
  it("count a used key with another choice", async () => {
    await signedIn();
    const input = choice();
    await made(input);
    calls.length = 0;
    for (let n = 0; n < 8; n++) {
      expect(await createBooking({ ...input, stationIds: ["pc-02"] })).toEqual(
        refused("key_reused"),
      );
    }
    expect(calls.filter((path) => path.endsWith("/book_stations"))).toHaveLength(4);
    expect(await createBooking(choice())).toEqual(refused("too_many_requests"));
  });

  it("let a customer try five times, and forget it after ten minutes", async () => {
    await signedIn();
    for (let n = 0; n < 5; n++) {
      expect(await createBooking(tooLong())).toEqual(refused("length_not_allowed"));
    }
    expect(await createBooking(choice())).toEqual(refused("too_many_requests"));
    expect(await bookings()).toEqual([]);
    await signedIn("Omar");
    expect(await createBooking(tooLong())).toEqual(refused("length_not_allowed"));
    const { rows } = await db.admin<{ seconds: number }>(
      `select distinct round(extract(epoch from expires_at - hits[cardinality(hits)]))::int as seconds
       from private.rate_limits where key ~ '^booking:(account|ip):'`,
    );
    expect(rows).toEqual([{ seconds: 600 }]);
  });

  it("let one address try sixty times, and another go on", async () => {
    for (let person = 0; person < 12; person++) {
      await signedIn();
      for (let n = 0; n < 5; n++) await createBooking(tooLong());
      // Refused for the customer, so the address does not pay for it.
      expect(await createBooking(tooLong())).toEqual(refused("too_many_requests"));
    }
    await signedIn();
    expect(await createBooking(choice())).toEqual(refused("too_many_requests"));
    visitor.headers = new Headers({ "x-vercel-forwarded-for": "198.51.100.8" });
    expect(await createBooking(choice())).toMatchObject({ ok: true });
  }, 40_000);

  it("keep neither the address nor the account readable", async () => {
    const lina = await signedIn();
    await made();
    const { rows } = await db.admin<{ key: string }>("select key from private.rate_limits");
    for (const { key } of rows) {
      expect(key).toMatch(
        /^booking:(account|ip|tries|lock|open|open-account|counted):[\da-f]{64}$/,
      );
      expect(key).not.toContain(lina.id);
    }
  });

  it("refuse when they can't be read, or nobody knows the address", async () => {
    await signedIn();
    broken = "/hit_rate_limit";
    expect(await createBooking(choice())).toEqual(refused("unavailable"));
    expect(calls.filter((path) => path.endsWith(broken))).toHaveLength(1);
    broken = "";
    visitor.headers = new Headers({ "x-forwarded-for": "198.51.100.7" });
    expect(await createBooking(choice())).toEqual(refused("unavailable"));
    expect(await bookings()).toEqual([]);
  });
});

it("a fault says nothing about the customer, here or in the log", async () => {
  const lina = await signedIn();
  await db.admin(`create function public.leak() returns trigger language plpgsql as
    $$ begin raise exception 'Key (%, %)', new.customer_name, new.customer_phone; end $$;
    create trigger leak before insert on public.bookings for each row execute function public.leak()`);
  expect(await createBooking(choice())).toEqual(refused("unavailable"));
  expect(logged).toHaveBeenCalledOnce();
  const line = JSON.stringify(logged.mock.calls);
  for (const secret of [lina.name, lina.phone, lina.id, "Key", "198.51"]) {
    expect(line).not.toContain(secret);
  }
});

describe("how it stands", () => {
  const request = async (id: string) => {
    const answer = await customerRequest(id);
    if (answer.status !== "ready") throw new Error(answer.status);
    return answer.request;
  };

  it("tells everything the customer needs, and that it still waits", async () => {
    await signedIn();
    const input = choice({ stationIds: ["ps-2", "ps-1"], controllers: 2 });
    const id = await made(input);
    const [row] = await bookings();
    const answer = await request(id);
    expect(answer).toEqual({
      id,
      code: row?.code,
      state: "waiting",
      refusalReason: null,
      device: "ps5",
      stations: [
        { id: "ps-1", label: "P1" },
        { id: "ps-2", label: "P2" },
      ],
      zone: { ar: "PS5 عادي", en: "PS5" },
      floor: 0,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      controllers: 2,
      login: null,
      expiresAt: expect.any(String),
      cancel: { state: "open", until: null },
      lateMinutes: null,
      asOf: expect.any(String),
    });
    const left = Date.parse(answer.expiresAt ?? "") - Date.parse(answer.asOf);
    expect(left / 60_000).toBeCloseTo(30, 0);
  });

  it("joins the names of two zones, and names no floor when they are on two", async () => {
    await signedIn();
    const id = await made(choice({ stationIds: ["ps-6", "ps-1"], controllers: 1 }));

    expect(await request(id)).toMatchObject({
      zone: { ar: "PS5 عادي + غرفة PS5 VIP 1", en: "PS5 + VIP PS5 room 1" },
      floor: null,
    });
    await signedIn("Omar");
    const upstairs = await made(choice({ stationIds: ["ps-7"], controllers: 1 }));
    expect(await request(upstairs)).toMatchObject({ floor: 1 });
  });

  it("two zones on one floor keep the floor", async () => {
    await signedIn();
    const id = await made(choice({ stationIds: ["pc-01", "pc-15"] }));
    expect(await request(id)).toMatchObject({ zone: { en: "PC + VIP room 1" }, floor: 0 });
  });

  it("a yes of staff is not a booking until ggLeap has it, but its time no longer runs", async () => {
    await signedIn();
    const id = await made();
    const { id: staff } = await db.createPerson("staff");
    expect(await decide(staff, id, "confirm")).toBe("approved");
    expect(await request(id)).toMatchObject({ state: "waiting", expiresAt: null });
  });

  it("a refusal has its reason", async () => {
    await signedIn();
    const id = await made();
    const { id: staff } = await db.createPerson("staff");
    expect(await decide(staff, id, "refuse", "center_closed")).toBe("refused");
    expect(await request(id)).toMatchObject({
      state: "refused",
      refusalReason: "center_closed",
      expiresAt: null,
    });
  });

  it.each([
    ["confirmed", "confirmed"],
    ["checked_in", "confirmed"],
    ["completed", "over"],
    ["no_show", "no_show"],
    ["expired", "expired"],
    ["cancelled", "cancelled"],
    ["failed", "failed"],
  ])("%s reads as %s", async (status, state) => {
    await signedIn();
    const id = await made();
    await db.admin(
      `update public.bookings set status = $2::public.booking_status, decided_at = now(),
         cancelled_at = case when $2 = 'cancelled' then now() end,
         cancelled_by = case when $2 = 'cancelled' then 'customer'::public.booking_canceller end
       where id = $1`,
      [id, status],
    );
    expect(await request(id)).toMatchObject({ state, refusalReason: null, expiresAt: null });
  });

  it("somebody else's is as unknown as one that does not exist", async () => {
    await signedIn();
    const id = await made();
    const omar = await signedIn("Omar");
    for (const role of ["customer", "staff"]) {
      await db.admin("update public.profiles set role = $2::public.user_role where id = $1", [
        omar.id,
        role,
      ]);
      for (const each of [id, randomUUID(), "1", ""]) {
        expect(await customerRequest(each)).toEqual({ status: "not_found" });
      }
    }
    jar.clear();
    for (const each of [id, randomUUID(), "1", ""]) {
      expect(await customerRequest(each)).toEqual({ status: "signed_out" });
    }
  });

  it("says so when the database can't be asked", async () => {
    await signedIn();
    const id = await made();
    broken = "/own_booking";
    expect(await customerRequest(id)).toEqual({ status: "unavailable" });
    broken = "/user";
    expect(await customerRequest(id)).toEqual({ status: "unavailable" });
    expect(await createBooking(choice())).toEqual(refused("unavailable"));
  });
});
