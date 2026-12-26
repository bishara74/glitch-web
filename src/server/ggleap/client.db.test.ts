// @vitest-environment node
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it, vi } from "vitest";
import { setUpTestDatabase } from "@/server/db/testing/database";
import { runTick, type Job } from "@/server/jobs/tick";
import { fakeIds } from "../../../tools/fake-ggleap/seed";
import { AUTH_TOKEN, createWorld, NOON } from "./testing/world";

const db = setUpTestDatabase();
const MINUTE = 60_000;
const AUTH = "authorization/public-api/auth";
const person = { priority: "interactive" } as const;
const job = { priority: "background" } as const;

const newBooking = (Name: string) => ({
  Booking: {
    Name,
    Start: "2026-12-23T18:00:00Z",
    Duration: 60,
    Machines: [fakeIds.machine(7)],
    UserUuid: fakeIds.testUser,
  },
});
/** A client whose ggLeap answers every call but the sign-in with this. */
function answeringWith(makeAnswer: (request: Request) => Response) {
  return createWorld(db, {
    fetch: async (request) =>
      request.url.endsWith(AUTH)
        ? Response.json({ Jwt: "eyJhbGciOi.eyJzdWIi.c2ln" })
        : makeAnswer(request),
  });
}
const answering = (body: unknown, status = 200) =>
  answeringWith(() => Response.json(body, { status }));

const topUp = { Uuid: fakeIds.testUser, Amount: 20, PaymentMethod: "Cash" } as const;
const form = { ...person, correlationId: "form-1" };

const evening = { from: new Date("2026-12-23T17:00:00Z"), to: new Date("2026-12-23T19:00:00Z") };

describe("the token", () => {
  it("signs in once, and again after 5 minutes", async () => {
    const world = createWorld(db);
    expect((await world.api.getMachines(person)).ok).toBe(true);
    world.clock.time = NOON + 5 * MINUTE - 1;
    expect((await world.anotherServer().getConsoles(person)).ok).toBe(true);
    expect(world.count(AUTH)).toBe(1);
    world.clock.advance(1);
    expect((await world.api.getMachines(person)).ok).toBe(true);
    expect(world.count(AUTH)).toBe(2);
  });

  it("two servers without a token make one sign-in", async () => {
    const world = createWorld(db);
    const answers = await Promise.all([
      world.api.getMachines(person),
      world.anotherServer().getMachines(person),
    ]);
    expect(answers.map(({ ok }) => ok)).toEqual([true, true]);
    expect(world.count(AUTH)).toBe(1);
  });

  it("goes on with the old token when a renewal fails", async () => {
    const world = createWorld(db);
    await world.api.getMachines(person);
    world.clock.advance(6 * MINUTE);
    await world.control("fail", { status: 503, endpoint: AUTH });
    expect((await world.api.getMachines(person)).ok).toBe(true);
    expect(world.count(AUTH)).toBe(2);
  });

  it("waits only so long for a server that died while renewing", async () => {
    const world = createWorld(db);
    await world.store.acquireToken(world.newLease());
    const answer = await world.api.createBooking(newBooking("GL-1"), person);
    // Nothing was sent, so the outcome is known.
    expect(answer).toMatchObject({ ok: false, error: { kind: "timeout" } });
    expect(answer).not.toHaveProperty("error.outcome");
    expect(world.sent).toEqual([]);
    world.clock.advance(15_000);
    expect((await world.api.getMachines(person)).ok).toBe(true);
  });

  it("a wrong AuthToken is `auth`, tried once", async () => {
    const world = createWorld(db, { authToken: "wrong-token" });
    const auth = { ok: false, error: { kind: "auth" } };
    expect(await world.api.getMachines(person)).toMatchObject(auth);
    expect(await world.api.getMachines(person)).toMatchObject(auth);
    expect(await world.api.getMachines(person)).toHaveProperty(
      "error.retryAt",
      new Date(NOON + 5000),
    );
    expect(world.sent).toHaveLength(1);
  });

  it("a job without room for a sign-in does not hold up a person", async () => {
    const world = createWorld(db);
    await world.use(10, "background");
    expect(await world.api.getMachines(job)).toMatchObject({ error: { kind: "rate_limited" } });
    expect((await world.api.createBooking(newBooking("GL-1"), person)).ok).toBe(true);
    expect(world.clock.waits).toEqual([]);
  });

  it("gives the lease back at once when the sign-in could not even be counted", async () => {
    const { store } = createWorld(db);
    let isDown = true;
    const world = createWorld(db, {
      store: {
        ...store,
        takeCall: (...args) =>
          isDown ? Promise.reject(new Error("no database")) : store.takeCall(...args),
      },
    });
    expect(await world.api.getMachines(person)).toMatchObject({ error: { kind: "server" } });
    isDown = false;
    expect((await world.api.getMachines(person)).ok).toBe(true);
    expect(world.clock.waits).toEqual([]);
  });

  it("works when the new token cannot be saved", async () => {
    const { store } = createWorld(db);
    const saveToken = () => Promise.reject(new Error("no database"));
    const world = createWorld(db, { store: { ...store, saveToken } });
    expect((await world.api.getMachines(person)).ok).toBe(true);
  });

  it("gives up on a sign-in after 8 seconds, well before its lease ends", async () => {
    const world = createWorld(db);
    await world.control("latency", { ms: 8000, count: 1, endpoint: AUTH });
    expect(await world.api.getMachines(person)).toMatchObject({ error: { kind: "timeout" } });
  });
});

