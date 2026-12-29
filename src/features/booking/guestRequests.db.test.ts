// @vitest-environment node
// Booking with the details screen, signed in or not: the actions and the readers, whole, on the test
// database. Many at the same moment are in src/server/booking/races.db.test.ts.
import { randomBytes, randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as find } from "@/app/api/booking/find/route";
import { requestsData } from "@/features/admin/requests";
import { cancelMyBooking } from "@/features/account/bookingActions";
import { customerRequest } from "@/server/booking/customer-request";
import { detailsStart } from "@/server/booking/details";
import { bookingCalls, cleanSlate, hour } from "@/server/booking/testing/calls";
import { dataApi } from "@/server/db/testing/data-api";
import { setUpTestDatabase } from "@/server/db/testing/database";
import { cookieValue, sessionCookieName, sessionEnding } from "@/server/db/testing/fake-session";
import { inTurns } from "@/server/jobs/testing/sync-world";
import { testEnv } from "../../../tests/e2e/test-env";
import { bookWithDetails, closeDetails, createBooking, findRequest, openDetails } from "./actions";
import type { DetailsInput } from "./detailsTypes";

type Cookie = { value: string; options?: object };
const { here } = vi.hoisted(() => ({
  here: { jar: new Map<string, Cookie>(), headers: new Headers() },
}));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: async () => {},
}));
vi.mock("next/headers", () => ({
  headers: async () => here.headers,
  cookies: async () => {
    const { jar } = here;
    return {
      getAll: () => [...jar].map(([name, { value }]) => ({ name, value })),
      get: (name: string) => jar.get(name),
      set: (name: string, value: string, options: object) => void jar.set(name, { value, options }),
    };
  },
}));
vi.mock("@/server/db/google-session", () => ({ isGoogleSession: async () => true }));

const db = inTurns(setUpTestDatabase());
const { decide, clock } = bookingCalls(db);
const browserCookie = "glitch-browser";
const password = "Bethlehem-Secret-77";
const phoneX = "+970591234567";
let broken = "";
let start: Date;
const logged = vi.fn();

/** Somebody whose browser got its secret with the page, on an address of their own unless it says otherwise. */
type Visitor = { jar: Map<string, Cookie>; ip: string };
let addresses = 0;
const visitor = (ip = `198.51.100.${++addresses}`): Visitor => ({
  jar: new Map([[browserCookie, { value: randomBytes(32).toString("base64url") }]]),
  ip,
});
function goTo({ jar, ip }: Visitor) {
  here.jar = jar;
  here.headers = new Headers({
    "x-vercel-forwarded-for": ip,
    referer: "https://glitch.test/en/book",
  });
}
const signIn = (id: string, who: Visitor) =>
  who.jar.set(sessionCookieName, { value: cookieValue(sessionEnding(3600, "token", id)) });

