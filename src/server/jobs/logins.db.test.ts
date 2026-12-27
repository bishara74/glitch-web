// @vitest-environment node
// Making the ggLeap account that was asked for with a booking: our jobs, the real client and the real
// SQL against the fake ggLeap, on one clock.
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { lockPassword } from "@/server/booking/login-secret";
import { newPhone, type BookArguments } from "@/server/booking/testing/calls";
import { setUpTestDatabase, type TestDatabase } from "@/server/db/testing/database";
import { testEnv } from "../../../tests/e2e/test-env";
import { createLogins } from "./logins";
import { loginTask, type LoginsStore } from "./logins-store";
import { createSyncWorld, linkEverything, MINUTE, SECOND } from "./testing/sync-world";

const db = setUpTestDatabase();
const password = "Bethlehem-Secret-77";

beforeEach(async () => {
  for (const [name, value] of Object.entries(testEnv)) vi.stubEnv(name, value);
  await linkEverything(db);
});
afterEach(() => vi.unstubAllEnvs());

/** The functions of 0013_guest_requests.sql on the test's clock. */
function testLoginsStore(on: TestDatabase, clock: { time: number }): LoginsStore {
  const at = () => new Date(clock.time).toISOString();
  const ask = async (sql: string, params: unknown[]) =>
    (await on.as<{ answer: unknown }>("server", sql, params)).rows[0]?.answer;
  return {
    claim: async () =>
      loginTask.parse(await ask("select public.claim_login($1) as answer", [at()])),
    goesOut: async ({ bookingId, claim }) =>
      (await ask("select public.login_goes_out($1, $2) as answer", [bookingId, claim])) === true,
    settle: async ({ bookingId, claim }, result) =>
      void (await ask("select public.settle_login($1, $2, $3::jsonb, $4) as answer", [
        bookingId,
        claim,
        JSON.stringify(result),
        at(),
      ])),
  };
}

function setUp() {
  const world = createSyncWorld(db);
  const { clock, db: turns } = world;
  const store = testLoginsStore(turns, clock);
  const logins = createLogins({ api: world.api, store, startTimer: clock.startTimer });
  const all = [world.outbox.job, world.sync, world.live, logins.job];

  async function login(id: string) {
    const sql = "select * from private.pc_logins where booking_id = $1";
    return (await turns.admin<Record<string, unknown>>(sql, [id])).rows[0] ?? {};
  }
  /** Puts the database's own clock, which the trigger reads, on the test's. */
  const dueNow = () =>
    turns.admin(
      "update private.pc_logins set next_attempt_at = $1 where state = 'preparing' and attempts = 0",
      [new Date(clock.time).toISOString()],
    );
  return {
    ...world,
    store,
    logins,
    login,
    /** A guest asks for seats and an account. */
    async ask(username: string, changes: Partial<BookArguments> = {}) {
      const key = randomUUID();
      return world.request({
        key,
        username,
        password: lockPassword(password, key),
        browser: randomUUID(),
        address: randomUUID(),
        ...changes,
      });
    },
    /** Staff say yes, and the booking is in ggLeap. */
    async confirmed(id: string) {
      const { id: staff } = await turns.createPerson("staff");
      expect(await world.decide(staff, id, "confirm")).toBe("approved");
      expect(await world.outbox.sendNow(id)).toEqual({ status: "confirmed" });
      await dueNow();
    },
    dueNow,
    async minute(times = 1) {
      for (let n = 0; n < times * 2; n++) {
        clock.time += 30 * SECOND;
        await world.tick(logins.job);
      }
    },
    everything: () => world.tick(...all),
    async user(username: string) {
      const answer = await world.api.getUserDetails(
        { Username: username },
        { priority: "interactive" },
      );
      return answer.ok ? answer.data.User : null;
    },
    created: () => world.count("users/create"),
    checked: () => world.count("users/check-username"),
  };
}

const ready = { state: "ready", password: null };