describe("a 401", () => {
  const fail401 = { status: 401, endpoint: "bookings/create" };

  it("renews once and repeats a write, which was never carried out", async () => {
    const world = createWorld(db);
    await world.api.getMachines(person);
    await world.control("fail", fail401);
    expect((await world.api.createBooking(newBooking("GL-1"), person)).ok).toBe(true);
    expect(world.count("bookings/create")).toBe(2);
    expect(world.count(AUTH)).toBe(2);
    const day = await world.api.getBookings({ Date: "2026-12-23" }, person);
    expect(day.ok && day.data.Bookings.filter(({ Name }) => Name === "GL-1")).toHaveLength(1);
  });

  it("then a 409 on a write may be our own first try", async () => {
    const world = createWorld(db);
    await world.api.createBooking(newBooking("GL-1"), person);
    await world.control("fail", fail401);
    const answer = await world.api.createBooking(newBooking("GL-1"), person);
    expect(answer).toMatchObject({ error: { kind: "conflict", outcome: "unknown" } });
  });

  it("twice is `auth`, after one renewal", async () => {
    const world = createWorld(db);
    await world.control("fail", { ...fail401, count: 9 });
    const answer = await world.api.createBooking(newBooking("GL-1"), person);
    expect(answer).toMatchObject({ ok: false, error: { kind: "auth", status: 401 } });
    expect(world.count("bookings/create")).toBe(2);
    expect(world.count(AUTH)).toBe(2);
  });
});

