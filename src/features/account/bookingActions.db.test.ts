// @vitest-environment node
// My bookings and cancelling: the reader and the action, whole, on the test database. What the
// database itself answers is in src/server/booking/cancel.db.test.ts.
import { randomBytes, randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { thisBrowser } from "@/server/booking/browser";
import { customerBookings } from "@/server/booking/customer-bookings";
import { customerRequest } from "@/server/booking/customer-request";
import { bookingCalls, cleanSlate, hour, type BookArguments } from "@/server/booking/testing/calls";
import { dataApi } from "@/server/db/testing/data-api";
import { setUpTestDatabase } from "@/server/db/testing/database";
import { cookieValue, sessionCookieName, sessionEnding } from "@/server/db/testing/fake-session";
import { createSyncWorld, inTurns, linkEverything } from "@/server/jobs/testing/sync-world";
import { testEnv } from "../../../tests/e2e/test-env";
import { cancelMyBooking } from "./bookingActions";

type Cookie = { value: string };
const { here } = vi.hoisted(() => ({ here: { jar: new Map<string, Cookie>() } }));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: async () => {},
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-vercel-forwarded-for": "198.51.100.1" }),
  cookies: async () => ({
    getAll: () => [...here.jar].map(([name, { value }]) => ({ name, value })),
    get: (name: string) => here.jar.get(name),
    set: (name: string, value: string) => void here.jar.set(name, { value }),
  }),
}));

const db = inTurns(setUpTestDatabase());
const { clock, booked, approve, occupied } = bookingCalls(db);
const minute = 60_000;
const logged = vi.fn();
let calls: string[] = [];
let broken = "";
let start: Date;

/** Somebody's browser. With an account, that one is signed in there. */
const visitor = (account?: string) => {
  const jar = new Map([["glitch-browser", { value: randomBytes(32).toString("base64url") }]]);
  if (account) signIn(account, jar);
  return jar;
};
const signIn = (id: string, jar = here.jar) =>
  jar.set(sessionCookieName, { value: cookieValue(sessionEnding(3600, "token", id)) });
const signOut = (jar = here.jar) => jar.delete(sessionCookieName);
const account = async () => (await db.createPerson()).id;