beforeEach(async () => {
  broken = "";
  addresses = 0;
  for (const [name, value] of Object.entries(testEnv)) vi.stubEnv(name, value);
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost:3000");
  vi.stubEnv("VERCEL", "1");
  vi.stubGlobal(
    "fetch",
    dataApi(db, {
      secretKey: testEnv.SUPABASE_SECRET_KEY,
      unreachable: (path) => broken !== "" && path.endsWith(broken),
    }),
  );
  for (const how of ["error", "warn", "log", "info"] as const) {
    vi.spyOn(console, how).mockImplementation(logged);
  }
  logged.mockReset();
  clock.now = new Date();
  await db.admin(`${cleanSlate} delete from private.rate_limits;`);
  const { rows } = await db.admin<{ start: string }>(
    "select to_json(private.center_moment(private.business_day(now(), null) + 1, 18 * 60, null)) as start",
  );
  start = new Date(rows[0]?.start ?? "");
  goTo(visitor());
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const details = (changes: Partial<DetailsInput> = {}): DetailsInput => ({
  idempotencyKey: randomUUID(),
  stationIds: ["pc-01"],
  startsAt: start.toISOString(),
  endsAt: new Date(start.getTime() + 2 * hour).toISOString(),
  controllers: null,
  name: "Lina",
  phone: phoneX,
  whatsapp: true,
  login: { username: "lina.k", password },
  locale: "en",
  ...changes,
});
const choice = (stationIds = ["pc-01"]) => {
  const { startsAt, endsAt, controllers } = details();
  return { stationIds, startsAt, endsAt, controllers };
};
const seats = (n: number) => [`pc-${String(n).padStart(2, "0")}`];
const refused = (reason: string, stations: string[] = []) => ({ ok: false, reason, stations });
async function sent(changes: Partial<DetailsInput> = {}) {
  const answer = await bookWithDetails(details(changes));
  if (!answer.ok) throw new Error(`Not sent: ${answer.reason}`);
  return answer.id;
}
const one = async (sql: string, params: unknown[] = []) =>
  (await db.admin<Record<string, unknown>>(sql, params)).rows[0];
const booking = (id: string) => one("select * from public.bookings where id = $1", [id]);
const profile = (id: string) => one("select * from public.profiles where id = $1", [id]);
const login = (id: string) => one("select * from private.pc_logins where booking_id = $1", [id]);
const staff = async () => (await db.createPerson("staff")).id;
async function confirm(id: string) {
  expect(await decide(await staff(), id, "confirm")).toBe("approved");
}
async function customer(changes: string = "full_name = 'Omar', phone_e164 = '+970599000001'") {
  const { id } = await db.createPerson();
  await db.admin(`update public.profiles set ${changes} where id = $1`, [id]);
  return id;
}

describe("a guest", () => {
  it("holds the seats, books them, and gets a request that waits for staff", async () => {
    const held = await openDetails(choice());
    expect(held).toEqual({ ok: true, expiresAt: expect.any(String) });
    const id = await sent({ name: "  Lina  ", phone: "0591234567" });
    expect(await booking(id)).toMatchObject({
      status: "requested",
      profile_id: null,
      customer_name: "Lina",
      customer_phone: phoneX,
    });
    const { rows } = await db.admin("select kind::text from public.station_occupancy");
    expect(rows).toEqual([{ kind: "booking" }]);
    expect(await db.admin("select from public.ggleap_outbox")).toMatchObject({ rows: [] });
  });

  it("gets a secret that no script reads, and that the database only knows as a hash", async () => {
    // A browser that sent none gets one.
    here.jar.clear();
    await openDetails(choice());
    const cookie = here.jar.get(browserCookie);
    expect(cookie?.value).toMatch(/^[\w-]{43}$/);
    expect(cookie?.options).toEqual({
      httpOnly: true,
      secure: false,
      sameSite: "lax",
      path: "/",
      maxAge: 30 * 24 * 60 * 60,
    });
    await sent();
    expect(here.jar.get(browserCookie)?.value).toBe(cookie?.value);
    expect(await everythingStored()).not.toContain(cookie?.value);

    // On the real site the browser itself keeps it to this host and to https.
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://glitch.test");
    goTo(visitor());
    here.jar.clear();
    await (await import("./actions")).openDetails(choice(seats(2)));
    expect(here.jar.get(`__Host-${browserCookie}`)?.options).toMatchObject({
      secure: true,
      path: "/",
    });
  });

  it("books without a hold, when the seats are free", async () => {
    await sent();
  });

  it("without the cookie nothing is held, sent or counted, and the next press works", async () => {
    const lina = visitor();
    goTo(lina);
    for (const [n, act] of [
      () => openDetails(choice()),
      () => bookWithDetails(details()),
    ].entries()) {
      // A browser that blocks cookies, however often it asks.
      for (let press = 0; press < 25; press++) {
        lina.jar.clear();
        expect(await act()).toEqual(refused("cookies_needed"));
      }
      expect(await db.admin("select from public.station_occupancy")).toMatchObject({ rows: [] });
      expect(await db.admin("select from public.bookings")).toMatchObject({ rows: [] });
      expect(await db.admin("select from private.rate_limits")).toMatchObject({ rows: [] });
      expect(await act()).toMatchObject({ ok: true });
      if (n === 0) await db.admin(`${cleanSlate} delete from private.rate_limits;`);
    }
    // Signed in, too.
    const omar = visitor();
    omar.jar.clear();
    signIn(await customer(), omar);
    goTo(omar);
    expect(await openDetails(choice(seats(2)))).toEqual(refused("cookies_needed"));
    expect(await openDetails(choice(seats(2)))).toMatchObject({ ok: true });
  });

  it("whose first answer is lost can still send, and hears of the request", async () => {
    const input = details();
    // The answers never arrive, and with them no cookie.
    const kept = new Map(here.jar);
    await openDetails(choice());
    expect(await bookWithDetails(input)).toMatchObject({ ok: true });
    here.jar = kept;
    expect(await findRequest(input.idempotencyKey)).toMatchObject({ status: "found" });
    expect(await bookWithDetails(input)).toMatchObject({ ok: true });
  });

  it("gives the seats back by leaving, and only their own", async () => {
    const [lina, omar] = [visitor(), visitor()];
    goTo(lina);
    await openDetails(choice());
    goTo(omar);
    await closeDetails();
    expect(await openDetails(choice())).toEqual(refused("station_taken", ["pc-01"]));
    expect(await bookWithDetails(details())).toEqual(refused("station_taken", ["pc-01"]));
    goTo(lina);
    await closeDetails();
    goTo(omar);
    expect(await openDetails(choice())).toMatchObject({ ok: true });
  });

  it("has one hold: the next one takes its place", async () => {
    await openDetails(choice(seats(1)));
    await openDetails(choice(seats(2)));
    const { rows } = await db.admin("select station_id from public.station_occupancy");
    expect(rows).toEqual([{ station_id: "pc-02" }]);
  });

  it.each<[string, Partial<DetailsInput>, string[]]>([
    ["no name", { name: "  " }, ["name"]],
    ["a phone in words", { phone: "call me" }, ["phone"]],
    [
      "nothing right",
      { name: "", phone: "", login: { username: "a b", password: "12345" } },
      ["name", "phone", "username", "password"],
    ],
    ["no login", { login: null }, ["username", "password"]],
  ])("%s: hears at which field", async (_case, changes, fields) => {
    expect(await bookWithDetails(details(changes))).toEqual({
      ok: false,
      reason: "invalid_details",
      fields,
      stations: [],
    });
    expect(await db.admin("select from public.bookings")).toMatchObject({ rows: [] });
  });

  it("has a clean name everywhere, and a retry is the same request with either spelling", async () => {
    const [typed, clean] = ["\u202eLina\r\n\u200fK\u200b\t", "Lina K"];
    const account = await customer();
    for (const [n, signedIn] of [false, true].entries()) {
      const who = visitor();
      if (signedIn) signIn(account, who);
      goTo(who);
      const input = details({ name: typed, stationIds: seats(n + 1) });
      const both = await Promise.all([
        bookWithDetails(input),
        bookWithDetails({ ...input, name: clean }),
      ]);
      expect(both[0]).toMatchObject({ ok: true });
      expect(both[1]).toEqual(both[0]);
      expect(await booking(both[0].ok ? both[0].id : "")).toMatchObject({ customer_name: clean });
      expect(await profile(account)).toMatchObject({ full_name: signedIn ? clean : "Omar" });
    }
    const input = details({ name: "\u202e\u200b", stationIds: seats(3) });
    expect(await bookWithDetails(input)).toMatchObject({ fields: ["name"] });
  });

  it("whose account came with an unclean name books with the clean one", async () => {
    const who = visitor();
    signIn(await customer("full_name = E'Lina\\n\\u202EK', phone_e164 = '+970599000002'"), who);
    goTo(who);
    const answer = await createBooking({ ...choice(), idempotencyKey: randomUUID() });
    expect(await booking(answer.ok ? answer.id : "")).toMatchObject({ customer_name: "Lina K" });

    const empty = visitor();
    signIn(await customer("full_name = E'\\u202E', phone_e164 = '+970599000003'"), empty);
    goTo(empty);
    expect(await createBooking({ ...choice(seats(2)), idempotencyKey: randomUUID() })).toEqual(
      refused("details_needed"),
    );
  });

  it("can't take the name of a booking, by which staff find it", async () => {
    const taken = await booking(await sent());
    goTo(visitor());
    const name = `${String(taken?.code)} Lina`;
    expect(await bookWithDetails(details({ name, stationIds: seats(2) }))).toEqual({
      ok: false,
      reason: "invalid_details",
      fields: ["name"],
      stations: [],
    });
  });

  it("can't send what our page does not", async () => {
    for (const more of [{ profileId: randomUUID() }, { holdKey: randomUUID() }, { locale: "fr" }]) {
      const input = { ...details(), ...more } as DetailsInput;
      expect(await bookWithDetails(input)).toEqual(refused("invalid"));
    }
    expect(await openDetails(undefined as never)).toEqual(refused("invalid"));
  });

  it("finds a request whose answer was lost, and does not send it twice", async () => {
    await openDetails(choice());
    const input = details();
    broken = "/book_stations";
    expect(await bookWithDetails(input)).toEqual(refused("unavailable"));
    expect(await findRequest(input.idempotencyKey)).toEqual({ status: "unavailable" });
    broken = "";
    const [first, second] = await Promise.all([bookWithDetails(input), bookWithDetails(input)]);
    expect(first).toMatchObject({ ok: true });
    expect(second).toEqual(first);
    const found = { status: "found", id: first.ok && first.id };
    expect(await findRequest(input.idempotencyKey)).toEqual(found);
    // Also after signing in, and with a corrected name.
    signIn(await customer(), { jar: here.jar, ip: "" });
    expect(await findRequest(input.idempotencyKey)).toEqual(found);
    expect(await bookWithDetails({ ...input, name: "Lina K" })).toEqual(first);
    goTo(visitor());
    await openDetails(choice(seats(2)));
    expect(await findRequest(input.idempotencyKey)).toEqual({ status: "none" });
    expect(await bookWithDetails(input)).toEqual(refused("key_reused"));
  });
});

describe("sent signed in, without an answer, and then the session ends", () => {
  const unavailable = { status: "unavailable", signIn: true };
  const none = { status: "none" };
  async function owner() {
    const id = await customer();
    const who = visitor();
    signIn(id, who);
    goTo(who);
    return { id, who };
  }

  it("is not known while staff have it; signing in tells, and it ends with the booking", async () => {
    const { id, who } = await owner();
    const input = details();
    const request = await sent(input);
    who.jar.delete(sessionCookieName);
    // Longer than the call could still land.
    await db.admin("delete from private.rate_limits");
    expect(await findRequest(input.idempotencyKey)).toEqual(unavailable);
    signIn(id, who);
    expect(await findRequest(input.idempotencyKey)).toEqual({ status: "found", id: request });

    who.jar.delete(sessionCookieName);
    await confirm(request);
    expect(await findRequest(input.idempotencyKey)).toEqual(unavailable);
    await db.as("server", "select public.cancel_booking($1, 'staff')", [request]);
    expect(await findRequest(input.idempotencyKey)).toEqual(none);
  });

  it("is `none` when the account is gone, and for any other browser", async () => {
    const { id, who } = await owner();
    const input = details();
    await sent(input);
    goTo(visitor());
    expect(await findRequest(input.idempotencyKey)).toEqual(none);
    goTo(who);
    who.jar.delete(sessionCookieName);
    await db.admin("delete from auth.users where id = $1", [id]);
    await db.admin("delete from private.rate_limits");
    expect(await findRequest(input.idempotencyKey)).toEqual(none);
  });

  it.each([
    ["the details screen", (input: DetailsInput) => bookWithDetails(input)],
    [
      "the map",
      ({ idempotencyKey }: DetailsInput) => createBooking({ ...choice(), idempotencyKey }),
    ],
  ])("is not known while the call from %s may still land, and no longer", async (_from, send) => {
    const { who } = await owner();
    const input = details();
    broken = "/book_stations";
    expect(await send(input)).toEqual(refused("unavailable"));
    broken = "";
    who.jar.delete(sessionCookieName);
    expect(await findRequest(input.idempotencyKey)).toEqual(unavailable);
    expect(await findRequest(input.idempotencyKey)).toEqual(unavailable);
    await db.admin(
      `update private.rate_limits
       set hits = array(select hit - interval '31 seconds' from unnest(hits) as hit)`,
    );
    expect(await findRequest(input.idempotencyKey)).toEqual(none);
  });

  it("does not ask a guest, or whoever is signed in, to sign in", async () => {
    const input = details();
    for (const signedIn of [false, true]) {
      if (signedIn) await owner();
      broken = "/book_stations";
      await bookWithDetails(input);
      broken = "";
      expect(await findRequest(input.idempotencyKey)).toEqual({ status: "unavailable" });
    }
  });

  it("is `none` at once after a clear no", async () => {
    const { who } = await owner();
    const input = details({ endsAt: new Date(start.getTime() + 23 * hour).toISOString() });
    expect(await bookWithDetails(input)).toEqual(refused("length_not_allowed"));
    who.jar.delete(sessionCookieName);
    expect(await findRequest(input.idempotencyKey)).toEqual(none);
  });

  it("without a cookie and a session the second question has an answer", async () => {
    here.jar.clear();
    expect(await findRequest(randomUUID())).toEqual({ status: "unavailable" });
    expect(await findRequest(randomUUID())).toEqual(none);
  });
});

describe("the account that the screen showed", () => {
  it("is another one now: nothing is sent, counted or saved, whatever else is wrong", async () => {
    const [shown, now] = [await customer(), await customer("full_name = 'Sami'")];
    const who = visitor();
    signIn(now, who);
    goTo(who);
    await openDetails(choice());
    const before = await everythingStored();
    for (const account of [shown, null]) {
      for (const changes of [{}, { name: "", phone: "", login: null }]) {
        expect(await bookWithDetails(details({ account, ...changes }))).toEqual(
          refused("account_changed"),
        );
      }
    }
    expect(await everythingStored()).toBe(before);
    expect(await sent({ account: now })).toEqual(expect.any(String));
    expect(await profile(shown)).toMatchObject({ full_name: "Omar", contact_phone_e164: null });
  });

  it("is not compared when the screen was unsure, or when nobody is signed in", async () => {
    const id = await customer();
    const who = visitor();
    signIn(id, who);
    goTo(who);
    expect(await booking(await sent())).toMatchObject({ profile_id: id });
    for (const [n, account] of [id, null, undefined].entries()) {
      goTo(visitor());
      const request = await sent({ account, stationIds: seats(n + 2) });
      expect(await booking(request)).toMatchObject({ profile_id: null });
    }
  });

  it("is an id, null or left out", async () => {
    for (const account of ["", "1", 1, {}]) {
      const input = { ...details(), account } as DetailsInput;
      expect(await bookWithDetails(input)).toEqual(refused("invalid"));
    }
  });
});

/** Every row of every table of ours, as text. */
async function everythingStored(): Promise<string> {
  const { rows } = await db.admin<{ name: string }>(
    `select format('%I.%I', n.nspname, c.relname) as name
     from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where c.relkind in ('r', 'p') and n.nspname in ('public', 'private', 'auth', 'net', 'vault')`,
  );
  expect(rows.length).toBeGreaterThan(20);
  const texts: string[] = [];
  for (const { name } of rows) {
    const found = await db.admin<{ line: string }>(`select t::text as line from ${name} t`);
    texts.push(...found.rows.map(({ line }) => line));
  }
  return texts.join("\n");
}

describe("a typed phone that is somebody's", () => {
  /** What the number X has, before a guest types it. */
  const situations: [string, () => Promise<unknown>][] = [
    ["nothing at all", async () => {}],
    ["an account", () => customer(`phone_e164 = '${phoneX}', phone_verified_at = now()`)],
    [
      "a paused account",
      () => customer(`phone_e164 = '${phoneX}', booking_paused_until = now() + interval '9 days'`),
    ],
    ["a contact phone", () => customer(`contact_phone_e164 = '${phoneX}'`)],
    [
      "a waiting request",
      async () => {
        goTo(visitor());
        await sent({ stationIds: seats(9) });
      },
    ],
    [
      "two open bookings",
      async () => {
        const owner = visitor();
        signIn(await customer(`full_name = 'Owner', phone_e164 = '${phoneX}'`), owner);
        goTo(owner);
        for (const n of [8, 9]) await confirm(await sent({ stationIds: seats(n) }));
      },
    ],
  ];

  it("changes no answer of the screen, whatever the number has", async () => {
    const answers: unknown[] = [];
    for (const [, prepare] of situations) {
      await db.admin(`${cleanSlate} delete from private.rate_limits;
        update public.profiles set phone_e164 = null, contact_phone_e164 = null`);
      await prepare();
      const guest = visitor();
      goTo(guest);
      const opened = await openDetails(choice());
      const booked = await bookWithDetails(details());
      const again = await openDetails(choice(seats(2)));
      const second = await bookWithDetails(details({ stationIds: seats(2) }));
      const id = booked.ok ? booked.id : "";
      const page = await customerRequest(id);
      answers.push([
        opened.ok,
        booked.ok,
        again.ok || { ...again, waitingId: again.waitingId === id },
        second.ok || ("waitingId" in second && { ...second, waitingId: second.waitingId === id }),
        page.status === "ready" && Object.keys(page.request).sort(),
        page.status === "ready" && page.request.state,
      ]);
    }
    expect(answers).toHaveLength(6);
    expect(answers[0]).toMatchObject([
      true,
      true,
      { reason: "request_waiting", waitingId: true },
      { reason: "request_waiting", waitingId: true },
      expect.any(Array),
      "waiting",
    ]);
    for (const answer of answers) expect(answer).toEqual(answers[0]);
  });

  it("the owner of the number can still book, signed in and as a guest elsewhere", async () => {
    for (const n of [1, 2]) {
      goTo(visitor());
      await sent({ stationIds: seats(n) });
    }
    const owner = visitor();
    signIn(await customer(`full_name = 'Owner', phone_e164 = '${phoneX}'`), owner);
    goTo(owner);
    expect(
      await createBooking({ ...choice(seats(3)), idempotencyKey: randomUUID() }),
    ).toMatchObject({ ok: true });
    goTo(visitor());
    await sent({ stationIds: seats(4) });
  });

  it("signed in, it is saved only as a contact, with the same answer as a free number", async () => {
    const other = await customer(`full_name = 'Owner', phone_e164 = '${phoneX}'`);
    const before = await profile(other);
    const answers = [];
    for (const [n, phone] of [phoneX, "+970591230000"].entries()) {
      const id = await customer("full_name = null");
      const who = visitor();
      signIn(id, who);
      goTo(who);
      const answer = await bookWithDetails(
        details({ phone, stationIds: seats(n + 1), whatsapp: false }),
      );
      answers.push({ ...answer, id: "id" });
      expect(await profile(id)).toMatchObject({
        full_name: "Lina",
        phone_e164: null,
        phone_verified_at: null,
        contact_phone_e164: phone,
        whatsapp_opt_in: false,
        whatsapp_asked: true,
      });
    }
    expect(answers[0]).toEqual(answers[1]);
    expect(answers[0]).toEqual({ ok: true, id: "id" });
    expect(await profile(other)).toEqual(before);
  });

  it("a guest saves nothing on any profile", async () => {
    const id = await customer(`phone_e164 = '${phoneX}'`);
    const before = await profile(id);
    await sent();
    expect(await profile(id)).toEqual(before);
  });

  it("staff see the pause of the number's account, and what WhatsApp needs", async () => {
    await customer(`phone_e164 = '${phoneX}', booking_paused_until = '2099-01-01T00:00:00Z'`);
    const id = await sent({ whatsapp: false });
    const page = async () => {
      const sql = "select private.requests_page(now()) as answer";
      const { rows } = await db.admin<{ answer: unknown }>(sql);
      return requestsData.parse(rows[0]?.answer);
    };
    expect((await page()).waiting).toMatchObject([
      {
        id,
        pausedUntil: "2099-01-01T00:00:00.000Z",
        customerLocale: "en",
        whatsappOptIn: false,
        phoneVerified: false,
      },
    ]);
    await confirm(id);
    expect((await page()).recent).toMatchObject([
      {
        id,
        customerPhone: phoneX,
        customerLocale: "en",
        whatsappOptIn: false,
        login: "preparing",
      },
    ]);
  });
});

describe("one waiting request", () => {
  it("of an account, from whichever browser", async () => {
    const id = await customer();
    const [phone, laptop] = [visitor(), visitor()];
    for (const each of [phone, laptop]) signIn(id, each);
    goTo(phone);
    const first = await sent();
    goTo(laptop);
    const waiting = { ...refused("request_waiting"), waitingId: first };
    expect(await openDetails(choice(seats(2)))).toEqual(waiting);
    expect(await bookWithDetails(details({ stationIds: seats(2) }))).toEqual(waiting);
    expect(await createBooking({ ...choice(seats(2)), idempotencyKey: randomUUID() })).toEqual(
      waiting,
    );
  });

  it("of a browser, also after signing in there", async () => {
    const first = await sent();
    signIn(await customer(), { jar: here.jar, ip: "" });
    expect(await openDetails(choice(seats(2)))).toEqual({
      ...refused("request_waiting"),
      waitingId: first,
    });
  });

  it("names no request that this browser may not open", async () => {
    const who = visitor();
    signIn(await customer(), who);
    goTo(who);
    await sent();
    who.jar.delete(sessionCookieName);
    expect(await openDetails(choice(seats(2)))).toEqual(refused("request_waiting"));
  });

  it("two calls at the same moment make one", async () => {
    await openDetails(choice());
    const answers = await Promise.all(
      [1, 2].map((n) => bookWithDetails(details({ stationIds: seats(n) }))),
    );
    expect(answers.filter(({ ok }) => ok)).toHaveLength(1);
    expect(answers.find(({ ok }) => !ok)).toMatchObject({ reason: "request_waiting" });
  });

  it("does not count one that is out of time but not ended yet", async () => {
    const first = await sent();
    await db.admin(
      "update public.bookings set request_expires_at = now() - interval '1 second' where id = $1",
      [first],
    );
    expect(await booking(first)).toMatchObject({ status: "requested" });
    await sent({ stationIds: seats(2) });
  });

  it("does not stop a booking from going back to staff while another waits", async () => {
    const first = await sent();
    await confirm(first);
    const second = await sent({ stationIds: seats(2) });
    await db.admin("select private.back_to_request($1, now())", [first]);
    expect(await booking(first)).toMatchObject({ status: "requested" });
    expect(await booking(second)).toMatchObject({ status: "requested" });
    expect(await login(first)).toMatchObject({ state: "waiting" });
  });
});

describe("many people on one address", () => {
  const wifi = "203.0.113.5";
  const full = refused("address_full");
  async function fill(count = 12) {
    const people = Array.from({ length: count }, () => visitor(wifi));
    for (const [n, each] of people.entries()) {
      goTo(each);
      expect(await openDetails(choice(seats(n + 1)))).toMatchObject({ ok: true });
    }
    return people;
  }
  const newcomer = (n = 20) => {
    goTo(visitor(wifi));
    return openDetails(choice(seats(n)));
  };

  it("twelve get through, and the thirteenth hears it, until they sign in", async () => {
    const people = await fill();
    expect(await newcomer()).toEqual(full);
    expect(await bookWithDetails(details({ stationIds: seats(20) }))).toEqual(full);
    // Those who have a place keep it: another seat, and then the request.
    for (const [n, each] of people.entries()) {
      goTo(each);
      expect(await openDetails(choice(seats(n + 1)))).toMatchObject({ ok: true });
    }
    goTo(people[0] ?? visitor());
    await sent();
    goTo(visitor());
    await sent({ stationIds: seats(21) });

    const late = visitor(wifi);
    goTo(late);
    expect(await openDetails(choice(seats(20)))).toEqual(full);
    signIn(await customer(), late);
    expect(await openDetails(choice(seats(20)))).toMatchObject({ ok: true });
    await sent({ stationIds: seats(20) });
  }, 30_000);

  it("a place is free again after leaving, after the time, and after the answer", async () => {
    await db.admin("update public.settings set max_guests_per_address = 1");
    const [first] = await fill(1);
    if (!first) throw new Error("Nobody");
    expect(await newcomer()).toEqual(full);
    goTo(first);
    await closeDetails();
    expect(await newcomer()).toMatchObject({ ok: true });

    await db.admin("update public.station_occupancy set expires_at = now()");
    goTo(first);
    const id = await sent();
    expect(await newcomer()).toEqual(full);
    await confirm(id);
    expect(await newcomer()).toMatchObject({ ok: true });
  });

  it("signed-in customers take no place, and the address is forgotten in the end", async () => {
    await db.admin("update public.settings set max_guests_per_address = 1");
    const who = visitor(wifi);
    signIn(await customer(), who);
    goTo(who);
    await sent();
    expect(await newcomer()).toMatchObject({ ok: true });
    const id = await sent({ stationIds: seats(20) });
    const address = "select address from private.booking_senders where booking_id = $1";
    expect((await one(address, [id]))?.address).toMatch(/^[\da-f]{64}$/);
    await decide(await staff(), id, "refuse");
    expect(await one(address, [id])).toEqual({ address: null });
    await db.as("server", "select public.delete_expired_holds()");
    expect(await db.admin("select from private.hold_senders")).toMatchObject({ rows: [] });
  });

  it("IPv6 counts by network", async () => {
    await db.admin("update public.settings set max_guests_per_address = 1");
    goTo(visitor("2001:db8:1:2::1"));
    await openDetails(choice());
    goTo(visitor("2001:db8:1:2:ffff::9"));
    expect(await openDetails(choice(seats(2)))).toEqual(full);
    goTo(visitor("2001:db8:1:3::1"));
    expect(await openDetails(choice(seats(2)))).toMatchObject({ ok: true });
  });

  it("requests are still counted for each browser and each address", async () => {
    const tooLong = () => details({ endsAt: new Date(start.getTime() + 23 * hour).toISOString() });
    for (let person = 0; person < 12; person++) {
      goTo(visitor(wifi));
      for (let n = 0; n < 5; n++) {
        expect(await bookWithDetails(tooLong())).toEqual(refused("length_not_allowed"));
      }
      expect(await bookWithDetails(tooLong())).toEqual(refused("too_many_requests"));
    }
    // A new browser, on the same address.
    const late = visitor(wifi);
    goTo(late);
    expect(await bookWithDetails(details())).toEqual(refused("too_many_requests"));
    expect(await openDetails(choice())).toMatchObject({ ok: true });
    await closeDetails();
    // Guests use up nothing of what the signed-in customers there have.
    signIn(await customer(), late);
    await sent();
  }, 40_000);

  it("guests who open the screen all the time don't stop a signed-in customer", async () => {
    for (let n = 0; n < 120; n++) {
      if (n % 20 === 0) goTo(visitor(wifi));
      expect(await openDetails(choice())).not.toMatchObject({ reason: "too_many_requests" });
    }
    const late = visitor(wifi);
    goTo(late);
    expect(await openDetails(choice(seats(2)))).toEqual(refused("too_many_requests"));
    signIn(await customer(), late);
    expect(await openDetails(choice(seats(2)))).toMatchObject({ ok: true });
  }, 40_000);
});

describe("the seats of guests on one address", () => {
  const wifi = "203.0.113.5";
  const full = refused("address_full");
  const some = (from: number, count: number) =>
    Array.from({ length: count }, (_, n) => seats(from + n)).flat();

  it("twelve guests with two seats each fit, and book them", async () => {
    const people = Array.from({ length: 12 }, () => visitor(wifi));
    for (const [n, each] of people.entries()) {
      goTo(each);
      expect(await openDetails(choice(some(n * 2 + 1, 2)))).toMatchObject({ ok: true });
    }
    for (const [n, each] of people.entries()) {
      goTo(each);
      await sent({ stationIds: some(n * 2 + 1, 2) });
    }
  }, 30_000);

  it("three with ten seats don't; a hold that changes counts only its new choice", async () => {
    const [one, two, three] = [visitor(wifi), visitor(wifi), visitor(wifi)];
    goTo(one);
    expect(await openDetails(choice(some(1, 10)))).toMatchObject({ ok: true });
    goTo(two);
    expect(await openDetails(choice(some(11, 10)))).toMatchObject({ ok: true });
    goTo(three);
    expect(await openDetails(choice(some(21, 10)))).toEqual(full);
    expect(await bookWithDetails(details({ stationIds: some(21, 5) }))).toEqual(full);
    expect(await openDetails(choice(some(21, 4)))).toMatchObject({ ok: true });
    expect(await openDetails(choice(some(21, 5)))).toEqual(full);
    goTo(two);
    expect(await openDetails(choice(some(25, 10)))).toMatchObject({ ok: true });
    await sent({ stationIds: some(25, 10) });

    // An account is not stopped, and takes none of the seats.
    signIn(await customer(), three);
    goTo(three);
    expect(await openDetails(choice(some(11, 10)))).toMatchObject({ ok: true });
  });

  it("are free again after leaving, after the time, and after staff's answer", async () => {
    await db.admin("update public.settings set max_guest_seats_per_address = 4");
    const [one, two] = [visitor(wifi), visitor(wifi)];
    const open = (who: Visitor, from: number, count: number) => {
      goTo(who);
      return openDetails(choice(some(from, count)));
    };
    expect(await open(one, 1, 4)).toMatchObject({ ok: true });
    expect(await open(two, 5, 1)).toEqual(full);
    goTo(one);
    await closeDetails();
    expect(await open(two, 5, 4)).toMatchObject({ ok: true });
    expect(await open(one, 1, 1)).toEqual(full);
    await db.admin("update public.station_occupancy set expires_at = now()");
    expect(await open(one, 1, 4)).toMatchObject({ ok: true });
    const id = await sent({ stationIds: some(1, 4) });
    expect(await open(two, 5, 1)).toEqual(full);
    await decide(await staff(), id, "refuse");
    expect(await open(two, 5, 4)).toMatchObject({ ok: true });
  });
});

describe("the page of a request", () => {
  const notFound = { status: "not_found" };
  const signedOut = { status: "signed_out" };

  it("of a guest opens in that browser only, signed in or not", async () => {
    const lina = visitor();
    goTo(lina);
    const id = await sent();
    expect(await customerRequest(id)).toMatchObject({ status: "ready", request: { login: null } });

    goTo(visitor());
    for (const secret of ["none", "of its own"]) {
      if (secret === "none") here.jar.clear();
      else goTo(visitor());
      for (const each of [id, randomUUID(), "1", ""]) {
        expect(await customerRequest(each)).toEqual(signedOut);
      }
    }
    for (const role of ["customer", "staff", "owner"] as const) {
      const other = visitor();
      signIn((await db.createPerson(role)).id, other);
      goTo(other);
      expect(await customerRequest(id)).toEqual(notFound);
      expect(await customerRequest(randomUUID())).toEqual(notFound);
    }
    signIn(await customer(), lina);
    goTo(lina);
    expect(await customerRequest(id)).toMatchObject({ status: "ready" });
  });

  it("of an account opens for that account only, not for the browser", async () => {
    const id = await customer();
    const who = visitor();
    signIn(id, who);
    goTo(who);
    const request = await sent();
    const elsewhere = visitor();
    signIn(id, elsewhere);
    goTo(elsewhere);
    expect(await customerRequest(request)).toMatchObject({ status: "ready" });
    goTo(who);
    who.jar.delete(sessionCookieName);
    expect(await customerRequest(request)).toEqual(signedOut);
    // Nor when the account is gone and the booking belongs to nobody any more.
    await db.admin("delete from auth.users where id = $1", [id]);
    expect(await booking(request)).toMatchObject({ profile_id: null });
    expect(await customerRequest(request)).toEqual(signedOut);
  });

  it("tells about the login only after the yes, in words for the customer", async () => {
    const id = await sent();
    const shown = async () => {
      const answer = await customerRequest(id);
      return answer.status === "ready" ? answer.request.login : answer.status;
    };
    expect(await shown()).toBeNull();
    await confirm(id);
    expect(await shown()).toEqual({ state: "preparing", username: "lina.k" });
    for (const [state, says] of [
      ["ready", "ready"],
      ["name_taken", "at_counter"],
      ["failed", "at_counter"],
    ]) {
      await db.admin(
        "update private.pc_logins set state = $2, password = null where booking_id = $1",
        [id, state],
      );
      expect(await shown()).toEqual({ state: says, username: "lina.k" });
    }
  });
});

describe("the PC password", () => {
  it("is nowhere in plain text: no table, no log, no answer", async () => {
    const answers: unknown[] = [];
    const id = await customer();
    const who = visitor();
    signIn(id, who);
    for (const [n, each] of [visitor(), who].entries()) {
      goTo(each);
      answers.push(await openDetails(choice(seats(n + 1))));
      answers.push(await bookWithDetails(details({ stationIds: seats(n + 1) })));
    }
    goTo(visitor());
    broken = "/book_stations";
    answers.push(await bookWithDetails(details({ stationIds: seats(3) })));
    broken = "";
    await db.admin(`create function public.leak() returns trigger language plpgsql as
      $$ begin raise exception 'Row (%)', new; end $$;
      create trigger leak before insert on private.pc_logins for each row
      execute function public.leak()`);
    goTo(visitor());
    answers.push(await bookWithDetails(details({ stationIds: seats(4) })));
    expect(answers.slice(-2)).toEqual([refused("unavailable"), refused("unavailable")]);
    expect(logged).toHaveBeenCalledTimes(2);

    const everything = [
      await everythingStored(),
      JSON.stringify(logged.mock.calls),
      JSON.stringify(answers),
    ].join("\n");
    expect(everything).toContain("lina.k");
    for (const form of [
      password,
      Buffer.from(password).toString("base64").replace(/=+$/, ""),
      Buffer.from(password).toString("hex"),
    ]) {
      expect(everything.toLowerCase()).not.toContain(form.toLowerCase());
    }
  });

  it.each<[string, (id: string) => Promise<unknown>]>([
    ["refused", async (id) => decide(await staff(), id, "refuse")],
    ["cancelled", async (id) => expect(await cancelMyBooking(id)).toEqual({ ok: true })],
    [
      "expired",
      async (id) => {
        await db.admin("update public.settings set sync_enabled = false");
        await db.admin(
          "update public.bookings set request_expires_at = now() - interval '1 minute' where id = $1",
          [id],
        );
        await db.as("server", "select public.end_expired_requests()");
      },
    ],
    [
      "failed",
      async (id) => {
        await confirm(id);
        await db.admin("update public.bookings set status = 'failed' where id = $1", [id]);
      },
    ],
  ])("is erased with the answer when the request is %s", async (status, end) => {
    const id = await sent();
    expect(await login(id)).toMatchObject({ state: "waiting", password: expect.any(String) });
    await end(id);
    expect(await booking(id)).toMatchObject({ status });
    expect(await login(id)).toMatchObject({ state: "failed", password: null });
  });

  it("is erased within a day of the answer, whatever else stands still", async () => {
    const { rows } = await db.admin("select command from cron.job where jobname = $1", [
      "forget-passwords",
    ]);
    expect(rows).toEqual([{ command: "select private.forget_passwords(now())" }]);
    const id = await sent();
    await confirm(id);
    const forget = (hours: number) =>
      db.admin(`select private.forget_passwords(now() + interval '${hours} hours')`);
    await forget(23);
    expect(await login(id)).toMatchObject({ state: "preparing" });
    await forget(23.6);
    expect(await login(id)).toMatchObject({ state: "failed", password: null });
  });
});

describe("what the details screen starts with", () => {
  it("nobody, somebody with a ggLeap user, and nobody when it can't be asked", async () => {
    const signedOut = { signedIn: null, needsLogin: true };
    expect(await detailsStart()).toEqual(signedOut);
    const who = visitor();
    const account = await customer("full_name = 'Omar', contact_phone_e164 = '+970591111111'");
    signIn(account, who);
    goTo(who);
    expect(await detailsStart()).toEqual({
      signedIn: {
        id: account,
        label: expect.any(String),
        name: "Omar",
        phone: "+970591111111",
      },
      needsLogin: true,
    });
    await db.admin("update public.profiles set ggleap_user_uuid = gen_random_uuid()");
    expect(await detailsStart()).toMatchObject({ needsLogin: false });
    // Then no login is asked for, and one that is sent all the same is left out.
    const id = await sent();
    expect(await login(id)).toBeUndefined();
    for (const path of ["/user", "/profiles"]) {
      broken = path;
      expect(await detailsStart()).toEqual({ ...signedOut, unsure: true });
    }
    // Supabase refuses this session: that is an answer.
    broken = "";
    signIn(randomUUID(), who);
    expect(await detailsStart()).toEqual(signedOut);
  });

  it("a contact phone is enough for booking from the sheet, and the proven one comes first", async () => {
    const id = await customer("full_name = 'Omar', contact_phone_e164 = '+970591111111'");
    const who = visitor();
    signIn(id, who);
    goTo(who);
    const book = async (n: number) => {
      const answer = await createBooking({ ...choice(seats(n)), idempotencyKey: randomUUID() });
      if (!answer.ok) throw new Error(answer.reason);
      await confirm(answer.id);
      return booking(answer.id);
    };
    expect(await book(1)).toMatchObject({ customer_phone: "+970591111111" });
    await db.admin("update public.profiles set phone_e164 = '+970592222222' where id = $1", [id]);
    expect(await book(2)).toMatchObject({ customer_phone: "+970592222222" });
  });
});

const codeOf = async (id: string) => String((await booking(id))?.["code"]);
/** What a booking's link shows. */
const byCode = (code: string) => customerRequest(code);
const found = (id: string) => ({ status: "ready", request: { id } });

describe("a booking opened by its code", () => {
  it("is shown to the browser that sent it, also typed in lower case", async () => {
    const id = await sent();
    const code = await codeOf(id);
    expect(await byCode(code)).toMatchObject(found(id));
    expect(await byCode(code.toLowerCase())).toMatchObject(found(id));
  });

  it("is shown to the account it was made with, on any browser", async () => {
    const account = await customer();
    const who = visitor();
    signIn(account, who);
    goTo(who);
    const id = await sent({ account });
    const other = visitor();
    signIn(account, other);
    goTo(other);
    expect(await byCode(await codeOf(id))).toMatchObject(found(id));
  });

  it("looks to somebody else exactly like a code that nobody has", async () => {
    const code = await codeOf(await sent());
    const unknown = code === "ZZZZZZ" ? "YYYYYY" : "ZZZZZZ";
    goTo(visitor());
    for (const each of [code, unknown]) {
      expect(await byCode(each)).toEqual({ status: "signed_out" });
    }
    // Not even with the phone that the booking was made with.
    const who = visitor();
    signIn(await customer(`full_name = 'Lina', phone_e164 = '${phoneX}'`), who);
    goTo(who);
    for (const each of [code, unknown]) {
      expect(await byCode(each)).toEqual({ status: "not_found" });
    }
  });

  it("answers nothing for a text that is no code, and counts nothing", async () => {
    for (const text of ["", "unknown", "ABC1O0", "ABC 23", "' or 1=1"]) {
      expect(await byCode(text)).toEqual({ status: "signed_out" });
    }
    expect(await one("select count(*)::int as n from private.rate_limits")).toEqual({ n: 0 });
  });

  it("stops after 120 lookups from one address, and leaves the address by id alone", async () => {
    const id = await sent();
    const code = await codeOf(id);
    await byCode("ZZZZZZ");
    // As if 118 more had followed.
    await db.admin(`update private.rate_limits set hits = array_fill(now(), array[119])
      where key like 'booking:code-ip:%'`);
    expect(await byCode(code)).toMatchObject(found(id));
    expect(await byCode(code)).toEqual({ status: "unavailable" });
    expect(await customerRequest(id)).toMatchObject(found(id));
    here.headers.set("x-vercel-forwarded-for", "203.0.113.200");
    expect(await byCode(code)).toMatchObject(found(id));
  });
});

describe("POST /api/booking/find", () => {
  const site = "https://glitch.test";
  const post = (body: string, headers: Record<string, string> = { origin: site }) =>
    find(
      new Request(`${site}/api/booking/find`, {
        method: "POST",
        headers: { host: "glitch.test", "content-type": "application/json", ...headers },
        body,
      }),
    );
  async function answered(body: string, status = 200, headers?: Record<string, string>) {
    const response = await post(body, headers);
    expect(response.status).toBe(status);
    expect(response.headers.get("cache-control")).toBe("no-store");
    return response.json() as Promise<unknown>;
  }
  const asking = (key: string) => JSON.stringify({ key });

  it("says whether the request with this key arrived", async () => {
    const input = details();
    expect(await answered(asking(input.idempotencyKey))).toEqual({ status: "none" });
    const id = await sent(input);
    expect(await answered(asking(input.idempotencyKey))).toEqual({ status: "found", id });
    expect(await answered(asking("no key"))).toEqual({ status: "none" });
    goTo(visitor());
    expect(await answered(asking(input.idempotencyKey))).toEqual({ status: "none" });
  });

  it("is unsure when the database gives no answer, or the body can't be read", async () => {
    broken = "/own_booking";
    expect(await answered(asking(randomUUID()))).toEqual({ status: "unavailable" });
    for (const body of ["", "{", "null", "{}"]) {
      expect(await answered(body, 400)).toEqual({ status: "unavailable" });
    }
  });

  it.each([
    ["no origin", {}],
    ["another site", { origin: "https://evil.test" }],
    ["an opaque origin", { origin: "null" }],
  ])("refuses a call with %s", async (_, headers) => {
    const input = details();
    await sent(input);
    expect(await answered(asking(input.idempotencyKey), 403, headers)).toEqual({
      status: "unavailable",
    });
  });
});