describe("the limits", () => {
  it("refuses the 21st call without sending it, and ggLeap never says 429", async () => {
    const world = createWorld(db);
    // One sign-in and 19 calls.
    for (let i = 0; i < 19; i++) expect((await world.api.getMachines(person)).ok).toBe(true);
    const retryAt = new Date(NOON + 62_000);
    const refused = { ok: false, error: { kind: "rate_limited", retryAt } };
    expect(await world.api.getMachines(person)).toMatchObject(refused);
    expect(world.sent).toHaveLength(20);
    world.clock.time = retryAt.getTime();
    for (let i = 0; i < 20; i++) expect((await world.api.getMachines(person)).ok).toBe(true);
    expect(world.logs).toEqual([]);
  });

  it("stops background at 10 while a person still gets through", async () => {
    const world = createWorld(db);
    for (let i = 0; i < 9; i++) expect((await world.api.getMachines(job)).ok).toBe(true);
    expect(await world.api.getMachines(job)).toMatchObject({ error: { kind: "rate_limited" } });
    expect((await world.api.createBooking(newBooking("GL-1"), person)).ok).toBe(true);
  });

  it("near the end of the day refuses the jobs and serves people", async () => {
    const world = createWorld(db);
    await world.setCallsToday(9500);
    expect(await world.api.getMachines(job)).toMatchObject({ error: { kind: "quota_exhausted" } });
    expect((await world.api.getBookings({}, job)).ok).toBe(true);
    expect((await world.api.getMachines(person)).ok).toBe(true);
  });

  it.each([
    [{ perMinute: 0 }, "rate_limited", 62_000],
    [{ perDay: 0 }, "quota_exhausted", 10 * MINUTE],
  ])("after a 429 (%j) nobody calls until the pause is over", async (limits, kind, pause) => {
    const world = createWorld(db);
    await world.api.getMachines(person);
    await world.control("limits", limits);
    const refused = { ok: false, error: { kind, retryAt: new Date(NOON + pause) } };
    const first = await world.api.createBooking(newBooking("GL-1"), person);
    expect(first).toMatchObject(refused);
    expect(first).not.toHaveProperty("error.outcome");
    expect(await world.anotherServer().getMachines(person)).toMatchObject(refused);
    expect(world.sent).toHaveLength(3);
    expect(world.clock.waits).toEqual([]);

    await world.control("limits", { perMinute: 20, perDay: 10_000 });
    world.clock.advance(pause);
    expect((await world.api.getMachines(person)).ok).toBe(true);
  });
});

describe("trouble on the way", () => {
  it.each([
    [person, 8000],
    [job, 6000],
  ])("%j waits at most %i ms", async (options, limit) => {
    const world = createWorld(db);
    await world.control("latency", { ms: limit - 1, count: 1, endpoint: "machines/get-all" });
    expect((await world.api.getMachines(options)).ok).toBe(true);
    await world.control("latency", { ms: limit, count: 1, endpoint: "machines/get-all" });
    const answer = await world.api.getMachines(options);
    expect(answer).toMatchObject({ ok: false, error: { kind: "timeout" } });
    expect(answer).not.toHaveProperty("error.outcome");
    // Not tried again.
    expect(world.count("machines/get-all")).toBe(2);
  });

  it("tries a read three more times, after 0.5, 1.5 and 4 seconds", async () => {
    const world = createWorld(db);
    await world.control("fail", { status: 503, count: 3, endpoint: "machines/get-all" });
    expect((await world.api.getMachines(person)).ok).toBe(true);
    expect(world.clock.waits).toEqual([500, 1500, 4000]);

    await world.control("fail", { status: 500, count: 9, endpoint: "machines/get-all" });
    const answer = await world.api.getMachines(person);
    expect(answer).toMatchObject({ ok: false, error: { kind: "server", status: 500 } });
    expect(world.count("machines/get-all")).toBe(8);
  });

  it("tries a read again when the connection breaks, with jitter", async () => {
    const world = createWorld(db, { random: () => 0 });
    await world.control("drop-response", { endpoint: "machines/get-all" });
    expect((await world.api.getMachines(person)).ok).toBe(true);
    expect(world.clock.waits).toEqual([375]);
  });

  it.each([
    ["fail", { status: 500 }, "server"],
    ["drop-response", {}, "network"],
    ["latency", { ms: 8000, count: 1 }, "timeout"],
  ])("never repeats a write after %s", async (route, body, kind) => {
    const world = createWorld(db);
    await world.control(route, { ...body, endpoint: "bookings/create" });
    const answer = await world.api.createBooking(newBooking("GL-1"), person);
    expect(answer).toMatchObject({ ok: false, error: { kind, outcome: "unknown" } });
    expect(world.count("bookings/create")).toBe(1);
    expect(world.clock.waits).toEqual([]);
  });

  it("a refused write is known to have changed nothing", async () => {
    const world = createWorld(db);
    await world.api.createBooking(newBooking("GL-1"), person);
    const taken = await world.api.createBooking(newBooking("GL-2"), person);
    expect(taken).toMatchObject({ ok: false, error: { kind: "conflict", status: 409 } });
    expect(taken).not.toHaveProperty("error.outcome");
    const gone = await world.api.deleteBooking({ BookingUuid: crypto.randomUUID() }, person);
    expect(gone).toMatchObject({ ok: false, error: { kind: "not_found" } });
  });

  it("sends nothing when the request does not fit its schema", async () => {
    const world = createWorld(db);
    const answer = await world.api.updateBooking({ BookingUuid: "x", Duration: 0 }, person);
    expect(answer).toMatchObject({ error: { kind: "validation", fields: ["Duration"] } });
    expect(world.sent).toEqual([]);
  });

  it("sends nothing when our own database is out of reach, and does not throw", async () => {
    const world = createWorld(db);
    const store = {
      ...world.store,
      acquireToken: () => Promise.reject(new Error("no database for +12025550123")),
    };
    const broken = createWorld(db, { store });
    const answer = await broken.api.createBooking(newBooking("GL-1"), person);
    expect(answer).toMatchObject({ ok: false, error: { kind: "server" } });
    expect(answer).not.toHaveProperty("error.outcome");
    expect(broken.sent).toEqual([]);
    expect(JSON.stringify(broken.logs)).toContain("no database for ...123");
  });
});

