import { randomUUID } from "node:crypto";
import type { TestDatabase } from "@/server/db/testing/database";
import { createFakeGgleap, DroppedResponseError } from "../../../../tools/fake-ggleap/handler";
import { createApi } from "../api";
import { createCall } from "../client";
import type { GgleapDeps } from "../deps";
import type { LogEntry } from "../log";
import type { EndpointName } from "../schemas";
import { callAnswer, tokenAnswer, type GgleapStore } from "../store";

/** 12:00 in Bethlehem on a winter Wednesday. */
export const NOON = Date.parse("2026-12-23T10:00:00Z");
export const AUTH_TOKEN = "the-center-auth-token";

/** Time that moves only when somebody waits. Timers fire on the way. */
export class TestClock {
  time = NOON;
  readonly waits: number[] = [];
  private timers = new Set<{ at: number; fire: () => void }>();

  now = () => this.time;

  advance(ms: number): void {
    this.time += ms;
    for (const timer of [...this.timers]) {
      if (timer.at <= this.time && this.timers.delete(timer)) timer.fire();
    }
  }

  startTimer = (ms: number, fire: () => void) => {
    const timer = { at: this.time + ms, fire };
    this.timers.add(timer);
    return () => void this.timers.delete(timer);
  };
}

/** The store on the test database, running as our server. The clock is the test's. */
export function testStore(db: TestDatabase, clock: TestClock): GgleapStore {
  // One connection, so statements take turns.
  let turn: Promise<unknown> = Promise.resolve();
  function first(sql: string, params: unknown[]): Promise<unknown> {
    const result = turn.then(async () => (await db.as("server", sql, params)).rows[0]);
    turn = result.catch(() => undefined);
    return result;
  }
  const at = () => new Date(clock.now()).toISOString();

  return {
    acquireToken: async (lease, rejected) =>
      tokenAnswer.parse(
        await first("select * from public.gg_acquire_token($1, $2, $3)", [
          lease,
          rejected ?? null,
          at(),
        ]),
      ),
    saveToken: async (lease, jwt) =>
      void (await first("select public.gg_save_token($1, $2)", [lease, jwt])),
    releaseToken: async (lease, failure) =>
      void (await first("select public.gg_release_token($1, $2, $3)", [lease, failure, at()])),
    takeCall: async (endpoint, priority) =>
      callAnswer.parse(
        await first("select * from public.gg_take_call($1, $2, $3)", [endpoint, priority, at()]),
      ),
    pause: async (reason) => {
      const row = await first("select public.gg_pause($1, $2) as until", [reason, at()]);
      return (row as { until: Date }).until;
    },
  };
}

/** The client, the fake ggLeap and the shared state, on one clock that never really waits. */
export function createWorld(db: TestDatabase, change: Partial<GgleapDeps> = {}) {
  const clock = new TestClock();
  const fake = createFakeGgleap({
    now: new Date(NOON).toISOString(),
    authToken: AUTH_TOKEN,
    // The answer comes after the wait, and the clock moves while it does.
    sleep: async (ms) => clock.advance(ms),
  });
  const sent: { endpoint: EndpointName; headers: Headers; url: URL }[] = [];
  const logs: LogEntry[] = [];
  const store = testStore(db, clock);
  const edits = new Map<string, (body: never) => unknown>();

  async function control(path: string, body: unknown = {}): Promise<unknown> {
    const url = `http://fake.test/__control/${path}`;
    const answer = await fake.fetch(
      new Request(url, { method: "POST", body: JSON.stringify(body) }),
    );
    if (!answer.ok) throw new Error(await answer.text());
    return answer.json();
  }
  const setFakeClock = () => control("clock", { now: new Date(clock.now()).toISOString() });

  const deps: GgleapDeps = {
    baseUrl: "http://fake.test/",
    authToken: AUTH_TOKEN,
    store,
    async fetch(request) {
      const url = new URL(request.url);
      sent.push({ endpoint: url.pathname.slice(1) as EndpointName, headers: request.headers, url });
      await setFakeClock();
      // As the real `fetch`: it ends at once when aborted, and a lost answer is a TypeError.
      return new Promise((resolve, reject) => {
        request.signal.addEventListener("abort", () => reject(new DOMException("", "AbortError")));
        const answer = fake.fetch(request).then(async (response) => {
          const edit = edits.get(url.pathname.slice(1));
          return edit ? Response.json(edit((await response.json()) as never)) : response;
        });
        answer.then(resolve, (error: unknown) => {
          reject(error instanceof DroppedResponseError ? new TypeError("fetch failed") : error);
        });
      });
    },
    log: (entry) => logs.push(entry),
    now: clock.now,
    async sleep(ms) {
      clock.waits.push(ms);
      clock.advance(ms);
      // Lets the others run, as a real wait does.
      await new Promise((resolve) => setImmediate(resolve));
    },
    startTimer: clock.startTimer,
    random: () => 0.5,
    ...change,
  };
  const call = createCall(deps);

  return {
    clock,
    control,
    store,
    logs,
    sent,
    call,
    api: createApi(call),
    /** Changes ggLeap's answers, for what the fake never says. */
    edit: <Body>(endpoint: EndpointName, change: (body: Body) => unknown) =>
      void edits.set(endpoint, change),
    /** A second copy of the server: the same database and the same ggLeap. */
    anotherServer: () => createApi(createCall(deps)),
    /** How often an endpoint was really called. */
    count: (endpoint: EndpointName) => sent.filter((call) => call.endpoint === endpoint).length,
    /** Fills the minute or the day, without calling ggLeap. */
    async use(calls: number, priority: "interactive" | "background" = "interactive") {
      for (let i = 0; i < calls; i++) await store.takeCall("machines/get-all", priority);
    },
    setCallsToday: (calls: number) =>
      db.admin("update private.gg_limiter set calls_today = $1, day = $2", [
        calls,
        new Date(clock.now()).toISOString().slice(0, 10),
      ]),
    newLease: () => randomUUID(),
  };
}