it("nothing goes to ggLeap before staff's yes, and the booking goes first", async () => {
  const world = setUp();
  const { id } = await world.ask("lina.k", { name: "Lina Abu Khalil", phone: "+970591234567" });
  await world.minute(3);
  expect([await world.checked(), await world.created()]).toEqual([0, 0]);
  expect(await world.inGgleap()).toEqual([]);

  const { id: staff } = await world.db.createPerson("staff");
  await world.decide(staff, id, "confirm");
  // Yes, but ggLeap has no booking yet.
  await world.minute();
  expect([await world.checked(), await world.created()]).toEqual([0, 0]);
  expect(await world.outbox.sendNow(id)).toEqual({ status: "confirmed" });
  await world.dueNow();
  await world.minute();
  expect(await world.login(id)).toMatchObject({ ...ready, last_error: null });
  expect(await world.row(id)).toMatchObject({ status: "confirmed" });
  expect(await world.user("lina.k")).toMatchObject({
    FirstName: "Lina",
    LastName: "Abu Khalil",
    Phone: "+970591234567",
  });
  await world.minute(3);
  expect(await world.created()).toBe(1);
});

it("entering it in ggLeap is a yes too", async () => {
  const world = setUp();
  const { id, code } = await world.ask("lina.k");
  await world.staffBook({
    Name: `${code} Lina`,
    Machines: ["00000000-0000-4000-8001-000000000001"],
  });
  await world.tick(world.sync);
  expect(await world.row(id)).toMatchObject({ status: "confirmed", confirmed_in_ggleap: true });
  await world.dueNow();
  // The list of a later day was just read, and that goes first.
  await world.minute(2);
  expect(await world.login(id)).toMatchObject(ready);
});

describe("after the yes", () => {
  async function approved(username = "lina.k", changes: Partial<BookArguments> = {}) {
    const world = setUp();
    const { id } = await world.ask(username, changes);
    await world.confirmed(id);
    return { world, id };
  }
  const stillConfirmed = async (world: ReturnType<typeof setUp>, id: string) => {
    expect(await world.row(id)).toMatchObject({ status: "confirmed" });
    expect(await world.inGgleap()).toHaveLength(1);
  };

  it("a name that somebody has is taken, and stays theirs", async () => {
    const { world, id } = await approved("glitch_test");
    await world.minute();
    expect(await world.login(id)).toMatchObject({ state: "name_taken", password: null });
    expect(await world.created()).toBe(0);
    await stillConfirmed(world, id);
  });

  it("a clear refusal ends it, without a word of ggLeap's about the customer", async () => {
    const { world, id } = await approved();
    await world.control("fail", { endpoint: "users/create", status: 400, count: 1 });
    await world.minute();
    const login = await world.login(id);
    expect(login).toMatchObject({ state: "failed", password: null });
    expect(String(login.last_error)).toMatch(/^validation, /);
    await world.minute(3);
    expect(await world.created()).toBe(1);
    await stillConfirmed(world, id);
  });

  it("a lost answer: the name that is there then is ours", async () => {
    const { world, id } = await approved();
    await world.control("drop-response", { endpoint: "users/create", count: 1 });
    await world.minute();
    expect(await world.login(id)).toMatchObject({ state: "preparing", tried: true });
    await world.minute();
    expect(await world.login(id)).toMatchObject(ready);
    expect(await world.created()).toBe(1);
    await stillConfirmed(world, id);
  });

  it("without an answer it is given up after 30 minutes, with a few tries", async () => {
    const { world, id } = await approved();
    await world.control("fail", { endpoint: "users/create", status: 500, count: 100 });
    await world.minute(29);
    expect(await world.login(id)).toMatchObject({ state: "preparing" });
    await world.minute(11);
    expect(await world.login(id)).toMatchObject({ state: "failed", password: null });
    const tries = await world.created();
    expect(tries).toBeGreaterThan(3);
    expect(tries).toBeLessThan(12);
    await world.minute(10);
    expect(await world.created()).toBe(tries);
    await stillConfirmed(world, id);
  }, 30_000);

  it("a password that can't be opened any more is given up at once", async () => {
    const { world, id } = await approved();
    vi.unstubAllEnvs();
    for (const [name, value] of Object.entries(testEnv)) vi.stubEnv(name, value);
    await world.db.admin("update private.pc_logins set password = 'v1.AAAA'");
    await world.minute();
    expect(await world.login(id)).toMatchObject({ state: "failed", password: null });
    expect(await world.created()).toBe(0);
  });

  it("a server that dies after sending leaves a mark, so the name counts as ours", async () => {
    const { world, id } = await approved();
    const { settle } = world.store;
    world.store.settle = (task, result, signal) =>
      result.kind === "free" ? settle(task, result, signal) : Promise.reject(new Error("gone"));
    await world.minute();
    world.store.settle = settle;
    expect(await world.login(id)).toMatchObject({ state: "preparing", tried: true });
    await world.minute(2);
    expect(await world.login(id)).toMatchObject(ready);
    expect(await world.created()).toBe(1);
  });

  it("cancelled meanwhile: nothing is made, and the password is gone", async () => {
    const { world, id } = await approved();
    await world.cancel(id);
    await world.minute(2);
    expect(await world.login(id)).toMatchObject({ state: "failed", password: null });
    expect(await world.created()).toBe(0);
  });

  it("never logs or keeps the password", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { world, id } = await approved();
    await world.control("fail", { endpoint: "users/create", status: 500, count: 1 });
    await world.minute();
    await world.control("drop-response", { endpoint: "users/create", count: 1 });
    await world.minute(4);
    expect(await world.login(id)).toMatchObject(ready);
    const { rows } = await world.db.admin(
      `select t::text from private.pc_logins t union all select t::text from public.gg_sync_state t
       union all select t::text from public.ggleap_outbox t
       union all select t::text from public.audit_log t`,
    );
    const seen = JSON.stringify([rows, world.logs, error.mock.calls]);
    expect(seen).toContain("users/create");
    expect(seen).not.toContain(password);
    error.mockRestore();
  });
});