describe("an answer that gets lost", () => {
  it("create, then findBookingByCode, gives exactly one booking", async () => {
    const world = createWorld(db);
    const before = await world.api.findBookingByCode("GL-7K2M", evening, person);
    expect(before).toEqual({ ok: true, data: null });

    await world.control("drop-response", { endpoint: "bookings/create" });
    const lost = await world.api.createBooking(newBooking("GL-7K2M"), person);
    expect(lost).toMatchObject({ error: { kind: "network", outcome: "unknown" } });

    const found = await world.api.findBookingByCode("GL-7K2M", evening, person);
    expect(found).toMatchObject({ ok: true, data: { Name: "GL-7K2M", Deleted: false } });
    const day = await world.api.getBookings({ Date: "2026-12-23" }, person);
    expect(day.ok && day.data.Bookings.filter(({ Name }) => Name === "GL-7K2M")).toHaveLength(1);
  });

  it("a top-up is sent once, with its correlation id", async () => {
    const world = createWorld(db);
    const balance = async () => {
      const answer = await world.api.getUserDetails({ Uuid: fakeIds.testUser }, person);
      return answer.ok ? (answer.data.User?.Balance ?? 0) : NaN;
    };
    const before = await balance();
    await world.control("drop-response", { endpoint: "users/add-balance" });
    const answer = await world.api.addBalance(
      { Uuid: fakeIds.testUser, Amount: 20, PaymentMethod: "Cash" },
      { ...person, correlationId: "form-1" },
    );
    expect(answer).toMatchObject({ ok: false, error: { kind: "network", outcome: "unknown" } });
    const sent = world.sent.filter(({ endpoint }) => endpoint === "users/add-balance");
    expect(sent.map(({ headers }) => headers.get("x-correlation-id"))).toEqual(["form-1"]);
    expect(await balance()).toBe(before + 20);
  });
});

