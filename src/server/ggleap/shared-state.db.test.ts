// @vitest-environment node
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { setUpTestDatabase } from "@/server/db/testing/database";
import { NOON, testStore, TestClock } from "./testing/world";

const db = setUpTestDatabase();
const SECOND = 1000;
const MINUTE = 60 * SECOND;

function setUp() {
  const clock = new TestClock();
  return { clock, store: testStore(db, clock) };
}
const day = "2026-12-23";
const setToday = (calls: number) =>
  db.admin("update private.gg_limiter set calls_today = $1, day = $2", [calls, day]);

describe("who may use the shared state", () => {
  const calls = [
    "select * from public.gg_acquire_token(gen_random_uuid())",
    "select public.gg_save_token(gen_random_uuid(), 'x')",
    "select public.gg_release_token(gen_random_uuid(), 'server')",
    "select * from public.gg_take_call('machines/get-all', 'interactive')",
    "select public.gg_pause('rate_limited')",
    "select public.hit_rate_limit('key', 1, '1 minute')",
  ];

  it.each(calls)("only the server: %s", async (sql) => {
    const owner = await db.createPerson("owner");
    for (const actor of ["anonymous", owner] as const) {
      await expect(db.as(actor, sql)).rejects.toMatchObject({ code: "42501" });
    }
    await expect(db.as("server", sql)).resolves.toBeDefined();
  });

  it.each(["gg_auth", "gg_limiter", "gg_calls", "rate_limits"])(
    "nobody reads private.%s, not even the server",
    async (table) => {
      const owner = await db.createPerson("owner");
      for (const actor of ["anonymous", "server", owner] as const) {
        const read = db.as(actor, `select * from private.${table}`);
        await expect(read).rejects.toMatchObject({ code: "42501" });
      }
    },
  );

  it("staff read the state of the jobs, customers see nothing, and nobody writes it directly", async () => {
    await db.admin("insert into public.gg_sync_state (job) values ('live')");
    const read = "select job from public.gg_sync_state";
    expect((await db.as(await db.createPerson("staff"), read)).count).toBe(1);
    expect((await db.as(await db.createPerson("customer"), read)).count).toBe(0);
    await expect(db.as("anonymous", read)).rejects.toMatchObject({ code: "42501" });
    expect((await db.as("server", read)).count).toBe(1);
    const writes = [
      "update public.gg_sync_state set last_error = 'x'",
      "insert into public.gg_sync_state (job) values ('other')",
      "delete from public.gg_sync_state",
    ];
    for (const actor of ["server", await db.createPerson("owner")] as const) {
      for (const write of writes) {
        await expect(db.as(actor, write)).rejects.toMatchObject({ code: "42501" });
      }
    }
  });
});

describe("the token lease", () => {
  it("gives the renewal to one caller and lets the other wait", async () => {
    const { store } = setUp();
    expect(await store.acquireToken(randomUUID())).toEqual({ verdict: "renew", jwt: null });
    expect(await store.acquireToken(randomUUID())).toEqual({ verdict: "wait" });
  });

  it("renews at 5 minutes, counted from the start of the sign-in", async () => {
    const { store, clock } = setUp();
    const [first, second] = [randomUUID(), randomUUID()];
    await store.acquireToken(first);
    clock.advance(6 * SECOND);
    await store.saveToken(first, "one");
    clock.time = NOON + 5 * MINUTE - 1;
    expect(await store.acquireToken(second)).toEqual({ verdict: "use", jwt: "one" });
    clock.time = NOON + 5 * MINUTE;
    expect(await store.acquireToken(second)).toEqual({ verdict: "renew", jwt: "one" });
    // The others go on with the old one meanwhile.
    expect(await store.acquireToken(randomUUID())).toEqual({ verdict: "use", jwt: "one" });
  });

  it("stops using a token half a minute before it ends", async () => {
    const { store, clock } = setUp();
    const lease = randomUUID();
    await store.acquireToken(lease);
    await store.saveToken(lease, "one");
    clock.time = NOON + 9.5 * MINUTE;
    expect(await store.acquireToken(randomUUID())).toEqual({ verdict: "renew", jwt: null });
  });

  it("moves on after 15 seconds, and then ignores the late token", async () => {
    const { store, clock } = setUp();
    const [dead, next] = [randomUUID(), randomUUID()];
    await store.acquireToken(dead);
    clock.advance(15 * SECOND - 1);
    expect(await store.acquireToken(next)).toEqual({ verdict: "wait" });
    clock.advance(1);
    expect(await store.acquireToken(next)).toEqual({ verdict: "renew", jwt: null });
    await store.saveToken(dead, "late");
    expect(await store.acquireToken(randomUUID())).toEqual({ verdict: "wait" });
    await store.saveToken(next, "good");
    expect(await store.acquireToken(randomUUID())).toEqual({ verdict: "use", jwt: "good" });
  });

  it("throws a rejected token away, but not a newer one", async () => {
    const { store } = setUp();
    const [first, second] = [randomUUID(), randomUUID()];
    await store.acquireToken(first);
    await store.saveToken(first, "one");
    expect(await store.acquireToken(second, "one")).toEqual({ verdict: "renew", jwt: null });
    await store.saveToken(second, "two");
    expect(await store.acquireToken(randomUUID(), "one")).toEqual({ verdict: "use", jwt: "two" });
  });

  it("answers `failed` for 5 seconds after a failed sign-in", async () => {
    const { store, clock } = setUp();
    const lease = randomUUID();
    await store.acquireToken(lease);
    await store.releaseToken(lease, "auth");
    clock.advance(5 * SECOND - 1);
    const retry_at = new Date(NOON + 5 * SECOND);
    const failed = { verdict: "failed", failure: "auth", retry_at };
    expect(await store.acquireToken(randomUUID())).toEqual(failed);
    clock.advance(1);
    expect(await store.acquireToken(randomUUID())).toEqual({ verdict: "renew", jwt: null });
  });
});