describe("whose name it is", () => {
  it("one this customer has from us already is ready without a call", async () => {
    const world = setUp();
    const first = await world.ask("lina.k", { browser: "lina" });
    await world.confirmed(first.id);
    await world.minute();
    const checks = await world.checked();
    const second = await world.ask("Lina.K", { browser: "lina", stations: ["pc-02"] });
    await world.confirmed(second.id);
    await world.minute();
    expect(await world.login(second.id)).toMatchObject(ready);
    expect(await world.checked()).toBe(checks);

    const other = await world.ask("lina.k", { browser: "omar", stations: ["pc-03"] });
    await world.confirmed(other.id);
    await world.minute();
    expect(await world.login(other.id)).toMatchObject({ state: "name_taken" });
  });

  it("two who ask for one name at the same time: only one gets it, also after a lost answer", async () => {
    const world = setUp();
    const [one, two] = [
      await world.ask("lina.k"),
      await world.ask("LINA.K", { stations: ["pc-02"] }),
    ];
    await world.confirmed(one.id);
    await world.confirmed(two.id);
    await world.control("drop-response", { endpoint: "users/create", count: 1 });
    await world.minute(6);
    const states = [await world.login(one.id), await world.login(two.id)].map(({ state }) => state);
    expect(states.sort()).toEqual(["name_taken", "ready"]);
    expect(await world.created()).toBe(1);
  });

  it("the account that booked remembers its ggLeap user, and keeps one it has", async () => {
    const world = setUp();
    const { id: profile } = await world.db.createPerson();
    const { id: other } = await world.db.createPerson();
    const known = randomUUID();
    const phone = newPhone();
    const [mine, theirs] = [
      await world.ask("lina.k", { profile, phone }),
      await world.ask("omar.k", { profile: other, stations: ["pc-02"] }),
    ];
    await world.confirmed(mine.id);
    await world.confirmed(theirs.id);
    await world.db.admin(
      "update public.profiles set ggleap_user_uuid = $2, ggleap_username = 'old' where id = $1",
      [other, known],
    );
    // The id comes from a second question when the answer to the first create is lost.
    await world.control("drop-response", { endpoint: "users/create", count: 1 });
    await world.minute(6);
    expect([(await world.login(mine.id)).state, (await world.login(theirs.id)).state]).toEqual([
      "ready",
      "ready",
    ]);
    const { rows } = await world.db.admin<Record<string, unknown>>(
      "select ggleap_user_uuid as uuid, ggleap_username as name from public.profiles where id = any($1) order by ggleap_username",
      [[profile, other]],
    );
    const user = await world.user("lina.k");
    expect(rows).toEqual([
      { uuid: user?.Uuid, name: "lina.k" },
      { uuid: known, name: "old" },
    ]);
  });
});