describe("answers and logs", () => {
  it("an answer that does not fit is `server`, and is logged without the private parts", async () => {
    const user = { Phone: "+12025550123", Password: "hunter2", Email: "a@b.test", Balance: "?" };
    const world = answering({ User: { Uuid: "u-1", ...user } });
    const answer = await world.api.getUserDetails({ Username: "lina" }, person);
    expect(answer).toMatchObject({ ok: false, error: { kind: "server", status: 200 } });
    const log = JSON.stringify(world.logs);
    expect(log).toContain("ggleap_answer_unreadable");
    expect(log).toContain("User.Balance");
    for (const secret of ["2025550", "hunter2", "a@b.test", "eyJ", AUTH_TOKEN, "lina"]) {
      expect(log).not.toContain(secret);
    }
  });

  it("a write with an answer that does not fit may have been carried out", async () => {
    const world = answering({ Booking: "?" });
    const answer = await world.api.createBooking(newBooking("GL-1"), person);
    expect(answer).toMatchObject({ error: { kind: "server", outcome: "unknown" } });
  });

  it("an error that quotes the password is logged without it", async () => {
    const world = answering({ Message: "Password hunter2 is too weak" }, 400);
    const User = { Username: "lina", Password: "hunter2" };
    const answer = await world.api.createUser({ User }, { ...person, correlationId: "form-1" });
    expect(answer).toMatchObject({ error: { kind: "validation" } });
    expect(JSON.stringify(world.logs)).toContain("too weak");
    expect(JSON.stringify([world.logs, answer])).not.toContain("hunter2");
  });

  it("a 2xx is enough where ggLeap promises no content", async () => {
    const world = answering({ anything: true });
    const answer = await world.api.finishBooking({ BookingUuid: "b" }, person);
    expect(answer).toEqual({ ok: true, data: undefined });
  });

  it.each([
    [
      { UserUuid: "u", Errors: [] },
      { ok: true, data: { UserUuid: "u" } },
    ],
    [
      { UserUuid: "", Errors: ["Taken"] },
      { ok: false, error: { kind: "validation" } },
    ],
    [
      { UserUuid: "u", Errors: ["?"] },
      { ok: false, error: { outcome: "unknown" } },
    ],
    [
      { UserUuid: "", Errors: [] },
      { ok: false, error: { outcome: "unknown" } },
    ],
  ])("reads the sign-up answer %j", async (body, expected) => {
    const User = { Username: "lina", Password: "pw" };
    const options = { ...person, correlationId: "form-1" };
    expect(await answering(body).api.createUser({ User }, options)).toMatchObject(expected);
  });

  it.each([
    [{}, { ok: true }],
    [{ Error: "UserNotFound" }, { error: { kind: "not_found" } }],
    [{ Error: "InvalidTemporaryPassword" }, { error: { kind: "validation" } }],
    [{ Error: "Unknown" }, { error: { kind: "server", outcome: "unknown" } }],
  ])("reads the password reset answer %j", async (body, expected) => {
    const input = { Uuid: "u", TemporaryPassword: "pw" };
    expect(await answering(body).api.resetPassword(input, person)).toMatchObject(expected);
  });

  it("a 400 to a look for a username means that nobody has it, and nowhere else", async () => {
    const world = createWorld(db);
    expect(await world.api.getUserDetails({ Username: "nobody_here" }, person)).toEqual({
      ok: false,
      error: expect.objectContaining({ kind: "not_found", status: 400 }) as unknown,
    });
    const refusing = answering({ Message: "No" }, 400).api;
    const refused = { ok: false, error: { kind: "validation", status: 400 } };
    // GUESS (S9): nobody has seen what an unknown Uuid gets.
    for (const who of [{ Uuid: fakeIds.testUser }, { Uuid: "u", Username: "lina" }]) {
      expect(await refusing.getUserDetails(who, person)).toMatchObject(refused);
    }
    expect(await refusing.getUserSummaries({}, person)).toMatchObject(refused);
    // Our own refusal, before anything is sent.
    const blank = await world.api.getUserDetails({ Username: "" }, person);
    expect(blank).toMatchObject({ error: { kind: "validation" } });
    const down = answering({ Message: "No" }, 503).api;
    const answer = await down.getUserDetails({ Username: "lina" }, person);
    expect(answer).toMatchObject({ error: { kind: "server" } });
  });

  it("a taken username of the fake is `validation`", async () => {
    const world = createWorld(db);
    const options = { ...person, correlationId: "form-1" };
    const User = { Username: "glitch_test", Password: "long-enough-1" };
    const answer = await world.api.createUser({ User }, options);
    expect(answer).toMatchObject({ ok: false, error: { kind: "validation" } });
  });
});