describe("giving the lease back", () => {
  it("without a reason lets the next caller sign in at once", async () => {
    const { store } = setUp();
    const lease = randomUUID();
    await store.acquireToken(lease);
    await store.releaseToken(lease, null);
    expect(await store.acquireToken(randomUUID())).toEqual({ verdict: "renew", jwt: null });
  });

  it.each(["server", null] as const)("with %j works only for its holder", async (failure) => {
    const { store } = setUp();
    await store.acquireToken(randomUUID());
    await store.releaseToken(randomUUID(), failure);
    expect(await store.acquireToken(randomUUID())).toEqual({ verdict: "wait" });
  });
});

it("after a 429 on the sign-in, later callers hear of the whole pause", async () => {
  const { store } = setUp();
  const lease = randomUUID();
  await store.acquireToken(lease);
  const retry_at = await store.pause("rate_limited");
  await store.releaseToken(lease, "rate_limited");
  expect(retry_at).toEqual(new Date(NOON + 62 * SECOND));
  const failed = { verdict: "failed", failure: "rate_limited", retry_at };
  expect(await store.acquireToken(randomUUID())).toEqual(failed);
});

describe("the call limiter", () => {
  const live = "machines/get-all";
  const auth = "authorization/public-api/auth";
  const refusedUntil = (ms: number) => ({ verdict: "rate_limited", retry_at: new Date(ms) });
  const granted = { verdict: "ok" };

  it("allows 20 calls, then none until the first is 62 seconds old", async () => {
    const { store, clock } = setUp();
    for (let i = 0; i < 20; i++) {
      expect(await store.takeCall(live, "interactive")).toEqual(granted);
      clock.advance(SECOND);
    }
    expect(await store.takeCall(live, "interactive")).toEqual(refusedUntil(NOON + 62 * SECOND));
    clock.time = NOON + 62 * SECOND - 1;
    expect((await store.takeCall(live, "interactive")).verdict).toBe("rate_limited");
    clock.advance(1);
    expect(await store.takeCall(live, "interactive")).toEqual(granted);
    // The window slides: only one place came free.
    expect((await store.takeCall(live, "interactive")).verdict).toBe("rate_limited");
  });

  it("allows background 10, and people the other 10", async () => {
    const { store } = setUp();
    const refused = refusedUntil(NOON + 62 * SECOND);
    for (let i = 0; i < 10; i++) {
      expect(await store.takeCall(live, "background")).toEqual(granted);
    }
    expect(await store.takeCall(live, "background")).toEqual(refused);
    for (let i = 0; i < 10; i++) {
      expect(await store.takeCall(live, "interactive")).toEqual(granted);
    }
    expect(await store.takeCall(live, "interactive")).toEqual(refused);
  });

  it("allows 5 sign-ins, which also count as calls", async () => {
    const { store } = setUp();
    for (let i = 0; i < 5; i++) expect(await store.takeCall(auth, "interactive")).toEqual(granted);
    expect((await store.takeCall(auth, "interactive")).verdict).toBe("rate_limited");
    for (let i = 0; i < 15; i++) expect(await store.takeCall(live, "interactive")).toEqual(granted);
    expect((await store.takeCall(live, "interactive")).verdict).toBe("rate_limited");
  });

  it("slows live polling to a minute and coins to 30 minutes from 8,500 calls", async () => {
    const { store, clock } = setUp();
    const coins = "coins/all-balances";
    await setToday(8498);
    // Calls 8,499 and 8,500 are still at full speed.
    for (let i = 0; i < 2; i++) expect(await store.takeCall(live, "background")).toEqual(granted);
    expect(await store.takeCall(live, "background")).toEqual(refusedUntil(NOON + 55 * SECOND));
    expect(await store.takeCall("consoles/get-all", "background")).toEqual(granted);
    expect(await store.takeCall(live, "interactive")).toEqual(granted);
    expect(await store.takeCall(coins, "background")).toEqual(granted);
    clock.advance(MINUTE);
    expect(await store.takeCall(live, "background")).toEqual(granted);
    expect(await store.takeCall(coins, "background")).toEqual(refusedUntil(NOON + 29 * MINUTE));
    clock.time = NOON + 30 * MINUTE;
    expect(await store.takeCall(coins, "background")).toEqual(granted);
    expect(await store.takeCall("bookings/get-bookings", "background")).toEqual(granted);
    expect(await store.takeCall("bookings/get-bookings", "background")).toEqual(granted);
  });

  it("from 9,500 calls leaves background only the sign-in and bookings every 5 minutes", async () => {
    const { store, clock } = setUp();
    const midnight = new Date("2026-12-24T00:00:00Z");
    const bookings = "bookings/get-bookings";
    const stopped = { verdict: "quota_exhausted", retry_at: midnight };
    await setToday(9499);
    expect(await store.takeCall("users/summaries", "background")).toEqual(granted);
    expect(await store.takeCall("users/summaries", "background")).toEqual(stopped);
    expect(await store.takeCall(live, "background")).toEqual(stopped);
    expect(await store.takeCall(auth, "background")).toEqual(granted);
    expect(await store.takeCall(bookings, "background")).toEqual(granted);
    clock.advance(4 * MINUTE);
    expect((await store.takeCall(bookings, "background")).verdict).toBe("rate_limited");
    clock.advance(MINUTE);
    expect(await store.takeCall(bookings, "background")).toEqual(granted);
    expect(await store.takeCall(live, "interactive")).toEqual(granted);
  });

  it("stops everyone at 10,000 calls, until midnight UTC", async () => {
    const { store, clock } = setUp();
    await setToday(9999);
    expect(await store.takeCall(live, "interactive")).toEqual(granted);
    const midnight = Date.parse("2026-12-24T00:00:00Z");
    clock.time = midnight - 1;
    expect(await store.takeCall(live, "interactive")).toEqual({
      verdict: "quota_exhausted",
      retry_at: new Date(midnight),
    });
    clock.advance(1);
    expect(await store.takeCall(live, "interactive")).toEqual(granted);
    const count = await db.admin("select calls_today::int as calls from private.gg_limiter");
    expect(count.rows).toEqual([{ calls: 1 }]);
  });

  it("counts the day in UTC, also when it is already tomorrow in Bethlehem", async () => {
    const { store, clock } = setUp();
    await setToday(10_000);
    // 00:30 on the 24th in Bethlehem.
    clock.time = Date.parse("2026-12-23T22:30:00Z");
    expect(await store.takeCall(live, "interactive")).toEqual({
      verdict: "quota_exhausted",
      retry_at: new Date("2026-12-24T00:00:00Z"),
    });
  });

  it("pauses everyone after a 429, and never shortens a pause", async () => {
    const { store, clock } = setUp();
    expect(await store.pause("quota_exhausted")).toEqual(new Date(NOON + 10 * MINUTE));
    expect(await store.pause("rate_limited")).toEqual(new Date(NOON + 10 * MINUTE));
    clock.advance(10 * MINUTE - 1);
    expect((await store.takeCall(live, "interactive")).verdict).not.toBe("ok");
    clock.advance(1);
    expect(await store.takeCall(live, "interactive")).toEqual(granted);
    expect(await store.pause("rate_limited")).toEqual(new Date(clock.now() + 62 * SECOND));
  });

  it("keeps calls for half an hour only", async () => {
    const { store, clock } = setUp();
    await store.takeCall(live, "interactive");
    clock.advance(36 * MINUTE);
    await store.takeCall(live, "interactive");
    const kept = await db.admin("select count(*)::int as calls from private.gg_calls");
    expect(kept.rows).toEqual([{ calls: 1 }]);
  });
});