describe("the calls to ggLeap", () => {
  /** What the sync does in 24 minutes, with one booking of today and one of Sunday deleted in ggLeap. */
  async function deletions(accounts: number) {
    await linkEverything(db);
    const world = setUp();
    const day = 24 * 60 * MINUTE;
    const booked = async (username: string, n: number, later = 0) => {
      const { id } = await world.ask(username, {
        stations: [`pc-${String(n).padStart(2, "0")}`],
        startsAt: new Date(world.evening.startsAt.getTime() + later),
        endsAt: new Date(world.evening.endsAt.getTime() + later),
      });
      await world.confirmed(id);
      return id;
    };
    const gone = [await booked("gone.1", 1), await booked("gone.2", 2, 4 * day)];
    await world.db.admin("update private.pc_logins set state = 'failed', password = null");
    const ids: string[] = [];
    for (let n = 1; n <= accounts; n++) ids.push(await booked(`player.${n}`, n + 2));
    // The jobs start a while later, and the accounts are due once they run.
    world.clock.time += 5 * MINUTE + 15 * SECOND;
    await world.dueNow();
    world.clock.time -= 15 * SECOND;
    await world.db.admin("update private.gg_auth set jwt = null, fetched_at = null");
    const began = world.clock.time;
    const steps: unknown[] = [];
    for (let n = 0; n < 48; n++) {
      if (n === 5) {
        for (const id of gone) {
          await world.staffChange(String((await world.row(id)).ggleap_booking_uuid), {
            dropped: true,
          });
        }
      }
      world.clock.time = began + n * 30 * SECOND;
      await world.everything();
      const { rows } = await world.db.admin<Record<string, unknown>>(
        "select near_at, far_at, far_next from private.booking_sync",
      );
      const states = [];
      for (const id of gone) states.push((await world.row(id)).status);
      const errors = [];
      for (const job of ["live", "bookings", "logins"]) errors.push(await world.lastError(job));
      const since = (at: unknown) => (at instanceof Date ? (at.getTime() - began) / MINUTE : at);
      const { near_at, far_at, far_next } = rows[0] ?? {};
      steps.push([n / 2, since(near_at), since(far_at), String(far_next), ...states, ...errors]);
    }
    const logins = [];
    for (const id of ids) logins.push((await world.login(id)).state);
    return { steps, ready: logins.filter((state) => state === "ready").length };
  }

  it("change nothing of the sync, however many accounts wait: a deleted booking frees its seat as fast", async () => {
    const { steps } = await deletions(0);
    expect(String(steps.at(-1))).toMatch(/cancelled,cancelled/);
    const busy = await deletions(12);
    expect(busy.steps).toEqual(steps);
    // They go on all the same.
    expect(busy.ready).toBeGreaterThanOrEqual(3);
  }, 60_000);

  it("go to the booking that starts first, and one that keeps failing does not hold up the others", async () => {
    const world = setUp();
    const day = 24 * 60 * MINUTE;
    const { startsAt, endsAt } = world.evening;
    const tomorrow = await world.ask("tomorrow.1", {
      startsAt: new Date(startsAt.getTime() + day),
      endsAt: new Date(endsAt.getTime() + day),
    });
    await world.confirmed(tomorrow.id);
    world.clock.time += MINUTE;
    const tonight = await world.ask("tonight.1", { stations: ["pc-02"] });
    await world.confirmed(tonight.id);
    // Tomorrow's has waited longer.
    await world.db.admin(
      "update private.pc_logins set next_attempt_at = next_attempt_at - interval '1 minute' where booking_id = $1",
      [tomorrow.id],
    );
    await world.minute();
    expect(await world.login(tonight.id)).toMatchObject(ready);
    expect(await world.login(tomorrow.id)).toMatchObject({ state: "preparing", attempts: 0 });
    await world.minute();
    expect(await world.login(tomorrow.id)).toMatchObject(ready);

    const [failing, later] = [
      await world.ask("failing.1", { stations: ["pc-03"] }),
      await world.ask("later.1", {
        stations: ["pc-04"],
        startsAt: new Date(startsAt.getTime() + day),
        endsAt: new Date(endsAt.getTime() + day),
      }),
    ];
    await world.confirmed(failing.id);
    await world.confirmed(later.id);
    // Only the first name breaks at ggLeap: the check of it never gets an answer.
    const { checkUsername } = world.api;
    world.api.checkUsername = (input, options) =>
      input.Username === "failing.1"
        ? Promise.resolve({ ok: false, error: { kind: "server", message: "never" } })
        : checkUsername(input, options);
    await world.minute(6);
    expect(await world.login(failing.id)).toMatchObject({ state: "preparing" });
    expect(await world.login(later.id)).toMatchObject(ready);
  });

  it("wait for their turn without using up the 30 minutes of tries", async () => {
    const world = setUp();
    const { id } = await world.ask("lina.k");
    await world.confirmed(id);
    await world.control("fail", { endpoint: "users/create", status: 500, count: 1 });
    await world.minute();
    expect(await world.login(id)).toMatchObject({ state: "preparing", attempts: 1 });
    // Bookings go first for an hour.
    const { id: other } = await world.book({ stations: ["pc-05"] });
    for (let n = 0; n < 60; n++) {
      await world.db.admin(
        "update public.ggleap_outbox set next_attempt_at = $2 where booking_id = $1",
        [other, new Date(world.clock.time + MINUTE).toISOString()],
      );
      await world.minute();
    }
    expect(await world.login(id)).toMatchObject({ state: "preparing", attempts: 1 });
    expect(await world.outbox.sendNow(other)).toEqual({ status: "confirmed" });
    await world.minute(2);
    expect(await world.login(id)).toMatchObject(ready);
  }, 30_000);

  it("give way to a booking that waits to be sent", async () => {
    const world = setUp();
    const { id } = await world.ask("lina.k");
    await world.confirmed(id);
    await world.book({ stations: ["pc-05"] });
    await world.tick(world.logins.job);
    expect(await world.checked()).toBe(0);
    await world.minute();
    expect(await world.checked()).toBe(0);
    await world.tick(world.outbox.job);
    await world.minute();
    expect(await world.login(id)).toMatchObject(ready);
  });

  it("stay within the background's share while several accounts are made", async () => {
    const world = setUp();
    // The jobs have run for a while.
    await world.everything();
    const ids: string[] = [];
    for (let n = 1; n <= 4; n++) {
      const { id } = await world.ask(`player.${n}`, { stations: [`pc-0${n}`] });
      await world.confirmed(id);
      ids.push(id);
      for (let half = 0; half < 2; half++) {
        world.clock.time += 30 * SECOND;
        await world.everything();
      }
    }
    const errors: string[] = [];
    const far = "select far_at from private.booking_sync";
    const daysRead = new Set<unknown>();
    for (let n = 0; n < 40; n++) {
      world.clock.time += 30 * SECOND;
      await world.everything();
      for (const job of ["live", "bookings", "outbox", "logins"]) {
        const error = await world.lastError(job);
        if (error) errors.push(`${n / 2} ${job}: ${error}`);
      }
      daysRead.add(String((await world.db.admin<{ far_at: Date }>(far)).rows[0]?.far_at));
    }
    expect(errors).toEqual([]);
    // The later days are still read, too.
    expect(daysRead.size).toBeGreaterThan(5);
    for (const id of ids) expect(await world.login(id)).toMatchObject(ready);
  }, 30_000);
});