describe("a write that went out is never called `not sent`", () => {
  const writes = [
    [
      "a booking",
      (world: ReturnType<typeof createWorld>) =>
        world.api.createBooking(newBooking("GL-1"), person),
    ],
    ["a top-up", (world: ReturnType<typeof createWorld>) => world.api.addBalance(topUp, form)],
  ] as const;
  const unknown = { ok: false, error: { outcome: "unknown" } };

  describe.each(writes)("%s", (_what, write) => {
    it.each([500, 200])("deeply nested %i", async (status) => {
      const nested = `${'{"a":'.repeat(5000)}1${"}".repeat(5000)}`;
      const world = answeringWith(() => new Response(nested, { status }));
      const answer = await write(world);
      // A top-up promises no content, so any JSON with a 200 is a success.
      const isDone = status === 200 && _what === "a top-up";
      expect(answer).toMatchObject(isDone ? { ok: true } : unknown);
    });

    it("a log that throws, after a 500 and after a lost answer", async () => {
      const log = () => {
        throw new Error("the log is full");
      };
      const answers = [
        () => new Response("", { status: 500 }),
        () => {
          throw new TypeError("fetch failed");
        },
      ];
      for (const answer of answers) {
        const world = createWorld(db, {
          log,
          fetch: async (request) =>
            request.url.endsWith(AUTH) ? Response.json({ Jwt: "a-token" }) : answer(),
        });
        expect(await write(world)).toMatchObject(unknown);
      }
      const refused = createWorld(db, {
        log,
        fetch: async (request) =>
          request.url.endsWith(AUTH)
            ? Response.json({ Jwt: "a-token" })
            : new Response("", { status: 400 }),
      });
      const answer = await write(refused);
      expect(answer).toMatchObject({ ok: false, error: { kind: "validation" } });
      expect(answer).not.toHaveProperty("error.outcome");
    });

    it("anything else that breaks once the request is out", async () => {
      let isOut = false;
      const world = createWorld(db, {
        fetch: async (request) => {
          isOut = !request.url.endsWith(AUTH);
          return Response.json({ Jwt: "a-token", BookingUuid: "b" });
        },
        startTimer: () => () => {
          if (isOut) throw new Error("nobody thought of this");
        },
      });
      expect(await write(world)).toMatchObject(unknown);
    });

    it("a web page with a 200, and an answer that never ends", async () => {
      const page = answeringWith(() => new Response("<html>Sign in to the Wi-Fi</html>"));
      expect(await write(page)).toMatchObject(unknown);

      const chunk = new TextEncoder().encode("a".repeat(1_000_000));
      let chunks = 0;
      const endless = answeringWith(() => {
        const pull = (body: ReadableStreamDefaultController) => {
          chunks += 1;
          body.enqueue(chunk);
        };
        return new Response(new ReadableStream({ pull }), { status: 400 });
      });
      expect(await write(endless)).toMatchObject(unknown);
      expect(chunks).toBeLessThan(10);
    });

    it("an answer whose body comes too slowly", async () => {
      let advance: (ms: number) => void = () => undefined;
      const world = answeringWith((request) => {
        const pull = (body: ReadableStreamDefaultController) => {
          advance(8000);
          if (request.signal.aborted) return body.error(new DOMException("", "AbortError"));
          body.enqueue(new TextEncoder().encode('{"BookingUuid":"b"}'));
          body.close();
        };
        return new Response(new ReadableStream({ pull }, { highWaterMark: 0 }));
      });
      advance = (ms) => world.clock.advance(ms);
      expect(await write(world)).toMatchObject({ error: { kind: "timeout", outcome: "unknown" } });
    });
  });
});