describe("private.hit", () => {
  async function hit(key: string, seconds: number, limit = 2): Promise<boolean> {
    const { rows } = await db.admin<{ allowed: boolean }>(
      "select private.hit($1, $2, '1 minute', $3) as allowed",
      [key, limit, new Date(NOON + seconds * SECOND).toISOString()],
    );
    return rows[0]?.allowed ?? false;
  }

  it("allows so many in a sliding window, for each key", async () => {
    expect([await hit("a", 0), await hit("a", 30), await hit("a", 59)]).toEqual([
      true,
      true,
      false,
    ]);
    expect(await hit("b", 59)).toBe(true);
    // The refused one did not count, so the first place comes free after a minute.
    expect([await hit("a", 60), await hit("a", 61), await hit("a", 90)]).toEqual([
      true,
      false,
      true,
    ]);
  });

  it("forgets keys that ran out", async () => {
    await hit("old", 0);
    await hit("new", 61);
    const { rows } = await db.admin("select key from private.rate_limits");
    expect(rows).toEqual([{ key: "new" }]);
  });

  it("works for the server, with the database's own clock", async () => {
    const sql = "select public.hit_rate_limit('ip', 1, '1 minute') as allowed";
    expect((await db.as("server", sql)).rows).toEqual([{ allowed: true }]);
    expect((await db.as("server", sql)).rows).toEqual([{ allowed: false }]);
  });
});
