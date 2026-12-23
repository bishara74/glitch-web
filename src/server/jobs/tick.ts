import "server-only";
import { randomUUID } from "node:crypto";
import { redactText } from "@/server/ggleap/redact";

export type JobContext = {
  /** When this tick began, by the database's clock. */
  at: Date;
  /** Aborts when the job's time is up. Pass it on: work that goes on may meet the next tick. */
  signal: AbortSignal;
  /** Call it for each call to ggLeap. It fills `calls_today`. */
  countCall(): void;
};

export type Job = {
  /** Its row in `gg_sync_state`. */
  name: string;
  /** The clock ticks every 30 seconds, so that is the shortest. */
  everySeconds: number;
  /** Left out, the job may use all the time a tick has: about 8 seconds. */
  limitSeconds?: number;
  /** Throws when the job failed. The text ends up on the admin health screen. */
  run(context: JobContext): Promise<void>;
};

export type JobResult = { name: string; ok: boolean; calls: number; error: string | null };

export type TickStore = {
  /** Takes the lease and says which jobs are due, or answers null while another tick has it. */
  begin(
    tick: string,
    jobs: readonly Job[],
    signal: AbortSignal,
  ): Promise<{ at: Date; due: string[] } | null>;
  /** Writes the results. False when the lease was lost, and then nothing is written. */
  finish(
    tick: string,
    results: JobResult[],
    release: boolean,
    signal: AbortSignal,
  ): Promise<boolean>;
};

/** What the route answers. No error texts: they stay in the database and the log. */
export type TickSummary =
  | { status: "busy" | "unavailable" }
  | {
      status: "done" | "not_recorded";
      jobs: { name: string; ok: boolean; ms: number; calls: number }[];
    };

// A tick has 10 seconds: to begin and run until second 8, to stop, and to write the results.
const BEGIN_LIMIT = 2000;
const JOBS_END = 8000;
const GRACE = 200;
const FINISH_LIMIT = 1500;
const LONGEST_ERROR = 500;

const TIME_IS_UP = Symbol("time is up");

/** Anything can be thrown, also a value that can't be turned into text. */
function textOf(error: unknown): string {
  try {
    return String(error);
  } catch {
    return "An error without a readable text";
  }
}

/** `work`, or TIME_IS_UP after `ms`. */
async function atMost<T>(ms: number, work: Promise<T>): Promise<T | typeof TIME_IS_UP> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<typeof TIME_IS_UP>((resolve) => {
    timer = setTimeout(() => resolve(TIME_IS_UP), ms);
  });
  try {
    return await Promise.race([work, limit]);
  } finally {
    clearTimeout(timer);
  }
}

/** For the store, which must answer in time or not at all. */
async function orThrow<T>(ms: number, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  const answer = await atMost(ms, work(controller.signal));
  if (answer !== TIME_IS_UP) return answer;
  controller.abort();
  throw new Error(`The database did not answer within ${ms / 1000} seconds`);
}

/** Runs one job within its time. `stopped` is false when it goes on although its time is up. */
async function runJob(job: Job, at: Date, timeLeft: number) {
  const controller = new AbortController();
  let calls = 0;
  // Async, so that a job which throws at once is caught like any other.
  const work = (async () =>
    job.run({ at, signal: controller.signal, countCall: () => void calls++ }))().then(
    () => ({ ok: true as const }),
    (error: unknown) => ({ ok: false as const, error: textOf(error) }),
  );

  const limit = Math.max(0, Math.min((job.limitSeconds ?? Infinity) * 1000, timeLeft));
  const answer = await atMost(limit, work);
  if (answer !== TIME_IS_UP) return { error: null, ...answer, calls, stopped: true };
  controller.abort();
  const stopped = (await atMost(GRACE, work)) !== TIME_IS_UP;
  const error = `Not finished within ${Math.round(limit / 1000)} seconds`;
  return { ok: false, error, calls, stopped };
}

/**
 * One turn of the clock: takes the lease, runs every due job at the same time and writes how each
 * went. It never throws and takes less than 10 seconds. `now` only measures how long things take;
 * what is due is the database's decision. `secrets` are hidden wherever an error repeats them.
 */
export async function runTick({
  jobs,
  store,
  now,
  secrets = [],
}: {
  jobs: readonly Job[];
  store: TickStore;
  now: () => number;
  secrets?: readonly string[];
}): Promise<TickSummary> {
  const jobsEnd = now() + JOBS_END;
  const tick = randomUUID();
  // Postgres refuses a NUL and half a character, which the cut can leave.
  const clean = (error: unknown) =>
    redactText(textOf(error), secrets).slice(0, LONGEST_ERROR).replaceAll("\0", "").toWellFormed();
  const log = (event: string, error: unknown, job?: string) =>
    console.error(JSON.stringify({ event, job, error: clean(error) }));

  let begun: Awaited<ReturnType<TickStore["begin"]>>;
  try {
    begun = await orThrow(BEGIN_LIMIT, (signal) => store.begin(tick, jobs, signal));
  } catch (error) {
    log("tick_not_started", error);
    return { status: "unavailable" };
  }
  if (!begun) return { status: "busy" };
  const { at, due } = begun;

  const results = await Promise.all(
    jobs
      .filter(({ name }) => due.includes(name))
      .map(async (job) => {
        const start = now();
        const { error, ...result } = await runJob(job, at, jobsEnd - start);
        if (error !== null) log("job_failed", error, job.name);
        const ms = Math.round(now() - start);
        return { name: job.name, ms, ...result, error: error === null ? null : clean(error) };
      }),
  );
  const summary = results.map(({ name, ok, ms, calls }) => ({ name, ok, ms, calls }));

  try {
    const rows = results.map(({ name, ok, calls, error }) => ({ name, ok, calls, error }));
    // A job that did not stop keeps the lease until it ends by itself.
    const release = results.every(({ stopped }) => stopped);
    const kept = await orThrow(FINISH_LIMIT, (signal) => store.finish(tick, rows, release, signal));
    if (!kept) throw new Error("The lease ran out before the tick was over");
    return { status: "done", jobs: summary };
  } catch (error) {
    log("tick_not_recorded", error);
    return { status: "not_recorded", jobs: summary };
  }
}