describe("a job that is stopped", () => {
  function stoppable() {
    const world = createWorld(db);
    const stop = new AbortController();
    return { world, stop, options: { ...job, signal: stop.signal } };
  }

  it("before the call sends nothing", async () => {
    const { world, stop, options } = stoppable();
    stop.abort();
    const answer = await world.api.createBooking(newBooking("GL-1"), options);
    expect(answer).toMatchObject({ ok: false, error: { kind: "timeout" } });
    expect(answer).not.toHaveProperty("error.outcome");
    expect(world.sent).toEqual([]);
  });

  it.each([
    ["createBooking", "unknown"],
    ["getMachines", undefined],
  ] as const)("while %s is out ends it at once", async (name, outcome) => {
    const { world, stop, options } = stoppable();
    await world.api.getMachines(person);
    world.clock.startTimer(1000, () => stop.abort());
    const endpoint = name === "getMachines" ? "machines/get-all" : "bookings/create";
    await world.control("latency", { ms: 2000, count: 1, endpoint });
    const answer = await (name === "getMachines"
      ? world.api.getMachines(options)
      : world.api.createBooking(newBooking("GL-1"), options));
    expect(answer).toMatchObject({ ok: false, error: { kind: "timeout" } });
    expect(answer.ok ? undefined : answer.error.outcome).toBe(outcome);
    expect(world.clock.waits).toEqual([]);
  });

  it("by the tick hears it as unclear, with the job's own signal passed on", async () => {
    const world = createWorld(db, {
      fetch: (request) =>
        request.url.endsWith("/auth")
          ? Promise.resolve(Response.json({ Jwt: "a-jwt" }))
          : new Promise((_, reject) => {
              const stop = () => reject(new DOMException("", "AbortError"));
              request.signal.addEventListener("abort", stop);
            }),
    });
    const heard: unknown[] = [];
    const jobs: Job[] = [
      {
        name: "live",
        everySeconds: 30,
        limitSeconds: 0.3,
        async run({ signal }) {
          heard.push(await world.api.createBooking(newBooking("GL-1"), { ...job, signal }));
        },
      },
    ];
    const store = {
      begin: async () => ({ at: new Date(), due: ["live"] }),
      finish: async () => true,
    };
    const silent = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await runTick({ jobs, store, now: Date.now });
    silent.mockRestore();
    expect(heard).toMatchObject([{ error: { kind: "timeout", outcome: "unknown" } }]);
  });

  it("between two tries does not try again", async () => {
    const { world, stop, options } = stoppable();
    await world.control("fail", { status: 503, count: 9, endpoint: "machines/get-all" });
    world.clock.startTimer(100, () => stop.abort());
    expect(await world.api.getMachines(options)).toMatchObject({ error: { kind: "server" } });
    expect(world.count("machines/get-all")).toBe(1);
  });

  it("during the sign-in does not hold up a person", async () => {
    const { world, stop, options } = stoppable();
    world.clock.startTimer(1000, () => stop.abort());
    await world.control("latency", { ms: 2000, count: 1, endpoint: AUTH });
    expect(await world.api.getMachines(options)).toMatchObject({ error: { kind: "timeout" } });
    expect((await world.api.getMachines(person)).ok).toBe(true);
    expect(world.clock.waits).toEqual([]);
  });
});