beforeEach(async () => {
  [calls, broken] = [[], ""];
  for (const [name, value] of Object.entries(testEnv)) vi.stubEnv(name, value);
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost:3000");
  vi.stubEnv("VERCEL", "1");
  vi.stubGlobal(
    "fetch",
    dataApi(db, {
      secretKey: testEnv.SUPABASE_SECRET_KEY,
      unreachable(path) {
        calls.push(path);
        return broken !== "" && path.endsWith(broken);
      },
    }),
  );
  vi.spyOn(console, "error").mockImplementation(logged);
  logged.mockReset();
  clock.now = new Date();
  await db.admin(`${cleanSlate} delete from private.rate_limits;`);
  await db.admin("update public.settings set max_active_bookings = 20");
  const { rows } = await db.admin<{ start: string }>(
    "select to_json(private.center_moment(private.business_day(now(), null) + 1, 18 * 60, null)) as start",
  );
  start = new Date(rows[0]?.start ?? "");
  here.jar = visitor();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const seat = (n: number) => `pc-${String(n).padStart(2, "0")}`;
/** A request from the browser in use, for the account that is signed in there if any. */
async function sent(
  n: number,
  profile: string | null = null,
  changes: Partial<BookArguments> = {},
) {
  const mark = (await thisBrowser())?.mark ?? null;
  const { id } = await booked({
    stations: [seat(n)],
    startsAt: start,
    endsAt: new Date(start.getTime() + 2 * hour),
    profile,
    browser: mark,
    address: profile ? null : randomUUID(),
    ...changes,
  });
  return id;
}
async function confirmed(n: number, profile: string | null = null) {
  const id = await sent(n, profile);
  await approve(id);
  await db.admin("update public.bookings set status = 'confirmed' where id = $1", [id]);
  return id;
}
/** Puts the start this far from now. */
const startsIn = (id: string, ms: number) =>
  db.admin(
    `update public.bookings set starts_at = now() + $2::int * interval '1 second',
       ends_at = now() + $2::int * interval '1 second' + interval '2 hours' where id = $1`,
    [id, ms / 1000],
  );
const setStatus = (id: string, status: string) =>
  db.admin(
    `update public.bookings set status = $2::public.booking_status,
       cancelled_at = case $2 when 'cancelled' then now() end,
       cancelled_by = case $2 when 'cancelled' then 'staff'::public.booking_canceller end,
       refusal_reason = case $2 when 'refused' then 'other'::public.request_refusal end
     where id = $1`,
    [id, status],
  );
const statusOf = async (id: string) =>
  (
    await db.admin<{ status: string }>("select status::text from public.bookings where id = $1", [
      id,
    ])
  ).rows[0]?.status;
/** The first fault is the answer, and the other calls of that moment still use the connection. */
const settled = async () => {
  await wait(50);
  await db.admin("select 1");
};
const refused = (reason: string) => ({ ok: false, reason });
async function listed() {
  const answer = await customerBookings();
  if (answer.status !== "ready") throw new Error(`Not listed: ${answer.status}`);
  return {
    ...answer,
    upcoming: answer.upcoming.map(({ id }) => id),
    past: answer.past.map(({ id }) => id),
  };
}

describe("my bookings", () => {
  it("are the account's and this browser's own; signed out, only the browser's", async () => {
    const lina = await account();
    here.jar = visitor();
    const asGuest = await sent(1);
    await approve(asGuest);
    signIn(lina);
    const signedIn = await sent(2, lina);
    const jar = here.jar;
    expect(await listed()).toMatchObject({ isSignedIn: true, upcoming: expect.any(Array) });
    expect((await listed()).upcoming.sort()).toEqual([asGuest, signedIn].sort());

    signOut();
    expect(await listed()).toMatchObject({ isSignedIn: false, upcoming: [asGuest], past: [] });

    // The account on another browser, and somebody else, signed in or not.
    here.jar = visitor(lina);
    expect((await listed()).upcoming).toEqual([signedIn]);
    for (const other of [visitor(), visitor(await account())]) {
      here.jar = other;
      expect(await listed()).toMatchObject({ upcoming: [], past: [] });
    }
    // Somebody else on the browser that sent both.
    here.jar = jar;
    signIn(await account());
    expect((await listed()).upcoming).toEqual([asGuest]);
  });

  it("need a session or our cookie, and a fault says nothing about either", async () => {
    here.jar = new Map();
    expect(await customerBookings()).toEqual({ status: "signed_out" });
    here.jar = visitor(await account());
    for (const path of ["/own_bookings", "/stations", "/user"]) {
      broken = path;
      expect(await customerBookings()).toEqual({ status: "unavailable" });
      await settled();
    }
    expect(logged.mock.calls.every(([, name]) => /^[A-Za-z]+$/.test(String(name)))).toBe(true);
  });

  it("are read in one call, each as its own page shows it", async () => {
    const lina = await account();
    signIn(lina);
    const ids = [await confirmed(1, lina), await confirmed(2, lina), await sent(3, lina)];
    await setStatus(ids[1] ?? "", "completed");
    calls = [];
    const answer = await customerBookings();
    expect(calls.filter((path) => /booking/.test(path))).toEqual(["/rest/v1/rpc/own_bookings"]);
    if (answer.status !== "ready") throw new Error(answer.status);
    expect(answer.cutoffMinutes).toBe(45);
    const all = [...answer.upcoming, ...answer.past];
    expect(all).toHaveLength(3);
    for (const request of all) {
      expect(await customerRequest(request.id)).toEqual({
        status: "ready",
        request: { ...request, asOf: expect.any(String) },
      });
    }
  });

  it("to come: soonest first. The rest: newest first, 50 at most", async () => {
    const lina = await account();
    signIn(lina);
    const [late, soon, arrived, over, expired] = [
      await confirmed(1, lina),
      await confirmed(2, lina),
      await confirmed(3, lina),
      await confirmed(4, lina),
      await confirmed(5, lina),
    ];
    await startsIn(late, 20 * hour);
    await startsIn(soon, 2 * hour);
    await startsIn(arrived, -hour);
    await setStatus(arrived, "checked_in");
    // Nobody has closed it yet.
    await startsIn(over, -3 * hour);
    await setStatus(expired, "expired");
    const lists = await listed();
    expect(lists.upcoming).toEqual([arrived, soon, late]);
    expect(lists.past).toEqual([expired, over]);

    await db.admin(
      `insert into public.bookings (code, profile_id, customer_name, customer_phone, device,
         station_ids, starts_at, ends_at, idempotency_key, status, cancelled_at, cancelled_by)
       select private.new_booking_code(), $1, 'Lina', '+970591111111', 'pc', '{pc-09}',
         now() - n * interval '1 day', now() - n * interval '1 day' + interval '1 hour',
         gen_random_uuid(), 'cancelled', now(), 'customer' from generate_series(1, 60) n`,
      [lina],
    );
    const { past } = await listed();
    expect(past).toHaveLength(50);
    expect(past.slice(0, 2)).toEqual([expired, over]);
  });
});

describe("what a booking says about cancelling", () => {
  const cancelOf = async (id: string) => {
    const answer = await customerRequest(id);
    return answer.status === "ready" ? answer.request.cancel : answer.status;
  };

  it("open, too late, closed", async () => {
    const waiting = await sent(1);
    expect(await cancelOf(waiting)).toEqual({ state: "open", until: null });
    await approve(waiting);
    const until = new Date(start.getTime() - 45 * minute).toISOString();
    expect(await cancelOf(waiting)).toEqual({ state: "open", until });
    await startsIn(waiting, 44 * minute);
    expect(await cancelOf(waiting)).toEqual({ state: "too_late", until: expect.any(String) });
    await setStatus(waiting, "checked_in");
    expect(await cancelOf(waiting)).toEqual({ state: "closed", until: null });
  });
});

describe("cancelling mine", () => {
  it("frees the seats at once, and again it is still ok", async () => {
    const id = await sent(1);
    expect(await cancelMyBooking(id)).toEqual({ ok: true });
    expect(await occupied()).toEqual([]);
    expect(await cancelMyBooking(id)).toEqual({ ok: true });
    expect(await listed()).toMatchObject({ upcoming: [], past: [id] });
  });

  it("works for whom the list shows it to, and for nobody else", async () => {
    const [lina, sami] = [await account(), await account()];
    // Whoever has proven the typed phone is still somebody else.
    await db.admin(
      `update public.profiles set phone_e164 = '+970591111111', phone_verified_at = now()
       where id = $1`,
      [sami],
    );
    const guest = here.jar;
    const asGuest = await sent(1, null, { phone: "+970591111111" });
    await approve(asGuest);
    signIn(lina);
    const signedIn = await sent(2, lina, { phone: "+970591111111" });
    signOut();

    for (const other of [visitor(), visitor(sami), new Map<string, Cookie>()]) {
      here.jar = other;
      for (const id of [asGuest, signedIn, randomUUID()]) {
        expect(await cancelMyBooking(id)).toEqual(refused("not_found"));
      }
    }
    here.jar = guest;
    expect(await cancelMyBooking(signedIn)).toEqual(refused("not_found"));
    // The guest signs in: on another browser it is not theirs, on this one it is.
    here.jar = visitor(lina);
    expect(await cancelMyBooking(asGuest)).toEqual(refused("not_found"));
    expect(await occupied()).toHaveLength(2);
    expect(await cancelMyBooking(signedIn)).toEqual({ ok: true });
    here.jar = guest;
    signIn(lina);
    expect(await cancelMyBooking(asGuest)).toEqual({ ok: true });
    expect(await occupied()).toEqual([]);
  });

  it("until the cutoff that the settings say, and not once it is over", async () => {
    const [id, next] = [await confirmed(1), await confirmed(2)];
    await startsIn(id, 45 * minute - 1000);
    expect(await cancelMyBooking(id)).toEqual(refused("too_late"));
    await startsIn(next, 45 * minute + 1000);
    expect(await cancelMyBooking(next)).toEqual({ ok: true });
    await db.admin("update public.settings set cancel_cutoff_minutes = 10");
    expect(await cancelMyBooking(id)).toEqual({ ok: true });

    for (const status of ["checked_in", "completed", "no_show", "refused", "expired", "failed"]) {
      const over = await confirmed(3);
      await setStatus(over, status);
      expect(await cancelMyBooking(over)).toEqual(refused("not_cancellable"));
      await db.admin("delete from public.bookings where id = $1", [over]);
    }
  });

  it("is 10 an hour for each customer, and then still says what is cancelled already", async () => {
    const [id, other] = [await confirmed(1), await confirmed(2)];
    expect(await cancelMyBooking(id)).toEqual({ ok: true });
    for (let n = 0; n < 9; n++) {
      expect(await cancelMyBooking(randomUUID())).toEqual(refused("not_found"));
    }
    expect(await cancelMyBooking(other)).toEqual(refused("too_many_requests"));
    expect(await cancelMyBooking(id)).toEqual({ ok: true });
    expect(await cancelMyBooking(randomUUID())).toEqual(refused("too_many_requests"));
    expect(await statusOf(other)).toBe("confirmed");

    const guest = here.jar;
    here.jar = visitor(await account());
    expect(await cancelMyBooking(randomUUID())).toEqual(refused("not_found"));
    here.jar = guest;
    await db.admin(
      `update private.rate_limits
       set hits = array(select hit - interval '61 minutes' from unnest(hits) as hit)`,
    );
    expect(await cancelMyBooking(other)).toEqual({ ok: true });
  });

  it("without an answer nobody knows, and the same call again is safe", async () => {
    const lina = await account();
    signIn(lina);
    const id = await sent(1, lina);
    for (const path of ["/cancel_booking", "/hit_rate_limit", "/user"]) {
      broken = path;
      expect(await cancelMyBooking(id)).toEqual(refused("unavailable"));
      await settled();
    }
    broken = "";
    expect(await cancelMyBooking(id)).toEqual({ ok: true });
    expect(logged.mock.calls.every(([, name]) => /^[A-Za-z]+$/.test(String(name)))).toBe(true);
  });

  it("asks nothing for what is no id", async () => {
    for (const id of ["", "K7M2PQ", null, { id: "x" }]) {
      expect(await cancelMyBooking(id as string)).toEqual(refused("not_found"));
    }
    expect(calls).toEqual([]);
  });

  it("also leaves ggLeap", async () => {
    await linkEverything(db);
    const world = createSyncWorld(db);
    world.clock.time = Date.now();
    const id = await sent(1);
    await approve(id);
    expect(await world.outbox.sendNow(id)).toEqual({ status: "confirmed" });
    expect(await world.inGgleap()).toHaveLength(1);
    expect(await cancelMyBooking(id)).toEqual({ ok: true });
    expect(await occupied()).toEqual([]);
    await world.nextTick();
    expect(await world.inGgleap()).toEqual([]);
  });
});