describe("what goes out", () => {
  it.each(["", "two words", "line\nbreak", "كود", "x".repeat(129)])(
    "nothing with the correlation id %j",
    async (correlationId) => {
      const world = createWorld(db);
      const answer = await world.api.addBalance(topUp, { ...person, correlationId });
      const refused = { kind: "validation", fields: ["correlationId"] };
      expect(answer).toMatchObject({ ok: false, error: refused });
      expect(answer).not.toHaveProperty("error.outcome");
      expect(world.sent).toEqual([]);
    },
  );

  it("nothing without a correlation id where one is needed, whatever the types say", async () => {
    const world = createWorld(db);
    const options = person as typeof form;
    const refused = { ok: false, error: { kind: "validation", fields: ["correlationId"] } };
    expect(await world.api.addBalance(topUp, options)).toMatchObject(refused);
    const User = { Username: "lina", Password: "pw" };
    expect(await world.api.createUser({ User }, options)).toMatchObject(refused);
    expect(world.sent).toEqual([]);
  });

  it("no sign-up with a text too long to clean out of a log", async () => {
    const world = createWorld(db);
    for (const long of [{ Notes: "é".repeat(1001) }, { Password: "é".repeat(129) }]) {
      const answer = await world.api.createUser({ User: { Username: "lina", ...long } }, form);
      expect(answer).toMatchObject({ ok: false, error: { kind: "validation" } });
    }
    expect(world.sent).toEqual([]);
  });

  it("nothing to the address of a redirect", async () => {
    const reached: string[] = [];
    const server = createServer((request, response) => {
      reached.push(request.url ?? "");
      response.writeHead(307, { location: "/elsewhere" }).end();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const { port } = server.address() as AddressInfo;
      const world = createWorld(db, { baseUrl: `http://127.0.0.1:${port}/v1`, fetch });
      const answer = await world.api.getMachines(person);
      expect(answer).toMatchObject({ ok: false, error: { kind: "server", status: 307 } });
      expect(reached).toEqual([`/v1/${AUTH}`]);
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });
});

describe("private values", () => {
  const User = {
    Username: "linakhoury",
    FirstName: "Lina",
    LastName: "Khoury",
    Password: `hun"ter\\2`,
    Phone: "+12025550123",
    Email: "lina@example.test",
  };
  const parts = ["linakhoury", "Lina", "Khoury", "hun", "2025550", "example.test"];

  function expectClean(...seen: unknown[]) {
    const text = JSON.stringify(seen);
    for (const part of parts) expect(text).not.toContain(part);
  }

  it("inside ggLeap's words stay out of the log and the error", async () => {
    const Message = `Username linakhoury is taken by Lina Khoury, password ${JSON.stringify(User.Password)}`;
    const ValidationFailures = [
      { PropertyName: "User.Phone +1 202 555 0123 lina@example.test", Message },
    ];
    const world = answering({ Message, ValidationFailures }, 400);
    const answer = await world.api.createUser({ User }, form);
    expectClean(world.logs, answer);
    expect(JSON.stringify(world.logs)).toContain("is taken by");
    expect(answer).toMatchObject({ error: { kind: "validation" } });
  });

  it("stay out of the reasons of a refused sign-up", async () => {
    const Errors = [`${User.Password} is weak`, "+12025550123 and lina@example.test are in use"];
    const answer = await answering({ UserUuid: "", Errors }).api.createUser({ User }, form);
    expectClean(answer);
    expect(answer).toHaveProperty("error.fields", [
      "[hidden] is weak",
      "[hidden] and [hidden] are in use",
    ]);
  });

  it.each([
    ["opaque-token", 200],
    [{ Value: "opaque-token" }, 200],
    [{ Message: "opaque-token" }, 500],
  ])("the sign-in answer %j is never logged", async (body, status) => {
    const world = createWorld(db, { fetch: async () => Response.json(body, { status }) });
    const answer = await world.api.getMachines(person);
    expect(answer).toMatchObject({ ok: false, error: { kind: "server" } });
    expect(world.logs).toHaveLength(1);
    expect(JSON.stringify([world.logs, answer])).not.toContain("opaque");
  });
});

it("a write cannot be sent as a read", () => {
  const { call } = createWorld(db);
  const input = { BookingUuid: "b" };
  // @ts-expect-error -- `kind` is fixed for each endpoint.
  const wrongKind = () => call("bookings/delete", input, { ...person, kind: "read" });
  // @ts-expect-error -- a top-up needs a correlation id.
  const noId = () => call("users/add-balance", {} as never, { ...person, kind: "write" });
  expect([wrongKind, noId]).toHaveLength(2);
});
